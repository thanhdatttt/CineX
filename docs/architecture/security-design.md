# Security Design

Apply security in NestJS guards/interceptors and domain services. Every protected endpoint checks both role and resource scope; UI hiding is not authorization. Request validation follows [ADR-010](decisions/ADR-010-request-validation-boundaries.md): the frontend validates before sending for usability, and the API independently validates before business services run.

## Identity, roles, and ownership

Only admins can grant or revoke cinema assignments for existing staff. Each
scan rechecks the active staff account and assignment in PostgreSQL before
ticket lookup. The selected cinema must also match the scheduled room. Never
log or echo the scanned QR payload. Only a successful scan records the staff
ID and time on the ticket. See [staff assignments and admission](api-design.md#staff-assignments-and-admission).

- Hash passwords with a modern password hashing function and never return or log hashes. Normalize email before uniqueness checks. Login errors/throttles must not reveal whether an account exists.
- M1-T02 uses Node `scrypt` with a fresh 16-byte salt and constant-time hash comparison. Registration always creates `CUSTOMER`; role changes are not accepted from request bodies. Access JWTs use HS256 with a required 32-byte secret, `cinex-api` issuer, `cinex-client` audience, a 10-minute default lifetime, and a configurable maximum of 24 hours. Refresh tokens are random 256-bit opaque values with a 7-day default lifetime; only SHA-256 hashes are stored in `refresh_tokens`.
- `POST /auth/refresh` atomically revokes the presented token and issues its replacement in the same token family. A replay of a revoked token revokes every still-active token in that family. `POST /auth/logout` revokes the family represented by its refresh token; already-issued access tokens remain valid only until their short expiry.
- `POST /auth/register` acknowledges new and existing emails identically and issues tokens only through a separate login. Refresh rotation, replay revocation, and logout serialize on the PostgreSQL token family so a concurrently issued replacement cannot escape revocation.
- `JwtAuthGuard` validates the bearer token and requires a UUID subject and expiry before querying PostgreSQL. It loads the user's current status and role for each protected request. Missing, malformed, and expired credentials, and tokens for inactive or unknown users receive 401. `RolesGuard` returns 403 for authenticated users without the route's required role. `UsersService` separately enforces owner-or-admin access before reading a profile.
- Issue bounded-expiry JWTs; validate signature, expiry, issuer/audience when configured, and reject malformed tokens. Return 401 for invalid/missing identity and 403 for an authenticated identity without permission.
- Customer can access only their own reservations, bookings, and tickets. Admin alone manages catalogue/layout/showtime/pricing/vouchers. Staff ticket validation is restricted to assigned cinema scope. Check ownership in the service query/update, not only by trusting a client ID or controller guard.
- Ticket QR contains an opaque, unguessable unique token, not a sequential ID or personal data. Validate booking status, ticket status, showtime/admission window, and staff scope; atomically consume it once and record actor/time. Cancelled/unpaid bookings cannot produce valid admissions.

## Rate limiting

A shared NestJS interceptor applies atomic Redis sliding-window quotas.
Protected routes authenticate and check roles before the interceptor uses
the authenticated principal for rate limiting. Route policies use keyed identity
digests, and proxy trust is restricted to explicitly configured addresses.
Login uses the same cooldown behavior for nonexistent accounts and incorrect
passwords. Reservations have independent per-user and per-IP quotas.

Requests over quota return `429 RATE_LIMITED` and `Retry-After`. Following
[ADR-006](decisions/ADR-006-redis-rate-limit-outage-policy.md), Redis failures
return a retryable `503` on scoped authentication and sensitive write routes.
Public catalogue reads continue. Each API instance aggregates decision counts
by policy without recording raw identities. See [rate-limit operations](../operations.md#shared-rate-limits)
for route coverage, defaults and proxy setup. Rate limiting leaves resource
authorization, payment signature verification and idempotency in their existing paths.

## Input, secrets, and payment events

- Validate and normalize request data at the HTTP boundary before calling an application service or entering a business workflow. Cover body, path, query, and relevant headers. Reject unknown fields and malformed values with the standard validation error. Check keys that DTO conversion may discard before converting root and nested data. Bound JSON and raw webhook bodies to 100 KiB. Parameterize SQL values in Prisma queries.
- Frontend forms validate user input before sending requests and show field errors, but client checks are only usability aids. The API independently validates every request; never rely on frontend validation for security or correctness. Business services also enforce domain rules, authorization, and current database state after structural validation passes.
- Store secrets only in environment/secret configuration; `.env.example` has placeholders, including a placeholder Neon `DATABASE_URL`. Do not commit actual `.env` files or JWT, Neon database connection string, Redis, or mock-gateway secrets; ensure `.env` is Git-ignored. Fail startup clearly when required values are missing.
- The M3 webhook requires one HMAC-SHA256 signature over the original bytes of an uncompressed JSON body up to 100 KiB. The API compares the signature in constant time, validates the signed schema and matches provider reference, booking, amount and currency to the persisted attempt. It commits verified receipts before acknowledging them. Quarantine retains only the rejection reason and body digest as payload, under a key separate from authentic event IDs. See [the webhook contract](api-design.md#mock-payment-webhook-receipt).
- The mock gateway and its signing configuration are restricted to development and test. The server applies verified receipts, authoritative mock lookup results, and trusted internal zero-VND attempts. Booking detail is owner-scoped and only exposes the attempt ID, state and reconciliation marker for payment.
- Return generic safe errors. Never expose stack traces, SQL, secrets, provider credentials, password/token values, or sensitive payment payload fields in logs or responses.

## Audit and monitoring

Attach request/correlation IDs to logs. Record auditable state transitions with actor, timestamp, and outcome where relevant (reservation release, payment application, cancellation/refund, ticket admission). Monitor auth denials, webhook signature failures, rate-limit decisions/Redis errors, and abnormal contention; aggregate or redact personal identifiers.
