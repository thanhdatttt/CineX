# Project Structure

## Repository layout

The repository contains one NestJS modular monolith, its worker entry point and
the React frontend. Each app owns its dependencies and npm lockfile. The root
package provides commands that delegate to the apps.

```text
.
├── apps/
│   ├── api/                         # NestJS modular monolith
│   └── web/                         # React + TypeScript + Tailwind
├── docs/
│   ├── architecture/
│   ├── planning/
│   ├── operations.md
│   ├── payment-and-idempotency.md
│   └── reservation-and-concurrency.md
├── infrastructure/
│   └── docker/                       # Dockerfiles and Compose; apps + optional Redis, no PostgreSQL
├── package.json                     # Root development and quality commands
├── .gitignore                       # Ignore real env files and local artifacts
└── README.md
```

The Prisma schema, migrations, and `.env.example` live in `apps/api/`, alongside the package that owns the Prisma CLI and client dependencies.

## Backend layout

```text
apps/api/src/
├── main.ts
├── expiry-worker.ts                  # Expiry, reconciliation and outbox process
├── outbox-cli.ts                     # Outbox status and replay
├── app.module.ts
├── common/                           # Validation, errors, metrics and idempotency
├── config.ts                         # Validated environment configuration
├── database/                         # PrismaService and database lifecycle
├── auth/ and users/
├── movies/, cinemas/ and rooms/      # Catalogue, staff assignments and seats
├── showtimes/ and reservations/      # Per-showtime inventory, holds and release
├── bookings/ and vouchers/
├── payments/ and webhooks/
├── tickets/
├── jobs/ and outbox/
├── catalogue-cache/, rate-limit/ and health/
└── integrations/tmdb/               # Optional admin metadata lookup/import
```

Each business module owns its controller, DTOs, application service, and domain rules. Keep persistence details behind module/application-service boundaries where practical. Modules call other modules through exported application services or narrow interfaces; they do not import another module's controllers or reach into its private implementation.

TMDB imports metadata into CineX-owned movie records. External outages leave
manual catalogue management available. `payments` and `webhooks` handle
verified outcomes according to the [payment design](../payment-and-idempotency.md).

## Frontend layout

The web shell and account feature are implemented under
[M6-T01](../planning/tasks/M6-T01-web-shell-and-auth.md).

```text
apps/web/src/
├── app/                     # Entrypoint, routes, shell composition, and global styles
├── features/
│   └── auth/
│       ├── api/              # Auth endpoints and response schemas
│       ├── components/       # Account and authentication UI
│       ├── hooks/            # Session refresh and read access to auth state
│       ├── model/            # Request schemas and in-memory Zustand store
│       └── index.ts          # Public exports for the application shell
├── shared/
│   ├── hooks/               # Browser path subscription
│   ├── lib/                 # HTTP client and browser navigation
│   └── ui/                  # Shared link component
└── layouts/                 # Reusable site and authentication page frames
```

The app composes routes and layouts using feature public exports. Features
can use shared code. Shared code and layouts have no feature dependencies.
Keep endpoint calls, state, and feature-specific validation inside their
feature, and expose only the pieces used by callers. Add subdirectories
when they have code to own.

Auth forms and the auth API use the same request schemas. The API module
checks credentials and tokens before calling the shared HTTP client.
The Zustand store serializes refresh and logout, and sessions are cleared
on page reload.

The frontend displays snapshots and mutation results. It never calculates authoritative prices, owns seat availability, authorizes access, or marks a booking paid from a redirect. Use server-provided expiry timestamps and recover from conflicts by refreshing authoritative API state.

Validate and normalize form/query input before sending a request; show field-level errors and block invalid submissions. Keep client validation focused on user feedback. The API must independently validate/normalize each request before business services run, and those services must still enforce domain rules and current state.

## Data, configuration, and local services

- Neon-hosted PostgreSQL is the database. Prisma schema and migrations live under `apps/api/prisma/`; use separate Neon targets for development, test, and production.
- Supply the Neon connection string, for example `DATABASE_URL`, through environment/secret configuration. Never commit a real connection string or `.env` file. `apps/api/.env.example` contains placeholders, and `.gitignore` excludes real env files.
- Docker Compose runs backend/frontend and may run Redis. It must not define a PostgreSQL service.
- Use an explicitly selected isolated development target for seeding and a separate disposable target for transaction tests. See the [README test configuration](../../README.md#quality-commands) for isolated Neon and loopback PostgreSQL targets.
- Redis is optional for local startup unless the feature under development requires it. PostgreSQL remains the authority when Redis is absent or unavailable.

## Testing layout and commands

- Unit tests live beside modules (`*.spec.ts` / `*.test.ts`) and cover domain rules and transitions.
- HTTP and PostgreSQL/Redis integration tests live in `apps/api/test/`. Real PostgreSQL exercises locks and transactions. Redis-backed E2E cases use disposable loopback Redis.
- The [M7-T01 task](../planning/tasks/M7-T01-ci-and-clean-setup.md) owns clean-checkout CI verification. The [M7-T02 task](../planning/tasks/M7-T02-k6-contention-and-load.md) owns the future `k6/` scripts and performance report.
- See the [README](../../README.md#quality-commands) for root lint, typecheck, test and build commands. Prisma migration and seed commands belong to `apps/api/`.

## Related documents

- [System design](system-design.md)
- [Database design](database-design.md)
- [API design](api-design.md)
- [OpenAPI contract](openapi.yaml)
- [Security design](security-design.md)
- [Reservation and concurrency](../reservation-and-concurrency.md)
- [Payment and idempotency](../payment-and-idempotency.md)
- [Operations](../operations.md)
- [Request validation decision](decisions/ADR-010-request-validation-boundaries.md)
- [Requirements](../requirements.md)
- [Planning roadmap](../planning/roadmap.md)
