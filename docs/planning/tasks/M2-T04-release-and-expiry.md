# M2-T04 — Implement safe release and expiry processing

**Objective.** Release active holds safely and recover due expiry work after restarts.

**Requirements references.** `requirements.md` §5.5, §6.6, §8.2, §8.4; system/database design; ADR-003.

**Dependencies.** M2-T01, M2-T03.

**Files/modules affected.** `reservations`, `jobs`; reservation detail and release endpoints, expiry worker, OpenAPI, and tests.

**Implementation steps.** Add owner-checked `GET /reservations/:id` and `POST /reservations/:id/release` per the [reservation lifecycle contract](../../architecture/api-design.md#reservation-detail-and-release-planned-m2-t04). Poll due active reservations in bounded batches. Use conditional transaction and state checks, keep payment-pending seats protected, and make release retries harmless.

**Acceptance criteria.** Only the owner can read or release a hold. Detail reports an active hold as expired once its deadline passes, including before the worker runs. Repeated release has one effect, stale expiry work cannot release a newer owner's seats, payment-pending remains protected past the original hold deadline, and restart recovers due work.
