# M5-T03 — Add operational health and signals

**Objective.** Make application/dependency readiness and critical business reliability visible without exposing secrets.

**Requirements references.** `requirements.md` §11, §14; system/security design.

**Dependencies.** M0-T03, M2-T04, M3-T06, M4-T03.

**Files/modules affected.** `health`; logging/metrics middleware; reservation, payment, queue and rate-limit instrumentation.

**Implementation steps.** Add liveness/readiness; attach request IDs; instrument conflicts, payment outcomes, duplicate keys/events, queue retries, outbox age, API latency/errors and Redis failures; redact sensitive values.

**Acceptance criteria.** Health reveals dependency status but no credentials; request IDs correlate logs; required metrics exist; tests or inspection confirm secrets/tokens/raw payment data are not logged.

**Decisions (2026-12-19).** The project owner approved keeping readiness at
`200` with `degraded` during configured Redis outages, using periodic JSON
logs for API and worker metrics, and generating a fresh UUID at the API for
each request. PostgreSQL readiness failure returns `503`.

**Status (2026-12-19).** Implemented, independently verified and approved by
the project owner. See the [operations guide](../../operations.md#health-and-observability)
for the probe contract, metric definitions and log fields.

**Verification.** All 83 unit tests and 173 E2E tests passed on disposable
PostgreSQL 18.7 and Redis 7.4.12 with no skips. Build, typecheck, API and web
lint, Prisma validation, all 13 migrations, OpenAPI and Docker Compose checks
passed. The Redis-off contention run produced one successful hold and 999
`409 SEAT_UNAVAILABLE` responses for 1,000 requests for one seat.

**Acceptance evidence.** During a 12.5-second Redis pause, two worker
snapshots reported `jobs: null` while the PostgreSQL outbox backlog increased
from seven to eight and the oldest event age advanced from 131 to 135 seconds.
Queue counts returned after Redis resumed. During a PostgreSQL pause,
`/ready` returned `503` in 504 ms and `/health` returned `200`. The live
probe also verified request correlation, HTTP and domain counters, sanitized
BullMQ retry diagnostics and omission of synthetic secrets, tokens, signatures
and raw payment payloads from logs.
