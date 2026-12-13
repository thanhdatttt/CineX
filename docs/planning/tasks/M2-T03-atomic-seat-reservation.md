# M2-T03 — Implement atomic multi-seat holds

**Objective.** Claim all requested seats or none using PostgreSQL as final authority.

**Requirements references.** `requirements.md` §6.6, §7; database design; ADR-002, ADR-004.

**Dependencies.** M2-T01, M2-T02, M1-T05.

**Files/modules affected.** `reservations`; inventory persistence/service, API DTO/controller, PostgreSQL integration tests.

**Implementation steps.** Require authenticated owner and idempotency key; reject duplicate IDs; in a short transaction lock inventory in ascending ID order; revalidate showtime/membership/state and server price; claim and persist reservation/items/result atomically.

**Acceptance criteria.** Unavailable seat causes full rollback; same seat cannot have two active owners; cross-room/unknown seats fail; price and expiry come from server/database; concurrent identical retries replay one result.

**M1-T05 acceptance coverage.** Lock the showtime before locking inventory and recheck that it is scheduled and has not started. Add PostgreSQL HTTP tests proving that requests to hold seats in cancelled or started showtimes return `409 SHOWTIME_CLOSED` and leave inventory unchanged.

**Acceptance evidence (2026-12-10).** `POST /reservations` accepts one to ten seats and takes the showtime lock before ordered inventory locks. PostgreSQL HTTP coverage verifies closed-showtime rejection, competing holds, all-or-nothing rollback, inventory membership, persisted prices and server expiry, idempotent retries, conditional expiry, and payment-pending protection. See the [API contract](../../architecture/api-design.md#reservation-creation).

**Review status (2026-12-13).** Approved by the project owner. The existing reservation endpoint implements the required transaction. Added an HTTP regression test with two authenticated customers concurrently requesting the same pair of seats in opposite order using the same key. One customer receives 201 and the other receives 409 `SEAT_UNAVAILABLE`. PostgreSQL contains one active reservation owned by the successful customer, two reservation items, and both seats held by that reservation.

**Verification (2026-12-13).** Applied all four committed migrations to disposable local PostgreSQL 18 with `npm run db:migrate:deploy --prefix apps/api`. Ran:

- `npm test --prefix apps/api -- --runInBand` — 47/47 passed.
- With `CINEX_ROOM_TEST_DATABASE_URL` set to the isolated database, `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e --prefix apps/api -- --runInBand` — 97/97 passed. Coverage includes all-or-nothing rollback for mixed availability, distinct customers contending for the same inventory, duplicate and out-of-inventory seat IDs, price snapshots and hold expiry against database time, concurrent same-customer retries, and rejection of cancelled or started showtimes (including a start during the transaction).
- From `apps/api`, `node_modules/.bin/tsc --noEmit` and `node_modules/.bin/eslint test/rooms-postgres.e2e-spec.ts src/reservations src/showtimes/showtimes.service.ts` passed.
