# M4-T03 — Add durable outbox processing and worker recovery

**Objective.** Deliver required asynchronous effects with at-least-once, idempotent handling.

**Requirements references.** `requirements.md` §8.2–8.4, §11, §12.2 scenario 20; system design; ADR-004.

**Dependencies.** M2-T04, M3-T05, M3-T06, M4-T01.

**Files/modules affected.** `outbox`, `jobs`; migrations, dispatcher/consumers, BullMQ config and operations docs.

**Implementation steps.** Write outbox with domain transition; dispatch pending events; dedupe consumers; configure bounded backoff/jitter and failed-job retention; implement restart recovery and replay/dead-letter guidance.

**Acceptance criteria.** Crash/retry cannot lose committed work or duplicate effects; workers reread PostgreSQL before transitions; pending work resumes after restart; backlog/retry state is observable.

**Decisions (2026-12-16).** Simulate one confirmation notification per newly
confirmed booking, including zero-VND orders. Use a dedicated BullMQ queue
in the existing worker process. Persist the delivery receipt, retry state
and sanitized error in PostgreSQL. Limit each delivery cycle to three attempts
with exponential backoff and jitter. Inspect and replay failures using the
[operations CLI](../../operations.md).

**Status (2026-12-16).** Implemented, independently verified and approved by the project owner.

**Verification.** On Node.js 24.14.1 with disposable PostgreSQL 18.7 and
Redis 7.4.12, `npm test` passed 77 tests in 14 suites and
`NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed 155 tests
in three suites. All 232 tests passed with no skips. Prisma validation passed,
all 12 migrations applied to an empty database and the schema diff was empty.
API and web builds, type checks, ESLint, Prettier on the affected TypeScript
files and `git diff --check` passed.

**Acceptance evidence.** The [unit tests](../../../apps/api/src/outbox/outbox.spec.ts)
checked retry limits and jitter. The [PostgreSQL and worker tests](../../../apps/api/test/rooms-postgres.e2e-spec.ts)
covered paid and zero-VND confirmations, rollback on outbox failure, concurrent
delivery, booking eligibility rechecks, permanent failure, retry exhaustion
and recovery of work created while the worker was offline. All 24 published
events in the test database had a delivery receipt.

A separate CLI check verified empty and failed backlog reporting. Replaying
a failed event cleared the retry state. The CLI rejected pending, published,
unknown and malformed event IDs. All four acceptance criteria and the
applicable Definition of Done checks passed.
