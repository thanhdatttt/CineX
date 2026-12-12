# M3-T06 — Apply payment once and reconcile delayed outcomes

**Objective.** Confirm valid payments exactly once or record a safe compensation/reconciliation outcome.

**Requirements references.** `requirements.md` §5.3–5.5, §6.8–6.9, §7.4, §12.2 scenarios 9–14; system/database design; ADR-003, ADR-004.

**Dependencies.** M3-T04, M3-T05.

**Files/modules affected.** `payments`, `bookings`, `reservations`, `inventory`, booking detail response, OpenAPI, and integration tests.

**Implementation steps.** Validate provider reference, amount, currency, and legal transition. Atomically apply success once while the reservation still owns the seats, preserve accepted success against late failure, and record lost-ownership success for compensation or manual review. Persist confirmed booking with booked seats as the handoff to M4-T01. Expose the latest attempt through owner-scoped booking detail per the [payment status contract](../../architecture/api-design.md#booking-detail-and-payment-status-planned-m3-t01-and-m3-t06).

**Acceptance criteria.** Duplicate success has one effect, invalid or mismatched callbacks cannot confirm a booking, and late success cannot take another owner's seats. Payment-pending survives the hold deadline and delayed success follows ADR-003. Booking detail distinguishes pending, unknown, and definitive failure after reload. Integration tests cover race outcomes.
