# M6-T02 — Browse movies, cinemas, and showtimes

**Objective.** Let visitors discover movies and reach a public showtime from the catalogue.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements) and [public catalogue API](../../architecture/api-design.md).

**Dependencies.** M6-T01, M1-T06.

**Files/modules affected.** Web home, movie listing and detail, cinema and showtime selection.

**Implementation steps.** Read catalogue and showtimes from CineX, use supported filters and pagination, and display showtime dates and times in the cinema's time zone. Carry the selected showtime into the seat-selection route when it is available.

**Acceptance criteria.** Signed-out visitors can browse published films and active cinemas, open a movie detail, and select an eligible showtime. Loading, empty results, and unavailable showtimes have clear messages and a way to continue browsing. Public data comes from CineX even when optional TMDB support is disabled.

**Header navigation.** The home and movie listing pages share the [responsive header](../../UI/DESIGN.md#home-and-movie-listing-header). Use the search form on `/movies` to search by title. Visitors can reach the listing via **Xem tất cả** in either movie section on the home page.

**Homepage scope.** The public home page uses the CineX catalogue for separate Now Showing and Coming Soon sections that link to the corresponding filters on `/movies`. The listing supports title search and pagination. The hero rotates through up to four now-showing films, with pagination for direct selection. Rotation pauses on hover or keyboard focus and is disabled when reduced motion is preferred. When available, the trailer opens in the provider’s player. The cinema section shows up to three active locations in API order and loads upcoming showtimes and their seat prices on demand. Promotions shows an empty state until public offers are available. Movie detail and showtime selection remain part of the wider task.

**Implementation evidence (2026-12-25).** The public listing adds genre filters and sorting by title or release date. It reads the API pages for the current category and title query before applying genre, sorting, and display pagination. The public detail at `/movies/:id` shows CineX movie metadata, synopsis, and trailer. Visitors can choose a cinema and date, select a movie-specific showtime in the cinema's time zone, and preview prices. Selecting a showtime checks the public detail endpoint and offers recovery if the showtime is unavailable. Director and cast were excluded from this frontend slice by the project owner. The selected showtime now links to the seat-selection route implemented in [M6-T03](M6-T03-seat-selection-and-reservation.md).

The web build and lint passed, along with 17 API unit tests for movie and cinema reads. Chrome verified the production web build with controlled API responses for search, genre, sort, pagination, detail, cinema and date selection, cinema-local time, seat prices, retry, missing movies, and unavailable showtimes. Both pages fit at 1440, 834, 390, and 320 pixels without horizontal overflow.
