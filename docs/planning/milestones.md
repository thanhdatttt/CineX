# CineX Milestones

Each milestone is complete only when its exit criteria are evidenced. Task IDs link to focused implementation briefs.

## M0 — Runnable foundation

Tasks: [M0-T01](tasks/M0-T01-bootstrap-repository.md), [M0-T02](tasks/M0-T02-local-infrastructure.md), [M0-T03](tasks/M0-T03-configuration-and-quality-baseline.md).

**Exit:** chosen baseline stack builds from a clean checkout; Neon connection configuration, isolated Neon targets for dev/test, Redis setup, environment template, migration/seed/test commands, and CI quality commands are documented and reproducible. Docker Compose runs backend/frontend and may run Redis; it does not run PostgreSQL.

## M1 — Identity and catalogue

Handover: [M1 implementation and verification summary](m1-handover.md).

Tasks: [M1-T01](tasks/M1-T01-domain-schema.md), [M1-T02](tasks/M1-T02-auth-and-authorization.md), [M1-T03](tasks/M1-T03-catalogue-management.md), [M1-T04](tasks/M1-T04-rooms-and-layout-policy.md), [M1-T05](tasks/M1-T05-showtime-and-inventory.md), [M1-T06](tasks/M1-T06-public-catalogue-and-seat-map.md).

**Exit:** admin manages supported catalogue/schedules; public users browse movies, cinemas, showtimes and seat maps; inventory is unique per showtime/seat and layout history is safe.

**Acceptance (2026-12-10).** M1 is accepted based on the local PostgreSQL 18 integration results and the project owner's confirmation that all four migrations applied on Neon. The full suite passed 42 unit tests and 94 HTTP tests, including duplicate inventory, layout history, token-family revocation, public showtimes and seat maps, and `SHOWTIME_CLOSED` with unchanged inventory. Root lint, typecheck and build, Prisma validation, and OpenAPI YAML and reference checks also passed. The project owner deferred the isolated Neon integration run to [M7-T01](tasks/M7-T01-ci-and-clean-setup.md).

## M2 — Safe reservations

Handover: [M2 implementation and verification summary](m2-handover.md).

Tasks: [M2-T01](tasks/M2-T01-reservation-state-and-data.md), [M2-T02](tasks/M2-T02-idempotency-foundation.md), [M2-T03](tasks/M2-T03-atomic-seat-reservation.md), [M2-T04](tasks/M2-T04-release-and-expiry.md), [M2-T05](tasks/M2-T05-reservation-correctness-evidence.md).

**Exit:** reservation is all-or-nothing, owner-scoped, retry-safe, recoverable after restart, and proven against PostgreSQL contention (including 1,000 contenders for one seat).

**Acceptance (2026-12-13).** The project owner approved M2-T01 through M2-T05. PostgreSQL integration tests demonstrated atomic multi-seat holds, retry-safe creation, owner-scoped release and protection of payment-pending inventory. The BullMQ worker recovered due holds after restart. In the [100-customer contention test](tasks/M2-T05-reservation-correctness-evidence.md), one request acquired the seat and the other 99 received `409 SEAT_UNAVAILABLE`.

**Follow-up (2026-12-14), approved.** The expanded single-seat test produced one successful hold and 999 seat conflicts with Redis running and again with Redis stopped. See the [M2-T05 verification record](tasks/M2-T05-reservation-correctness-evidence.md).

## M3 — Booking and payment

Handover: [M3 implementation and verification summary](m3-handover.md).

Tasks: [M3-T01](tasks/M3-T01-booking-and-price-snapshots.md), [M3-T02](tasks/M3-T02-voucher-redemption.md), [M3-T03](tasks/M3-T03-mock-payment-adapter.md), [M3-T04](tasks/M3-T04-payment-start-and-protection.md), [M3-T05](tasks/M3-T05-webhook-receipt-and-verification.md), [M3-T06](tasks/M3-T06-payment-application-and-reconciliation.md).

**Exit:** booking totals are server-calculated; payment attempts, signed events, duplicates and unknown outcomes follow documented transactional and reconciliation rules without overselling or duplicate effects.

