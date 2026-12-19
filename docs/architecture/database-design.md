# Database Design

PostgreSQL is the authority for inventory and transaction state. CineX uses
Neon for hosted databases and can run integration tests on a disposable
local PostgreSQL instance. Prisma connects through environment configuration
and manages migrations, including SQL constraints Prisma cannot express.
The [test setup](../../README.md#quality-commands) documents isolated targets.
Money uses integer VND minor units and timestamps use UTC.

## Entities and ownership

The [Prisma schema](../../apps/api/prisma/schema.prisma) declares the model.
The [SQL migrations](../../apps/api/prisma/migrations/) also enforce checks,
triggers and partial indexes. Domain record IDs are UUIDs, instants use
`TIMESTAMPTZ`, and date-only movie releases use `DATE`. Money uses integer
minor units with an explicit three-character currency. The unique key and
normalization check on `users.normalized_email` keep account lookup consistent.
Refresh-token rows store token hashes and a family ID for atomic rotation and
replay revocation.

Historical rows use `ON DELETE RESTRICT`: movies and rooms referenced by showtimes, seats referenced by inventory, inventory referenced by reservation/booking lines, and booking/payment/ticket records cannot be removed through cascading deletes. Price is captured on showtime inventory and copied to reservation and booking line snapshots. Change a room layout by creating a new room when showtime inventory already exists (ADR-007). Booking totals use PostgreSQL `BIGINT` to hold the exact sum of up to ten `INTEGER` seat prices. The currency and line prices are stored on the booking and its items.

| Group | Records and key relationships |
|---|---|
| Identity and scope | `User` stores credentials, role and status. `RefreshToken -> User` belongs to a rotation family. `StaffCinema -> User, Cinema` scopes staff admission. |
| Catalogue | `Movie`; `Cinema(timezone)`; `CinemaRoom -> Cinema`; `Seat -> CinemaRoom` with row/number/type. A physical seat has no availability state. |
| Schedule | `Showtime -> Movie, CinemaRoom` with start/end/status; `ShowtimeSeat -> Showtime, Seat` with current state, owner reference, version and price. Generate one inventory row per eligible seat. |
| Hold/sale | `Reservation -> User, Showtime`; `ReservationItem -> Reservation, ShowtimeSeat` with price snapshot; `Booking -> User, Reservation, Showtime`; `BookingItem -> Booking, ShowtimeSeat` with charged price snapshot. `BookingCancellation` stores the original payment, refund decision and actor. |
| Money | `VoucherRedemption -> Voucher, Booking, User` with an exact amount, rule snapshot and release timestamp. `Payment -> Booking` with provider reference, integer `BIGINT` amount, current status, separate start status, dispatch claim and next reconciliation time. `PaymentWebhook` links verified receipts to the attempt and stores a globally unique provider event ID. Quarantined deliveries use a separate unique digest-based key. |
| Admission/reliability | `Ticket -> BookingItem` with opaque unique code, status and validation fields; `IdempotencyKey` with scope, fingerprint and replay response; `OutboxEvent` with aggregate, event type, payload and delivery state. `BookingNotification -> OutboxEvent, Booking` is the durable simulated delivery receipt. |

The first inventory insert sets `cinema_rooms.layout_locked` in the same
transaction. PostgreSQL triggers protect structural room and seat fields and
prevent deletion after the lock is set. Inventory seats must belong to the
showtime room. Layout writes and inventory generation lock the room
`FOR NO KEY UPDATE`. Scheduling checks both cinema membership and overlaps
with the configured turnover buffer before inserting a showtime and its
inventory. Room status and seat eligibility affect future scheduling.

## Invariants and indexes

- Unique `ShowtimeSeat(showtime_id, seat_id)`, normalized user email, normalized voucher code, ticket code, provider event ID, and `(principal, operation, idempotency_key)`.
- Required foreign keys; nonnegative money/quantity; valid start/end and state values. Avoid deleting records needed to interpret bookings, payments, webhooks, or audit history.
- At most one active reservation or confirmed booking owns an inventory row. Encode ownership explicitly (reservation/booking reference plus state) and use conditional transitions/row locks; stale release must match the current owner. A booked seat cannot become available through a new hold.
- Scheduling and inventory use `showtimes(room_id, starts_at, ends_at)` and
  `showtime_seats(showtime_id, status)`. Due holds use
  `reservations(status, expires_at)`, and booking history uses
  `bookings(user_id, created_at)`.
- The worker reads receipts by `(status, received_at)`, payment attempts by
  `(next_reconciliation_at, id)` and outbox work by
  `(published_at, failed_at, next_attempt_at, id)`. The outbox partial unique
  index prevents duplicate `booking.confirmed.v1` events for one booking.

## Transaction boundaries

1. **Reservation:** acquire the scoped idempotency advisory lock, then the
   showtime row and affected inventory rows in ascending `showtime_seats.seat_id`
   order. This is the physical seat ID.
   Recheck showtime eligibility, exact seat membership, current owner and hold
   expiry. Claim all requested rows and persist reservation, item prices and
   replay response in one transaction. See the
   [contention and expiry sequences](../reservation-and-concurrency.md).

   Idempotent operations allow up to ten seconds to acquire a transaction connection. This wait occurs before the transaction execution timeout starts. A savepoint lets the API roll back domain writes and commit a replayable business error in the same transaction. A transient failure rolls back the entire attempt. On retry with the original fingerprint, the helper can replace a legacy transient failure record.

2. **Booking:** lock the scoped idempotency key, then the reservation's showtime, matching the lock used by release and expiry. Verify the reservation owner, active status, expiry using PostgreSQL time, and held inventory membership before inserting the booking, item snapshots, and replay result in one transaction. The existing unique reservation reference permits one booking per hold. If there is a voucher, lock its definition after the showtime and use the clock sampled after the locks to check both deadlines. Persist the incremented usage count and the redemption amount and rule snapshot in the booking transaction. The applied amount uses `BIGINT`.
3. **Payment start:** take the showtime lock after the scoped idempotency key. Verify booking and reservation ownership, state, hold expiry and seat membership, and the server-priced total. In one transaction transition the reservation to `PAYMENT_PENDING` and persist the attempt, bounded deadline and idempotency reference to the attempt. The booking remains `PENDING_PAYMENT`. Paid attempts use a guarded dispatch claim after commit. An interrupted dispatch remains unknown and retains its provider reference for reconciliation. Zero-amount bookings persist a trusted internal start result without dispatch. The persisted start status supports replay separately from the final payment status and downstream application.
4. **Webhook receipt and application:** verify the signature on the original body, then match the signed event to the stored payment. Insert the `RECEIVED` row under the unique provider event ID and acknowledge after commit. Concurrent duplicate inserts converge at the PostgreSQL constraint. Invalid requests that reach signature validation use a separate unique quarantine key derived from the reason and body digest. The quarantine row has no provider event or payment ID and retains no input content. The payment worker applies accepted receipts in a separate transaction and rechecks references, amount, currency and state before updating the sale. It locks the showtime then the payment, confirms every still-held seat and the booking together, and marks the receipt processed in that transaction. A paid success with lost ownership or an unavailable showtime records compensation and preserves inventory ownership. A definitive failure releases only inventory still owned by the reservation and restores the voucher use atomically.
5. **Expiry/release/cancel:** conditionally change state and free only inventory still referencing that reservation. Expiry requires `ACTIVE` and due according to database time. `PAYMENT_PENDING` remains protected while the result is unknown. At the reconciliation deadline, unresolved attempts require manual review per ADR-003. Booking cancellation locks the showtime before reading the booking and compares the cutoff in PostgreSQL at microsecond precision. It records a single `booking_cancellations` row per booking and payment, with actor, reason, UTC timestamp and refund amount. The same transaction cancels the booking, voids valid tickets, releases only its own booked seats and restores voucher quota. Admission locks the room, then the showtime, then the ticket. Admin scheduling also locks the room before the showtime, and booking cancellation locks the showtime before changing tickets. The original payment, reservation and booking items remain as history.
6. **Ticket admission:** `staff_cinemas` has a composite primary key on cinema and staff IDs. A scan locks the selected assignment and active staff account for share before looking up the ticket by unique code. It holds shared locks on the showtime, room, booking and item and an exclusive row lock on the ticket. After any wait it reads PostgreSQL time, checks the cinema, states and admission window, then conditionally changes an unused `VALID` ticket to `ADMITTED`. The same update records `admitted_at` and `validated_by_id`. The latter references the user independently of the assignment, preserving the audit after revocation. A competing scanner sees the committed status. Revocation and admission serialize on the assignment row.

**Booking notification.** The confirmation transaction inserts a
`booking.confirmed.v1` outbox event. A partial unique index limits this event
to one per booking. The dispatcher reads due event IDs without holding a
transaction across Redis calls. A consumer locks an eligible event with
`FOR UPDATE SKIP LOCKED`, rechecks the booking under a shared lock and
commits the simulated `booking_notifications` receipt and publication time
together. The receipt uses the event ID as its primary key and a unique
booking ID. A savepoint allows the worker to discard a partial delivery
while retaining the event lock to record retry or failure state. See
[worker operations](../operations.md) for the retry and replay procedure.

**Ticket issuance.** After claiming all seats and confirming the booking, the
payment worker inserts one ticket per item before committing the payment result.
The showtime and payment locks serialize repeated deliveries. An applied success
returns immediately on replay. Unique constraints protect both the booking item
and the independently generated credential. An insert failure rolls back the
entire transaction, including receipt processing. The worker resumes from durable
payment and receipt rows. Asynchronous effects follow the
[outbox decision](decisions/ADR-004-idempotency-and-webhook-processing.md). See [ADR-002](decisions/ADR-002-database.md) for
the locking approach.

Pre-payment release and expiry restore quota in the inventory transaction. Only redemptions with an unset `released_at` can restore a use. Batch restoration locks affected voucher definitions in voucher ID order. Admin edits lock the same voucher row and validate the resulting limit against current usage. The redemption row retains the applied discount and rule after release.

The voucher migration normalizes existing codes. If two existing codes normalize to the same value, PostgreSQL rolls back the migration under the unique constraint. Resolve the duplicate definitions before retrying. Legacy redemptions retain their amounts and can have a null rule snapshot.

The scheduled payment scan reads a bounded set of durable receipts and
due attempts from PostgreSQL. Each attempt records its next scan time and
reconciliation deadline. Mock lookup happens before opening the application
transaction. Unresolved attempts retain their seats after the deadline and
are marked for manual review. A later verified result can resolve them.
Internal no-charge results are applied from the persisted attempt.
