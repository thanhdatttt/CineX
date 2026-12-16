# M3-T02 — Add transactional voucher redemption

**Objective.** Validate vouchers and enforce redemption limits under concurrency.

**Requirements references.** `requirements.md` §4, §6.7, §7.4, §12.2 scenario 15.

**Dependencies.** M3-T01, M1-T02.

**Files/modules affected.** `vouchers`, `bookings`; schema, admin API, calculator and PostgreSQL tests.

**Implementation steps.** Implement code/window/eligibility/minimum-spend checks; redeem quota atomically with booking; persist redemption and applied-rule snapshot; use integer/exact arithmetic.

**Acceptance criteria.** Client cannot choose discount amount; one final quota use cannot be concurrently redeemed twice; historical booking discount remains stable; invalid vouchers have documented errors.

**Status.** Implemented, verified, and approved on 2026-12-14.

**Decisions.** Vouchers apply to any customer and showtime under a global limit. Codes are trimmed and compared case-insensitively. Percentage discounts round down in VND, and the configured cap applies to both discount types. The final total may be zero. Creating a booking consumes one use. A pre-payment release or processed expiry restores the use once and leaves the historical discount intact.

**Payment follow-up.** [M3-T06](M3-T06-payment-application-and-reconciliation.md)
also restores the use on definitive payment failure when it releases the
protected hold. Unknown outcomes preserve the use.

**Evidence.** The PostgreSQL HTTP tests under `transactional voucher redemption` cover admin authorization and edits, normalized code uniqueness, server-only discount calculation, historical rules, integer rounding, both discount caps, zero totals, invalid voucher errors, and replay. Independent customers on different showtimes competed for the final voucher use. Exactly one booking, one redemption and one increment were persisted. Separate tests cover hold expiry while waiting for the voucher lock, duplicate release, background expiry, seat reclaim and protection of payment-pending uses.

- `npm test` passed all 47 unit tests.
- `NODE_OPTIONS=--experimental-vm-modules npm run test:e2e` passed all 122 HTTP tests, including nine new voucher tests, with disposable PostgreSQL 18 and Redis 7 on loopback selected via the README test environment variables.
- `npm run typecheck`, `npm run build`, web lint and API ESLint excluding generated Prisma files passed.
- `prisma validate` passed. `prisma migrate deploy` applied all six migrations to the isolated test database, and `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` reported no difference.
