# M3-T05 — Persist and verify payment webhooks

**Objective.** Durably receive provider events and reject invalid or duplicate callbacks safely.

**Requirements references.** `requirements.md` §6.8–6.9, §9.3, §10; API/security design; ADR-004.

**Dependencies.** M3-T03, M3-T04, M1-T01.

**Files/modules affected.** `webhooks`, `payments`; receipt schema, endpoint, signature/schema validators and tests.

**Implementation steps.** Limit payload size; verify signature and fields; insert unique provider event ID and receipt before acknowledgement; quarantine invalid/mismatched events; acknowledge duplicate durable IDs without repeating application.

**Acceptance criteria.** Invalid signature or amount/currency/reference cannot mutate payment/booking; duplicate event is acknowledged and stored/applied once; receipt survives process restart.

**Status.** Implemented, verified, and approved on 2026-12-15.

**Implementation.** The endpoint verifies the HMAC on the original request
bytes, validates an allowlisted event schema, and matches the reference,
booking, amount, and currency to the stored attempt. It acknowledges after
PostgreSQL commits one `RECEIVED` record per provider event ID. Quarantine
stores only the rejection reason and body digest under a separate unique
key. A rejected delivery cannot occupy an authentic event ID. The
[M3-T06 worker](M3-T06-payment-application-and-reconciliation.md) applies
accepted receipts after they are stored.

**Verification.** `npm test` passed all 57 unit tests.
`NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed all
134 HTTP tests using disposable PostgreSQL 18 and Redis 7. The six webhook
tests cover concurrent duplicate delivery, invalid signatures, signed
malformed payloads, field mismatches, size limits, commit-before-ack, and
redelivery to a fresh app instance. A separate smoke check delivered the
same event to two sequential API processes and found the same durable
receipt ID and timestamp after restart.

Typecheck, build, web lint and API ESLint excluding generated Prisma
files passed. Prisma schema validation, deployment of all eight migrations,
and the schema diff passed. The OpenAPI YAML parsed successfully. The
existing Prisma PostgreSQL driver deprecation warning also appeared
during the full E2E run.
