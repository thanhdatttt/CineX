# M4-T04 — Resolve and implement cancellation/refund policy

**Objective.** Enable cancellation only under an explicit product-approved rule.

**Requirements references.** `requirements.md` §6.7, §6.11, §12.2 scenario 18; ADR-005.

**Dependencies.** M3-T06, M4-T01. Product decision must be recorded in ADR-005 before implementation.

**Files/modules affected.** ADR-005; `bookings`, `payments`, `tickets`, `inventory`; API and integration tests.

**Implementation steps.** Record cutoff, refund amount, fee/voucher treatment and seat-release timing; implement atomic owner/state/cutoff check; simulate refund outcome; invalidate ticket eligibility; persist actor/reason/outcome and idempotency result.

**Acceptance criteria.** No policy is invented in code; cutoff and refund behavior match accepted ADR; repeated cancellation creates no duplicate refund; cancelled tickets fail admission; seats release only when policy allows.

**Policy (2026-12-16).** The project owner approved
[ADR-005](../../architecture/decisions/ADR-005-cancellation-and-refunds.md).
The cutoff is inclusive at 60 minutes before showtime. Cancellation is for
the whole confirmed booking, with no admitted ticket. Refund the full amount
paid without a cancellation fee, record no refund for a zero-VND order and
restore any voucher use once. Release seats in the same transaction.

**Status (2026-12-16).** Implemented, retested after independent review,
and approved by the project owner.

**Verification.** The initial review found that converting PostgreSQL time to
JavaScript before the cutoff comparison discarded microseconds. It also found
a room/showtime lock inversion between admission and admin scheduling. The
cutoff comparison now runs in PostgreSQL and admission locks the room before
the showtime and ticket.

The [PostgreSQL regression tests](../../../apps/api/test/rooms-postgres.e2e-spec.ts)
verify the exact inclusive cutoff and timestamps one microsecond on either
side. The lock test holds the admin room lock, waits for admission to block,
and verifies that the admin transaction can still lock the showtime and that
admission succeeds after release. The suite also covers ownership, concurrent
retries, refunds for paid and zero-VND bookings, voucher restoration, ticket
invalidation, seat reuse and rollback on lost seat ownership.

`npm test` passed 77 unit tests. `npm run test:e2e` with
`NODE_OPTIONS=--experimental-vm-modules` passed 161 E2E tests on disposable
PostgreSQL 18 and Redis 7. All 238 tests passed without skips. Prisma
validation passed, all 13 migrations applied and the schema diff was empty.
API and web builds, type checks and lint passed. Prettier passed for the
affected TypeScript files.
