# M6-T05 — View booking history and e-tickets

**Objective.** Let customers open past and current bookings and display issued tickets for admission.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [booking tickets API](../../architecture/api-design.md#booking-tickets-planned-m4-t01), and [booking history and ticket samples](../../UI_reference/).

**Dependencies.** M6-T01, M3-T01, M4-T01.

**Files/modules affected.** Web booking history, booking detail, and QR ticket views.

**Implementation steps.** Use `GET /bookings` for history and read the `tickets` list from `GET /bookings/:id`. Open each issued ticket via `GET /tickets/:id` and use its opaque credential for the mobile QR pass. Show a recoverable waiting state if the booking is confirmed and ticket issuance is pending. Keep cancellation and refund actions disabled pending ADR-005.

**Acceptance criteria.** Customers see their own bookings and issued tickets, with an empty state for a new account and a clear message when a ticket is unavailable. Unpaid bookings have no admission QR. The QR payload contains only the opaque ticket credential.
