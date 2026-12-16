# CineX Implementation Roadmap

## Current baseline

As of 2026-12-16, the project owner has accepted [M3](milestones.md#m3--booking-and-payment),
[M4-T01 ticket issuance](tasks/M4-T01-ticket-issuance.md),
[M4-T02 staff admission](tasks/M4-T02-ticket-admission.md) and
[M4-T03 outbox processing and worker recovery](tasks/M4-T03-outbox-and-workers.md).
Each booking confirmation issues one ticket per item and records a notification
event in the same transaction, including for zero-VND orders. Customers can
open tickets from booking detail. Assigned staff can admit each ticket once
at its cinema during the admission window. The worker delivers one simulated
notification per booking and resumes pending work after restart.

The next task, [M4-T04 cancellation and refunds](tasks/M4-T04-cancellation-policy-and-flow.md),
requires an approved policy in [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md).
Cancellation remains disabled until then.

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
| M6 — CineX web UI | Customer booking flows, admin catalogue and scheduling, and staff ticket admission | Relevant API tasks in M1–M4, plus M5-T08 for the admin UI |
| M7 — Verified delivery | CI, Docker clean setup, concurrency/load evidence and completion report | M0–M6 for the final requirements audit |

M5 and M6 can run in parallel. Each M6 task can start when its own dependencies are ready. M7 keeps its existing task dependencies, with the final requirements audit covering the UI work moved from M5 to M6.

M0 acceptance evidence: root `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`, API e2e tests (run in the API container), `db:generate`, `db:validate`, `docker compose ... config --quiet`, and Docker Compose health checks for API, web, and optional Redis all passed on 2026-11-11. No PostgreSQL service is defined in Compose.

See [milestones.md](milestones.md) and [tasks/](tasks/) for executable slices. Tasks are intentionally scoped to one agent-sized outcome; implementation agents should follow source-of-truth requirements and ADRs linked in each task. Do not mark a task complete without its acceptance evidence.

## Open product decision

Cancellation/refund cutoff, refund amount, fee/voucher handling, and when seats may be released are not specified. Keep cancellation disabled until the product decision in [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md) is resolved; do not invent those rules in code.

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