**Acceptance (2026-12-15).** The project owner approved M3-T01 through M3-T06.
The API creates owner-scoped bookings from held-seat price snapshots, enforces
voucher quotas in PostgreSQL, protects seats during payment, verifies and
deduplicates mock callbacks, and reconciles delayed results. Confirmation
persists the booking and its booked seats for [M4-T01](tasks/M4-T01-ticket-issuance.md).

The final run passed 57 unit tests and 143 HTTP tests on disposable
PostgreSQL 18 and Redis 7. The [M3-T06 verification record](tasks/M3-T06-payment-application-and-reconciliation.md)
lists the race cases, quality checks, and nine migrations applied. See the
[payment lifecycle and recovery guide](../payment-and-idempotency.md).

## M4 — Tickets and operations

Tasks: [M4-T01](tasks/M4-T01-ticket-issuance.md), [M4-T02](tasks/M4-T02-ticket-admission.md), [M4-T03](tasks/M4-T03-outbox-and-workers.md), [M4-T04](tasks/M4-T04-cancellation-policy-and-flow.md).

**Exit:** confirmed booking yields one opaque ticket per item; admission is single-use and scoped; async work survives retries/restarts. Cancellation ships only after its policy is approved and recorded.

**Progress (2026-12-16).** The project owner approved [M4-T01](tasks/M4-T01-ticket-issuance.md)
after independent verification. All 64 unit tests and 147 HTTP tests passed
on disposable PostgreSQL 18 and Redis 7.

**Progress (2026-12-16).** The project owner approved [M4-T02](tasks/M4-T02-ticket-admission.md).
Two simultaneous scans produced one admission and one already-used response.
The staff ID and admission time survived retries and assignment revocation.
All 76 unit tests and 151 HTTP tests passed on disposable PostgreSQL 18 and
Redis 7 after the lint fixes.

**Progress (2026-12-16).** The project owner approved [M4-T03](tasks/M4-T03-outbox-and-workers.md)
after independent verification. All 77 unit tests and 155 E2E tests passed
without skips. The worker resumed pending notifications after restart and
concurrent delivery produced one receipt per booking. The [operations CLI](../operations.md)
reported failures and allowed replay only for failed, unpublished events.

**Acceptance (2026-12-16).** The project owner approved [M4-T04](tasks/M4-T04-cancellation-policy-and-flow.md)
following the approved [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md).
After the cutoff and lock-order fixes, the full retest passed 77 unit tests and
161 E2E tests without skips. The regression tests verified the inclusive
cutoff at microsecond precision and concurrent admission and showtime locking.
All four M4 tasks have been accepted.

## M5 — System hardening

Tasks: [M5-T01](tasks/M5-T01-redis-cache.md), [M5-T02](tasks/M5-T02-shared-rate-limits.md), [M5-T03](tasks/M5-T03-observability-and-health.md), [M5-T04](tasks/M5-T04-security-and-api-contract.md), [M5-T05](tasks/M5-T05-required-architecture-docs.md), [M5-T06](tasks/M5-T06-admin-catalogue-reads.md).

**Exit:** Redis degradation follows ADR-006. Authorization, admin-only catalogue reads, operational signals, the API contract, and required docs are in place.

**Progress (2026-12-17).** The project owner approved [M5-T01](tasks/M5-T01-redis-cache.md).
All 82 unit tests and 164 E2E tests passed on disposable PostgreSQL 18 and
Redis 7. Verification confirmed cache hits and invalidation across two API
instances. With Redis stopped, 1,600 requests for one seat produced one
successful hold and 1,599 `409 SEAT_UNAVAILABLE` responses.

