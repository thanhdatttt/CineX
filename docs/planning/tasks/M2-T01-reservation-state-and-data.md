# M2-T01 — Define reservation state and persistence

**Objective.** Implement reservation records and explicit legal state transitions before exposing seat claims.

**Requirements references.** `requirements.md` §5.1–5.5, §7.4; system/database design; ADR-002, ADR-003.

**Dependencies.** M1-T05.

**Files/modules affected.** `reservations`; schema/migration; domain transition service and unit tests.

**Implementation steps.** Add reservation/items, owner, expiry, price snapshot, and inventory owner references; implement allowed transitions; make payment-pending protected until reconciliation deadline; use database time for due checks.

**Acceptance criteria.** Illegal transitions are rejected; confirmed ownership cannot be overwritten; expired ownership can only be released conditionally by its current reservation; state rules have unit coverage.

**Implementation evidence (2026-12-10).** The reservation module reuses the existing schema and has explicit transition rules with unit tests. Reservation creation can expire due `ACTIVE` holds and frees only inventory still owned by the expired hold. `PAYMENT_PENDING` holds stay protected when the active hold deadline passes. Explicit release and scheduled expiry are M2-T04. Payment orchestration and reconciliation deadlines are M3-T04 and M3-T06.

**Review status.** Approved by the project owner on 2026-12-12. Explicit customer release of an unexpired active reservation transitions to `CANCELLED`. Verified payment failure from `PAYMENT_PENDING` transitions to `EXPIRED`.

**Verification (2026-12-12).** On disposable local PostgreSQL 18, all four migrations applied with `npm run db:migrate:deploy --prefix apps/api`. The following targeted checks passed:

- `npm test --prefix apps/api -- --runInBand reservation-state.spec.ts` — 7 tests passed, including rejection of every supported event from terminal states.
- With `CINEX_ROOM_TEST_DATABASE_URL` set to the isolated database, `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e --prefix apps/api -- --runInBand rooms-postgres -t 'atomic reservations'` — 8 passed, 17 outside the filter skipped. Coverage includes price snapshots and expiry, rollback, conditional reclamation, and protection of payment-pending inventory. A booked seat referenced by an expired reservation item retains its booking owner after reclamation and a conflicting claim.
