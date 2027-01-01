# API Design

Use versioned REST conventions if the existing app has none, DTO validation at every write boundary, and application services for domain rules. Follow [ADR-010](decisions/ADR-010-request-validation-boundaries.md): validate at the frontend before sending and validate again at the API boundary before invoking business services. Publish an OpenAPI/Swagger contract with auth, idempotency, errors, and examples. Exact route naming may follow repository conventions; the operations below are required.

## Endpoints and access

| Area | Operations | Access |
|---|---|---|
| Health | `GET /health`, `GET /ready` | Public probes, exempt from rate limits |
| Auth | `POST /auth/register`, `POST /auth/login` | Public; throttled |
| Catalogue | `GET /movies`, `GET /movies/:id`, `GET /cinemas`, `GET /cinemas/:id/showtimes`, `GET /showtimes/:id`, `GET /showtimes/:id/seats` | Public; only published/appropriate data |
| Reservation | `POST /reservations`, `GET /reservations/:id`, `POST /reservations/:id/release` | Customer; owner checked |
| Booking/payment | `POST /bookings`, `GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/payment` | Customer, scoped to owner |
| Booking cancellation | `POST /bookings/:id/cancel` | Customer, scoped to owner |
| Tickets | `GET /tickets/:id` | Customer, scoped to booking owner |
| Cinema staff | `GET /admin/cinemas/:id/staff`, `PUT` and `DELETE /admin/cinemas/:id/staff/:staffId` | Admin |
| Admission | `POST /tickets/validate` | Staff scoped to cinema |
| Admin | List and read movies and cinemas across lifecycle states; create and edit catalogue records, rooms/layouts, showtimes/pricing and vouchers | Admin-only |
| Optional TMDB support | `GET /admin/tmdb/movies?query=...`, `GET /admin/tmdb/movies/:tmdbId`, `POST /admin/movies/import-tmdb` | Admin-only; backend calls TMDB; import persists a CineX-owned movie |
| Payment webhook | `POST /webhooks/mock-payment` | Mock provider signature, 100 KiB body limit and shared quota per source IP. |

