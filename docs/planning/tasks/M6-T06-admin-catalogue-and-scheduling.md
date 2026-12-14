# M6-T06 — Manage the catalogue and cinema schedules

**Objective.** Let admins manage movies, cinemas, rooms, seating layouts, showtimes, and supported pricing through CineX APIs.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [catalogue and scheduling API](../../architecture/api-design.md), and [Cinematic Prestige](../../UI_reference/cinematic_prestige/DESIGN.md).

**Dependencies.** M6-T01, M1-T03, M1-T04, M1-T05, M5-T08.

**Files/modules affected.** Web admin routes, forms, and catalogue and scheduling API client.

**Implementation steps.** Use the [admin catalogue read APIs](../../architecture/api-design.md#admin-catalogue-reads-planned-m5-t08) to list and reopen movies and cinemas by status. Build forms and actions for supported manual catalogue and scheduling operations. Validate input before requests and display field, authorization, and conflict errors. Explain how to schedule against a new layout when existing showtime inventory makes a layout immutable.

**Acceptance criteria.** Admins can complete supported catalogue and scheduling operations and reopen persisted records, including draft movies and inactive cinemas, after a reload. Invalid form data is blocked before submission. Unauthorized access and protected layout edits receive actionable feedback. Manual flows work with TMDB disabled.
