# M5-T05 — Complete required architecture and operations documentation

**Objective.** Align implementation documentation with actual behavior and add required sequence diagrams.

**Requirements references.** `requirements.md` §16, §18.

**Dependencies.** M2-T05, M3-T06, M4-T03, M5-T03.

**Files/modules affected.** README; architecture/database/reservation-concurrency/payment-idempotency/operations docs; OpenAPI and diagrams.

**Implementation steps.** Document modules, schema, constraints, locking, transaction boundaries, consistency, payment/reconciliation, job recovery, cache/rate policy and run commands; add required reservation/expiry/payment/duplicate-webhook sequence diagrams.

**Acceptance criteria.** All §16 artifacts exist or point to equivalent existing paths; diagrams match code; no unmeasured benchmark claim is made; operational recovery steps are actionable.

**Decisions (2026-12-19).** Keep the k6 scripts and performance report in
[M7-T02](M7-T02-k6-contention-and-load.md). Record only observed contention
results from PostgreSQL integration verification here. Keep the seed focused
on catalogue data and document demo registration and role provisioning on
an isolated development database.

**Status (2026-12-19).** Documentation implemented, independently verified and
approved by the project owner.

**Verification.** All 112 local links and heading anchors across nine documents
resolved. Five sequence diagrams and the system component diagram rendered
successfully and matched the implementation. The independent review confirmed
the physical seat lock order, the distinct Redis and PostgreSQL `503` paths,
the recorded contention results and the worker recovery commands. Docker
Compose configuration validation passed with the Redis profile. Runtime tests
were outside this documentation verification.

## Required artifacts

| Requirement §16 | Repository artifact |
| --- | --- |
| 1. Setup, demo accounts and troubleshooting | [README](../../../README.md), including [demo accounts](../../../README.md#demo-accounts-on-an-isolated-development-database) and [test commands](../../../README.md#quality-commands). |
| 2. Components, module boundaries and consistency | [System design](../../architecture/system-design.md) and the [repository map](../../architecture/project-structure.md). |
| 3. Relationships, constraints, indexes and inventory | [Database design](../../architecture/database-design.md). |
| 4. Reservation states, locking, races and contention evidence | [Reservation and concurrency](../../reservation-and-concurrency.md). The observed outcomes are correctness evidence. There is no measured strategy comparison. |
| 5. Payment lifecycle, verification and idempotency | [Payment and idempotency](../../payment-and-idempotency.md). |
| 6. Operations, observability and recovery | [Operations](../../operations.md), including [payment-scan recovery](../../operations.md#recover-reservation-and-payment-scans), Redis outage behavior and outbox replay. |
| 7. HTTP contract | [OpenAPI YAML](../../architecture/openapi.yaml) and the [M5-T04 verification record](M5-T04-security-and-api-contract.md). |
| 8. k6 and measured performance report | Pending under [M7-T02](M7-T02-k6-contention-and-load.md). The current [recorded results](../../reservation-and-concurrency.md#observed-contention-results) are from the Jest/PostgreSQL harness. |

The five sequence diagrams cover [competing holds](../../reservation-and-concurrency.md#two-customers-request-the-same-seat),
[expiry](../../reservation-and-concurrency.md#scheduled-reservation-expiry),
[successful webhook](../../payment-and-idempotency.md#successful-webhook),
[timeout and late success](../../payment-and-idempotency.md#timeout-followed-by-delayed-success),
and [duplicate webhook delivery](../../payment-and-idempotency.md#duplicate-webhook).

## Correctness evidence

| Critical path | Existing verification record |
| --- | --- |
| One active owner, multi-seat rollback and stale expiry | [M2-T05](M2-T05-reservation-correctness-evidence.md), [M5-T01](M5-T01-redis-cache.md), and [M5-T03](M5-T03-observability-and-health.md). |
| Expiry vs. payment protection and delayed success | [M3-T04](M3-T04-payment-start-and-protection.md) and [M3-T06](M3-T06-payment-application-and-reconciliation.md). |
| Durable receipt, deduplication and application | [M3-T05](M3-T05-webhook-receipt-and-verification.md) and [M3-T06](M3-T06-payment-application-and-reconciliation.md). |
| Ticket validation, outbox retries and worker recovery | [M4 acceptance](../milestones.md#m4--tickets-and-operations). |

The final product checklist remains with the [M7-T03 requirements audit](M7-T03-final-requirements-audit.md).