`GET /health` checks application liveness. `GET /ready` returns `503` when
PostgreSQL is unavailable and `200` with `status: degraded` when PostgreSQL
responds and configured Redis is unavailable. The response contains dependency
states only and has `Cache-Control: no-store`. The API generates the
`X-Request-Id` UUID for every response and uses that value in error envelopes
and correlated logs. See the [operations guide](../operations.md#health-and-observability).

### Implemented catalogue operations (M1-T03)

- `GET /movies?page=1&limit=20&filter=nowShowing|comingSoon` lists CineX-persisted published movies. `nowShowing` requires a scheduled showtime whose end is in the future; `comingSoon` selects movies with a date-only `releaseDate` after the current UTC date. Without a filter, movies with or without a release date are included. The optional `q` parameter matches a literal substring of the title, case-insensitively, and accepts 1–200 characters after trimming. Results sort by `releaseDate`, title, then ID. `GET /movies/:id` returns only published records.
- `GET /cinemas?page=1&limit=20` and `GET /cinemas/:id` return active CineX cinemas only; listings sort by name then ID.
- `POST /admin/movies`, `PATCH /admin/movies/:id`, and `POST /admin/movies/:id/{publish,unpublish,archive}` manage locally owned movie records. New movies start as drafts.
- `POST /admin/cinemas`, `PATCH /admin/cinemas/:id`, and `POST /admin/cinemas/:id/{activate,deactivate,archive}` manage cinemas. Public responses omit inactive and archived cinemas.
- Catalogue lists return `{ data, meta: { page, limit, total, totalPages } }`; detail and write responses return `{ data }`. DTO validation rejects unknown fields. Invalid UUIDs return 400, missing or non-public records return 404, and authenticated non-admin writes return 403.
- TMDB support is optional and is not required for M1-T03. When `TMDB_API_READ_ACCESS_TOKEN` is configured on the API server, admins can use `GET /admin/tmdb/movies?query=...`, `GET /admin/tmdb/movies/:tmdbId`, and `POST /admin/movies/import-tmdb` with `{ "tmdbId": 123 }` to import or refresh a linked record. Include `movieId` to explicitly link/update a particular CineX movie; its publication status and local showtime/pricing data are preserved. If TMDB omits the runtime during sync, CineX keeps the existing runtime. A new movie still requires a valid runtime. Attempts to overwrite a different TMDB link return `409 CONFLICT`, including concurrent imports. Search/detail routes return candidates only and never persist changes. TMDB credentials are sent only as a server-side bearer token, and TMDB outages or an unset token do not disable manual catalogue management or public CineX reads.
- Imported records retain their TMDB ID and poster/backdrop URLs. Movie metadata remains editable in CineX. Before displaying TMDB-powered data, the application must follow TMDB attribution rules, including the approved TMDB logo and this notice in an About/Credits section: “This product uses the TMDB API but is not endorsed or certified by TMDB.” Commercial use may require a separate TMDB license.

Admin/staff operational reads and writes must also enforce scope on the server. Never rely on frontend route visibility.

Keep TMDB credentials and outbound calls in the backend integration adapter. Search/detail results are candidate data only: importing requires an explicit admin action and creates/updates a persisted CineX movie record. Public `GET /movies` and `GET /movies/:id` read CineX persistence only and must not proxy to TMDB. If TMDB is absent or down, manual admin catalogue operations and public CineX reads remain available.

### Admin catalogue reads (M5-T06)

- `GET /admin/movies` and `GET /admin/cinemas` require `ADMIN`. Both accept `page`, `limit`, and an optional `status`. Movie statuses are `DRAFT`, `PUBLISHED`, and `ARCHIVED`. Cinema statuses are `ACTIVE`, `INACTIVE`, and `ARCHIVED`. Without a status filter, the list includes all statuses.
- Lists use the existing `{ data, meta }` pagination envelope and order by movie title or cinema name, then ID. `GET /admin/movies/:id` and `GET /admin/cinemas/:id` return `{ data }` with persisted editable fields and lifecycle state, including for records hidden from public reads.
- Validate query values and UUIDs with the existing error conventions. Return `404` for a missing record, `401` for an unauthenticated caller, and `403` for an authenticated caller without the admin role.
- Admin reads query PostgreSQL and return `Cache-Control: no-store`. Each list uses one database snapshot for its records and total count. The endpoints work with TMDB disabled. Public movie and cinema reads still apply the published and active visibility rules.

### Implemented room and seat operations (M1-T04)

- Admins list and create rooms at `/admin/cinemas/:cinemaId/rooms` and read, patch, or delete a room at `/admin/rooms/:roomId`. Room responses include `layoutLocked`.
- Admins list and add seats at `/admin/rooms/:roomId/seats` and read, patch, or delete a seat at `/admin/rooms/:roomId/seats/:seatId`. A seat cannot be transferred to another room. A seat requested under the wrong room returns 404.
- Both lists use `page` and `limit`. Rooms sort by name and ID; seats sort by row label and seat number. Room names are unique per cinema. Trimmed row labels are case sensitive, and the pair of row label and seat number is unique per room. New rooms start active; seats default to `STANDARD` and enabled.
- After inventory has been generated, room renames/deletion and adding, deleting, renumbering, relabelling, or changing the type of a seat return `409 ROOM_LAYOUT_LOCKED`. Create a new room for a different layout. Status changes and seat eligibility changes affect future scheduling; existing inventory and booking labels stay intact.
- Deleting a room or seat returns 204. A room must have no seats and no showtime references before deletion. Otherwise, the API returns `409 ROOM_IN_USE` for an unlocked layout.

### Showtime management (M1-T05)

- Admins use `GET /admin/showtimes?page=1&limit=20`, `POST /admin/showtimes`, `PATCH /admin/showtimes/:id`, and `POST /admin/showtimes/:id/cancel`. The listing sorts by start time and ID.
- Create accepts `cinemaId`, `roomId`, `movieId`, `startsAt`, `endsAt`, and `prices` with integer VND amounts for `STANDARD`, `VIP`, and `COUPLE`. Timestamps require an explicit UTC offset. The room must belong to an active cinema, be active, and contain at least one enabled seat. Creation generates one inventory row per enabled seat in the same transaction.
- Updates accept `movieId`, `startsAt`, `endsAt`, and `prices`. A change to movie or time and cancellation are rejected while any seat is held or booked. Price updates affect available seats only. Started, cancelled, or completed showtimes cannot be modified. Showtime room and cinema cannot be changed.
- Writes to the same room serialize using the room lock shared with layout edits. Scheduled and completed screenings block overlapping schedules with `SHOWTIME_TURNOVER_MINUTES` between them, defaulting to 15 minutes. Cancellation leaves inventory and historical records intact. Reservation creation locks the showtime before its inventory rows and checks that it is scheduled and has not started inside its transaction.

### Public showtimes and seat maps (M1-T06)

- `GET /cinemas/:id/showtimes?page=1&limit=20` lists eligible showtimes at an active cinema. The optional `date=YYYY-MM-DD` filters by the screening's start date in the cinema's time zone. Without `date`, any eligible start date is included. Results sort by start time, then ID. An active cinema with no matches returns an empty page.
- `GET /showtimes/:id` returns the showtime's start/end in UTC, its status, movie ID and title, and room and cinema details including the cinema time zone. List entries use the same fields. All three public routes expose only scheduled showtimes that have yet to start, for a published movie at an active cinema. Room status affects future scheduling. Unknown or non-public cinemas/showtimes return 404.
- `GET /showtimes/:id/seats` returns `{ data: { showtimeId, seats } }`. Each seat includes `seatId`, row label, seat number, seat type, `AVAILABLE`/`HELD`/`BOOKED` status, `priceMinor` and `currency`. The map uses the inventory created for that showtime and sorts by row label, then numeric seat number. It excludes reservation, booking, and customer identifiers.
- The seat map reads committed PostgreSQL inventory on each request and uses `Cache-Control: no-store`. Its snapshot can become stale after the read. A hold must lock and revalidate the showtime and inventory in PostgreSQL as specified in M2-T03.

## Request and response rules

The [OpenAPI contract](openapi.yaml) documents the implemented HTTP endpoints,
including health probes, auth and profiles, catalogue and optional TMDB,
showtime and inventory administration, reservations, bookings and payment,
staff assignments, ticket admission and the mock payment webhook.

- `POST /auth/register` returns `202 { "accepted": true }` for a valid request whether or not the normalized email is already registered. The client calls `POST /auth/login` to get tokens.

- The API validates JSON bodies, path parameters, query parameters, and required application headers before invoking business services. Undeclared properties, including nested ones, unexpected query keys, and repeated scalar parameters return `400 VALIDATION_ERROR`. Routes without body fields accept an omitted body or an empty JSON object. Showtime and voucher timestamps include `Z` or a numeric UTC offset.
- Send request bodies as `application/json`. Invalid JSON and non-object bodies return 400, bodies larger than 100 KiB return 413, and unsupported body media types return 415 on routes with body DTOs.
- Integer fields in JSON require numbers; integer path/query values use decimal digits. UUIDs are normalized to lowercase. A movie PATCH may clear nullable metadata with `null`; movie title, runtime, genres, cinema fields, and optional TMDB movie IDs may be omitted but reject `null`.
- Protected routes require a single Bearer authorization header. Missing or invalid credentials return `401 UNAUTHENTICATED`, and insufficient permissions return `403 FORBIDDEN`. Services enforce ownership and scope after authentication. Foreign customer reservations, bookings and tickets return `404 RESOURCE_NOT_FOUND`.
- Reservation creation, booking creation, booking cancellation and payment initiation require one `Idempotency-Key` header of 1–255 visible ASCII characters excluding comma. The principal and operation scope the key. Reusing it with a different normalized request returns `409 IDEMPOTENCY_KEY_REUSED`. Requests blocked by a shared quota return `429 RATE_LIMITED` with `Retry-After`.
- Invalid requests return `{ "error": { "code": "VALIDATION_ERROR", "message": "Request data is invalid.", "requestId": "..." } }`. The same ID is sent in `X-Request-Id`. Error responses omit request values, parser errors, stack traces and database or provider details. A valid TMDB import request can still return `400 TMDB_RUNTIME_REQUIRED` if creating a movie requires runtime metadata that TMDB did not supply.
- Reservation body identifies showtime and seat IDs only; reject duplicate IDs. Server returns reservation ID/status, held seat IDs and authoritative price summary, plus `expiresAt`. A conflict holds none of the requested seats.
- Booking/payment inputs carry reservation or booking reference, voucher code where applicable, and mock scenario selection only where the development simulator exposes it. Client-submitted price, discount, booking-paid status, and redirect results are never trusted.
- Payment initiation returns an attempt/reference and a distinct `PENDING`, `SUCCEEDED`, `FAILED`, or `OUTCOME_UNKNOWN` result. Unknown is recoverable by status/reconciliation and must not be shown as definitive failure.
- Webhook endpoint validates schema/signature, persists receipt and dedupe key before acknowledgement, then processes synchronously or queues it. Duplicate event ID returns successful acknowledgement without repeating effects. Invalid signature/amount/currency cannot mutate domain state.
- Timestamps are ISO-8601 UTC. Amounts are integer minor units or exact decimal with explicit currency. Responses omit secrets, password hashes, private customer data in seat maps, and internal stack/provider details.

### Reservation creation

- Customers call `POST /reservations` with a bearer token, one `Idempotency-Key` header, and `{ "showtimeId": "<uuid>", "seatIds": ["<uuid>"] }`. The body accepts one to ten distinct physical seat IDs. The authenticated principal owns the reservation.
- A `201` response wraps the reservation ID, `ACTIVE` status, showtime ID, sorted seat IDs, `expiresAt`, and `price` with `totalMinor` and `currency` in `data`. The hold expires after the configured duration, measured from PostgreSQL time. Expired active holds touching requested seats can be released atomically during creation. The expiry worker also processes due holds independently of incoming requests.
- Closed showtimes return `409 SHOWTIME_CLOSED`. Unavailable seats and conflicting keys return `409 SEAT_UNAVAILABLE` and `409 IDEMPOTENCY_KEY_REUSED` respectively. Missing showtimes and seats outside the inventory return `404 RESOURCE_NOT_FOUND`. Unsuccessful reservations leave inventory unchanged.
- Reservation creation replays a success or one of its deterministic business errors (`RESOURCE_NOT_FOUND`, `SHOWTIME_CLOSED`, `SEAT_UNAVAILABLE`) for seven days, scoped by customer, operation and key. The seat order does not change the fingerprint. Clients retry the original operation only within this window. The API accepts an automatic payment reconciliation timeout of 1–10079 minutes to keep it shorter than the replay window. A key can start a new operation after its replay window. A successful replay returns the original expiry and price. Request validation errors occur before the key is recorded. A transient failure rolls back the transaction so a retry with the same key can execute again.

### Reservation detail and release

- `GET /reservations/:id` returns the customer's reservation in `{ data }` with `id`, `showtimeId`, `status`, `seatIds`, `expiresAt`, and `price` (`totalMinor` and `currency`). Scope the lookup by reservation ID and authenticated customer. Absent and other customers' reservations use the same `404 RESOURCE_NOT_FOUND` response.
- Detail is read-only and reports an `ACTIVE` hold at or past its expiry as effectively `EXPIRED` using database time, even before expiry processing updates inventory. A `PAYMENT_PENDING` hold retains that status past the original `expiresAt`. Clients use detail to recover current hold state after reload or an idempotent creation replay.
- `POST /reservations/:id/release` applies the same owner scope and releases only an unexpired `ACTIVE` hold. Return the reservation detail shape with status `CANCELLED` after release, including on a retry after successful release. Return `409 RESERVATION_EXPIRED` when an active hold has expired or already has status `EXPIRED`. Reject other ineligible states with `409` and preserve inventory. The release response describes the reservation rather than current seat-map availability.

### Booking creation and history

- Customers call `POST /bookings` with a bearer token, one `Idempotency-Key` header and `{ "reservationId": "<uuid>" }`. The body also accepts the optional `voucherCode`. Undeclared fields, including client prices and discounts, return `400 VALIDATION_ERROR`.
- A `201` response returns booking detail in `{ data }` with `id`, `reservationId`, `showtimeId`, `status`, `createdAt`, `price`, `items`, and `payment: null`. The price includes integer VND `subtotalMinor`, `totalMinor` and `currency`. Items contain `id`, `seatId`, `priceMinor` and `currency`. The subtotal comes from reservation item snapshots. The total is the subtotal minus any server-calculated voucher discount. Booking items and the total retain those prices after changes to the catalogue or inventory.
- Creation returns `PENDING_PAYMENT`. The reservation remains `ACTIVE` under its original expiry and its inventory remains held by the reservation. Missing and other customers' reservations both return `404 RESOURCE_NOT_FOUND`. Expired holds return `409 RESERVATION_EXPIRED`, other inactive holds return `409 CONFLICT`, a closed showtime returns `409 SHOWTIME_CLOSED`, and lost inventory returns `409 SEAT_UNAVAILABLE`.
- Booking creation uses the seven-day PostgreSQL replay window, scoped by customer and the `booking.create` operation. The same key and normalized reservation ID and voucher code replay the original response or deterministic business error, even if the hold later expires or quota becomes available. Changing the reservation or adding, removing, or changing the normalized voucher code with that key returns `409 IDEMPOTENCY_KEY_REUSED`. A fresh key cannot create a second booking for the same active reservation and returns `409 BOOKING_ALREADY_EXISTS`.
- `GET /bookings` returns only the authenticated customer's bookings, newest first, with `page` (default 1), `limit` (default 20, maximum 100), and pagination metadata. Each summary contains `id`, `reservationId`, `showtimeId`, `status`, `createdAt` and `price` with `totalMinor` and `currency`. `GET /bookings/:id` returns current booking detail and uses the same `404 RESOURCE_NOT_FOUND` for missing and other customers' bookings.

### Voucher application and management

- A voucher applies to one booking. Customers enter a code of up to 64 characters. The API trims surrounding whitespace and compares the normalized code without regard to case. All customers and showtimes can use a valid code within its active window and configured total usage limit. The window includes its start and excludes its end. The subtotal before discount must meet the minimum spend.
- Fixed discounts apply in whole VND. Percentage discounts are calculated on the seat subtotal and rounded down to the nearest đồng. Apply the configured cap to either discount type, then cap the discount at the subtotal. A discounted booking may total `0 VND` and starts at `PENDING_PAYMENT`. A booking with a voucher includes `price.discountMinor` and `voucher.rule` in creation and detail responses. The rule is the snapshot stored at redemption.
- Unknown codes return `404 VOUCHER_NOT_FOUND`. Disabled, not-yet-valid, or expired codes return `409 VOUCHER_INACTIVE`. An unmet minimum returns `409 VOUCHER_MINIMUM_SPEND`. A fully used voucher returns `409 VOUCHER_EXHAUSTED`. An unsuccessful booking consumes no use.
- Booking creation consumes a use in the booking transaction. Pre-payment release, processed expiry, and definitive payment failure that releases the hold each restore the use once in the inventory transaction. An unknown result preserves the quota and still-owned seats, including after the original expiry and reconciliation deadline. The booking retains its historical price and rule snapshot after quota restoration.
- Admins create vouchers with `POST /admin/vouchers`, list them with paginated `GET /admin/vouchers`, inspect them with `GET /admin/vouchers/:id`, and edit them with `PATCH /admin/vouchers/:id`. Definitions have `code`, `discountType` (`FIXED_AMOUNT` or `PERCENTAGE`), `discountValue`, optional `maxDiscountMinor`, `minimumSpendMinor`, optional `usageLimit`, `startsAt`, `endsAt`, and `isActive`. Set the cap or usage limit to `null` to remove it. Dates require a UTC offset. Set `isActive: false` to disable a voucher while retaining its history.
- Admin input rejects an invalid window with `400 INVALID_VOUCHER_WINDOW` and a percentage over 100 with `400 INVALID_VOUCHER_DISCOUNT`. Duplicate normalized codes return `409 VOUCHER_CODE_EXISTS`. Lowering a limit below current usage returns `409 VOUCHER_LIMIT_BELOW_USAGE`. Usage count is server-managed.

### Start booking payment

- Customers call `POST /bookings/:id/payment` with a bearer token, one `Idempotency-Key` header, and a JSON object. Send `{}` for the default. With the mock enabled in development/test, the optional `scenario` accepts `SUCCESS`, `FAILED`, `TIMEOUT`, `DELAYED`, `DUPLICATE`, or `INVALID`. The server reads the amount and currency from the booking snapshot.
- A `201` response wraps the attempt in `{ data }` with `id`, `bookingId`, `provider`, `providerReference`, `status`, `amountMinor`, `currency`, and `reconciliationDeadline`. The attempt start status is `PENDING`, `OUTCOME_UNKNOWN`, `SUCCEEDED`, or `FAILED`. It describes the stored result of the initiation call. The worker applies the final result separately from the initiation response.
- A booking with `0 VND` records a server-verified `SUCCEEDED` start result with provider `internal`. It requires no gateway call or webhook. A non-default mock scenario on this path returns `400 MOCK_SCENARIO_NOT_APPLICABLE`. Booking and seats follow the same ownership checks and confirmation transaction as a paid booking.
- Missing and foreign bookings return `404 RESOURCE_NOT_FOUND`. An expired hold returns `409 RESERVATION_EXPIRED`, a closed showtime returns `409 SHOWTIME_CLOSED`, and missing or lost held seats return `409 SEAT_UNAVAILABLE`. An unsupported or inconsistent stored total returns `409 PAYMENT_TOTAL_INVALID`. A different key on a booking with an existing attempt, or any other ineligible state, returns `409 PAYMENT_NOT_STARTABLE`. An unavailable positive-amount mock returns `503 PAYMENT_GATEWAY_UNAVAILABLE` before changing the reservation.
- Repeating the same key, booking ID and normalized scenario replays the original initiation result. Changing the booking ID or scenario returns `409 IDEMPOTENCY_KEY_REUSED`. A concurrent repeat can return `409 IDEMPOTENCY_IN_PROGRESS` until the attempt records its result. A timeout or invalid provider result returns `OUTCOME_UNKNOWN`. A repeat can recover an interrupted dispatch as unknown after the five-second gateway wait expires. These paths keep the active payment's seats protected.

### Mock payment webhook receipt

- `POST /webhooks/mock-payment` accepts uncompressed UTF-8 JSON up to 100 KiB, with one `X-Mock-Payment-Signature` header. The header contains the 64-character hexadecimal HMAC-SHA256 of the original request bytes. The endpoint uses mock signing configuration for development or test.
- The signed object contains exactly `provider` (`mock`), `providerEventId`, `providerReference`, `bookingId`, `amountMinor` (a nonnegative decimal integer string), `currency`, `status` (`SUCCEEDED` or `FAILED`), and UTC `occurredAt` in the format emitted by the mock. CineX matches the provider, reference, booking, amount, and currency to the stored payment attempt.
- A matched event returns `200 { "received": true }` after PostgreSQL commits the receipt. Repeated delivery of its event ID returns the same acknowledgement. A scheduled worker applies the committed receipt separately.
- Invalid signatures return `401 WEBHOOK_SIGNATURE_INVALID`, invalid signed payloads return `400 WEBHOOK_PAYLOAD_INVALID`, and signed events that do not match a stored attempt return `400 WEBHOOK_PAYMENT_MISMATCH`. Rejected requests that reach signature validation retain a reason and payload digest for deduplicated quarantine. They never reserve a provider event ID. Oversized bodies return `413`, unsupported media or content encoding returns `415`, and absent mock configuration returns `503 PAYMENT_GATEWAY_UNAVAILABLE`.

### Booking detail and payment status

- Booking detail returns its booking `status` separately from `payment`. Before the first attempt, `payment` is `null`. Otherwise, it contains the latest persisted attempt's `id`, client-facing `status`, and `reconciliation` marker. `PENDING` awaits a result, `OUTCOME_UNKNOWN` awaits authoritative reconciliation, `FAILED` indicates definitive failure, and `SUCCEEDED` records verified success from the provider or from the internal no-charge flow.
- The `reconciliation` marker is `null` during ordinary processing or after ordinary success or failure. `MANUAL_REVIEW_REQUIRED` marks an attempt still unresolved at its deadline or an unfulfillable no-charge result. `COMPENSATION_REQUIRED` marks a verified positive payment that cannot be fulfilled. The UI shows confirmation only when booking `status` is `CONFIRMED`.
- Definitive failure for a protected booking sets it to `PAYMENT_FAILED`, expires the reservation, releases its still-held seats, and restores the voucher use once. A late failure leaves an accepted success intact.
- The reconciliation deadline escalates unresolved outcomes to `MANUAL_REVIEW_REQUIRED` and preserves the seats and voucher quota held by the payment. Verified results can still resolve these attempts. Booking detail returns the persisted status and is read-only.

### Booking cancellation

- Customers call `POST /bookings/:id/cancel` with `Idempotency-Key` and a JSON
  body containing `reason` (1–500 characters after trimming). Non-owned and
  missing bookings both return `404 RESOURCE_NOT_FOUND`. Only the customer
  role can call the endpoint.
- The booking must be confirmed, the showtime must be scheduled, and no ticket
  may have been admitted. Cancellation is allowed through exactly 60 minutes
  before the showtime starts. Ineligible requests return
  `409 CANCELLATION_NOT_ALLOWED`. See [ADR-005](decisions/ADR-005-cancellation-and-refunds.md).
- Success returns HTTP 200 with `data` containing `bookingId`, `status`
  (`CANCELLED`), `cancelledAt`, the stored `reason`, and `refund`
  (`amountMinor`, `currency`, `status`). Paid orders have status
  `SIMULATED_REFUNDED` for the full amount actually paid. Zero-VND orders
  have status `NOT_REQUIRED`. The same record appears as `cancellation`
  on owner-scoped booking detail. The payment still reports its original
  verified outcome.
- The same key and normalized request replay the result. Reusing the key
  for a different booking or reason returns `409 IDEMPOTENCY_KEY_REUSED`.
  A new key for an already cancelled booking returns its original result.
  Seats, tickets and voucher usage change only once.

### Booking tickets

- Owner-scoped `GET /bookings/:id` returns a `tickets` array of issued references containing `id`, `bookingItemId`, and `status`. Before issuance the array is empty. New booking creation responses include `tickets: []`. Replays preserve the original response, which can omit this field for pre-M4 requests. Only ticket detail exposes the QR credential.
- `GET /tickets/:id` returns ticket detail to the booking owner, with `id`, `bookingItemId`, `status` and the opaque `qrPayload` for a `VALID` ticket on a confirmed booking. Return `qrPayload: null` for other ticket states or ineligible bookings. The QR payload contains no personal data. Absent tickets and tickets belonging to other customers use the same `404 RESOURCE_NOT_FOUND` response. Ticket detail uses `Cache-Control: private, no-store`.

### Staff assignments and admission

- Admins list assignments with `GET /admin/cinemas/:id/staff`. The response contains `data: [{ staffId }]` ordered by staff UUID and the usual pagination `meta`.
- Admins use `PUT /admin/cinemas/:id/staff/:staffId` to assign an existing active staff member, and `DELETE` on the same path to revoke that assignment. Both accept no body and return 204 on success, including repeats. Missing cinemas and ineligible PUT targets return 404. Each assignment is independent of the user's other cinemas.
- Only staff can call `POST /tickets/validate`. The JSON body requires `cinemaId` (UUID) and `qrPayload` (the exact 64 lowercase hexadecimal characters from ticket detail). The server derives staff identity from authentication. Invalid fields return 400. Missing authentication returns 401. Wrong roles, missing assignments and tickets from a different cinema return 403, even when the employee works at both cinemas. A well-formed unknown credential at an assigned cinema returns 404.
- A successful scan returns HTTP 200 with `{ data: { id, status: "ADMITTED", admittedAt } }` using the ticket ID and UTC timestamp. Only a `VALID` ticket on a `CONFIRMED` booking for a `SCHEDULED` showtime qualifies. The admission interval is `[startsAt − 30 minutes, startsAt + 15 minutes)` by PostgreSQL time.
- In-scope scans of admitted tickets return `409 TICKET_ALREADY_USED`. Other ineligible states return `409 TICKET_INVALID`. An otherwise eligible ticket outside the interval returns `409 ADMISSION_WINDOW_CLOSED`. Rejected scans leave the original audit intact. See the [OpenAPI contract](openapi.yaml).

## Idempotency and errors

Require `Idempotency-Key` on reservation creation, booking/payment initiation, and cancellation/refund mutations where retries can repeat effects. Scope to principal + operation; persist request fingerprint, in-progress/completed state, result/resource reference, and retention longer than retry/reconciliation windows. Concurrent same-key requests converge. Same key with different body returns 409 `IDEMPOTENCY_KEY_REUSED` and does not execute.

Reservation creation, booking creation and cancellation, and payment initiation retry once if PostgreSQL transaction acquisition times out before the operation starts. Each acquisition attempt waits up to 10 seconds. If both attempts time out, the API returns `503 SERVICE_UNAVAILABLE`. The client can retry with the original idempotency key and payload.

Use one error body, for example `{ "error": { "code": "SEAT_UNAVAILABLE", "message": "...", "requestId": "..." } }`. Map validation to 400, unauthenticated to 401, forbidden to 403, missing resource to 404, business/idempotency conflict to 409, and throttling to 429 with `Retry-After`. Include codes: `UNAUTHENTICATED`, `FORBIDDEN`, `RESOURCE_NOT_FOUND`, `VALIDATION_ERROR`, `SEAT_UNAVAILABLE`, `RESERVATION_EXPIRED`, `RESERVATION_NOT_OWNED`, `IDEMPOTENCY_KEY_REUSED`, `PAYMENT_OUTCOME_UNKNOWN`, `PAYMENT_FAILED`, `SHOWTIME_CLOSED`, `CANCELLATION_NOT_ALLOWED`, and `RATE_LIMITED`.

## Cache and limits

Public movie, cinema and showtime lists and details can be cached for up to 30 seconds when Redis is configured. Committed catalogue, schedule and price changes invalidate the shared cache generation. The API reads PostgreSQL when Redis is unavailable. Seat-map responses continue to use committed PostgreSQL snapshots, including the latest prices and seat states at the time of the query. A reservation command always revalidates against PostgreSQL. See [catalogue cache operations](../operations.md#catalogue-cache).

Shared Redis quotas apply across API instances. With Redis unavailable, public
catalogue requests continue and the scoped sensitive routes return `503 SERVICE_UNAVAILABLE`
with `Retry-After`. Over-quota requests return `429 RATE_LIMITED` and a
`Retry-After` header. Rate-limited retries can be sent again with their original
idempotency key. See [rate-limit operations](../operations.md#shared-rate-limits)
for the endpoint matrix and default quotas.
