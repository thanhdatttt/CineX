# Reservation and concurrency

PostgreSQL owns seat availability. A physical seat belongs to a room. A
showtime has a separate inventory row for each eligible physical seat, unique
on `(showtime_id, seat_id)`. Each row records its state, owner, price and
version. The public seat map reads committed inventory and can become stale
before checkout. A reservation rechecks the current state inside its write
transaction. See the [inventory model](architecture/database-design.md#entities-and-ownership)
and the [PostgreSQL decision](architecture/decisions/ADR-002-database.md).

## Reservation states

| Current state | Event | Result |
| --- | --- | --- |
| `ACTIVE`, before the hold deadline | Owner releases the hold | `CANCELLED`. Clear only seats still held by this reservation and restore any applicable voucher usage. |
| `ACTIVE`, at or past the deadline | Scheduled scan or a competing hold reclaims the expired inventory | `EXPIRED`. Release its still-owned inventory in the same transaction. |
| `ACTIVE`, before the deadline | Owner starts payment for the booking | `PAYMENT_PENDING`. Commit an attempt and a reconciliation deadline with the reservation transition. |
| `PAYMENT_PENDING` | Verified success, original seats still protected, showtime still open | `CONFIRMED`. Commit booked seats, the confirmed booking, tickets and its outbox event together. |
| `PAYMENT_PENDING` | Definitive verified failure | `EXPIRED`. Release still-owned seats, fail the booking and restore applicable voucher usage. |
| `PAYMENT_PENDING` | Timeout or an unresolved result | Keep the hold. At the reconciliation deadline, record manual review and continue checking. |

The hold defaults to five minutes. Detail reads can report effective expiry
before a worker commits the transition. Booking creation alone keeps the
original hold deadline. Booking cancellation after confirmation follows a
separate policy. A verified success that cannot be fulfilled records a
reconciliation outcome while preserving the current owner. See
[payment reconciliation](payment-and-idempotency.md#reconciliation-and-recovery)
and [cancellation](payment-and-idempotency.md#customer-cancellation).

## Locking and transaction boundaries

1. `POST /reservations` validates the authenticated customer, one idempotency
   header and 1–10 distinct physical seat IDs. The fingerprint uses the
   normalized showtime ID and sorted seat IDs. The transaction obtains an
   advisory lock on the principal, operation and key before reading the
   replay row. Same-key retries reuse the stored response for seven days.
   Changing the normalized request with the same key returns `409`.
2. For a new request, lock the showtime `FOR UPDATE`, then lock affected
   inventory rows by ascending `showtime_seats.seat_id` (the physical seat ID).
   Include other seats
   held by due reservations touching the requested seats. Recheck showtime
   eligibility, time, exact membership and availability. A final conditional
   update confirms that the showtime is still open and that every requested
   row is available when it is claimed.
3. Commit the reservation, immutable price snapshots, inventory claim and
   idempotency response together. For a replayable business conflict, roll
   back domain changes to a savepoint and commit the failure response.
   Transient failures roll back the transaction. See the
   [transaction details](architecture/database-design.md#transaction-boundaries).

Serializing writers per showtime gives competing hold, payment and expiry
operations one lock order and can queue requests for separate seats in a
popular showtime. The inventory row locks, state predicates and unique keys
enforce ownership. Redis quotas can reject requests before they reach the
transaction. See [Redis outage behavior](operations.md#shared-rate-limits).

### Two customers request the same seat

```mermaid
sequenceDiagram
    participant A as Customer A
    participant B as Customer B
    participant API
    participant DB as PostgreSQL
    par Request A
        A->>API: POST /reservations with key A
    and Request B
        B->>API: POST /reservations with key B
    end
    API->>DB: Tx A locks key A and the showtime row
    API->>DB: Tx B locks key B and waits for the showtime row
    API->>DB: Tx A locks inventory by seat_id, claims the seat and saves the replay response
    DB-->>API: Tx A commits and releases its locks
    API-->>A: 201 ACTIVE hold
    DB-->>API: Tx B acquires the showtime lock
    API->>DB: Tx B rechecks inventory and saves the conflict result
    API-->>B: 409 SEAT_UNAVAILABLE
```

Either customer can win. The regression confirms a single winning owner,
one inventory version increment, and an unchanged spare seat. A mixed
available and unavailable request leaves every requested seat unchanged.

### Scheduled reservation expiry

```mermaid
sequenceDiagram
    participant Redis as Redis and BullMQ
    participant Worker
    participant DB as PostgreSQL
    Redis->>Worker: Run scan-due on the five-second schedule
    Worker->>DB: Select up to 100 due ACTIVE holds by expires_at and ID
    loop One transaction per candidate
        Worker->>DB: Lock the showtime and read the database clock
        alt Candidate is still ACTIVE and due
            Worker->>DB: Set EXPIRED, release only its still-held unbooked seats and restore voucher use
            DB-->>Worker: Commit the transition and inventory changes
        else Candidate changed state or was already processed
            DB-->>Worker: Leave reservation and inventory unchanged
        end
    end
    Worker->>DB: After a successful expiry scan, scan webhooks and due attempts
```

The candidate scan is advisory. If payment protection commits before expiry
acquires the showtime lock, expiry skips the `PAYMENT_PENDING` reservation.
If expiry commits first, payment initiation cannot use the expired hold. If
a newer customer acquires a released seat, a stale scan cannot clear the new
owner. PostgreSQL holds the recovery state during worker downtime.

## Observed contention results

| Evidence | Environment | Requests for one seat | HTTP results |
| --- | --- | ---: | --- |
| [M2-T05 original run](planning/tasks/M2-T05-reservation-correctness-evidence.md) | Disposable local PostgreSQL 18 | 100 | One `201`, 99 `409 SEAT_UNAVAILABLE` |
| [M2-T05 follow-up](planning/tasks/M2-T05-reservation-correctness-evidence.md) | Disposable local PostgreSQL 18, repeated with Redis stopped | 1,000 | One `201`, 999 `409 SEAT_UNAVAILABLE` |
| [M5-T01 stress verification](planning/tasks/M5-T01-redis-cache.md) | Disposable PostgreSQL 18 with Redis stopped | 1,600 | One `201`, 1,599 `409 SEAT_UNAVAILABLE` |
| [M5-T03 independent verification](planning/tasks/M5-T03-observability-and-health.md) | Disposable PostgreSQL 18.7 with Redis absent from the focused run | 1,000 | One `201`, 999 `409 SEAT_UNAVAILABLE` |

Each cited passing run confirmed one active PostgreSQL owner. The Jest
reproduction below targets the current 1,000-customer case. Follow the
[isolated test setup](../README.md#quality-commands) before running it.

```sh
NODE_OPTIONS=--experimental-vm-modules npm run test:e2e -- -t '1000 concurrent customers'
```

These runs establish correctness for the recorded scenarios. The PostgreSQL
integration harness bypasses HTTP rate quotas to exercise the inventory
transaction. It does not measure sustainable throughput or latency
percentiles. There is no measured comparison with optimistic updates or a
Redis lock. [M7-T02](planning/tasks/M7-T02-k6-contention-and-load.md) owns the
k6 scripts and measured performance report.
