# ADR-003: Payment and Reservation Expiry

- **Status:** Accepted
- **Date:** 2026-11-09

## Context

A gateway timeout is an unknown outcome, and a successful callback may arrive after the original five-minute seat hold. Blindly expiring a payment in progress can release seats for which money was collected; keeping the hold forever can strand inventory.

## Decision

The configured five-minute reservation TTL applies only while a reservation is `ACTIVE`. Starting payment atomically checks that the hold is still valid, transitions the reservation to `PAYMENT_PENDING`, and records the attempt and its bounded reconciliation deadline. The booking remains `PENDING_PAYMENT` until payment is applied. The original TTL does not release a payment-pending hold.

Call the mock gateway outside the transaction that locks inventory. Treat timeout as `TIMED_OUT`/unknown, not definitive failure. Reconcile against the gateway's authoritative outcome and accept only verified, deduplicated events with matching booking/provider references, amount, and currency. A definitive failure permits safe release. A valid success confirms only if the protected reservation still owns all seats and the showtime remains fulfillable.

At the configured reconciliation deadline, unresolved outcomes transition to a documented manual-reconciliation state; do not assume failure and free seats while a charge may still succeed. If success arrives after ownership is lost or fulfillment is impossible, mark refund/compensation-required and never confirm by taking another customer's seats. Make every transition auditable and idempotent.

## Configuration and consequences

The hold duration defaults to five minutes. M3 sets
`PAYMENT_RECONCILIATION_TIMEOUT_MINUTES` to 30 minutes by default and
accepts 1–10079 minutes, within the seven-day idempotency replay window.
After the deadline, unresolved attempts record `MANUAL_REVIEW_REQUIRED`
and remain eligible for later verified results. A paid success that cannot
be fulfilled records `COMPENSATION_REQUIRED`. An unfulfillable internal
zero-VND result records `MANUAL_REVIEW_REQUIRED`.

See [M3-T04](../../planning/tasks/M3-T04-payment-start-and-protection.md)
and [M3-T06](../../planning/tasks/M3-T06-payment-application-and-reconciliation.md)
for the expiry, failure, duplicate and delayed-success evidence.
