# M1-T02 — Implement identity and access control

**Objective.** Provide registration/login and server-enforced customer, staff, and admin identity boundaries.

**Requirements references.** `requirements.md` §2.1, §6.1, §10; security design; ADR-001.

**Dependencies.** M1-T01, M0-T03.

**Files/modules affected.** `auth`, `users`; guards, DTOs, auth integration tests.

**Implementation steps.** Normalize unique email; hash passwords; issue/validate bounded JWTs; implement role guards and service-level resource ownership primitives; use generic login errors and redact credentials.

**Acceptance criteria.** Registration/login work; malformed/expired tokens return 401; authenticated role violations return 403; passwords and hashes stay out of responses and logs; access and refresh tokens are returned only by the session endpoints that issue them and stay out of logs. Tests cover ownership enforcement primitives.

**Acceptance evidence (2026-12-10).** Valid registrations return the same `202` acknowledgment for new and existing emails. Login issues tokens separately. HTTP and unit tests cover normalized email, caller-supplied roles, invalid credentials and tokens, authorization and profile ownership. A PostgreSQL HTTP regression overlaps logout with refresh rotation and verifies the replacement token is rejected after logout.
