# Payment and idempotency

CineX creates a booking from an active hold, applies vouchers, initiates a
mock or internal payment and reconciles the outcome asynchronously. A signed
webhook is one source of authoritative outcomes.
See the [API contract](architecture/api-design.md#booking-creation-and-history),
[database transaction boundaries](architecture/database-design.md#transaction-boundaries),
[expiry decision](architecture/decisions/ADR-003-payment-and-reservation-expiry.md)
and [idempotency decision](architecture/decisions/ADR-004-idempotency-and-webhook-processing.md).

## From a hold to payment

1. `POST /bookings` uses the customer's active reservation, snapshots each
   held seat's price, and creates one `PENDING_PAYMENT` booking per
   reservation. If a voucher is supplied, the transaction locks its
   definition, calculates the whole-VND discount, and records the quota
   use and discount rule. Pre-payment release and processed expiry restore
   quota once. The original hold expiry still applies at this stage.
2. `POST /bookings/:id/payment` rechecks ownership, the live reservation,
   the scheduled showtime, and all originally held seats. The transaction
   sets the reservation to `PAYMENT_PENDING` and records the attempt,
   provider reference, and reconciliation deadline. For a positive total,
   a guarded claim permits one mock start call after commit. A zero-VND
   attempt stores a trusted internal result for the worker.
3. The worker uses a verified webhook receipt, authoritative mock lookup,
   or the saved internal result. It locks the showtime and then the attempt.
   It confirms the booking and books all its seats together only while the
   original protected reservation still owns them and the showtime remains
   scheduled and before its start. The same transaction issues a ticket for
   every booking item, including zero-VND sales, and inserts a single
   `booking.confirmed.v1` event. A ticket or event write failure
   rolls back confirmation so the worker can retry. Unfulfillable successes
   never enter this issuance path. See the [ticket API](architecture/api-design.md#booking-tickets).
4. The [outbox worker](operations.md) records one simulated notification per
   confirmed booking. Notification retries preserve the original sale and tickets.

## Request and event replay

PostgreSQL scopes each `Idempotency-Key` to the authenticated customer and
operation. `reservation.create` fingerprints the showtime and sorted seat IDs.
`booking.create` fingerprints the normalized reservation ID and voucher code.
`payment.start` fingerprints the booking ID and effective mock scenario.
`booking.cancel` fingerprints the booking ID and trimmed reason. Within seven
days, the same request replays the recorded result. A changed fingerprint
returns `409 IDEMPOTENCY_KEY_REUSED`. A concurrent payment start may return
`409 IDEMPOTENCY_IN_PROGRESS` until the
initiation result is saved. To see changes since the original response,
read `GET /bookings/:id`.

The webhook verifies HMAC-SHA256 over the exact uncompressed request
bytes and validates the signed event schema. An event must match the
provider, reference, booking, amount, and currency in PostgreSQL.
The provider event ID deduplicates accepted receipts. Invalid deliveries
that reach signature validation use a separate quarantine key based on
the rejection reason and SHA-256 body digest. The receiver returns
`200 {"received":true}` after the durable receipt write. Any authenticated
mock delivery in these diagrams comes from a simulator or test. Normal
mock attempts can resolve through scheduled lookup.

### Successful webhook

```mermaid
sequenceDiagram
    participant Simulator
    participant API
    participant DB as PostgreSQL
    participant Worker as Payment worker
    participant Delivery as Outbox worker
    Simulator->>API: Send signed success
    API->>API: Verify raw signature and schema
    API->>DB: Match attempt and commit RECEIVED receipt
    DB-->>API: Commit complete
    API-->>Simulator: 200 received
    Worker->>DB: Lock showtime then payment and recheck protected seats
    Worker->>DB: Confirm sale, book seats, issue tickets, insert outbox event and mark receipt PROCESSED atomically
    Delivery->>DB: Reread committed event and booking
    Delivery->>DB: Record simulated delivery and publication atomically
```

### Timeout followed by delayed success

```mermaid
sequenceDiagram
    participant Customer
    participant API
    participant DB as PostgreSQL
    participant Mock
    participant Worker
    Customer->>API: Start payment
    API->>DB: Commit attempt and protect reservation
    API->>Mock: Start after commit
    Mock-->>API: Outcome unknown
    API-->>Customer: 201 OUTCOME_UNKNOWN
    Worker->>DB: Scan due attempts and active holds
    Note over Worker,DB: Original hold expiry leaves PAYMENT_PENDING seats protected
    Worker->>Mock: Look up attempt outside the transaction
    Mock-->>Worker: Verified late success
    Worker->>DB: Lock showtime then payment and recheck original seats
    alt Original protected seats still eligible and showtime open
        Worker->>DB: Commit confirmation, booked seats, tickets and outbox
        Customer->>API: Read booking status
        API-->>Customer: CONFIRMED
    else Paid success cannot be fulfilled
        Worker->>DB: Save COMPENSATION_REQUIRED and preserve current ownership
    end
```

### Duplicate webhook

```mermaid
sequenceDiagram
    participant Simulator
    participant API
    participant DB as PostgreSQL
    participant Worker
    Simulator->>API: Send a verified event
    API->>DB: Commit receipt under the unique provider event ID
    API-->>Simulator: 200 received
    Simulator->>API: Send the same event again
    API->>DB: Attempt receipt insert and keep existing row
    API-->>Simulator: 200 received
    Worker->>DB: Lock showtime then payment and reread receipt
    Worker->>DB: Apply once and mark receipt PROCESSED in the same transaction
```

## Reconciliation and recovery

| Persisted outcome | Effect |
| --- | --- |
| Verified success while every protected seat is still owned and the showtime is open | Set the attempt to `SUCCEEDED`, confirm the reservation and booking, move all seats to `BOOKED` and issue one ticket per item in one transaction. Keep voucher usage. |
| Definitive failure for a protected booking | Mark the booking `PAYMENT_FAILED`, expire the hold, release its still-owned seats, and restore voucher usage once. A late failure leaves an accepted success intact. |
| Unknown result at the deadline | Record `MANUAL_REVIEW_REQUIRED`, keep protected seats and voucher usage, and continue scheduled lookup. The deadline defaults to 30 minutes. |
| Verified success after ownership is lost or the showtime closes | Record `COMPENSATION_REQUIRED` for a paid attempt or `MANUAL_REVIEW_REQUIRED` for an internal no-charge attempt. Preserve current seat ownership. The worker records the need for review. CineX has no automatic compensation flow or operator endpoint for resolving these markers. |

The reservation expiry worker also scans up to 100 received webhooks and
100 due attempts per run. BullMQ schedules scans every five seconds.
During downtime PostgreSQL retains receipts, attempts and seat ownership.
Use the [worker setup and restart instructions](../README.md#docker-compose)
with the same database and mock signing configuration as the API. After
restart, check the booking detail for saved progress. If repeated scans
fail, use the sanitized worker diagnostic code and confirm PostgreSQL and
Redis connectivity before restarting the worker.

See the [incident runbook](operations.md#recover-reservation-and-payment-scans)
for post-restart checks and handling of unresolved payments.

The [M3 acceptance record](planning/milestones.md#m3--booking-and-payment)
links each task and its verification. The final evidence covers duplicate
application, amount mismatches, definitive failure, zero-VND confirmation,
unfulfillable late success, and worker recovery.

## Customer cancellation

Under [ADR-005](architecture/decisions/ADR-005-cancellation-and-refunds.md),
cancellation records a simulated refund of the original successful payment
in the same transaction that cancels the booking, voids tickets, releases
its seats and restores voucher usage. A zero-VND outcome records no refund
required. The original payment stays successful, so a late success or
failure cannot reissue tickets or reverse the cancellation. The
cancellation record preserves the outcome after the idempotency key expires.
