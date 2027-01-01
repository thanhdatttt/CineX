# CineX Implementation Roadmap

## Current baseline

As of 2026-12-16, the project owner has accepted [M3](milestones.md#m3--booking-and-payment)
and [M4](milestones.md#m4--tickets-and-operations). Each booking confirmation
issues one ticket per item and records a notification event in the same
transaction, including for zero-VND orders. Customers can open tickets from
booking detail. Assigned staff can admit each ticket once at its cinema
during the admission window. The worker delivers simulated confirmation
notifications and resumes pending work after restart.

[M4-T04 cancellation and refunds](tasks/M4-T04-cancellation-policy-and-flow.md)
follows [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md).
The accepted retest passed 238 tests without skips, including regressions
for the exact cutoff and concurrent admission and showtime locking.

On 2026-12-17, the project owner approved [M5-T01](tasks/M5-T01-redis-cache.md).
Public movie, cinema and showtime reads use Redis when configured and fall
back to PostgreSQL when Redis is unavailable. Seat maps and reservation
decisions continue to read PostgreSQL. See the [M5 progress record](milestones.md#m5--system-hardening).

The project owner also approved [M5-T02](tasks/M5-T02-shared-rate-limits.md) on
2026-12-17. API instances share Redis-backed quotas and return `429` with
`Retry-After` when a quota is reached. During a Redis outage, scoped sensitive
routes return `503` and public catalogue reads continue under [ADR-006](../architecture/decisions/ADR-006-redis-rate-limit-outage-policy.md).

On 2026-12-19, the project owner approved [M5-T03](tasks/M5-T03-observability-and-health.md).
The API provides liveness and dependency readiness probes. API and worker logs
report request and operational metrics, including PostgreSQL outbox snapshots
during Redis outages. See the [health and observability guide](../operations.md#health-and-observability).

On 2026-12-19, the project owner approved [M5-T04](tasks/M5-T04-security-and-api-contract.md).
The [OpenAPI contract](../architecture/openapi.yaml) documents the implemented
routes, request constraints, authentication, idempotency and error responses.
The API enforces nested request validation and checks access token claims
before looking up the user's current status and role.

On 2026-12-19, the project owner approved [M5-T05](tasks/M5-T05-required-architecture-docs.md).
The architecture and operations docs describe the implemented reservation,
expiry, payment and worker recovery flows. The README documents demo account
setup on an isolated development database. The [reservation guide](../reservation-and-concurrency.md)
records the observed PostgreSQL contention outcomes. The k6 report remains
under [M7-T02](tasks/M7-T02-k6-contention-and-load.md).

On 2026-12-19, the project owner approved [M5-T06](tasks/M5-T06-admin-catalogue-reads.md),
completing approval of all [M5 tasks](milestones.md#m5--system-hardening). The
admin UI can use the [catalogue read contract](../architecture/api-design.md#admin-catalogue-reads-m5-t06)
to list and reopen movies and cinemas across lifecycle states. These reads use
PostgreSQL directly and work with TMDB disabled.

[M6-T02](tasks/M6-T02-catalogue-and-showtimes.md) implements the public
movie listing, movie detail, and selection of a cinema, date and showtime.
The selected showtime opens the M6-T03 seat map. Browser checks used
controlled API responses. The live Docker API title-search retest is tracked
in the [M6-T02 verification record](tasks/M6-T02-catalogue-and-showtimes.md#verification).

### Foundation baseline (2026-11-11)

M0 established the runnable React/TypeScript/Tailwind/Vite client and NestJS
API scaffold, root development and quality commands, Prisma with
environment-provided Neon PostgreSQL, and Compose for the API, web and
optional Redis. API startup validates required configuration. See the M0
acceptance evidence below for the checks recorded at the time.

## Delivery order

| Milestone | Outcome | Depends on |
|---|---|---|
| M0 — Runnable foundation | Repository stack bootstrapped; local dependencies and quality commands documented | — |
| M1 — Identity and catalogue | Auth, role boundaries, catalogue, room layouts, showtimes and inventory browseable | M0 |
| M2 — Safe reservations | Atomic holds, idempotency, release/expiry, PostgreSQL concurrency evidence | M1 |
| M3 — Booking and payment | Server pricing, voucher quotas, payment adapter, verified webhooks and race recovery | M2 |
| M4 — Tickets and operations | Ticket issuance/admission, recoverable async work, cancellation when policy is defined | M3 |
| M5 — System hardening | Redis cache/rate limits, admin catalogue reads, observability, security and operational docs | M1–M4 |
| M6 — CineX web UI | Customer booking flows, admin catalogue and scheduling, and staff ticket admission | Relevant API tasks in M1–M4, plus [M5-T06](tasks/M5-T06-admin-catalogue-reads.md) for the admin UI |
| M7 — Verified delivery | CI, Docker clean setup, concurrency/load evidence and completion report | M0–M6 for the final requirements audit |

M5 and M6 can run in parallel. Each M6 task can start when its own dependencies are ready. M7 keeps its existing task dependencies, with the final requirements audit covering the UI work moved from M5 to M6.

M0 acceptance evidence: root `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, API e2e tests (run in the API container), `db:generate`, `db:validate`, `docker compose ... config --quiet`, and Docker Compose health checks for API, web, and optional Redis all passed on 2026-11-11. No PostgreSQL service is defined in Compose.

See [milestones.md](milestones.md) and [tasks/](tasks/) for executable slices. Tasks are intentionally scoped to one agent-sized outcome; implementation agents should follow source-of-truth requirements and ADRs linked in each task. Do not mark a task complete without its acceptance evidence.

## Source documents

- [Product and engineering requirements](../requirements.md)
- [System design](../architecture/system-design.md)
- [Project structure](../architecture/project-structure.md)
- [API design](../architecture/api-design.md)
- [Database design](../architecture/database-design.md)
- [Security design](../architecture/security-design.md)
- [Payment lifecycle, idempotency and recovery](../payment-and-idempotency.md)
- [Architecture decisions](../architecture/decisions/)
- [Neon PostgreSQL hosting decision](../architecture/decisions/ADR-008-neon-postgres-hosting.md)
- [Optional TMDB and VietQR support integrations](../architecture/decisions/ADR-009-optional-tmdb-vietqr.md)
