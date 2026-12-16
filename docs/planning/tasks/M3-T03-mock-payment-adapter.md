# M3-T03 — Build mock payment gateway adapter

**Objective.** Simulate required gateway outcomes behind a provider-neutral interface.

**Requirements references.** `requirements.md` §6.8; system/API design; ADR-001, ADR-003.

**Dependencies.** M0-T03, M3-T01.

**Files/modules affected.** `payments`; gateway interface and mock adapter/configuration/unit tests.

**Implementation steps.** Model success, definitive failure, timeout/unknown, delayed result, duplicate event and invalid event/signature; generate provider references and signed events; keep external call outside database transaction.

**Acceptance criteria.** All six scenarios are controllable in development/test; timeout is represented as unknown; signature verification uses constant-time comparison; adapter can be replaced without changing booking rules.

**Implementation.** The internal mock adapter implements the provider-neutral
`PaymentGateway` start and lookup contract. The caller supplies the attempt
ID, booking ID, amount, currency, and original submission timestamp.
The mock derives a stable provider reference from the attempt ID. The
same attempt, scenario, and configuration reconstruct the same outcome
and signed event after restart. Payment initiation persists the scenario and
timing settings for worker lookup after restart.

| Scenario | Start | Authoritative lookup and mock events |
| --- | --- | --- |
| `SUCCESS` | `SUCCEEDED` | Success and one signed event |
| `FAILED` | `FAILED` | Definitive failure and one signed event |
| `TIMEOUT` | `OUTCOME_UNKNOWN` | Unknown until the configured delay elapses, then success and a signed event. With `never`, the outcome stays unknown and no event is emitted. |
| `DELAYED` | `PENDING` | Success and one signed event once the delay elapses |
| `DUPLICATE` | `SUCCEEDED` | Success and two copies of the same signed event, including the same event ID |
| `INVALID` | `PENDING` | The outcome stays pending and the generated event has an invalid signature |

The adapter exposes due events for a backend caller to deliver. It signs
the exact UTF-8 JSON bytes with HMAC-SHA256 and encodes the signature as
64 hex characters. Verify the raw bytes before decoding the payload.
The event carries `provider`, `providerReference`, `providerEventId`,
`bookingId`, `amountMinor` (a decimal string for exact integer VND),
`currency`, `status`, and `occurredAt`. Receipt persistence, matching
against the payment attempt, and application are documented in
[M3-T05](M3-T05-webhook-receipt-and-verification.md) and
[M3-T06](M3-T06-payment-application-and-reconciliation.md).

**Status.** Implemented, verified, and approved on 2026-12-15.

**Verification.** `npm test` passed all 57 unit tests, including 10 new
tests for the six mock scenarios, delayed and unresolved timeouts,
repeatable events, signature validation, and development/test configuration.
API typecheck and build passed. ESLint passed for `src/config.ts` and
`src/payments/*.ts`. This adapter was verified without a database.
