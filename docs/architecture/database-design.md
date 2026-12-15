# Database Design

Neon-hosted PostgreSQL is the database for all environments and the authority for inventory and transaction state. Prisma connects using a connection string supplied through environment variables and manages schema/migrations; use migrations for constraints/indexes Prisma cannot express. Use isolated Neon targets for development and integration tests; never run destructive tests or development seeds against production. Docker does not run PostgreSQL. Persist UTC timestamps and exact money (integer minor units for VND or exact decimal), never floating point.

## Entities and ownership

The PostgreSQL schema and migrations are in `apps/api/prisma/`. All IDs are UUIDs, all instants use `TIMESTAMPTZ` (UTC), and money uses integer minor units with an explicit three-character currency. `users.normalized_email` stores `lower(trim(email))`; its unique constraint and migration check make email normalization an enforced invariant. Physical `seats` contain only reusable layout data. Availability and ownership live on `showtime_seats`, uniquely keyed by `(showtime_id, seat_id)`. Refresh-token rows store only SHA-256 token hashes and a family ID for atomic rotation and replay revocation.

Historical rows use `ON DELETE RESTRICT`: movies and rooms referenced by showtimes, seats referenced by inventory, inventory referenced by reservation/booking lines, and booking/payment/ticket records cannot be removed through cascading deletes. Price is captured on showtime inventory and copied to reservation and booking line snapshots. Change a room layout by creating a new room when showtime inventory already exists (ADR-007). Booking totals use PostgreSQL `BIGINT` to hold the exact sum of up to ten `INTEGER` seat prices. The currency and line prices are stored on the booking and its items.

| Group | Records and key relationships |
|---|---|
| Identity | `User(id, normalized_email, password_hash, role, status)`; role is customer/staff/admin. |
| Catalogue | `Movie`; `Cinema(timezone)`; `CinemaRoom -> Cinema`; `Seat -> CinemaRoom` with row/number/type. A physical seat has no availability state. |
| Schedule | `Showtime -> Movie, CinemaRoom` with start/end/status; `ShowtimeSeat -> Showtime, Seat` with current state, owner reference, version and price. Generate one inventory row per eligible seat. |
| Hold/sale | `Reservation -> User, Showtime`; `ReservationItem -> Reservation, ShowtimeSeat` with price snapshot; `Booking -> User, Reservation`; `BookingItem -> Booking, ShowtimeSeat` with charged price snapshot. |
| Money | `Voucher` and redemption/usage; `Payment -> Booking` with provider reference, amount, currency, status, idempotency reference; `PaymentWebhook` with provider event ID, signature/processing state and safely retained payload. |
| Admission/reliability | `Ticket -> BookingItem` with opaque unique code, status and validation fields; `IdempotencyKey` with scope/key/fingerprint/status/resource response; `OutboxEvent` with aggregate, event type, payload, publish status and timestamps. |

The first inventory insert sets `cinema_rooms.layout_locked` in the same transaction. The migration also locks layouts with existing inventory. PostgreSQL triggers reject changes to structural room/seat fields and deletion after the lock is set. Inventory seats must belong to the showtime room, and a showtime cannot change rooms while it has inventory. Room status and seat eligibility affect future scheduling only. Room layout writes take a room row lock before reading or editing seats. M1-T05 inventory generation must acquire the same room lock (`FOR NO KEY UPDATE`) before reading eligible seats, then generate inventory in that transaction. Scheduling must enforce cinema context and prevent overlapping room schedules (including configured turnover buffer).

## Invariants and indexes

- Unique `ShowtimeSeat(showtime_id, seat_id)`, normalized user email, normalized voucher code, ticket code, provider event ID, and `(principal, operation, idempotency_key)`.
- Required foreign keys; nonnegative money/quantity; valid start/end and state values. Avoid deleting records needed to interpret bookings, payments, webhooks, or audit history.
- At most one active reservation or confirmed booking owns an inventory row. Encode ownership explicitly (reservation/booking reference plus state) and use conditional transitions/row locks; stale release must match the current owner. A booked seat cannot become available through a new hold.
- Useful indexes: `Showtime(room_id, starts_at, ends_at)` and cinema/date lookup; `ShowtimeSeat(showtime_id, status)`; `Reservation(status, expires_at)`; `Booking(user_id, created_at)`; `Payment(booking_id)` and provider reference; `PaymentWebhook(provider_event_id)` unique; `OutboxEvent(published_at, created_at)`; idempotency scope/key unique and expiry lookup.