**Progress (2026-12-17).** The project owner approved [M5-T02](tasks/M5-T02-shared-rate-limits.md).
After the IP normalization fix, all 82 unit tests and 169 E2E tests passed on
disposable PostgreSQL 18 and Redis 7. Verification covered shared quotas across
API instances, trusted proxy handling, login cooldown, and payment and webhook
retries after throttling. When Redis stopped responding, public catalogue reads
continued and sensitive operations returned `503`. Quota enforcement resumed
when Redis recovered. See the [rate-limit operations guide](../operations.md#shared-rate-limits).

**Progress (2026-12-19).** The project owner approved [M5-T03](tasks/M5-T03-observability-and-health.md).
Independent verification passed 83 unit and 173 E2E tests on disposable
PostgreSQL 18 and Redis 7. During a Redis pause, the worker continued to
report current PostgreSQL outbox size and age. Queue counts returned after
Redis resumed. See the [health and observability guide](../operations.md#health-and-observability).

**Progress (2026-12-19).** The project owner approved [M5-T04](tasks/M5-T04-security-and-api-contract.md).
Independent verification passed 84 unit and 174 E2E tests on disposable
PostgreSQL 18 and Redis 7. All 62 OpenAPI operations matched the running API's
router, and all 26 representative responses matched the contract. See the
[OpenAPI contract](../architecture/openapi.yaml) and [security design](../architecture/security-design.md).

**Progress (2026-12-19).** The project owner approved [M5-T05](tasks/M5-T05-required-architecture-docs.md).
Independent verification confirmed that the five sequence diagrams and the
component diagram matched the source, all 112 internal links and anchors in the
changed documents resolved, and Docker Compose configuration passed with the
Redis profile. The [reservation guide](../reservation-and-concurrency.md)
records observed contention results. k6 scripts and performance measurements
remain under [M7-T02](tasks/M7-T02-k6-contention-and-load.md).

**Acceptance (2026-12-19).** The project owner approved [M5-T06](tasks/M5-T06-admin-catalogue-reads.md),
completing approval of all six M5 tasks. The final verification passed 84 unit
and 178 E2E tests on disposable PostgreSQL 18.7 and Redis 7.4.12 with no skips.
It confirmed admin access to stored records in all lifecycle states with TMDB
disabled, stable pagination and public visibility through Redis cache
invalidation. The [admin catalogue contract](../architecture/api-design.md#admin-catalogue-reads-m5-t06)
supplies the read endpoints required by M6-T06.

## M6 — CineX web UI

M6 covers the frontend work originally planned under M5. Start each slice as its API dependencies become available. Design screens around the user flows in the [frontend requirements](../requirements.md#13-frontend-requirements) and the task briefs below. Reuse shared CineX web components and styles where they fit, and follow the [API contract](../architecture/api-design.md) for application behavior.

Tasks

- [M6-T01 — Web app shell and account access](tasks/M6-T01-web-shell-and-auth.md)
- [M6-T02 — Public catalogue and showtime discovery](tasks/M6-T02-catalogue-and-showtimes.md)
- [M6-T03 — Seat selection and reservation](tasks/M6-T03-seat-selection-and-reservation.md)
- [M6-T04 — Checkout and payment status](tasks/M6-T04-checkout-and-payment.md)
- [M6-T05 — Booking history and e-tickets](tasks/M6-T05-booking-history-and-tickets.md)
- [M6-T06 — Admin catalogue and scheduling](tasks/M6-T06-admin-catalogue-and-scheduling.md)
- [M6-T07 — Staff ticket admission](tasks/M6-T07-staff-ticket-admission.md)

**M6-T02 progress.** Public movie discovery and showtime selection are implemented in `679bf15`, including the handoff to M6-T03 seat selection. The [task verification record](tasks/M6-T02-catalogue-and-showtimes.md#verification) records the browser checks with controlled API responses and the remaining Docker API title-search retest.

**Exit.** The required customer, admin, and staff flows work against CineX APIs, with evidence for input validation, authorization errors, seat conflict and expiry recovery, distinct payment outcomes, and single-use admission. Customer flows are usable on desktop and mobile and use consistent VND amounts and cinema-local showtimes.

## M7 — Verified delivery

Tasks: [M7-T01](tasks/M7-T01-ci-and-clean-setup.md), [M7-T02](tasks/M7-T02-k6-contention-and-load.md), [M7-T03](tasks/M7-T03-final-requirements-audit.md).

**Exit:** documented CI and clean Docker setup work; PostgreSQL integration tests run against isolated Neon test data and k6 evidence is recorded from actual runs; requirements checklist reports DONE/PARTIAL/NOT DONE with evidence.
