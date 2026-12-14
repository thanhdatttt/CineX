# M4-T01 — Issue one opaque ticket per confirmed booking item

**Objective.** Create durable admission credentials only for confirmed sales.

**Requirements references.** `requirements.md` §6.10, §7.4, §12.2 scenario 10; security design; ADR-004.

**Dependencies.** M3-T01, M3-T06.

**Files/modules affected.** `tickets`, payment application transaction or durable event consumer, booking detail response, OpenAPI, and tests.

**Implementation steps.** Use the confirmed booking and booked seats established by M3-T06. Generate a unique opaque QR credential and bind one ticket to each booking item. Integrate issuance into the confirmation transaction or persist ticket-issuance work in that transaction for an idempotent consumer. Add the owner-scoped ticket list to booking detail and expose the credential through ticket detail per the [ticket contract](../../architecture/api-design.md#booking-tickets-planned-m4-t01).

**Acceptance criteria.** Duplicate payment handling creates exactly one ticket per confirmed item. Booking detail returns an empty ticket list until issuance and gives the owner the references needed to open issued tickets. Booking and ticket reads reject other customers, and the opaque QR credential contains no personal data.
