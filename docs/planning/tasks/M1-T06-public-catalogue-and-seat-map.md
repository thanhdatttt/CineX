# M1-T06 — Expose public showtime and seat-map reads

**Objective.** Provide browse endpoints that show current showtime-specific inventory without leaking private ownership data.

**Requirements references.** `requirements.md` §6.4–6.5, §9; API design.

**Dependencies.** M1-T03, M1-T05.

**Files/modules affected.** `showtimes`, `inventory`; public read DTOs/controllers and tests.

**Implementation steps.** Add cinema/date showtime queries and showtime details; return layout joined to inventory state/price; exclude reservation/customer identifiers; document response ordering and stale snapshot behavior.

**Acceptance criteria.** Seat map distinguishes available/held/booked; no private customer data is returned; committed inventory appears on refresh; read data is never used to authorize a hold.

**Status.** Complete (2026-12-10). All three public reads and their [API contract](../../architecture/api-design.md#public-showtimes-and-seat-maps-m1-t06) are in place. The seat map is a read-only PostgreSQL snapshot. M2-T03 defines the transaction that must revalidate the showtime and inventory when creating a hold.

**Acceptance evidence.** On a disposable PostgreSQL 18 database, all four existing migrations applied and `npm run test:e2e` passed all 86 tests. Six new HTTP tests cover cinema-local dates with daylight saving and fixed UTC offsets, stable pagination, public visibility, request validation, and exact seat-map responses before and after committed state changes. `npm test` passed all 39 unit tests. Root lint, typecheck and build, Prisma validation, and parsing the OpenAPI document and resolving its local references also passed.
