# M3-T06 — Apply payment once and reconcile delayed outcomes

**Objective.** Confirm valid payments exactly once or record a safe compensation/reconciliation outcome.

**Requirements references.** `requirements.md` §5.3–5.5, §6.8–6.9, §7.4, §12.2 scenarios 9–14; system/database design; ADR-003, ADR-004.

**Dependencies.** M3-T04, M3-T05.

**Files/modules affected.** `payments`, `bookings`, `reservations`, `inventory`, booking detail response, OpenAPI, and integration tests.

**Implementation steps.** Validate provider reference, amount, currency, and legal transition. Atomically apply success once while the reservation still owns the seats, preserve accepted success against late failure, and record lost-ownership success for compensation or manual review. Persist confirmed booking with booked seats as the handoff to M4-T01. Expose the latest attempt through owner-scoped booking detail per the [payment status contract](../../architecture/api-design.md#booking-detail-and-payment-status).

**Acceptance criteria.** Duplicate success has one effect, invalid or mismatched callbacks cannot confirm a booking, and late success cannot take another owner's seats. Payment-pending survives the hold deadline and delayed success follows ADR-003. Booking detail distinguishes pending, unknown, and definitive failure after reload. Integration tests cover race outcomes.

**Decision.** A verified definitive failure releases the still-owned seats
and restores the associated voucher use once. An unknown payment outcome
keeps both protected, including after the original hold expires or the
attempt reaches manual review.

**Implementation.** The scheduled worker processes verified receipts and
checks due attempts. Gateway lookup happens outside inventory transactions.
The application transaction locks the showtime and payment, revalidates
ownership and amount, and applies the result once. Late success that
cannot be fulfilled is recorded for compensation. A zero-amount booking
uses its trusted internal result. Booking detail exposes the latest
payment state and reconciliation marker to its owner.

The [payment lifecycle and recovery guide](../../payment-and-idempotency.md)
records the webhook, timeout and duplicate-delivery flows.

**Status.** Implemented, verified, and approved on 2026-12-15.

**Verification.** `npm test` passed all 57 unit tests.
`NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed all
143 HTTP tests on a clean disposable PostgreSQL 18 and Redis 7 setup.
Nine payment application tests cover concurrent duplicate success,
late failure after confirmation, definitive failure with one voucher
restoration, late success after reassignment or showtime start,
unknown-to-manual-to-success reconciliation, invalid amounts, internal
zero-VND confirmation, and scheduled worker recovery of a delayed attempt.

Typecheck, build, web lint, API ESLint excluding generated Prisma files,
and OpenAPI YAML parsing passed. Prisma validated the schema and applied
all nine migrations to the isolated database. The migrated schema matched
Prisma. The existing PostgreSQL driver deprecation warning for future
`pg` 9 compatibility remains visible during E2E.
