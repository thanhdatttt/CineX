# M5-T06 — Harden API contract and security boundaries

**Objective.** Publish consistent API documentation and verify input, authorization, errors, and secret-handling rules.

**Requirements references.** `requirements.md` §9–10, §12.4; API/security design; ADR-010.

**Dependencies.** M1-T02, M1-T06, M2-T03, M3-T05, M4-T02.

**Files/modules affected.** Shared API validation/error handling; OpenAPI/Swagger setup; security integration tests.

**Implementation steps.** Validate and normalize body, path, query and relevant headers before invoking application services; reject invalid/unknown fields; standardize `400 VALIDATION_ERROR` and error envelope/codes; document auth and idempotency; enforce body limits and safe SQL; audit ownership, role/scope, proxy trust, webhook signature and log redaction.

**Acceptance criteria.** OpenAPI describes supported endpoints, constraints and errors; malformed requests are rejected before business services run; unauthenticated/forbidden/invalid/conflict/throttled cases map correctly; security tests prove ownership and scope checks; no stack/secret leakage.

**Current evidence.** The [OpenAPI contract](../../architecture/openapi.yaml)
includes the implemented reservation, booking, voucher and payment routes,
including the signed webhook. See the HTTP boundary tests in
`apps/api/test/request-validation.e2e-spec.ts` and the
[M3 acceptance record](../milestones.md#m3--booking-and-payment) for
idempotency, resource ownership and webhook verification. Cinema-scoped staff
operations and shared rate limiting remain dependencies for the broader audit.
