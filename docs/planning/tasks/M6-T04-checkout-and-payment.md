# M6-T04 — Check out and follow payment status

**Objective.** Let customers turn a valid reservation into a booking, apply a voucher, and follow the server-reported payment result.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [booking detail and payment status API](../../architecture/api-design.md#booking-detail-and-payment-status-planned-m3-t01-and-m3-t06), and [checkout reference](../../UI_reference/checkout_payment_aura_cinemas/).

**Dependencies.** M6-T03, M3-T01, M3-T02, M3-T03, M3-T04, M3-T06.

**Files/modules affected.** Web checkout, booking summary, voucher field, and payment result.

**Implementation steps.** Display server-priced seats, voucher results, totals, and VND amounts. Submit booking and payment requests according to the API's validation and idempotency rules. Provide the mock payment flow through supported development/test controls. Read the latest payment attempt and booking status from `GET /bookings/:id` after initiation, return, or reload to recover from expiry and unresolved outcomes.

**Acceptance criteria.** Checkout shows authoritative totals and actionable voucher errors. Pending, unknown, and failed attempts stay distinct after reload. The UI shows booking confirmation only when the server reports a confirmed booking and can resume reading status after the original hold expires while payment remains unresolved.
