# System Design

## Deployment and boundaries

CineX runs a NestJS modular monolith, a React frontend and an optional BullMQ
worker process from the API package. The worker shares the PostgreSQL domain
rules and calls them directly. Docker Compose runs the API and frontend, and
its Redis profile adds Redis and the worker. PostgreSQL runs outside Compose.
The frontend is currently a starter shell. The diagram shows the HTTP boundary
used by API clients and the planned CineX screens.

```mermaid
flowchart LR
    Client[HTTP client or web app] --> API[NestJS API]
    API --> PG[(PostgreSQL)]
    API -->|Catalogue cache and shared quotas| Redis[(Redis)]
    Worker[BullMQ worker] -->|Schedules and job IDs| Redis
    Worker -->|Scan and apply durable work| PG
    API -->|Start after commit| Mock[Mock payment gateway]
    Worker -->|Provider lookup| Mock
    Simulator[Signed simulator or test] -->|Webhook delivery| API
    API -.->|Optional admin lookup and import| TMDB[TMDB]
```

See the [repository map](project-structure.md) and [deployment instructions](../../README.md#docker-compose).

| Module | Owns |
|---|---|
| `auth`, `users` | Credentials, JWT identity, roles, user status |
| `movies`, `cinemas`, `rooms` | Published catalogue, cinema staff assignments and physical room/seat layout |
| `showtimes` | Schedule, pricing and per-showtime seat inventory |
| `reservations` | Multi-seat holds, ownership, expiry and release |
| `bookings`, `vouchers` | Price calculation and snapshots, voucher administration and redemption |
| `payments`, `webhooks` | Attempts, mock gateway adapter, event receipt and application |
| `tickets` | Ticket issuance and one-time admission validation |
| `jobs`, `outbox` | Scheduled scans, durable notification events and delivery |
| `catalogue-cache`, `rate-limit`, `health`, `common` | Shared caching and rate limits, readiness checks, validation, errors, idempotency and operational signals |

Controllers handle HTTP mapping, DTO validation, authentication/authorization guards, and response formatting. Application services implement use cases and state transitions. Prisma is the persistence adapter for Neon-hosted PostgreSQL; a gateway interface isolates payment simulation. Frontend logic is for presentation and recovery only, never authoritative pricing, availability, authorization, or payment confirmation.

Validate user input in the frontend before sending requests for immediate field feedback. Independently validate and normalize every incoming API request at the transport boundary before invoking application services. Application/domain services remain responsible for business rules, authorization, and authoritative state checks. See [ADR-010](decisions/ADR-010-request-validation-boundaries.md).

## Optional external support integrations

The optional TMDB adapter provides admin-only search, review and import.
Credentials and requests stay server-side. An explicit import writes editable
metadata to CineX. Public reads use the persisted catalogue and manual edits
continue when TMDB is unavailable. VietQR remains a possible display-only
integration under [ADR-009](decisions/ADR-009-optional-tmdb-vietqr.md). Payment
application requires a verified server-side outcome or the trusted internal
zero-VND result.

## State and consistency

PostgreSQL owns inventory, reservation ownership, booking/payment state,
idempotency records, webhook receipts, voucher use, tickets and outbox events.
Redis holds public catalogue caches, rate limits and BullMQ scheduling and job
state. Seat maps read PostgreSQL on every request. BullMQ delivery is at least
once. Workers reread durable state before applying a transition and make
repeated delivery harmless.

| State | Allowed next states | Rule |
|---|---|---|
| Reservation `ACTIVE` | `PAYMENT_PENDING`, `EXPIRED`, `CANCELLED` | Expire/release only while still owner; payment starts only before expiry |
| Reservation `PAYMENT_PENDING` | `CONFIRMED`, `EXPIRED` | Apply verified success or definitive failure. An unresolved attempt keeps the hold at the original expiry and at the reconciliation deadline. |
| Reservation `CONFIRMED` | terminal for reservation | Cancellation changes the booking, tickets and inventory under its separate policy. |
| Booking `PENDING_PAYMENT` | `CONFIRMED`, `PAYMENT_FAILED` | Confirm only after authoritative success and valid seat ownership. |
| Payment `PENDING` | `TIMED_OUT`, `SUCCEEDED`, `FAILED` | Use `TIMED_OUT` for an unknown outcome. |
| Payment `TIMED_OUT` | `SUCCEEDED`, `FAILED` | Expose `OUTCOME_UNKNOWN` while waiting for an authoritative result. |

See [reservation and concurrency](../reservation-and-concurrency.md) and
[payment and idempotency](../payment-and-idempotency.md) for sequence diagrams,
state transitions, receipt handling and recovery.

Reservation, booking, payment, voucher, cancellation and admission effects
commit together where they share an invariant. Catalogue caches and simulated
notifications can lag PostgreSQL. A showtime lock serializes contested writes
for that showtime, including requests for different seats. This gives hold,
expiry and payment operations a common order at the cost of waiting on a busy
showtime. The [contention results](../reservation-and-concurrency.md#observed-contention-results)
record correctness evidence from executed tests.

## Critical request flows

1. **Browse:** optionally cache public movie, cinema, and showtime responses by resource and query dimensions. Invalidate the shared generation after committed catalogue, schedule and pricing writes. Cache failure falls back to PostgreSQL. Seat maps always query committed inventory. See [catalogue cache operations](../operations.md#catalogue-cache).
2. **Reserve seats:** validate the customer and seat IDs. Serialize on the scoped idempotency key, then lock the showtime and affected inventory rows by ascending `showtime_seats.seat_id`. Revalidate and claim all seats, save items with server-calculated prices and persist the replay result in one transaction. A replayable business conflict rolls back domain writes to a savepoint and commits the error response.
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

The API returns UTC instants and represents prices in integer VND đồng. It
provides liveness and dependency readiness checks, generates a request ID per
request, and emits JSON logs for HTTP, quota and domain outcomes. The worker
reports queue depth, retries and oldest unpublished outbox age. PostgreSQL
outbox snapshots continue during Redis stalls. See the
[health and observability guide](../operations.md#health-and-observability).
