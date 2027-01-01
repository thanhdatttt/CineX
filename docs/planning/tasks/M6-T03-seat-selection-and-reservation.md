# M6-T03 — Select seats and manage a reservation

**Objective.** Let customers hold and release selected seats and recover if availability changes or the hold expires.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [reservation creation API](../../architecture/api-design.md#reservation-creation), and [reservation detail and release API](../../architecture/api-design.md#reservation-detail-and-release).

**Dependencies.** M6-T02, M2-T03, M2-T04.

**Files/modules affected.** Web seat map, reservation route, and reservation API client.

**Implementation steps.** Build a responsive seat map with an accessible legend for available, held, and booked seats. Validate seat selection and reuse the idempotency key for retries of the same create request. Show the server's held seats, price, and expiry countdown. Reload current hold state through reservation detail when reopening the reservation, use the release endpoint for explicit release, and refresh the seat map after conflict, release, or expiry.

**Acceptance criteria.** Only selectable seats can be submitted and retrying one submission shows one server-confirmed hold. A reopened hold uses the server's current state and original expiry. Conflict, release, and expiry return the customer to refreshed seat selection. A payment-pending reservation follows its payment status when the original hold deadline passes.

**Implementation.** Selecting a public showtime links to `/showtimes/:id/seats`. The layout follows the [seat selection reference](../../UI/seat_selection/code.html) with chair icons, a status legend, a horizontally scrollable seat map, and a booking summary. Guests can preview the map and return to the same route after signing in. Customers can hold up to ten available physical seats at a time. The client keeps the original request and idempotency key in the current browser tab until the outcome can be confirmed.

VIP chairs carry a diamond marker in every state. Available VIP chairs have a distinct purple background and a matching legend entry.

The hold opens at `/reservations/:id`. The client reads its current status, price, and expiry from the API. Customers can release an active hold or return to a refreshed seat map after release, expiry, or failure. The payment-pending view reads the reservation's status after the original hold deadline. Checkout and payment initiation are covered by M6-T04.

**Verification.** Web production build and lint passed. Chromium verified the production build with controlled API responses for showtime handoff, access after sign-in, keyboard selection, the ten-seat limit, replay after reload, server price and expiry, release, inventory conflict, and payment-pending recovery. The seat layout fit widths of 1440, 834, 390, and 320 pixels, with horizontal scrolling contained in the map. The API reservation-state unit suite passed 7 tests. The existing PostgreSQL integration suite passed 79 tests matching `atomic reservations|public showtimes` on a disposable database with all 13 migrations applied.
