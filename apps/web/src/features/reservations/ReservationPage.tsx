import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../../shared/lib/http'
import { formatVnd } from '../../shared/lib/money'
import { navigate } from '../../shared/lib/navigation'
import { Link } from '../../shared/ui/Link'
import { useAuthSession } from '../auth'
import { homeQueries, screeningLabel } from '../home/catalogue'
import { MovieImage } from '../home/catalogue-ui'
import { imageUrl, movieApi, movieIdIsValid, type MovieShowtime } from '../home/home-api'
import { loadHoldAttempt, newHoldAttempt, saveHoldAttempt, type HoldAttempt } from './hold-attempt'
import { reservationApi, reservationPath, seatPath, type Reservation, type Seat } from './reservation-api'
import { SeatGrid } from './SeatGrid'
import './reservation.css'

const seatLimit = 10
const expiryRefreshIntervalMs = 2000
const expiryRefreshWindowMs = 30_000

type ExpiryRecovery = Pick<Reservation, 'showtimeId' | 'seatIds'> & { refreshUntil: number }

function signInHref(path: string) {
  return `/login?${new URLSearchParams({ returnTo: path })}`
}

function changeShowtimeHref(showtime?: MovieShowtime) {
  return showtime ? `/movies/${encodeURIComponent(showtime.movie.id)}#movie-showtimes` : '/movies'
}

function useScreening(showtimeId: string) {
  return useQuery({
    queryKey: ['movies', 'showtime', showtimeId],
    queryFn: ({ signal }) => movieApi.showtime(showtimeId, signal),
    staleTime: 0,
  })
}

function useSeats(showtimeId: string, expiryRecovery?: ExpiryRecovery) {
  return useQuery({
    queryKey: ['reservation-seat-map', showtimeId],
    queryFn: ({ signal }) => reservationApi.seatMap(showtimeId, signal),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (!expiryRecovery || Date.now() >= expiryRecovery.refreshUntil) return false
      if (state.error instanceof ApiError && state.error.status === 404) return false
      // Reservation detail can report EXPIRED before the worker releases its seats.
      const stillHeld = state.data?.some((seat) =>
        seat.status === 'HELD' && expiryRecovery.seatIds.includes(seat.seatId),
      )
      return stillHeld !== false ? expiryRefreshIntervalMs : false
    },
  })
}

function ScreeningSummary({ showtime, children }: { showtime: MovieShowtime; children: ReactNode }) {
  const movie = useQuery({
    queryKey: ['movies', 'detail', showtime.movie.id],
    queryFn: ({ signal }) => movieApi.detail(showtime.movie.id, signal),
  })
  const poster = imageUrl(movie.data?.posterUrl)

  return (
    <aside className="seat-panel seat-summary" aria-label="Tóm tắt suất chiếu">
      <div className="seat-summary-movie">
        {poster && <MovieImage src={poster} />}
        <div>
          <h2>{showtime.movie.title}</h2>
          <p>{[showtime.room.cinema.name, showtime.room.name, movie.data?.ageRating].filter(Boolean).join(' · ')}</p>
          <time dateTime={showtime.startsAt}>{screeningLabel(showtime)}</time>
        </div>
      </div>
      {children}
    </aside>
  )
}

