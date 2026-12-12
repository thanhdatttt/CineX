# M5-T08 — Expose admin-only catalogue reads

**Objective.** Let admins find and reopen existing movies and cinemas across their lifecycle states, including records hidden from public catalogue reads.

**Requirements references.** [Admin role and catalogue requirements](../../requirements.md), [admin catalogue read contract](../../architecture/api-design.md#admin-catalogue-reads-planned-m5-t08), and [ADR-010](../../architecture/decisions/ADR-010-request-validation-boundaries.md).

**Dependencies.** M1-T03.

**Files/modules affected.** `movies`, `cinemas`, admin read DTOs/controllers, OpenAPI, and API integration tests.

**Implementation steps.** Add admin-only paginated lists and detail reads for movies and cinemas. Support the existing status values and a stable default order. Return persisted fields supported by the existing edit endpoints. Validate pagination, status filters, and IDs at the API boundary, and document the endpoints in OpenAPI when implemented.

**Acceptance criteria.** Admins can find and reopen draft and archived movies and inactive and archived cinemas after reloading. Pagination is stable. Invalid input, missing records, and unauthenticated or non-admin callers get documented responses. Public reads retain their existing visibility rules. Admin reads work with TMDB disabled.
