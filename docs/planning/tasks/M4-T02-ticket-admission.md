# M4-T02 — Implement scoped one-time ticket validation

**Objective.** Allow authorized staff to admit a valid ticket exactly once.

**Requirements references.** `requirements.md` §2.1, §6.10, §12.2 scenario 16; security/API design.

**Dependencies.** M1-T02, M1-T03, M4-T01.

**Files/modules affected.** `tickets`; staff cinema-scope assignment/authorization, validation API and PostgreSQL tests.

**Implementation steps.** Check opaque token, confirmed booking, ticket state, showtime/admission window and staff cinema scope; atomically consume ticket and record actor/time.

**Acceptance criteria.** At most one simultaneous scan succeeds; out-of-scope staff is forbidden; failed/cancelled booking ticket is rejected; validation audit is persisted.

**Decisions (2026-12-16).** Admins can list, grant and revoke assignments
for existing staff at multiple cinemas. Scans require both the selected
`cinemaId` and the scanned `qrPayload`. Only a scheduled showtime is eligible,
from 30 minutes before its start (inclusive) to 15 minutes after (exclusive).
Persist the first successful admission on the ticket with staff ID and time.
Repeated scans return the already-used decision.

**Implementation.** See the [API contract](../../architecture/api-design.md#staff-assignments-and-admission),
[transaction boundaries](../../architecture/database-design.md#transaction-boundaries)
and [setup instructions](../../../README.md#staff-access-for-m4-t02).

**Status (2026-12-16).** Implemented, verified and approved by the project owner.

**Verification.** The initial run passed all tests but API lint reported one
error and two warnings in Jest assertions. After updating those assertions,
`npm test` passed 76 tests in 13 suites and
`NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed 151 tests
in three suites with no skips on disposable PostgreSQL 18 and Redis 7.
Prisma validation passed, all 11 migrations applied and the migrated schema
matched Prisma. Build, API and web type checks, web lint, API source lint
and full API ESLint with `--fix-dry-run --max-warnings 0` passed.
The final run passed all 227 tests with zero skips and reported zero lint
errors or warnings. Prettier passed for both updated test files.

The [unit cases](../../../apps/api/src/tickets/ticket-admission.spec.ts)
verified both window boundaries and ineligible states. The [PostgreSQL HTTP cases](../../../apps/api/test/rooms-postgres.e2e-spec.ts)
verified assignment and revocation, scope and booking checks, one successful
admission and one already-used response from simultaneous scans, preservation
of the winning staff ID and time, and QR suppression after admission.