function SeatPicker({ showtimeId, expiryRecovery }: { showtimeId: string; expiryRecovery?: ExpiryRecovery }) {
  const screening = useScreening(showtimeId)
  const seats = useSeats(showtimeId, expiryRecovery)
  const session = useAuthSession()
  const storageKey = `cinex:hold:${session?.user.id ?? 'guest'}:${showtimeId}`
  const [attempt, setAttempt] = useState(() => loadHoldAttempt(storageKey))
  const [selection, setSelection] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const selected = seats.data?.filter((seat) => seat.status === 'AVAILABLE' && selection.includes(seat.seatId)) ?? []
  const create = useMutation({
    mutationFn: ({ pending, token }: { pending: HoldAttempt; token: string }) =>
      reservationApi.create(showtimeId, pending.seatIds, token, pending.key),
    onSuccess: (hold) => {
      void homeQueries.invalidateQueries({ queryKey: ['reservation-seat-map', showtimeId] })
      if (window.location.pathname === seatPath(showtimeId)) {
        saveHoldAttempt(storageKey)
        navigate(reservationPath(hold.id), true)
      }
    },
    onError: async (error) => {
      if (error instanceof ApiError && [400, 404, 409].includes(error.status)) {
        saveHoldAttempt(storageKey)
        setAttempt(undefined)
        setSelection([])
        setMessage(error.code === 'SEAT_UNAVAILABLE'
          ? 'Một hoặc nhiều ghế vừa hết chỗ. Hãy chọn lại trên sơ đồ đã cập nhật.'
          : 'Không thể giữ ghế cho lựa chọn này. Hãy kiểm tra lại suất chiếu và ghế.')
        await Promise.all([seats.refetch(), screening.refetch()])
        return
      }
      setMessage('Chưa xác nhận được kết quả giữ ghế. Thử lại để kiểm tra cùng yêu cầu.')
    },
  })

  function toggle(id: string) {
    if (selection.includes(id)) {
      setSelection(selected.filter((seat) => seat.seatId !== id).map((seat) => seat.seatId))
    } else if (selected.length < seatLimit) {
      setSelection([...selected.map((seat) => seat.seatId), id])
    } else {
      setMessage(`Bạn có thể chọn tối đa ${seatLimit} ghế.`)
      return
    }
    setMessage('')
  }

  function hold() {
    if (!session || session.user.role !== 'CUSTOMER' || create.isPending) return
    if (!attempt && (seats.isFetching || seats.isError || !selected.length || selected.length > seatLimit)) return
    const pending = attempt ?? newHoldAttempt(selected.map(({ seatId }) => seatId))
    setMessage('')
    setAttempt(pending)
    saveHoldAttempt(storageKey, pending)
    create.mutate({ pending, token: session.accessToken })
  }

  const unavailable = [screening.error, seats.error].some((error) => error instanceof ApiError && error.status === 404)
  const draftSeats = attempt ? attempt.seatIds : selected.map(({ seatId }) => seatId)

  if ((!screening.data || !seats.data || unavailable) && !attempt) {
    return (
      <section className="seat-panel seat-notice" aria-labelledby="seat-title">
        <h1 id="seat-title">Chọn ghế</h1>
        <p role="status">{unavailable ? 'Suất chiếu này không còn khả dụng.'
          : screening.isError || seats.isError ? 'Không thể tải sơ đồ ghế.' : 'Đang tải sơ đồ ghế…'}</p>
        {(screening.isError || seats.isError) && (
          <div className="seat-actions">
            <Link className="home-button" href={changeShowtimeHref(screening.data)}>Đổi suất chiếu</Link>
            {!unavailable && <button type="button" className="home-button" onClick={() => { void seats.refetch(); void screening.refetch() }}>Thử lại</button>}
          </div>
        )}
      </section>
    )
  }

  const actions = (
    <>
      {message && <p role="status" className="seat-message">{message}</p>}
      {!session ? (
        <Link className="home-button home-button-primary" href={signInHref(seatPath(showtimeId))}>Đăng nhập để giữ ghế</Link>
      ) : session.user.role !== 'CUSTOMER' ? (
        <p className="seat-message">Chỉ tài khoản khách hàng có thể giữ ghế.</p>
      ) : (
        <button
          className="home-button home-button-primary"
          type="button"
          onClick={hold}
          disabled={create.isPending || (!attempt && (!selected.length || seats.isFetching || seats.isError))}
        >
          {create.isPending ? 'Đang xác nhận…' : attempt ? 'Thử lại yêu cầu giữ ghế' : 'Giữ ghế'}
        </button>
      )}
    </>
  )

  return (
    <div className="seat-flow">
      <FlowNav back={changeShowtimeHref(screening.data)} />
      <div className="seat-layout">
        <section className="seat-panel" aria-labelledby="seat-title">
          <h1 id="seat-title">Chọn ghế</h1>
          <p className="seat-muted">Chọn tối đa {seatLimit} ghế cho suất chiếu này.</p>
          {seats.isError && !unavailable && <p className="seat-message" role="status">Không thể cập nhật sơ đồ. <button type="button" className="home-text-action" onClick={() => void seats.refetch()}>Thử lại</button></p>}
          {seats.data?.length ? (
            <SeatGrid seats={seats.data} selected={draftSeats} locked={Boolean(attempt) || create.isPending || unavailable || seats.isError} onToggle={toggle} />
          ) : <p className="seat-muted" role="status">Chưa có sơ đồ ghế cho suất này.</p>}
        </section>
        {screening.data ? (
          <ScreeningSummary showtime={screening.data}>
            <SeatSummary ids={draftSeats} seats={seats.data} total={attempt ? undefined : selected.reduce((sum, seat) => sum + seat.priceMinor, 0)} />
            {attempt && !create.isPending && !message && <p className="seat-message" role="status">Có yêu cầu giữ ghế chưa được xác nhận.</p>}
            {actions}
          </ScreeningSummary>
        ) : <aside className="seat-panel seat-summary" aria-label="Yêu cầu giữ ghế">{actions}</aside>}
      </div>
    </div>
  )
}

