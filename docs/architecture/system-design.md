# System Design

## Deployment and boundaries

CineX is one deployable NestJS modular monolith and a React + TypeScript client styled with Tailwind CSS. Do not split it into services. Keep each module's persistence and rules behind its application services; other modules call those services rather than importing controllers or reaching into internals.

See [Project Structure](project-structure.md) for the proposed repository and module layout.

| Module | Owns |
|---|---|
| `auth`, `users` | Credentials, JWT identity, roles, user status |
| `movies`, `cinemas`, `rooms`, `seats` | Published catalogue and physical cinema layout |
| `showtimes`, `inventory` | Schedule, pricing, per-showtime seat inventory |
| `reservations` | Multi-seat holds, ownership, expiry and release |
| `bookings`, `vouchers` | Price calculation and snapshots, voucher administration and redemption |
| `payments`, `webhooks` | Attempts, mock gateway adapter, event receipt and application |
| `tickets` | Ticket issuance and one-time admission validation |
| `jobs`, `outbox`, `health` | Durable asynchronous work and operational endpoints |

Controllers handle HTTP mapping, DTO validation, authentication/authorization guards, and response formatting. Application services implement use cases and state transitions. Prisma is the persistence adapter for Neon-hosted PostgreSQL; a gateway interface isolates payment simulation. Frontend logic is for presentation and recovery only, never authoritative pricing, availability, authorization, or payment confirmation.

Validate user input in the frontend before sending requests for immediate field feedback. Independently validate and normalize every incoming API request at the transport boundary before invoking application services. Application/domain services remain responsible for business rules, authorization, and authoritative state checks. See [ADR-010](decisions/ADR-010-request-validation-boundaries.md).

## Optional external support integrations

TMDB and VietQR are optional support adapters, not core product features or sources of truth. For TMDB, the backend may expose admin-only search/review operations and an explicit import action that persists selected metadata/artwork as an editable CineX movie record. TMDB credentials and calls stay server-side. Customer catalogue/detail requests read CineX's persisted database records only and never proxy to TMDB; manual catalogue management and public reads continue if TMDB is missing or unavailable. CineX owns movie records after import and all schedule/pricing/publication data. VietQR may render a bank-transfer QR for a payment attempt, but the QR or browser return cannot confirm payment. Only a verified server-side provider/bank result may transition payment and booking state. These integrations can be omitted without affecting core flows; the baseline mock gateway remains required.

## State and consistency

PostgreSQL owns inventory, active reservation ownership, booking/payment state, idempotency records, durable webhook receipts, voucher redemptions, tickets, and outbox events. Redis is limited to catalogue/seat-map caching, shared rate limits, and optional coordination. BullMQ delivery is at least once; workers must reread PostgreSQL before every state change and be idempotent.

| State | Allowed next states | Rule |
|---|---|---|
| Reservation `ACTIVE` | `PAYMENT_PENDING`, `EXPIRED`, `CANCELLED` | Expire/release only while still owner; payment starts only before expiry |
| Reservation `PAYMENT_PENDING` | `CONFIRMED`, `EXPIRED` | Apply verified success or definitive failure. An unresolved attempt keeps the hold at the original expiry and at the reconciliation deadline. |
| `CONFIRMED` | terminal for reservation | Cancellation is a booking policy operation |
| Booking `PENDING_PAYMENT` | `CONFIRMED`, `PAYMENT_FAILED` | Confirm only after authoritative success and valid seat ownership. |
| Payment `PENDING` | `TIMED_OUT`, `SUCCEEDED`, `FAILED` | Use `TIMED_OUT` for an unknown outcome. |
| Payment `TIMED_OUT` | `SUCCEEDED`, `FAILED` | Expose `OUTCOME_UNKNOWN` while waiting for an authoritative result. |

See [Payment and Idempotency](../payment-and-idempotency.md) for the M3
state transitions, receipt handling and worker recovery.

