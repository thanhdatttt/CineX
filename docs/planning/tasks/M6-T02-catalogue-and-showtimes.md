# M6-T02 — Browse movies, cinemas, and showtimes

**Objective.** Let visitors discover movies and reach a public showtime from the catalogue.

**Status.** Implemented in `679bf15`. The production web build passed browser checks with controlled API responses. See the verification section for the remaining Docker API check.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements) and [public catalogue API](../../architecture/api-design.md).

**Dependencies.** M6-T01, M1-T06.

**Files/modules affected.** Web home, movie listing and detail, cinema and showtime selection.

**Implementation steps.** Read catalogue and showtimes from CineX, use supported filters and pagination, and display showtime dates and times in the cinema's time zone. Carry the selected showtime into the seat-selection route when it is available.

**Acceptance criteria.** Signed-out visitors can browse published films and active cinemas, open a movie detail, and select an eligible showtime. Loading, empty results, and unavailable showtimes have clear messages and a way to continue browsing. Public data comes from CineX even when optional TMDB support is disabled.

## Implemented flow

- **Home** uses the CineX catalogue for separate Now Showing and Coming Soon sections. **Xem tất cả** opens the corresponding filter on `/movies`. The hero rotates through up to four now-showing films, supports direct slide selection, pauses on hover or keyboard focus, and honors reduced motion. A trailer opens in the provider's player when available. The cinema section shows up to three active locations in API order and loads showtimes and seat prices on demand. Promotions shows an empty state until public offers are available.
- **Movie listing** at `/movies` uses the [responsive header](../../UI/DESIGN.md#home-and-movie-listing-header), shared with the home page. The listing requests CineX API pages for the selected category and title search, then applies genre filters, title or release-date sorting, and display pagination.
- **Movie detail** at `/movies/:id` shows CineX movie metadata, synopsis, and trailer when available. Director and cast are outside the agreed scope.
- **Showtime selection** lets visitors choose a cinema and date, see movie-specific times in the cinema's local time zone, and preview prices in VND. The web app rechecks the chosen showtime through its public detail endpoint and offers recovery when it is unavailable. **Chọn ghế** opens `/showtimes/:id/seats`, where [M6-T03](M6-T03-seat-selection-and-reservation.md) handles seat selection and holds.

## Verification

- Web build, lint, and 17 API unit tests for movie and cinema reads passed. Chrome checked the production web build with controlled API responses for search, genre, sort, pagination, detail, cinema and date selection, cinema-local time, seat prices, retry, missing movies, and unavailable showtimes. The movie listing and detail fit at 1440, 834, 390, and 320 pixels without horizontal overflow.
- A later Chromium regression check with controlled API responses confirmed the handoff from movie detail to seat selection and VND prices across the home page, movie detail, and reservation flow.
- The request `GET /movies?q=Điểm+Mù` previously returned HTTP 400 on the running Docker API. Title search still needs a retest against the running API to confirm the deployed behavior.
