# M6-T04 — Check out and follow payment status

**Objective.** Let customers turn a valid reservation into a booking, apply a voucher, and follow the server-reported payment result.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [booking and payment API](../../architecture/api-design.md), and [checkout reference](../../UI_reference/checkout_payment_aura_cinemas/).

**Dependencies.** M6-T03, M3-T01, M3-T02, M3-T03, M3-T04, M3-T06.

**Files/modules affected.** Web checkout, booking summary, voucher field, and payment result.

**Implementation steps.** Display server-priced seats, voucher results, totals, and VND amounts. Submit booking and payment requests according to the API's validation and idempotency rules. Provide the mock payment flow through supported development/test controls. Refresh the server booking state after payment initiation or return and provide a recovery path for expiry and unresolved outcomes.

**Acceptance criteria.** Checkout shows authoritative totals and actionable voucher errors. It distinguishes pending or unknown payment from failure, shows success only when the server confirms it, and keeps status recovery available after the original seat hold expires while payment is unresolved.
