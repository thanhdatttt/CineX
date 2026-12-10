# M1-T05 — Implement showtimes and inventory generation

**Objective.** Schedule screenings and generate one durable inventory row per eligible seat.

**Requirements references.** `requirements.md` §4.2–4.3, §6.4; database design; ADR-002, ADR-007.

**Dependencies.** M1-T01, M1-T03, M1-T04.

**Files/modules affected.** `showtimes`, `inventory`; migrations/constraints, admin API, tests.

**Implementation steps.** Validate movie/room/cinema relation and start/end; prevent overlapping room schedules transactionally; create inventory idempotently in one transaction; snapshot seat-type pricing for future reservation capture; reject closed showtimes for sale.

**Acceptance criteria.** Duplicate inventory cannot be created; concurrent schedule writes cannot overlap; layout change policy is enforced; cancelled/started showtimes cannot accept reservations.

**Implementation status.** Admin schedule and inventory operations are implemented. On 2026-11-29, four migrations applied to an isolated local PostgreSQL 18 database. The API suite passed 39 unit tests and 80 HTTP tests, including concurrent create/create and create/reschedule requests, inventory generation, layout locking, held-seat and booked-seat protections, preservation of booking prices, authorization, and the turnover boundary. The OpenAPI contract documents the four admin operations. Root typecheck and build passed.

**Acceptance evidence (2026-12-10).** The [M2-T03](M2-T03-atomic-seat-reservation.md) local PostgreSQL HTTP tests verify that cancelled showtimes, already-started showtimes, and showtimes that start during a reservation transaction return `409 SHOWTIME_CLOSED`, create no reservation and leave every inventory row unchanged.
