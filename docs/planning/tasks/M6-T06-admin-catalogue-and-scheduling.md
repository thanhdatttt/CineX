# M6-T06 — Manage the catalogue and cinema schedules

**Objective.** Let admins manage movies, cinemas, rooms, seating layouts, showtimes, and supported pricing through CineX APIs.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [catalogue and scheduling API](../../architecture/api-design.md), and [Cinematic Prestige](../../UI_reference/cinematic_prestige/DESIGN.md).

**Dependencies.** M6-T01, M1-T03, M1-T04, M1-T05.

**Files/modules affected.** Web admin routes, forms, and catalogue and scheduling API client.

**Implementation steps.** Build forms and actions for supported manual catalogue and scheduling operations. Validate input before requests and display field, authorization, and conflict errors. Explain how to schedule against a new layout when existing showtime inventory makes a layout immutable.

**Acceptance criteria.** Admins can complete supported catalogue and scheduling operations and see their persisted results. Invalid form data is blocked before submission. Unauthorized access and protected layout edits receive actionable feedback. Manual flows work with TMDB disabled.
