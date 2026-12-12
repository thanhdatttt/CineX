# M6-T02 — Browse movies, cinemas, and showtimes

**Objective.** Let visitors discover movies and reach a public showtime from the catalogue.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [public catalogue API](../../architecture/api-design.md), and [UI references](../../UI_reference/).

**Dependencies.** M6-T01, M1-T06.

**Files/modules affected.** Web home, movie listing and detail, cinema and showtime selection.

**Implementation steps.** Use the home, movie detail, and quick booking samples for layout guidance. Read catalogue and showtimes from CineX, use supported filters and pagination, and display showtime dates and times in the cinema's time zone. Carry the selected showtime into the seat-selection route when it is available.

**Acceptance criteria.** Signed-out visitors can browse published films and active cinemas, open a movie detail, and select an eligible showtime. Loading, empty results, and unavailable showtimes have clear messages and a way to continue browsing. Public data comes from CineX even when optional TMDB support is disabled.
