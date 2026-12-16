# M4-T01 — Issue one opaque ticket per confirmed booking item

**Objective.** Create durable admission credentials only for confirmed sales.

**Requirements references.** `requirements.md` §6.10, §7.4, §12.2 scenario 10; security design; ADR-004.

**Dependencies.** M3-T01, M3-T06.

**Files/modules affected.** `tickets`, payment application transaction or durable event consumer, booking detail response, OpenAPI, and tests.

**Implementation steps.** Use the confirmed booking and booked seats established by M3-T06. Generate a unique opaque QR credential and bind one ticket to each booking item. Integrate issuance into the confirmation transaction or persist ticket-issuance work in that transaction for an idempotent consumer. Add the owner-scoped ticket list to booking detail and expose the credential through ticket detail per the [ticket contract](../../architecture/api-design.md#booking-tickets).

**Acceptance criteria.** Duplicate payment handling creates exactly one ticket per confirmed item. Booking detail returns an empty ticket list until issuance and gives the owner the references needed to open issued tickets. Booking and ticket reads reject other customers, and the opaque QR credential contains no personal data.

**Decisions (2026-12-16).** Issue tickets in the payment confirmation
transaction for paid and zero-VND bookings. Reserve outbox work for M4-T03.
Backfill missing tickets for confirmed M3 bookings only when every item
still belongs to that booking's booked inventory and its scheduled showtime
has yet to start. See the [upgrade procedure](../../../README.md#upgrading-from-m3-to-m4-t01).

**Status.** Implemented, independently verified and approved by the project owner on 2026-12-16.

**Acceptance evidence.** The [PostgreSQL HTTP suite](../../../apps/api/test/rooms-postgres.e2e-spec.ts)
verified one ticket per item after concurrent duplicate payment delivery,
rollback after a partial ticket write and successful retry of the same receipt.
It covered zero-VND sales, failed payments and late successes requiring compensation.
Booking detail returned an empty array before issuance and only ticket references
after confirmation. Other customers received the same 404 as for missing resources.
The [ticket unit tests](../../../apps/api/src/tickets/tickets.service.spec.ts)
covered QR visibility across booking and ticket states. The [issuer](../../../apps/api/src/tickets/ticket-issuance.ts)
generates each credential from 32 random bytes independent of customer data.
The [backfill](../../../apps/api/prisma/migrations/20261216090000_backfill_upcoming_tickets/migration.sql)
preserved credentials on rerun and excluded started or cancelled shows and bookings with lost seats.

**Verification (2026-12-16).** All 211 tests passed with zero skips on Node.js
24.14.1, disposable local PostgreSQL 18 and Redis 7.

- `npm test` passed 64 unit tests across 12 suites.
- `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed 147 HTTP tests across three suites, including worker recovery and 1,000 customers contending for one seat.
- Prisma validation passed. All 10 migrations applied to an empty isolated database. The migrated schema matched Prisma.
- API and web type checks, builds and source lint passed. Prettier passed for changed TypeScript files. API ESLint with `--fix-dry-run` reported zero remaining errors or warnings after simulating formatting fixes in 27 generated Prisma files.
- OpenAPI YAML parsed successfully across 46 paths and all 340 reference occurrences resolved. `git diff --check` passed.

The HTTP run emitted the existing PostgreSQL driver deprecation and Node.js
experimental VM warnings. Isolated Neon verification remains part of [M7-T01](M7-T01-ci-and-clean-setup.md).
