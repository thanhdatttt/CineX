# M5-T06 — Expose admin-only catalogue reads

**Objective.** Let admins find and reopen existing movies and cinemas across their lifecycle states, including records hidden from public catalogue reads.

**Requirements references.** [Admin role and catalogue requirements](../../requirements.md), [admin catalogue read contract](../../architecture/api-design.md#admin-catalogue-reads-m5-t06), and [ADR-010](../../architecture/decisions/ADR-010-request-validation-boundaries.md).

**Dependencies.** M1-T03.

**Files/modules affected.** `movies`, `cinemas`, admin read DTOs/controllers, OpenAPI, and API integration tests.

**Implementation steps.** Add admin-only paginated lists and detail reads for movies and cinemas. Support the existing status values and a stable default order. Return persisted fields supported by the existing edit endpoints. Validate pagination, status filters, and IDs at the API boundary, and document the endpoints in OpenAPI when implemented.

**Acceptance criteria.** Admins can find and reopen draft and archived movies and inactive and archived cinemas after reloading. Pagination is stable. Invalid input, missing records, and unauthenticated or non-admin callers get documented responses. Public reads retain their existing visibility rules. Admin reads work with TMDB disabled.

**Status (2026-12-19).** Implemented, independently verified and approved by
the project owner.

**Verification coverage.** The [PostgreSQL HTTP suite](../../../apps/api/test/rooms-postgres.e2e-spec.ts)
covers all four reads, status filters, equal-title and equal-name pagination,
detail reloads after lifecycle writes, public visibility, and the `400`, `401`,
`403` and `404` cases. The admin and public reads are exercised with the TMDB
token unset. See the [OpenAPI contract](../../architecture/openapi.yaml).

**Verification.** All 84 unit tests and 178 E2E tests passed with no skips on
disposable PostgreSQL 18.7 and Redis 7.4.12. API and web lint, typecheck, build,
Prisma validation, all 13 migrations and Docker Compose validation passed.
The OpenAPI schema resolved all 505 references. All 66 operations across 51
paths matched the router, and all 42 representative runtime responses matched
the contract. With TMDB disabled, repeated admin reads returned current
PostgreSQL records with `Cache-Control: no-store`. A warmed public Redis cache
was invalidated by lifecycle writes, and hidden records remained invisible
to public callers.
