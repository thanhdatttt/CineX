# CineX operations

## Health and observability

Use `/health` for liveness. Docker Compose keeps this as the API container
health check. Use `/ready` for dependency readiness. It probes PostgreSQL with
`SELECT 1` and configured Redis with `PING`. The PostgreSQL probe has a 500 ms
response deadline and shares an outstanding query across callers. Redis uses
the same connection and command deadlines as the catalogue and limiter clients.

| PostgreSQL | Redis | Readiness |
| --- | --- | --- |
| Available | Available or disabled | `200`, `ok` |
| Available | Configured and unavailable | `200`, `degraded` |
| Unavailable or timed out | Any state | `503`, `unavailable` |

Treat `degraded` as a Redis incident while keeping catalogue traffic available.
Sensitive routes retain the outage responses documented under
[shared rate limits](#shared-rate-limits). Unconfigured Redis is reported as
`disabled`. Both probes are exempt from rate limits and disclose only states.

The API generates a new `X-Request-Id` UUID for each request. Search for that
value in `http_request` and `http_error` logs and in the response error envelope.
The API records the registered route template, method, status and duration for
completed requests. Unknown routes and early parser failures use `unmatched`.
Logs exclude raw paths and query strings, request bodies, authorization values,
idempotency keys, provider signatures and driver error messages.

| JSON event | How to read it |
| --- | --- |
| `operational_metrics` | Nonempty deltas per API or worker process, flushed each minute and on graceful shutdown. API totals by method and route contain request, `4xx` and `5xx` counts plus sum and max latency in milliseconds. Divide total latency or errors by request count over the same windows. |
| `operational_metrics` reservation counters | Counts create attempts that reach reservation creation, successful responses and `SEAT_UNAVAILABLE` conflicts, including replayed HTTP results. Divide conflicts by attempts for the seat contention rate. Expiry counts include committed worker and on-demand expirations. |
| `operational_metrics` payment and duplicate counters | `payment.start.*` counts initiation responses by outcome, including replays. `payment.apply.*` counts committed worker outcomes and reconciliation transitions. Idempotency counts distinguish replay, mismatched reuse and in-progress duplicates. `webhook.duplicate` counts verified matching deliveries deduplicated by PostgreSQL. |
| `operational_metrics` queue and Redis counters | Counts worker retries when a retried attempt starts, failed attempts from BullMQ, and Redis errors from cache, readiness and worker clients. Use `rate_limit_decisions` for limiter outcomes and errors per policy. |
| `queue_metrics` | Five-second snapshots of waiting, active, delayed and retained failed jobs for each queue. Outbox snapshots include unpublished, retrying and failed counts, oldest unpublished timestamp and its age in seconds. Each source has a one-second sampling deadline and at most one outstanding read. During a Redis stall, `jobs` is `null` while snapshots continue to report the PostgreSQL outbox. `oldestAgeSeconds` is `null` when there are no unpublished events. |

Sum delta counters across instances. Queue and outbox snapshots report shared
state, so use the latest snapshot for each queue without summing workers.
Watch for increasing outbox age, failed jobs and sustained API errors.

## Catalogue cache

The API optionally uses `REDIS_URL` to cache the public movie, cinema and
showtime lists and details. Configure the same Redis database on all API
instances of an environment and separate it from other environments. Keys use
`cinex:catalogue:v1:<generation>:<JSON route and dimensions>`. The dimensions
include the applicable resource IDs, filters, cinema-local date, page and limit.
Only successful public responses enter the cache. Entries live for up to 30
seconds from the start of the cache lookup. A showtime entry expires at the
first start time on its page or in its detail if that comes sooner. Movie
filter membership and pagination totals can lag time-driven changes by the TTL.

After a movie write (including TMDB import or publication changes), cinema
write, showtime creation, reschedule, cancellation or repricing commits, the
API deletes `cinex:catalogue:v1:generation`. The next fill creates a random
generation with `SET NX`. Reads already in flight can fill only their previous
generation. Old entries expire without scanning Redis. Seat maps, seat prices
and live availability are read directly from committed PostgreSQL inventory, so
holds, releases, bookings and worker transitions have no cached inventory to
invalidate. Price updates are included in catalogue invalidation because they
use the showtime write path.

Redis is optional at startup. Cache operations use a 150 ms command timeout
and skip the offline queue. The API logs a rate-limited warning and reads
PostgreSQL if Redis fails. When invalidation fails after a database commit,
previous entries can continue to display until the TTL expires. This also
applies to direct database edits, such as seeding. Reservation commands
always revalidate against PostgreSQL inside the write transaction.

## Shared rate limits

All API instances in one environment use the same `REDIS_URL`, `JWT_SECRET`
and policy settings. Use a Redis database dedicated to the environment. Rate
limits use atomic Redis sliding windows based on Redis server time. When a
request meets multiple quotas, it is admitted and counted only when all quotas
have space. Blocked responses return `429 RATE_LIMITED` with `Retry-After` in
whole seconds until the relevant quota and any login cooldown allow a retry.

| Route or operation | Environment override | Default `limit/seconds` | Identity |
| --- | --- | --- | --- |
| Login | `RATE_LIMIT_LOGIN` | `5/60` | Client IP and normalized email |
| Register | `RATE_LIMIT_REGISTER` | `3/3600` | Client IP |
| Refresh | `RATE_LIMIT_REFRESH` | `20/60` | Client IP |
| Logout | `RATE_LIMIT_LOGOUT` | `20/60` | Client IP |
| Create reservation | `RATE_LIMIT_RESERVATION_USER` | `5/60,20/3600` | User |
| Create reservation | `RATE_LIMIT_RESERVATION_IP` | `30/60,120/3600` | Client IP |
| Release reservation | `RATE_LIMIT_RELEASE` | `20/60` | User |
| Create booking | `RATE_LIMIT_BOOKING` | `20/60` | User |
| Initiate payment | `RATE_LIMIT_PAYMENT` | `5/60` | User and booking |
| Cancel booking | `RATE_LIMIT_CANCELLATION` | `5/60` | User and booking |
| Validate ticket | `RATE_LIMIT_TICKET` | `30/60` | Staff user and client IP |
| Public catalogue and seat maps | `RATE_LIMIT_CATALOGUE` | `60/60` | Client IP shared across public catalogue routes |
| Mock payment webhook | `RATE_LIMIT_WEBHOOK` | `120/60` | Configured mock provider and source IP |

Set `RATE_LIMIT_LOGIN_FAILURES` using the same syntax (default `5/900`). Failed
logins returning `401` count toward cooldown for the IP and normalized email.
After the threshold is reached, the limiter applies each of the three increasing
`RATE_LIMIT_LOGIN_COOLDOWN_SECONDS` durations (default `60,300,900`) on successive
threshold breaches, then repeats the final duration. Each cooldown consumes the
failure count. A successful login clears the count and tier. A tier expires after
the cooldown and a further failure window without failures. Login attempts
throttled before authentication do not count toward cooldown.

Set `TRUSTED_PROXY_CIDRS` to a comma-separated list of the specific ingress proxy
IPs or CIDRs. Configure trusted proxies to append or overwrite `X-Forwarded-For`
with the actual peer IP. The API follows the chain from the connection peer to
the first untrusted address. With a blank setting, only the connection peer is
used. Health probes are outside the rate-limited routes.

If Redis is unconfigured, unreachable or times out, public catalogue and
seat-map requests still run. Sensitive operations in the table return
`503 SERVICE_UNAVAILABLE` with `Retry-After: 2`. Monitor `rate_limit_decisions`
log events for per-policy counts of allowed, blocked and Redis-error decisions.
Each instance emits nonempty batches each minute. Quota keys use
`cinex:ratelimit:v1` and keyed digests of the identity dimensions. Rotating the
shared JWT secret rotates these keys. Logs contain policy names and counts.
After Redis recovers, clients can retry payment or booking with the original
idempotency key and payload. Webhook signatures and durable deduplication still
apply to accepted webhook retries.

## Start or upgrade

Use the [environment and database setup](../README.md#neon-environment-setup)
for the intended environment. Stop older workers and allow in-flight
confirmations to finish before applying the committed migrations. Start the
updated worker with the [Redis profile or host command](../README.md#docker-compose).
Use the same database and mock payment settings as the API and a dedicated
Redis database per environment.

The worker process runs two BullMQ queues. `cinex-reservation-expiry` handles
expiry, webhook receipts and payment lookups. `cinex-outbox` handles simulated
booking confirmations independently. Both schedules run every five seconds.
There is no external mail delivery. Only new confirmations create events.

## Recover reservation and payment scans

1. Check `/health` for process liveness and `/ready` for database and Redis
   status. During a Redis incident, the public catalogue can still read
   PostgreSQL. Scoped sensitive operations can return `503` with `Retry-After`.
   The worker needs both dependencies to process new jobs.
2. Check the sanitized scan failure code, job ID and attempt in the worker
   logs. Restore the selected PostgreSQL and Redis connections and resolve
   the underlying error before restarting the worker. With the Redis
   Compose profile, inspect logs and restart the existing service with:

   ```sh
   docker compose -f infrastructure/docker/compose.yml --profile redis logs --tail=100 expiry-worker
   docker compose -f infrastructure/docker/compose.yml --profile redis restart expiry-worker
   ```

   If the worker container was removed, run `docker compose -f infrastructure/docker/compose.yml --profile redis up -d expiry-worker`.
   For a host-run worker, restart it using `npm run start:expiry --prefix apps/api`
   with the same database, Redis and mock payment configuration as the API.
   Startup registers both recurring schedules, including after Redis data loss.
3. Watch for fresh queue snapshots and successful scan progress. Use the
   owner's reservation and booking detail endpoints to check affected work.
   An overdue `ACTIVE` reservation may read as expired before its inventory
   is reclaimed. A `PAYMENT_PENDING` reservation keeps its seats while the
   payment outcome remains unknown. PostgreSQL retains attempts and signed
   webhook receipts across restarts. Repeat a timed-out client mutation
   with the original key and body once connectivity has recovered.
4. For `MANUAL_REVIEW_REQUIRED`, reconcile using the stored booking and
   provider reference and an authoritative payment result. Keep pending
   ownership protected while the outcome remains unknown. Escalate a
   `COMPENSATION_REQUIRED` result for operator handling. The outbox replay
   command only recovers simulated notifications. See the
   [payment outcomes](payment-and-idempotency.md#reconciliation-and-recovery).

## Event and delivery

The confirmation transaction inserts one `outbox_events` row alongside the
booking, booked seats, tickets and payment result, including for zero-VND sales.

| Field | Value |
| --- | --- |
| `id` | Stable event UUID, also the delivery deduplication key |
| `aggregate`, `aggregate_id` | `booking`, booking UUID |
| `event_type` | `booking.confirmed.v1` |
| `payload` | `{"bookingId":"<booking UUID>"}` |

Each dispatch reads up to 100 due, unpublished, non-failed events ordered by
next attempt and ID. Redis receives only the event ID. Enqueuing leaves the
event unpublished. The consumer locks and rereads the row in PostgreSQL,
checks the event and confirmed booking, and records simulated delivery in
`booking_notifications`. Receipt insertion and `published_at` commit together.
The event ID and booking ID are independently unique on notifications.

## Inspect pending work

Build the API after changes. From the repository root, with the intended
`DATABASE_URL` selected, run:

```sh
npm run build --prefix apps/api
npm run outbox --prefix apps/api -- status
```

`unpublished` includes failed events. `oldest` is the earliest unpublished
creation time in UTC, or null. `retrying` counts unpublished events with a
recorded failure awaiting another attempt. `failed` counts events parked for
operator action. The command shows up to 100 attempted unpublished events,
failed first. A non-null `failedAt` overrides `nextAttemptAt`.
Worker logs also report waiting, active, delayed and retained failed jobs.
BullMQ job counts include dispatcher jobs and can differ from event counts.

## Recovery and replay

- **Process crash or Redis interruption.** Restore connectivity and restart
  the worker to register both schedules, especially after Redis data loss.
  PostgreSQL retains pending work. A crash before commit rolls back the
  delivery. Redelivery after commit leaves the existing receipt untouched.
  Check that the backlog drains and the oldest pending time advances.
- **Infrastructure errors.** BullMQ tries a job up to three times with
  exponential backoff starting at one second and 50% jitter. It retains 100
  failed and 10 completed jobs. A database outage preventing any transaction
  from committing leaves the event eligible for a later scan.
- **Delivery errors.** The consumer rolls back partial writes to a savepoint
  and records the sanitized failure code in PostgreSQL. After failures one
  and two, the next attempt becomes eligible in 5–10 and 10–20 seconds
  respectively, plus dispatch latency. The third failure sets `failed_at`.
  `INVALID_EVENT` and `BOOKING_NOT_CONFIRMED` park immediately. Check event
  version, booking reference and booking state before replay. A notification
  pending when its booking was cancelled can park as `BOOKING_NOT_CONFIRMED`.
  Leave that event parked.
- **Dead-letter replay.** Correct the underlying issue first. Use the event
  UUID from `status`. Keep an event parked when its booking is ineligible.

```sh
npm run outbox --prefix apps/api -- replay <event-uuid>
```

Replace the placeholder with the UUID. The command conditionally resets only
a failed, unpublished event, clearing its last error, failure time and attempt
count. It keeps the original ID and makes the event due for the next scan.
Missing, published or already pending IDs return a nonzero exit code.
Check `status` again and confirm one receipt for that event in
`booking_notifications`. Avoid copying payloads, credentials or raw errors
into logs or incident reports.