## Transaction boundaries

1. **Reservation:** lock all requested `ShowtimeSeat` rows in ascending ID order; after locking, verify showtime open, exact seat membership, current state/owner and hold expiry. Claim all rows and insert reservation/items/price snapshots/idempotency result in one transaction. Roll back all if any seat fails. Reject duplicate seat IDs before persistence.

   Idempotent operations allow up to ten seconds to acquire a transaction connection. This wait occurs before the transaction execution timeout starts. A savepoint lets the API roll back domain writes and commit a replayable business error in the same transaction. A transient failure rolls back the entire attempt. On retry with the original fingerprint, the helper can replace a legacy transient failure record.

2. **Booking:** lock the scoped idempotency key, then the reservation's showtime, matching the lock used by release and expiry. Verify the reservation owner, active status, expiry using PostgreSQL time, and held inventory membership before inserting the booking, item snapshots, and replay result in one transaction. The existing unique reservation reference permits one booking per hold. If there is a voucher, lock its definition after the showtime and use the clock sampled after the locks to check both deadlines. Persist the incremented usage count and the redemption amount and rule snapshot in the booking transaction. The applied amount uses `BIGINT`.
3. **Payment start:** take the showtime lock after the scoped idempotency key. Verify booking and reservation ownership, state, hold expiry and seat membership, and the server-priced total. In one transaction transition the reservation to `PAYMENT_PENDING` and persist the attempt, bounded deadline and idempotency reference to the attempt. The booking remains `PENDING_PAYMENT`. Paid attempts use a guarded dispatch claim after commit. An interrupted dispatch remains unknown and retains its provider reference for reconciliation. Zero-amount bookings persist a trusted internal start result without dispatch. The persisted start status supports replay separately from the final payment status and downstream application.
4. **Webhook receipt and application:** verify the signature on the original body, then match the signed event to the stored payment. Insert the `RECEIVED` row under the unique provider event ID and acknowledge after commit. Concurrent duplicate inserts converge at the PostgreSQL constraint. Invalid requests that reach signature validation use a separate unique quarantine key derived from the reason and body digest. The quarantine row has no provider event or payment ID and retains no input content. The payment worker applies accepted receipts in a separate transaction and rechecks references, amount, currency and state before updating the sale. It locks the showtime then the payment, confirms every still-held seat and the booking together, and marks the receipt processed in that transaction. A paid success with lost ownership or an unavailable showtime records compensation and preserves inventory ownership. A definitive failure releases only inventory still owned by the reservation and restores the voucher use atomically.
5. **Expiry/release/cancel:** conditionally change state and free only inventory still referencing that reservation. Expiry requires `ACTIVE` and due according to database time. `PAYMENT_PENDING` remains protected while the result is unknown. At the reconciliation deadline, unresolved attempts require manual review per ADR-003. Cancellation applies cutoff/refund policy atomically and cannot make a seat available before policy permits.
6. **Ticket admission:** single conditional update from valid/unused to admitted, checking showtime and booking; persist validating staff and timestamp in the same transaction.

Every asynchronous effect's outbox row is committed with its domain transition. Redis is never evidence of ownership or payment. See [ADR-002](decisions/ADR-002-database.md) for the selected locking approach and trade-off.

Pre-payment release and expiry restore quota in the inventory transaction. Only redemptions with an unset `released_at` can restore a use. Batch restoration locks affected voucher definitions in voucher ID order. Admin edits lock the same voucher row and validate the resulting limit against current usage. The redemption row retains the applied discount and rule after release.

The voucher migration normalizes existing codes. If two existing codes normalize to the same value, PostgreSQL rolls back the migration under the unique constraint. Resolve the duplicate definitions before retrying. Legacy redemption rows retain their amounts and have an empty rule snapshot when the original rule was never recorded.

The scheduled payment scan reads a bounded set of durable receipts and
due attempts from PostgreSQL. Each attempt records its next scan time and
reconciliation deadline. Mock lookup happens before opening the application
transaction. Unresolved attempts retain their seats after the deadline and
are marked for manual review. A later verified result can resolve them.
Internal no-charge results are applied from the persisted attempt.
