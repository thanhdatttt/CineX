# M6-T03 — Select seats and manage a reservation

**Objective.** Let customers hold and release selected seats and recover if availability changes or the hold expires.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [reservation creation API](../../architecture/api-design.md#reservation-creation), [reservation detail and release API](../../architecture/api-design.md#reservation-detail-and-release-planned-m2-t04), and [seat-selection reference](../../UI_reference/seat_selection_booking_aura_cinemas/).

**Dependencies.** M6-T02, M2-T03, M2-T04.

**Files/modules affected.** Web seat map, reservation route, and reservation API client.

**Implementation steps.** Build a responsive seat map with an accessible legend for available, held, and booked seats. Validate seat selection and reuse the idempotency key for retries of the same create request. Show the server's held seats, price, and expiry countdown. Reload current hold state through reservation detail when reopening the reservation, use the release endpoint for explicit release, and refresh the seat map after conflict, release, or expiry.

**Acceptance criteria.** Only selectable seats can be submitted and retrying one submission shows one server-confirmed hold. A reopened hold uses the server's current state and original expiry. Conflict, release, and expiry return the customer to refreshed seat selection. A payment-pending reservation follows its payment status when the original hold deadline passes.
