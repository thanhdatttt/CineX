# M3-T04 — Start payment and protect reservation ownership

**Objective.** Atomically transition a valid hold to payment-pending before contacting the gateway.

**Requirements references.** `requirements.md` §5.5, §6.8–6.9, §7.4; ADR-003, ADR-004.

**Dependencies.** M2-T01, M2-T02, M3-T01, M3-T03.

**Files/modules affected.** `payments`, `bookings`, `reservations`; payment API, schema and integration tests.

**Implementation steps.** In short transaction verify owner, active status, database expiry and total; set bounded reconciliation deadline and payment-pending state; persist attempt/idempotency; commit then call gateway; map timeout to unknown.

**Acceptance criteria.** Payment cannot start on expired/foreign booking; expiry worker cannot release protected seats; no gateway network call occurs while inventory rows are locked; duplicate start replays one attempt.

**Decision.** A booking with no amount due uses an internal no-charge
result. The start transaction validates its booking and hold using the
same rules as a paid booking. The
[M3-T06 worker](M3-T06-payment-application-and-reconciliation.md) applies
the internal result using the shared confirmation rules.

**Implementation.** Creation of the protected attempt and its idempotency
reference share a PostgreSQL transaction. The adapter is called afterward
by the owner of an atomic dispatch claim. The frozen initiation result
supports replay separately from payment application. The configured
reconciliation deadline is stored for each attempt. Payment amounts use
`BIGINT` to match booking totals.

**Status.** Implemented, verified, and approved on 2026-12-15.

**Verification.** `npm test` passed all 57 unit tests.
`NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed all
128 HTTP tests with isolated PostgreSQL 18 and Redis 7 on loopback. The
six payment start tests also passed in a focused rerun after updating
the gateway stub for lint. They cover ownership and expiry, visible
committed protection and unlocked inventory during dispatch, exact
large totals, one internal no-charge result, replay, and unknown
results on timeout or an invalid gateway response.

Typecheck, build, web lint, and API ESLint excluding generated Prisma
files passed. Prisma validation passed. All seven migrations applied on
the isolated database, and Prisma schema diff reported no differences.
The Prisma PostgreSQL adapter emitted a deprecation warning from `pg`
for queuing queries on a connection with another query in progress.
