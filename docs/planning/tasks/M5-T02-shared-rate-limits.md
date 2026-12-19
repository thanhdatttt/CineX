# M5-T02 — Enforce shared Redis-backed rate limits

**Objective.** Apply configurable atomic abuse limits across API instances with documented outage behavior.

**Requirements references.** `requirements.md` §8.1, §10.1; security design; ADR-006.

**Dependencies.** M0-T02, M1-T02, M2-T03, M3-T04, M4-T02.

**Files/modules affected.** Shared rate-limit guard/config; auth, reservation, payment, ticket, catalogue and webhook routes; integration tests.

**Implementation steps.** Implement atomic Redis limiter and hashed identity keys; resolve client IP only through configured trusted proxies; set configurable route policies; return 429/Retry-After; fail closed for sensitive routes and fail open for public reads per ADR.

**Acceptance criteria.** Concurrent requests and multiple instances share limits; spoofed forwarding headers do not bypass policy; Redis outage matches ADR-006; decisions are measured without raw identifiers.

**Policy decision (2026-12-17).** The project owner selected the 1/5/15-minute login cooldown, coverage for refresh/logout, booking creation and reservation release, a 120-per-minute mock webhook quota per source IP, and independent reservation quotas for user and IP. See [rate-limit operations](../../operations.md#shared-rate-limits) for the full policy matrix.

**Status (2026-12-17).** Implemented, verified and approved by the project owner.

**Acceptance evidence.** On disposable PostgreSQL 18 and Redis 7, all 13 migrations applied and 82 unit tests and 169 E2E tests passed without skips. The E2E suite verified shared quotas across two API instances, concurrent requests, trusted proxy handling, login cooldown, payment idempotency and webhook deduplication after throttling. The IP normalization fix preserves the `ipaddr.js` method receiver so requests reach Redis instead of falsely entering outage handling. A live Redis stall and recovery probe confirmed catalogue `200`, sensitive route `503`, resumed quota decisions after recovery, and HMAC keys and decision counts without raw identifiers. Lint, typecheck, build and Prisma validation passed.