Reservation, booking, payment, voucher, cancellation, and ticket-admission decisions are strongly consistent. Catalogue caches, notifications, and email are eventually consistent. Seat maps reflect a PostgreSQL snapshot and commands always revalidate against PostgreSQL. Successful writes return enough committed state for read-your-writes.

## Critical request flows

1. **Browse:** optionally cache public movie, cinema, and showtime responses by resource and query dimensions. Invalidate the shared generation after committed catalogue, schedule and pricing writes. Cache failure falls back to PostgreSQL. Seat maps always query committed inventory. See [catalogue cache operations](../operations.md#catalogue-cache).
2. **Reserve seats:** validate authenticated owner, showtime state, unique seat IDs, and idempotency fingerprint. In one short database transaction lock inventory in deterministic order, revalidate availability/room membership, claim all seats, save reservation/items with server-calculated price snapshots, and persist the replay result. Any conflict rolls back all seats.
3. **Create booking / start payment:** calculate totals and voucher eligibility server-side and redeem limited voucher usage in the booking transaction. To start payment, verify the owned booking and its live hold in a separate transaction, protect the reservation, and persist the attempt. Call the mock gateway only after commit and outside seat locks. A zero-VND attempt records a trusted internal result.
4. **Receive and apply payment:** verify signature and schema, persist and deduplicate webhook receipts, then acknowledge durable receipt. The worker processes those receipts or checks due attempts directly with the gateway outside inventory locks. The application transaction validates references, amounts, booking state and protected seats, then confirms the booking, releases a definitive failure or records the necessary reconciliation outcome. On confirmation, the same transaction issues one opaque ticket per booking item. Any issuance error rolls back the sale and leaves the work retryable.
5. **Expire/release:** a standalone BullMQ worker uses a recurring Redis schedule to poll PostgreSQL every five seconds for up to 100 due active reservations. Each reservation is rechecked in its own transaction after locking the showtime. A conditional transaction confirms `ACTIVE`, due, and still-owner before releasing seats. Payment-pending reservations get reconciliation, not blind TTL release. Repeated or stale jobs do nothing to a newer owner.
6. **Late success:** confirm while the original reservation remains protected, owns all seats, and the showtime is still open. An unfulfillable positive payment records `COMPENSATION_REQUIRED`. An unfulfillable internal no-charge result records `MANUAL_REVIEW_REQUIRED`. Both preserve current seat ownership.
7. **Validate ticket:** the [admission endpoint](api-design.md#staff-assignments-and-admission) checks the authenticated staff assignment against the selected cinema and the ticket's showtime room. The PostgreSQL transaction checks ticket, booking and showtime eligibility, then records one admission with staff identity and time. Concurrent scans and retries return the already-used decision after the first success.

## Reliability and operations

The expiry worker records a sanitized diagnostic code in the BullMQ failure reason and logs it with the job ID and attempt number. Unrecognized errors use `UNKNOWN`. See the [worker setup and recovery instructions](../../README.md#docker-compose).

The confirmation transaction records one `booking.confirmed.v1` event per new
sale. A separate BullMQ queue, `cinex-outbox`, runs in the existing worker
process. Every five seconds it dispatches up to 100 due event IDs. Consumers
reread PostgreSQL, deduplicate by event ID and record simulated delivery
atomically with publication. PostgreSQL retains retry deadlines and parked
failures across restarts. See [worker operations](../operations.md) for
backlog monitoring, failure classification and replay.

Use UTC for persisted timestamps and ISO-8601 at the API; convert to cinema timezone for display. Use integer minor units or exact decimal for money. Provide liveness and dependency readiness checks, clear missing-config startup errors, request/correlation IDs, and metrics/logs for seat conflicts, payment outcomes, duplicate keys/webhooks, rate-limit decisions, queue retries/depth, and oldest unpublished outbox event. Never log secrets or sensitive payment payloads.