function FlowNav({ back }: { back: string }) {
  return (
    <nav className="seat-flow-nav" aria-label="Các bước đặt vé">
      <Link className="home-text-action" href={back}>← Đổi suất chiếu</Link>
      <ol>
        <li>Suất chiếu</li><li aria-current="step">Chọn ghế</li><li>Thanh toán</li><li>Vé điện tử</li>
      </ol>
    </nav>
  )
}

function SeatSummary({ ids, seats, total }: { ids: string[]; seats?: Seat[]; total?: number }) {
  const labels = seats?.filter(({ seatId }) => ids.includes(seatId)).map((seat) => `${seat.rowLabel}${seat.seatNumber}`) ?? []
  return (
    <>
      <div className="seat-chips">
        <p>{ids.length ? `${ids.length} ghế` : 'Chưa chọn ghế'}</p>
        {labels.length > 0 && <ul aria-label="Số ghế">{labels.map((label) => <li key={label}>{label}</li>)}</ul>}
      </div>
      {total !== undefined && <div className="seat-total"><span>Tổng tiền</span><strong>{formatVnd(total)}</strong></div>}
    </>
  )
}

const holdStatus: Record<Reservation['status'], string> = {
  ACTIVE: 'Đang giữ ghế',
  PAYMENT_PENDING: 'Đang chờ kết quả thanh toán',
  CONFIRMED: 'Đặt vé đã được xác nhận',
  EXPIRED: 'Đã hết thời gian giữ ghế',
  CANCELLED: 'Đã bỏ giữ ghế',
  FAILED: 'Không thể hoàn tất đặt vé',
}

function ActiveCountdown({ expiresAt, onElapsed }: { expiresAt: string; onElapsed: () => void }) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000))
  const elapsed = seconds === 0
  useEffect(() => {
    if (elapsed) onElapsed()
  }, [elapsed, onElapsed])

  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <div className="seat-countdown">
      <span>{elapsed ? 'Đang kiểm tra thời hạn giữ ghế' : 'Thời gian giữ ghế còn lại'}</span>
      {!elapsed && <output role="timer" aria-label="Thời gian giữ ghế còn lại">{time}</output>}
    </div>
  )
}

function HoldDetails({ hold, checking, refresh, release, releasing, releaseError, onExpiredReselect }: {
  hold: Reservation
  checking: boolean
  refresh: () => void
  release: () => void
  releasing: boolean
  releaseError: boolean
  onExpiredReselect: (hold: Reservation) => void
}) {
  const screening = useScreening(hold.showtimeId)
  const seats = useSeats(hold.showtimeId)
  const { status } = hold
  const canReselect = status === 'CANCELLED' || status === 'EXPIRED' || status === 'FAILED'
  const statusContent = (
    <>
      <SeatSummary ids={hold.seatIds} seats={seats.data} total={hold.price.totalMinor} />
      {releaseError && <p role="status" className="seat-message">Chưa xác nhận được việc bỏ giữ ghế. Hãy thử lại.</p>}
      {status === 'ACTIVE' && (
        <button type="button" className="home-button" onClick={release} disabled={releasing || checking}>
          {releasing ? 'Đang kiểm tra…' : 'Bỏ giữ ghế'}
        </button>
      )}
      {canReselect && (
        <Link
          className="home-button home-button-primary"
          href={seatPath(hold.showtimeId)}
          onClick={status === 'EXPIRED' ? () => onExpiredReselect(hold) : undefined}
        >Chọn lại ghế</Link>
      )}
    </>
  )

  return (
    <div className="seat-flow">
      <FlowNav back={changeShowtimeHref(screening.data)} />
      <div className="seat-layout">
        <section className="seat-panel seat-notice" aria-labelledby="hold-title">
          <h1 id="hold-title">Giữ chỗ</h1>
          <p role="status" className="seat-hold-status">{holdStatus[status]}</p>
          {status === 'ACTIVE' && <ActiveCountdown key={hold.expiresAt} expiresAt={hold.expiresAt} onElapsed={refresh} />}
          {status === 'PAYMENT_PENDING' && <p className="seat-muted">CineX sẽ cập nhật trạng thái khi có kết quả thanh toán.</p>}
          {canReselect && <p className="seat-muted">Sơ đồ sẽ tải lại trạng thái ghế khi bạn chọn lại.</p>}
        </section>
        {screening.data ? (
          <ScreeningSummary showtime={screening.data}>{statusContent}</ScreeningSummary>
        ) : <aside className="seat-panel seat-summary" aria-label="Tóm tắt giữ chỗ">{statusContent}</aside>}
      </div>
    </div>
  )
}

