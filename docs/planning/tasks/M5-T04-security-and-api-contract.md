# M5-T04 — Harden API contract and security boundaries

**Objective.** Publish consistent API documentation and verify input, authorization, errors, and secret-handling rules.

**Requirements references.** `requirements.md` §9–10, §12.4; API/security design; ADR-010.

**Dependencies.** M1-T02, M1-T06, M2-T03, M3-T05, M4-T02.

**Files/modules affected.** Shared API validation/error handling; OpenAPI/Swagger setup; security integration tests.

**Implementation steps.** Validate and normalize body, path, query and relevant headers before invoking application services; reject invalid/unknown fields; standardize `400 VALIDATION_ERROR` and error envelope/codes; document auth and idempotency; enforce body limits and safe SQL; audit ownership, role/scope, proxy trust, webhook signature and log redaction.

**Acceptance criteria.** OpenAPI describes supported endpoints, constraints and errors; malformed requests are rejected before business services run; unauthenticated/forbidden/invalid/conflict/throttled cases map correctly; security tests prove ownership and scope checks; no stack/secret leakage.

**Decision (2026-12-19).** Publish the API contract as the existing
[OpenAPI YAML](../../architecture/openapi.yaml) in the repository.

**Status (2026-12-19).** Implemented, independently verified and approved by
the project owner.

| Acceptance criterion | Implementation and test references |
| --- | --- |
| Document endpoints, constraints, authentication and errors | [OpenAPI contract](../../architecture/openapi.yaml) and [API rules](../../architecture/api-design.md#request-and-response-rules) document response shapes, bearer auth, idempotency, limits and the shared error envelope. |
| Reject malformed input before feature services | [Request boundary tests](../../../apps/api/test/request-validation.e2e-spec.ts) cover malformed body, path and query and confirm invalid nested price fields and timestamps without an offset do not reach the showtime service. The PostgreSQL suite covers invalid and repeated idempotency headers and webhook transport limits. |
| Apply documented authorization, validation, conflict and throttle outcomes | [Authorization tests](../../../apps/api/src/auth/authorization.spec.ts) cover token claims and live roles. The [PostgreSQL integration suite](../../../apps/api/test/rooms-postgres.e2e-spec.ts) covers customer ownership, cinema-scoped staff admission and duplicate or conflicting operations. The [Redis HTTP suite](../../../apps/api/test/rate-limit.e2e-spec.ts) covers `429`, `Retry-After` and proxy trust. |
| Keep secrets and internal diagnostics out of responses and logs | The request tests assert a correlated sanitized error and redacted logs. The PostgreSQL suite checks rejected webhook persistence and worker failure diagnostics. See [security design](../../architecture/security-design.md#input-secrets-and-payment-events) for signing, body limits and parameterized access. |

**Verification.** All 84 unit tests and 174 E2E tests passed with no skips on
disposable PostgreSQL 18.7 and Redis 7.4.12. Lint, typecheck, builds, Prisma
validation, all 13 migrations and Docker Compose validation passed. OpenAPI
schema validation resolved 481 references, and all 62 operations across 51
paths matched the NestJS router. All 26 representative runtime responses
matched the contract, including `GET /` returning `text/plain; charset=utf-8`
with the greeting body and a valid `X-Request-Id`.
