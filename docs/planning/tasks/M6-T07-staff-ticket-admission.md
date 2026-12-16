# M6-T07 — Validate tickets at admission

**Objective.** Let cinema staff submit a ticket credential and see the admission decision.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [ticket API](../../architecture/api-design.md), and [Cinematic Prestige](../../UI_reference/cinematic_prestige/DESIGN.md).

**Dependencies.** M6-T01, M4-T02.

**Files/modules affected.** Web staff ticket scan and result view and ticket validation API client.

**Implementation steps.** Select the cinema on duty, capture the opaque credential from the ticket QR, validate the input format, and submit both `cinemaId` and `qrPayload` to the [admission endpoint](../../architecture/api-design.md#staff-assignments-and-admission). Display server-returned decisions and allow staff to proceed to the next ticket.

**Acceptance criteria.** Staff can validate a ticket through the API. Valid first admission, already used, invalid, and out-of-scope tickets show distinct results. A repeated validation displays the server's already-used decision.
