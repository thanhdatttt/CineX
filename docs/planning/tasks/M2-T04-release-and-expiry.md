# M2-T04 — Implement safe release and expiry processing

**Objective.** Release active holds safely and recover due expiry work after restarts.

**Requirements references.** `requirements.md` §5.5, §6.6, §8.2, §8.4; system/database design; ADR-003.

**Dependencies.** M2-T01, M2-T03.

**Files/modules affected.** `reservations`, `jobs`; reservation detail and release endpoints, expiry worker, OpenAPI, and tests.

**Implementation steps.** Add owner-checked `GET /reservations/:id` and `POST /reservations/:id/release` per the [reservation lifecycle contract](../../architecture/api-design.md#reservation-detail-and-release). Poll due active reservations in bounded batches. Use conditional transaction and state checks, keep payment-pending seats protected, and make release retries harmless.

**Acceptance criteria.** Only the owner can read or release a hold. Detail reports an active hold as expired once its deadline passes, including before the worker runs. Repeated release has one effect, stale expiry work cannot release a newer owner's seats, payment-pending remains protected past the original hold deadline, and restart recovers due work.

**Review status (2026-12-13).** Approved by the project owner. The owner selected Redis/BullMQ for scheduling. The worker scans at most 100 overdue active holds every five seconds. The API and worker serialize inventory changes on the showtime row, including after the showtime starts. Seat release is conditional on the reservation still owning a held, unbooked row. See the [worker setup and recovery instructions](../../../README.md#docker-compose).

**Acceptance evidence.** The PostgreSQL HTTP tests exercise customer ownership and identical missing-resource responses, input validation, effective expiry before any writes, concurrent and late release retries, original seat and price snapshots, overdue payment protection and rejection of other ineligible states. Stale expiry processing preserves a replacement reservation. The restart test runs the compiled BullMQ worker against disposable Redis, forcibly stops the first process, creates additional due work during downtime, and verifies a fresh process releases that inventory in PostgreSQL.

**Verification (2026-12-13).** All four committed migrations applied to isolated local PostgreSQL 18. Redis 7 ran in a separate disposable instance.

- `npm run build --prefix apps/api` and `npm test --prefix apps/api -- --runInBand` passed (47/47 unit tests).
- With `CINEX_ROOM_TEST_DATABASE_URL` and `CINEX_EXPIRY_TEST_REDIS_URL` set to the isolated services, `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e --prefix apps/api -- --runInBand` passed (102/102 tests, including worker restart).
- From `apps/api`, `node_modules/.bin/tsc --noEmit` and `node_modules/.bin/eslint src/expiry-worker.ts src/jobs src/reservations test/rooms-postgres.e2e-spec.ts` passed.
- The OpenAPI YAML parsed with both new paths and resolved internal references. `docker compose -f infrastructure/docker/compose.yml --profile redis config --quiet` and `git diff --check` passed.

**Follow-up (2026-12-14), approved.** A Redis-backed regression checks the diagnostic code in the failed job, the job ID and attempt number in worker logs, and the exclusion of sensitive driver messages. See the [worker operations guide](../../../README.md#docker-compose).
