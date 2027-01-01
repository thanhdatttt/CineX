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

When a customer chooses seats again from an expired hold, the seat map rechecks the API every two seconds for up to 30 seconds while any seats from that hold still appear held. The map stops polling once the API reports those seats are no longer held, even if other customers are holding seats.

**Verification.** Web production build and lint passed. Chromium verified the production build with controlled API responses for showtime handoff, access after sign-in, keyboard selection, the ten-seat limit, replay after reload, server price and expiry, release, inventory conflict, and payment-pending recovery. The seat layout fit widths of 1440, 834, 390, and 320 pixels, with horizontal scrolling contained in the map. The API reservation-state unit suite passed 7 tests. The existing PostgreSQL integration suite passed 79 tests matching `atomic reservations|public showtimes` on a disposable database with all 13 migrations applied.

### Live API verification

Chromium ran the production web build against the CineX API, disposable PostgreSQL with all 13 migrations applied, and Redis. The API used a one-minute hold for this run.

| Scenario | Observed result |
| --- | --- |
| Lost create response | After reload and sign-in, the browser replayed the original request and idempotency key. The API returned the same hold, price, and expiry. |
| Two customers contend for seats | One request returned `201` and the other returned `409 SEAT_UNAVAILABLE`. The losing browser refreshed the map. Its uncontested seat remained selectable. |
| Explicit release | Returning to the seat map made a fresh API request and the released seats were selectable. |
| Expiry before the worker starts | The first map response still showed the expired hold's seat as `HELD`. After the BullMQ worker released it, the same page made it selectable without a reload and stopped polling. A different customer's seat stayed held. |
| Responsive layout | The summary stacked below the map at 390 and 320 pixels. Horizontal scrolling stayed within the map. |
