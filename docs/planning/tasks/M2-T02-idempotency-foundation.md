# M2-T02 — Add durable idempotency records

**Objective.** Provide shared persistence and contract for retry-safe mutation requests.

**Requirements references.** `requirements.md` §6.9; API/database design; ADR-004.

**Dependencies.** M1-T01, M1-T02.

**Files/modules affected.** `idempotency` persistence/service; shared request/response helpers; integration tests.

**Implementation steps.** Scope keys by principal and operation; store fingerprint, in-progress/completed result reference and retention; serialize concurrent same-key requests; reject changed payload with 409.

**Acceptance criteria.** Same-key/same-payload retries return one logical result; concurrent duplicates converge; changed payload returns `IDEMPOTENCY_KEY_REUSED`; retention exceeds retry/reconciliation horizon.

**Acceptance evidence (2026-12-10).** Reservation creation uses the existing unique `(principal, operation, key)` constraint and a PostgreSQL transaction lock per key. The approved replay window is seven days. HTTP coverage includes concurrent identical requests, reordered seat IDs, key reuse with a changed request, expired keys, and replay of a business error after inventory becomes available.

**Review status (2026-12-12).** Approved by the project owner. The owner chose a fixed seven-day replay window. Startup accepts automatic payment reconciliation deadlines of 1–10079 minutes. The shared transaction helper in `apps/api/src/common/idempotency.ts` and startup validation use the same retention constant.

**Verification (2026-12-12).** All four committed migrations applied to a disposable local PostgreSQL 18 database. The API checks passed:

- `npm test --prefix apps/api -- --runInBand` — 47 unit tests. Configuration tests cover the default, the supported limits, exactly seven days and longer deadlines.
- With `CINEX_ROOM_TEST_DATABASE_URL` explicitly set to the disposable database, `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e --prefix apps/api -- --runInBand` — 96 tests. Independent principals and operations can use the same key. Concurrent identical reservation requests return the same stored response and create one reservation. Reordered seat IDs replay, changed payloads conflict, business errors replay after inventory changes, and expired keys allow a new operation. The persisted expiry was checked against PostgreSQL time plus seven days.
- API TypeScript (`tsc --noEmit`), ESLint on the affected TypeScript files, and `git diff --check` passed.

**Follow-up (2026-12-14), approved.** Each operation specifies the status and code pairs it can replay. The regression test checks rollback after a 503, successful same-key retry, and recovery of a legacy transient failure record. See the [reservation creation contract](../../architecture/api-design.md#reservation-creation).
