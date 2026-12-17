# M5-T01 — Add non-authoritative catalogue caching

**Objective.** Cache public catalogue/showtime reads while preserving PostgreSQL authority.

**Requirements references.** `requirements.md` §8.1; system/API design; ADR-002.

**Dependencies.** M1-T03, M1-T05, M1-T06, M0-T02.

**Files/modules affected.** `movies`, `cinemas`, `showtimes`, `inventory`; cache adapter/config and tests.

**Implementation steps.** Define namespaced keys and TTLs; invalidate/version after catalogue, schedule, price and committed inventory changes; fall back to database on cache failure; never use cached availability for claims.

**Acceptance criteria.** Cache improves only reads; reservation still revalidates in PostgreSQL; stale keys are invalidated/versioned; Redis outage does not compromise correctness.

**Implementation.** Public movie, cinema and showtime lists and details use a 30-second cache with a shared generation invalidated after committed admin writes. Seat maps continue to read current inventory and prices from PostgreSQL, including after holds, releases and payment transitions. Reservation writes keep their PostgreSQL locking and revalidation. See [catalogue cache operations](../../operations.md#catalogue-cache).

**Status (2026-12-17).** Implemented, verified and approved by the project owner.

**Acceptance evidence.** On disposable PostgreSQL 18 and Redis 7, all 13 migrations applied and all 82 unit tests and 164 E2E tests passed. Lint, typecheck, build, Prisma validation and OpenAPI local reference validation passed. An HTTP check against two API instances confirmed Redis hits, invalidation after committed admin changes, expiry at showtime start, and PostgreSQL fallback during a Redis stall. With Redis stopped, 1,600 concurrent requests for one seat produced one `201`, 1,599 `409 SEAT_UNAVAILABLE` responses and one active owner in PostgreSQL. The stress test exercised the bounded retry for a Prisma transaction acquisition timeout. E2E regression cases also confirmed that exhausted acquisition retries return `503 SERVICE_UNAVAILABLE` and that transactions already executing their callback are not restarted.