function SignedInHold({ id, session, onExpiredReselect }: {
  id: string
  session: NonNullable<ReturnType<typeof useAuthSession>>
  onExpiredReselect: (hold: Reservation) => void
}) {
  const queryKey = ['reservation', session.user.id, id]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => reservationApi.detail(id, session.accessToken, signal),
    staleTime: 0,
    refetchInterval: ({ state }) => {
      if (state.error instanceof ApiError && [401, 403, 404].includes(state.error.status)) return false
      const hold = state.data
      if (hold?.status === 'PAYMENT_PENDING') return 5000
      if (hold?.status === 'ACTIVE') return Math.min(5000, Math.max(1000, Date.parse(hold.expiresAt) - Date.now()))
      return false
    },
  })
  const release = useMutation({
    mutationFn: () => reservationApi.release(id, session.accessToken),
    onSuccess: async (hold) => {
      await homeQueries.cancelQueries({ queryKey })
      homeQueries.setQueryData(queryKey, hold)
      void homeQueries.invalidateQueries({ queryKey: ['reservation-seat-map', hold.showtimeId] })
    },
    onError: async () => {
      await query.refetch()
    },
  })
  const { refetch } = query

  const refresh = useCallback(() => { void refetch() }, [refetch])

  if (!query.data || query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404
    return (
      <section className="seat-panel seat-notice" aria-labelledby="hold-title">
        <h1 id="hold-title">Giữ chỗ</h1>
        <p role="status">{missing ? 'Không tìm thấy lượt giữ chỗ này.' : query.isError ? 'Không thể cập nhật trạng thái giữ chỗ.' : 'Đang kiểm tra lượt giữ chỗ…'}</p>
        {query.isError && (
          <div className="seat-actions">
            <Link className="home-button" href="/movies">Danh sách phim</Link>
            {!missing && <button className="home-button" type="button" onClick={refresh}>Thử lại</button>}
          </div>
        )}
      </section>
    )
  }

  return (
    <HoldDetails
      hold={query.data}
      checking={query.isFetching}
      refresh={refresh}
      release={() => release.mutate()}
      releasing={release.isPending}
      releaseError={release.isError}
      onExpiredReselect={onExpiredReselect}
    />
  )
}

function ReservationContent({ id, held }: { id: string; held: boolean }) {
  const session = useAuthSession()
  const [expiryRecovery, setExpiryRecovery] = useState<ExpiryRecovery>()
  if (!movieIdIsValid(id)) {
    return <section className="seat-panel seat-notice"><h1>Không tìm thấy trang</h1><Link className="home-text-action" href="/movies">Danh sách phim</Link></section>
  }
  if (!held) return (
    <SeatPicker
      key={`${id}:${session?.user.id ?? 'guest'}`}
      showtimeId={id}
      expiryRecovery={expiryRecovery?.showtimeId === id ? expiryRecovery : undefined}
    />
  )
  if (!session || session.user.role !== 'CUSTOMER') {
    return (
      <section className="seat-panel seat-notice">
        <h1>Giữ chỗ</h1>
        <p className="seat-muted">{session ? 'Chỉ tài khoản khách hàng có thể xem lượt giữ ghế.' : 'Đăng nhập để xem lượt giữ ghế của bạn.'}</p>
        {!session && <Link className="home-button home-button-primary" href={signInHref(reservationPath(id))}>Đăng nhập</Link>}
      </section>
    )
  }
  return (
    <SignedInHold
      key={`${id}:${session.user.id}`}
      id={id}
      session={session}
      onExpiredReselect={({ showtimeId, seatIds }) => {
        setExpiryRecovery({ showtimeId, seatIds, refreshUntil: Date.now() + expiryRefreshWindowMs })
      }}
    />
  )
}

export function ReservationPage({ id, held }: { id: string; held: boolean }) {
  return <QueryClientProvider client={homeQueries}><ReservationContent id={id} held={held} /></QueryClientProvider>
}
