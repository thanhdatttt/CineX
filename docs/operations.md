# CineX operations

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
