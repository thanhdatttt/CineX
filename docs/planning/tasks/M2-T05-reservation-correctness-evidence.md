# M2-T05 — Prove reservation invariants on PostgreSQL

**Objective.** Demonstrate reservation behavior under contention, retries, partial conflicts, and expiry races.

**Requirements references.** `requirements.md` §7, §12.2 scenarios 1–8 and 19; ADR-002.

**Dependencies.** M2-T03, M2-T04.

**Files/modules affected.** Reservation PostgreSQL integration test suite and test database setup.

**Implementation steps.** Add concurrent single-seat and same-key cases; test 1,000 contenders; test multi-seat rollback and stale expiry/new owner; assert database ownership rows, not just HTTP responses.

**Acceptance criteria.** Exactly one active owner wins contention; partial holds never persist; retries converge; stale expiry preserves newer owner; test run uses real PostgreSQL and records command/result.

**Review status (2026-12-13).** Approved by the project owner.

**Original acceptance run (2026-12-13).** The HTTP test created 100 authenticated customers before dispatching 100 independent reservation requests together for the same showtime seat. Each request has a distinct key. Exactly one returns 201 and 99 return 409 with `SEAT_UNAVAILABLE`. PostgreSQL contains exactly one reservation for the showtime, active and owned by the winning customer, with a single item for the target seat. The inventory row identifies that reservation and its version increments once. The spare seat is unchanged and there are zero bookings for the showtime.

**Other invariants.** The suite checks rollback on a mixed-availability request, identical concurrent retries and changed-payload conflicts, conditional expiry, and stale expiry after a different customer acquires the seats. A database fixture transitions a valid hold to payment-pending before its deadline and runs the actual expiry scan after the original deadline. Both inventory rows retain their owner. The payment initiation API itself belongs to M3.

**Verification (2026-12-13).** Applied all four committed migrations to disposable local PostgreSQL 18. From the repository root:

- `npm run build --prefix apps/api` passed. `npm test --prefix apps/api -- --runInBand` passed 47/47.
- With `CINEX_ROOM_TEST_DATABASE_URL` selecting that database and `CINEX_EXPIRY_TEST_REDIS_URL` selecting disposable Redis 7, `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e --prefix apps/api -- --runInBand` passed 104/104, including 100 contenders and worker restart.
- With the same PostgreSQL target, the worker test URL unset, and `REDIS_URL=redis://127.0.0.1:1`, ran the same E2E command with `-t 'atomic reservations'`. All 16 selected tests passed, including the 100-customer test. The worker restart case requires Redis and was skipped in this run.
- From `apps/api`, `node_modules/.bin/tsc --noEmit`, ESLint and Prettier checks on `test/rooms-postgres.e2e-spec.ts` passed. `git diff --check` passed.

**Independent milestone verification (2026-12-13).** A second reviewer checked M2-T01 through M2-T05 and reran the commands above on a fresh PostgreSQL 18 database with all four migrations. The API build, 47 unit tests and 104 E2E tests passed, including BullMQ recovery after a forced worker stop. After stopping the disposable Redis 7 instance and pointing the API at its closed port, all 16 selected reservation tests passed again. Both runs produced one successful claim and 99 seat conflicts in the 100-customer test. The reviewer found no unmet M2 exit criteria.

**Follow-up verification (2026-12-14), approved.** Increased the HTTP contention regression to 1,000 concurrent customers with distinct keys. The initial run produced one success, 808 seat conflicts and 191 HTTP 500s. A diagnostic rerun identified Prisma P2028 while waiting to start a transaction. Idempotent operations now permit up to ten seconds to acquire a connection, retaining the existing transaction execution timeout.

The commands above passed on fresh disposable PostgreSQL 18 and Redis 7: API build, 47 unit tests and 106 E2E tests. Both the full run and the 17 selected reservation tests after stopping Redis verified one 201, 999 documented 409 conflicts, one active owner/item and a single inventory version increment. Regression coverage includes rollback and successful same-key retry after a 503, recovery of legacy transient failure records, and a real BullMQ failure that retains a safe diagnostic code in Redis and logs the job ID and attempt without the injected sensitive message.
