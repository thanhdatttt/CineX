# CineX

CineX is a movie ticket booking system designed to demonstrate transactional seat booking, idempotent payment handling, and recoverable background work. The API implements identity, catalogue browsing and scheduling, atomic seat holds, server-priced bookings, voucher redemption, and mock payment reconciliation. The web app is still a starter shell. The payment worker issues tickets at confirmation. Assigned staff can admit tickets once at their cinema. See the [admission API](docs/architecture/api-design.md#staff-assignments-and-admission).

The [OpenAPI contract](docs/architecture/openapi.yaml) lists the implemented endpoints, request constraints, authentication, idempotency and response schemas. See the [API design](docs/architecture/api-design.md#request-and-response-rules) and [security design](docs/architecture/security-design.md) for the corresponding behavior and safeguards.

Admins can list and reopen movies and cinemas across their lifecycle states,
including archived records, through the [admin catalogue read API](docs/architecture/api-design.md#admin-catalogue-reads-m5-t06).
These endpoints read CineX data and work with TMDB disabled.

## Project layout

- `apps/web/` — React, TypeScript, Tailwind CSS, and Vite client.
- `apps/api/` — NestJS modular-monolith API, Prisma schema, and migrations.
- `infrastructure/docker/` — Dockerfiles and Compose configuration for the apps and optional Redis.
- `docs/` — requirements, architecture decisions, and milestone/task plans.

## Requirements

- Node.js 24 and npm.
- Docker Engine/Desktop with the Compose plugin for containerized development.
- A Neon PostgreSQL database for API development. Docker Compose intentionally does not provide PostgreSQL.

## Install and run

From the repository root:

```sh
npm run install:all
npm run dev
```

`npm run dev` starts both apps. To run one process at a time, use:

```sh
npm run dev:api
npm run dev:web
```

The API listens on `http://localhost:3000` and the client on `http://localhost:5173`. The API requires a valid `DATABASE_URL` at startup, even before application models are added. Set the API variables as described below before starting it.

The CineX web client sends API requests to the same-origin `/api` path. Vite forwards them to `http://127.0.0.1:3000` by default and strips the `/api` prefix. To test the frontend locally against a deployed API, set `CINEX_API_ORIGIN` in `apps/web/.env` to the API origin, then restart `npm run dev:web`. The file is Git-ignored. A variable set on the Vite process takes precedence; Compose sets it to `http://api:3000`. When serving a static build, configure the hosting proxy to forward `/api/*` to NestJS without the prefix and serve `index.html` for client routes.

Account tokens are held in memory. Reloading the page or opening a new tab requires signing in again. To exercise registration, login, refresh, and logout, start Redis and set `REDIS_URL` for the API as described in [Docker Compose](#docker-compose).

## Neon environment setup

Create separate, isolated Neon databases or branches for development, automated tests, and production. Do not share production credentials with local development, CI, seeds, or destructive tests. Use `apps/api/.env.example` as the single template. For a test command that needs PostgreSQL, supply the isolated test target's connection string as `DATABASE_URL` for that command; keep test credentials in a separate ignored local env file or CI secret, and keep production credentials in deployment secret storage.

Create the API environment file from the placeholder template and replace `DATABASE_URL` with the **direct (unpooled)** connection string for the development target:

```sh
cp apps/api/.env.example apps/api/.env
```

The example contains placeholders only. Copy it to `apps/api/.env` and replace the placeholder values. The API loads this file automatically when started from `apps/api` (including the repository scripts that use `--prefix apps/api`). Values already supplied by the process environment take precedence over `.env`. Real `.env` files are Git-ignored. Keep development, test, and production connection strings in separate secret/configuration sources and explicitly select the appropriate isolated target; never point tests or `migrate dev` at production.

In Neon Console, open the database branch and choose **Connect**. This repository currently uses one `DATABASE_URL` for both Prisma CLI migrations and API runtime, so copy the direct connection string (hostname does not contain `-pooler`) and keep `sslmode=require`. Do not use a pooled URL for migrations. The API runs in Docker but PostgreSQL is hosted by Neon; Compose does not create a local PostgreSQL server. Keep the URL private and out of commits, screenshots, and logs.

| Variable | Default | Purpose |
|---|---:|---|
| `DATABASE_URL` | required | Neon PostgreSQL connection URL (`postgres://` or `postgresql://`). |
| `JWT_SECRET` | required | Unique random secret of at least 32 bytes; generate with `openssl rand -base64 48`. |
| `JWT_ACCESS_TOKEN_TTL_SECONDS` | `600` | JWT access-token lifetime (10 minutes); accepted range is 1–86400 seconds. |
| `JWT_REFRESH_TOKEN_TTL_DAYS` | `7` | Rotating refresh-token lifetime (7 days); accepted range is 1–90 days. |
| `PORT` | `3000` | API listen port. |
| `TZ` | `UTC` | Timestamp handling; persisted timestamps use UTC and are converted at API/UI boundaries. |
| `SHOWTIME_TURNOVER_MINUTES` | `15` | Minimum interval between screenings in the same room, from 0 to 1440 minutes. |
| `RESERVATION_HOLD_MINUTES` | `5` | Active seat-hold duration. |
| `PAYMENT_RECONCILIATION_TIMEOUT_MINUTES` | `30` | Accepted range is 1–10079 minutes, shorter than the seven-day idempotency replay window. Deadline before an unresolved payment requires manual reconciliation, per ADR-003. |
| `TMDB_API_READ_ACCESS_TOKEN` | optional | Backend-only TMDB read token for admin movie search/import. Leave blank to disable TMDB; never expose it to the browser. |
| `REDIS_URL` | unset | Redis 7+ URL for the API's public catalogue cache and shared rate limits. Sensitive operations covered by the limiter require Redis. A host-run BullMQ worker also requires it. |
| `TRUSTED_PROXY_CIDRS` | unset | Comma-separated trusted proxy IPs/CIDRs. A blank setting ignores `X-Forwarded-For`. |

The API validates required settings and positive integer values at startup, and reports configuration errors without printing the connection string. Money is stored as integer VND đồng; floating-point arithmetic is not used for prices.

Optional admin TMDB operations use `GET /admin/tmdb/movies?query=...`, `GET /admin/tmdb/movies/:tmdbId`, and `POST /admin/movies/import-tmdb` (with `tmdbId` and optional CineX `movieId`). The integration is disabled until `TMDB_API_READ_ACCESS_TOKEN` is added to the API environment. Public movie reads and manual catalogue editing continue to use CineX data when it is unset or TMDB is unavailable. Before TMDB-derived data is displayed, include TMDB's approved logo and required attribution in an About/Credits section: “This product uses the TMDB API but is not endorsed or certified by TMDB.” Commercial use may require a separate TMDB license. See [ADR-009](docs/architecture/decisions/ADR-009-optional-tmdb-vietqr.md).

Generate and validate Prisma locally (these commands do not apply a migration):

```sh
npm run db:generate --prefix apps/api
npm run db:validate --prefix apps/api
```

The API uses Prisma ORM 7. `apps/api/prisma.config.ts` supplies the migration connection URL, the generated client lives under `apps/api/src/generated/prisma`, and the API connects through Prisma's PostgreSQL driver adapter.

Apply the committed schema to the isolated development database and seed deterministic catalogue records:

```sh
npm run db:migrate:dev --prefix apps/api
npm run db:seed --prefix apps/api
```

For a new Neon branch, Prisma creates/updates the schema from the checked-in migrations. `migrate dev` is for development only and may create a migration when the schema changes. Commit the generated migration, then apply committed migrations to a test or production target with:

```sh
npm run db:migrate:deploy --prefix apps/api
```

Select the target explicitly by setting that environment's `DATABASE_URL` before running the command. Do not run seeds against production unless the seed data is intended for production. To inspect migration state, run `npm run db:status --prefix apps/api`. Prisma Studio is available with `npm run db:studio --prefix apps/api`.

### Upgrading from M3 to M4-T01

Stop all M3 payment/expiry workers and let in-flight confirmations finish before
applying migrations. Deploy the updated API and restart only the updated workers
after migration. This prevents older workers from confirming sales without tickets
after the backfill. PostgreSQL retains pending payment work while workers are stopped.

The data migration `20261216090000_backfill_upcoming_tickets` fills missing tickets
for confirmed bookings with every seat still booked to the same sale and showtime.
It includes only scheduled shows starting after the migration statement begins.
Existing credentials and ticket states are preserved. See the [ticket API](docs/architecture/api-design.md#booking-tickets).

### Staff access for M4-T02

Apply the committed migrations before starting the updated API. The new
`staff_cinemas` table starts empty. An admin assigns an existing active
`STAFF` account using `PUT /admin/cinemas/{id}/staff/{staffId}` for each
cinema. Public registration creates customers only. Use `GET /admin/cinemas/{id}/staff`
to inspect assignments and `DELETE /admin/cinemas/{id}/staff/{staffId}` to revoke one.

Staff submit the selected cinema ID and scanned QR payload to `POST /tickets/validate`.
Admission opens 30 minutes before showtime and closes exactly 15 minutes after
the scheduled start. Only a successful first scan grants entry. A repeat
returns `409 TICKET_ALREADY_USED`, including after a lost success response.

### Demo accounts on an isolated development database

The development seed creates a published sample movie, a cinema, one room
and two seats. Register accounts and schedule a future showtime to try a
complete booking. Use the [OpenAPI request schemas](docs/architecture/openapi.yaml)
for account registration, scheduling and staff assignment.

1. Set `REDIS_URL` for the local API and start Redis and the worker. Register
   three separate accounts with `POST /auth/register` using locally chosen
   emails and passwords. Each registration creates a `CUSTOMER` account.
   Use `POST /auth/login` to obtain that account's access token and user ID.
2. With the API development database selected, open Prisma Studio using
   `npm run db:studio --prefix apps/api`. In `users` (`User` in the Prisma
   schema), change only the two intended demo accounts to `ADMIN` and `STAFF`
   by their IDs. Leave the booking account as `CUSTOMER`. Use this setup step
   only on the isolated development database.
3. Log in as the demo admin. Use `GET /cinemas` to find the seeded cinema,
   then `GET /admin/cinemas/{cinemaId}/rooms` to find the room. Use
   `POST /admin/showtimes` with the seeded movie, a future time and prices
   for all three seat types. Assign the staff account using the endpoint
   in [staff access](#staff-access-for-m4-t02).
4. Use the customer account to hold a seat and follow the [mock payment
   flow](#internal-mock-payment-adapter). After confirmation, read the
   customer's ticket and use the staff account to try admission at the
   assigned cinema within the documented window.

### Copy an existing PostgreSQL database to Neon

Prisma Migrate transfers the schema, not existing rows. If you already have data in another PostgreSQL database, create the Neon database/branch, take a dump from the source, and restore it into the Neon target using PostgreSQL's `pg_dump` and `pg_restore` tools. Verify the target URL and backup before restoring; a restore can overwrite objects in the destination. For a schema-only setup with no existing data, use the Prisma migration commands above instead.

## Internal mock payment adapter

The mock adapter is available for backend development and tests with
`NODE_ENV=development` or `NODE_ENV=test`. Set a separate
`MOCK_PAYMENT_WEBHOOK_SECRET` of at least 32 bytes using a random value
from `openssl rand -base64 48`. Start the [background worker](#docker-compose)
to apply results. Using a customer access token, hold seats with
`POST /reservations`, create a booking with `POST /bookings` and its
`reservationId`, then send `{}` to `POST /bookings/:id/payment`. Use a
separate `Idempotency-Key` for each new operation and reuse that key if you
retry the request. Send an optional `voucherCode` when creating the booking
or an optional mock `scenario` when starting a positive-amount payment.

Read `GET /bookings/:id` for the saved booking and payment status.
`CONFIRMED` on the booking indicates confirmation. Zero-VND bookings use
an internal no-charge result. The worker reconciles mock payments by
looking them up and also applies signed receipts posted to
`/webhooks/mock-payment` by a simulator or test. See the
[payment lifecycle and recovery guide](docs/payment-and-idempotency.md)
and the [HTTP contract](docs/architecture/api-design.md#start-booking-payment).

`MOCK_PAYMENT_DELAY_MS` defaults to 5000. A blank
`MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS` uses that same delay. Set it to
`never` to keep a timeout outcome unresolved, or use a positive delay
in milliseconds to simulate a later success. Both delays accept up to
2147483647 milliseconds.

## Docker Compose

After creating `apps/api/.env` and setting its development Neon connection string as described above, build and run the API and web containers:

```sh
docker compose -f infrastructure/docker/compose.yml up --build
```

The containers are named `cinex-api` and `cinex-web`. The web app is available at <http://localhost:5173>, the API at <http://localhost:3000>, and its health check at <http://localhost:3000/health>. Inspect container and health-check status with:

```sh
docker compose -f infrastructure/docker/compose.yml ps
```

To enable shared rate limits, catalogue caching, automatic reservation expiry, payment reconciliation and simulated booking notifications, set `REDIS_URL=redis://redis:6379` in `apps/api/.env` and start the Redis profile. It includes Redis and the BullMQ worker:

```sh
docker compose -f infrastructure/docker/compose.yml --profile redis up --build
```

For a host-run API or worker, set `REDIS_URL` (for example `redis://127.0.0.1:6379`). To start the worker, use the same development `DATABASE_URL` and mock environment settings as the API and run `npm run start:expiry --prefix apps/api`. Use a dedicated Redis instance or logical database per CineX environment. With Redis unavailable, public browsing continues through PostgreSQL and rate-limited sensitive operations return `503`. See [rate-limit operations](docs/operations.md#shared-rate-limits) and [catalogue cache operations](docs/operations.md#catalogue-cache).

BullMQ schedules a scan every five seconds in the `cinex-reservation-expiry` queue. Each scan reads up to 100 due active holds from PostgreSQL. Overdue work survives worker downtime in PostgreSQL. Detail reads report effective expiry even while processing is paused. A failed scan gets up to three attempts with exponential backoff and jitter. The queue retains the last 100 failed scans. The failed reason includes a sanitized diagnostic code (for example `P2010/40001` for a raw-query serialization failure). Worker logs correlate this code with the job ID and attempt. Unrecognized errors use `UNKNOWN`. For repeated failures inspect worker logs and service connectivity, correct the cause, then restart the worker. Startup registers the schedule and subsequent scans recover remaining holds.

The same worker applies up to 100 payment webhook receipts and checks up
to 100 due payment attempts per scan. With the worker paused, PostgreSQL
keeps receipts and payment attempts for recovery. Booking detail reads
the last saved outcome and payment-pending seats stay protected. Restart
the worker to resume reconciliation and apply any outstanding results.

A separate `cinex-outbox` queue in the same process handles one simulated
notification per newly confirmed booking, including zero-VND orders.
After building the API, use `npm run outbox --prefix apps/api -- status`
to inspect pending work. See [worker operations](docs/operations.md) for
upgrade steps, retry limits and replay of failed events.

Stop services with:

```sh
docker compose -f infrastructure/docker/compose.yml down
```

To rebuild after changing application code or dependencies, run `docker compose -f infrastructure/docker/compose.yml up --build` again. To start in the background, add `-d`; use `docker compose -f infrastructure/docker/compose.yml logs -f api web` to follow app logs.

To recreate only the app dependency volumes after changing package dependencies, use `docker compose -f infrastructure/docker/compose.yml down -v` before starting again. This removes Docker volumes; it does not reset or alter Neon data. Never run database reset commands against production.

Compose has API and web health checks and no PostgreSQL service. Redis is optional and is not the authority for seat ownership or payment state.

The API uses `/health` for liveness and `/ready` for PostgreSQL and Redis
readiness. Run `curl -i http://localhost:3000/ready` to inspect dependency states.
The API and worker send structured JSON logs to their normal container streams.
See [health and observability](docs/operations.md#health-and-observability) for
probe status codes and how to interpret the metrics.

## Troubleshooting

| Symptom | Check and recover |
| --- | --- |
| API does not start or `/ready` returns `503` | Check the startup log, the required API settings, the selected PostgreSQL connection and migration status. The target must be the intended isolated database for development or tests. |
| `/ready` returns `degraded`, or login/booking returns `503` with `Retry-After: 2` | Check Redis configuration and connectivity. Use `redis://redis:6379` inside Compose and the published Redis address for a host-run API. Check `/ready` and retry once Redis is available. |
| `POST /bookings` returns `503` without `Retry-After` | The API can return this when both attempts to acquire a PostgreSQL transaction time out. Check `/ready`, database connectivity and connection pool saturation. Once recovered, retry with the original `Idempotency-Key` and request body. See [transaction acquisition behavior](docs/architecture/api-design.md#idempotency-and-errors). |
| Holds or pending payments stop progressing | Check worker logs and restart the worker after restoring dependencies. Follow the [scan recovery steps](docs/operations.md#recover-reservation-and-payment-scans). |
| Simulated booking notifications build up | Build the API and run `npm run outbox --prefix apps/api -- status` against the intended database. Follow the [outbox recovery and replay guide](docs/operations.md#recovery-and-replay). |

## Quality commands

Run from the repository root:

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

`npm run test:e2e` runs the HTTP tests. Set `CINEX_NEON_TEST_DATABASE_URL` to run the PostgreSQL integration suite (`rooms-postgres.e2e-spec.ts`) on an isolated Neon test branch. Use a direct URL with `sslmode=require`. For a local run, set `CINEX_ROOM_TEST_DATABASE_URL` to a disposable PostgreSQL database named `cinex_room_test` on loopback. Set only one of these variables. Confirm the selected database is disposable before applying the migrations with the same URL as `DATABASE_URL`. Run `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` to let Jest load Prisma's query engine. The PostgreSQL suite inserts fixtures, so discard the test database afterwards.

To include worker restart, failure diagnostics, and scheduled payment reconciliation in E2E, build the API with `npm run build --prefix apps/api` and set `CINEX_EXPIRY_TEST_REDIS_URL` to a disposable loopback Redis instance in addition to the selected PostgreSQL test target.

Set `CINEX_RATE_LIMIT_TEST_REDIS_URL` to a disposable loopback Redis to exercise shared quota, cooldown, trusted-proxy behavior and Redis readiness. With the isolated PostgreSQL target also set, the suite covers throttled payment and webhook retries. Run `npm run test:e2e -- rate-limit` to select the rate-limit and readiness HTTP tests. The reservation contention suite isolates PostgreSQL behavior from HTTP quotas.

To run only the 1,000-request single-seat contention test against the selected PostgreSQL test database, run:

```sh
NODE_OPTIONS=--experimental-vm-modules npm run test:e2e -- -t '1000 concurrent customers'
```

The test expects one `201`, 999 `409 SEAT_UNAVAILABLE` responses, and exactly
one active owner in PostgreSQL. See [reservation and concurrency](docs/reservation-and-concurrency.md#observed-contention-results)
for observed runs, their environment and the scope of the correctness evidence.
