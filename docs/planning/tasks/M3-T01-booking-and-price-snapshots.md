# M3-T01 — Create bookings with authoritative pricing

**Objective.** Convert a valid owned reservation into a booking using server-side totals and immutable price snapshots.

**Requirements references.** `requirements.md` §4, §6.7; API/database design.

**Dependencies.** M2-T03, M2-T02.

**Files/modules affected.** `bookings`; reservation/item schema, price calculator, owner-scoped APIs and tests.

**Implementation steps.** Validate active reservation ownership/state; calculate subtotal and total from persisted item prices; store currency and snapshots; make creation retry-safe; add customer history/detail reads.

**Acceptance criteria.** Client prices are ignored; expired/released/other-user reservations cannot create bookings; history is owner-scoped; later pricing changes do not alter existing totals.

**Status.** Implemented, verified, and approved on 2026-12-14.

**Evidence.** The PostgreSQL HTTP tests under `booking creation and price snapshots` cover rejected client prices, reservation snapshot pricing and stable historical prices, customer-only owner-scoped history and detail, invalid reservation states and lost seats, exact totals above the 32-bit range, and the race with release. Concurrent requests with the same key return one booking and its original response. Concurrent requests with different keys permit one booking for the reservation. A changed payload with the same key returns a conflict.

- `npm test` passed all 47 unit tests.
- `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed all 113 HTTP tests, including seven booking tests, with disposable PostgreSQL 18 and Redis 7 on loopback selected via the README's test environment variables.
- `npm run typecheck`, `npm run build`, web lint, and API ESLint excluding generated Prisma files passed.
- `prisma validate` passed, `prisma migrate deploy` applied all five migrations to the isolated test database, and `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` reported no difference.
