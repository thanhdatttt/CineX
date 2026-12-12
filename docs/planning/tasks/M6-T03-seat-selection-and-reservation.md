# M6-T03 — Select seats and manage a reservation

**Objective.** Let customers hold and release selected seats and recover if availability changes or the hold expires.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [reservation API](../../architecture/api-design.md#reservation-creation), and [seat-selection reference](../../UI_reference/seat_selection_booking_aura_cinemas/).

**Dependencies.** M6-T02, M2-T03, M2-T04.

**Files/modules affected.** Web seat map, reservation route, and reservation API client.

**Implementation steps.** Build a responsive seat map with an accessible legend for available, held, and booked seats. Validate the selected seats against the API input contract. Submit with an idempotency key and reuse it when retrying the same request. Show the server's held seats, price, and expiry countdown. Support explicit release and refresh the seat map after conflict, release, or expiry.

**Acceptance criteria.** Only selectable seats can be submitted and one submission shows one server-confirmed hold. A seat conflict refreshes availability and lets the customer select again. Release and expiry return the customer to seat selection, and the countdown uses the server expiry time.
