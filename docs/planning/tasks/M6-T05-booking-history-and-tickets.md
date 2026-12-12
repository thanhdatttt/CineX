# M6-T05 — View booking history and e-tickets

**Objective.** Let customers open past and current bookings and display issued tickets for admission.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [booking and ticket API](../../architecture/api-design.md), and [booking history and ticket samples](../../UI_reference/).

**Dependencies.** M6-T01, M3-T01, M4-T01.

**Files/modules affected.** Web booking history, booking detail, and QR ticket views.

**Implementation steps.** Show owner-scoped bookings, server-reported status and booking details. Render each issued ticket as a mobile-readable QR pass using its opaque server-provided credential. Keep cancellation and refund actions disabled pending ADR-005.

**Acceptance criteria.** Customers see their own bookings and issued tickets, with an empty state for a new account and a clear message when a ticket is unavailable. Unpaid bookings have no admission QR. The QR payload contains only the opaque ticket credential.
