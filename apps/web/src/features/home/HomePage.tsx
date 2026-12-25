import { QueryClient, QueryClientProvider, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearch } from '../../shared/hooks/use-path'
import { navigate } from '../../shared/lib/navigation'
import { Link } from '../../shared/ui/Link'
import { HomeBrand, HomeLink } from './HomeHeader'
import { homeApi, imageUrl, type HomeCinema, type HomeMovie } from './home-api'
import './home.css'

const homeQueries = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
})

const releaseDate = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
})

const genreLabels: Record<string, string> = {
  action: 'Hành động', adventure: 'Phiêu lưu', animation: 'Hoạt hình', comedy: 'Hài',
  crime: 'Tội phạm', documentary: 'Tài liệu', drama: 'Chính kịch', family: 'Gia đình',
  fantasy: 'Giả tưởng', history: 'Lịch sử', horror: 'Kinh dị', music: 'Âm nhạc',
  mystery: 'Bí ẩn', romance: 'Lãng mạn', 'science fiction': 'Khoa học viễn tưởng',
  'sci-fi': 'Khoa học viễn tưởng', 'tv movie': 'Phim truyền hình',
  thriller: 'Giật gân', war: 'Chiến tranh', western: 'Miền Tây',
}

function movieGenres(movie: HomeMovie) {
  return movie.genres.slice(0, 2).map((genre) => genreLabels[genre.toLowerCase()] ?? genre).join(' · ')
}

function movieDuration(minutes: number) {
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`
}

function MovieImage({ src, eager = false }: { src: string | undefined; eager?: boolean }) {
  if (!src) return null
  return (
    <img
      src={src}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={(event) => { event.currentTarget.hidden = true }}
    />
  )
}

function Hero({ movies, loading }: { movies: HomeMovie[]; loading: boolean }) {
  const [selectedId, setSelectedId] = useState<string>()
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const index = Math.max(0, movies.findIndex((movie) => movie.id === selectedId))
  const movie = movies[index]
  const trailer = imageUrl(movie?.trailerUrl)
  const multiple = movies.length > 1
  const rotating = multiple && !reducedMotion && !hovered && !focused
  const nextId = multiple ? movies[(index + 1) % movies.length].id : undefined

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(motion.matches)
    motion.addEventListener('change', update)
    return () => motion.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!rotating || !nextId) return
    let timer: number | undefined
    function schedule() {
      window.clearTimeout(timer)
      if (!document.hidden) timer = window.setTimeout(() => setSelectedId(nextId), 3000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [nextId, rotating])

  return (
    <section
      className="home-hero"
      aria-label="Phim đang chiếu"
      aria-roledescription="trình chiếu"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true) }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovered(false) }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
    >
      <div className="home-hero-art" aria-hidden="true">
        {movies.map((slide, position) => (
          <div key={slide.id} className="home-hero-backdrop" data-current={position === index}>
            <MovieImage src={imageUrl(slide.backdropUrl) ?? imageUrl(slide.posterUrl)} eager={position === 0} />
          </div>
        ))}
      </div>
      <div className="home-hero-copy">
        <div className="home-hero-description" aria-live={rotating ? 'off' : 'polite'} aria-atomic="true">
          <div key={movie?.id} className="home-hero-title">
            {movie && <span className="home-tag">Đang chiếu</span>}
            <h1>{movie?.title ?? 'Tìm phim bạn muốn xem'}</h1>
            {movie && <p className="home-kicker">{[movieGenres(movie), movieDuration(movie.durationMins), movie.ageRating].filter(Boolean).join(' · ')}</p>}
            {movie?.synopsis && <p className="home-hero-synopsis">{movie.synopsis}</p>}
          </div>
        </div>
        <div className="home-hero-actions">
          <a className="home-button home-button-primary" href={movie ? `#movie-${movie.id}` : '#now-showing'}>
            {movie ? (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6Zm12 0v3m0 2v2m0 2v3" />
                </svg>
                Đặt vé
              </>
            ) : 'Xem danh sách phim'}
          </a>
          {trailer && (
            <a className="home-button home-hero-trailer" href={trailer} target="_blank" rel="noopener noreferrer">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="m10 8 6 4-6 4Z" />
              </svg>
              Xem trailer <span className="sr-only">(mở trong thẻ mới)</span>
            </a>
          )}
        </div>
      </div>
      {multiple && (
        <div
          className="home-carousel-pagination"
          role="group"
          aria-label="Chọn phim"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const offset = event.key === 'ArrowLeft' ? -1 : 1
            const next = (index + offset + movies.length) % movies.length
            setSelectedId(movies[next].id)
            event.currentTarget.querySelectorAll('button')[next]?.focus()
          }}
        >
          {movies.map((slide, position) => (
            <button
              key={slide.id}
              className="home-carousel-dot"
              type="button"
              aria-label={`Xem phim ${position + 1}/${movies.length}: ${slide.title}`}
              aria-current={position === index ? 'true' : undefined}
              onClick={() => setSelectedId(slide.id)}
            />
          ))}
        </div>
      )}
      {loading && <span className="sr-only" role="status">Đang tải phim…</span>}
    </section>
  )
}

function HomeSection({ id, title, subtitle, action, children }: {
  id: string
  title: string
  subtitle: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} className="home-section" aria-labelledby={`${id}-title`} tabIndex={-1}>
      <div className="home-section-heading">
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
          <p className="home-section-intro">{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function ResultList<T>({ query, description, empty, children }: {
  query: Pick<UseQueryResult, 'isPending' | 'isError' | 'isFetching' | 'refetch'> & { data: T[] | undefined }
  description: string
  empty: string
  children: (items: T[]) => ReactNode
}) {
  if (query.data?.length) return children(query.data)
  if (query.isPending) return <p className="home-status" role="status">Đang tải {description}…</p>
  if (query.isError) {
    return (
      <div className="home-status">
        <p role="status">Không thể tải {description}.</p>
        <button className="home-button" type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {query.isFetching ? 'Đang thử lại…' : 'Thử lại'}
        </button>
      </div>
    )
  }
  return <p className="home-status">{empty}</p>
}

function MovieCard({ movie, upcoming = false }: { movie: HomeMovie; upcoming?: boolean }) {
  const src = imageUrl(movie.posterUrl) ?? imageUrl(movie.backdropUrl)
  const date = upcoming && movie.releaseDate ? releaseDate.format(new Date(movie.releaseDate)) : null

  return (
    <article id={upcoming ? undefined : `movie-${movie.id}`} tabIndex={upcoming ? undefined : -1} className="home-movie">
      <div className="home-art">
        <span className="home-art-placeholder" aria-hidden="true">cine<span>X</span></span>
        <MovieImage key={src} src={src} />
        {movie.ageRating && <span className="home-tag home-age-rating">{movie.ageRating}</span>}
      </div>
      <div className="home-card-body">
        <h3>{movie.title}</h3>
        {movie.genres.length > 0 && <p>{movieGenres(movie)}</p>}
        <p>{movieDuration(movie.durationMins)}</p>
      </div>
      {date && (
        <div className="home-release-date">
          <span>Khởi chiếu</span>
          <time dateTime={movie.releaseDate?.slice(0, 10)}>{date}</time>
        </div>
      )}
      {!upcoming && (
        <HomeLink className="home-button home-button-primary" href="#cinemas">
          Tìm suất chiếu <span className="sr-only">tại các rạp CineX</span>
        </HomeLink>
      )}
    </article>
  )
}

const seatLabels = { STANDARD: 'Ghế thường', VIP: 'Ghế VIP', COUPLE: 'Ghế đôi' }
const ticketMoney = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })

function ShowtimePrices({ showtimeId }: { showtimeId: string }) {
  const [open, setOpen] = useState(false)
  const prices = useQuery({
    queryKey: ['home', 'ticket-prices', showtimeId],
    queryFn: () => homeApi.seatPrices(showtimeId),
    enabled: open,
  })

  return (
    <details className="home-showtime-prices" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{open ? 'Ẩn giá vé' : 'Xem giá vé'}</summary>
      {open && (
        <ResultList query={prices} description="giá vé" empty="Chưa có giá vé cho suất này.">
          {(seats) => (
            <dl className="home-price-list">
              {Object.entries(seatLabels).map(([type, label]) => {
                const amounts = seats.filter((seat) => seat.seatType === type).map((seat) => seat.priceMinor)
                if (!amounts.length) return null
                const low = Math.min(...amounts)
                const high = Math.max(...amounts)
                return (
                  <div key={type}>
                    <dt>{label}</dt>
                    <dd>{low === high ? ticketMoney.format(low) : `${ticketMoney.format(low)} – ${ticketMoney.format(high)}`}</dd>
                  </div>
                )
              })}
            </dl>
          )}
        </ResultList>
      )}
    </details>
  )
}

function CinemaCard({ cinema, index }: { cinema: HomeCinema; index: number }) {
  const [showtimesOpen, setShowtimesOpen] = useState(false)
  const showtimes = useQuery({
    queryKey: ['home', 'showtimes', cinema.id],
    queryFn: () => homeApi.showtimes(cinema.id),
    enabled: showtimesOpen,
  })

  return (
    <article className="home-cinema">
      <div className="home-art">
        <img src={`/home/cinema-${index + 1}.webp`} alt="" loading="lazy" />
      </div>
      <div className="home-card-body">
        <h3>{cinema.name}</h3>
        <p>{cinema.address}</p>
        <details onToggle={(event) => setShowtimesOpen(event.currentTarget.open)}>
          <summary className="home-button">
            {showtimesOpen ? 'Ẩn suất chiếu' : 'Xem suất chiếu'} <span className="sr-only">tại {cinema.name}</span>
          </summary>
          {showtimesOpen && (
            <ResultList query={showtimes} description="suất chiếu" empty="Rạp này chưa có suất chiếu sắp tới.">
              {(times) => (
                <ul className="home-showtime-list">
                  {times.map((showtime) => (
                    <li key={showtime.id}>
                      <strong>{showtime.movie.title}</strong>
                      <time dateTime={showtime.startsAt}>
                        {new Intl.DateTimeFormat('vi-VN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: showtime.room.cinema.timezone,
                        }).format(new Date(showtime.startsAt))}
                      </time>
                      <ShowtimePrices showtimeId={showtime.id} />
                    </li>
                  ))}
                </ul>
              )}
            </ResultList>
          )}
        </details>
      </div>
    </article>
  )
}

function MovieGrid({ movies, upcoming, checkReleaseDate = false }: {
  movies: HomeMovie[]
  upcoming?: boolean
  checkReleaseDate?: boolean
}) {
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="home-movie-grid">
      {movies.map((movie) => (
        <MovieCard
          key={movie.id}
          movie={movie}
          upcoming={upcoming || (checkReleaseDate && !!movie.releaseDate && movie.releaseDate.slice(0, 10) > today)}
        />
      ))}
    </div>
  )
}

function HomeInfo() {
  return (
    <div className="home-info-grid">
      <section id="about" className="home-section home-info" tabIndex={-1} aria-labelledby="about-title">
        <h2 id="about-title">Giới thiệu CineX</h2>
        <p>CineX giúp bạn khám phá phim, tìm rạp và xem lịch chiếu để lên kế hoạch cho buổi xem phim.</p>
      </section>
      <section id="ticket-prices" className="home-section home-info" tabIndex={-1} aria-labelledby="ticket-prices-title">
        <h2 id="ticket-prices-title">Giá vé</h2>
        <p>Giá vé được niêm yết theo suất chiếu và loại ghế. Mở lịch chiếu của rạp rồi chọn «Xem giá vé» ở suất bạn muốn xem.</p>
        <a className="home-text-action" href="#cinemas">Xem lịch chiếu</a>
      </section>
      <section id="contact" className="home-section home-info" tabIndex={-1} aria-labelledby="contact-title">
        <h2 id="contact-title">Liên hệ</h2>
        <p>Để được hỗ trợ về suất chiếu, hãy liên hệ quầy vé của rạp. Địa chỉ từng rạp có trong danh sách bên trên.</p>
        <a className="home-text-action" href="#cinemas">Xem địa chỉ rạp</a>
      </section>
    </div>
  )
}

function Catalogue() {
  const now = useQuery({ queryKey: ['home', 'nowShowing'], queryFn: homeApi.nowShowing })
  const soon = useQuery({ queryKey: ['home', 'comingSoon'], queryFn: homeApi.comingSoon })
  const cinemas = useQuery({ queryKey: ['home', 'cinemas'], queryFn: homeApi.cinemas })
  const initialMovieHash = useRef(window.location.hash)

  useEffect(() => {
    const hash = initialMovieHash.current
    if (!now.data?.length || !hash.startsWith('#movie-')) return
    initialMovieHash.current = ''
    if (window.location.hash !== hash) return
    const card = document.getElementById(hash.slice(1))
    card?.focus({ preventScroll: true })
    card?.scrollIntoView()
  }, [now.data])

  return (
    <>
      <Hero movies={now.data ?? []} loading={now.isPending} />
      <HomeSection id="now-showing" title="Đang chiếu" subtitle="Khám phá các phim đang chiếu tại CineX."
        action={<Link className="home-text-action" href="/movies?filter=nowShowing" aria-label="Xem tất cả phim đang chiếu">Xem tất cả</Link>}
      >
        <ResultList query={now} description="phim đang chiếu" empty="Hiện chưa có phim đang chiếu.">
          {(movies) => <MovieGrid movies={movies} />}
        </ResultList>
      </HomeSection>
      <HomeSection id="coming-soon" title="Sắp chiếu" subtitle="Xem trước các phim sắp ra mắt."
        action={<Link className="home-text-action" href="/movies?filter=comingSoon" aria-label="Xem tất cả phim sắp chiếu">Xem tất cả</Link>}
      >
        <ResultList query={soon} description="phim sắp chiếu" empty="Hiện chưa có phim sắp chiếu.">
          {(movies) => <MovieGrid movies={movies} upcoming />}
        </ResultList>
      </HomeSection>
      <HomeSection id="promotions" title="Khuyến mãi" subtitle="Ưu đãi vé xem phim và bắp nước tại CineX.">
        <div className="home-promotion">
          <img src="/home/promotions.webp" alt="" loading="lazy" />
          <div>
            <h3>Chưa có ưu đãi</h3>
            <p>Hãy quay lại để xem các ưu đãi mới.</p>
            <a className="home-button" href="#now-showing">Xem danh sách phim</a>
          </div>
        </div>
      </HomeSection>
      <HomeSection id="cinemas" title="Rạp chiếu nổi bật" subtitle="Tìm suất chiếu phù hợp tại CineX.">
        <ResultList query={cinemas} description="rạp chiếu" empty="Hiện chưa có rạp chiếu đang hoạt động.">
          {(items) => (
            <div className="home-cinema-grid">
              {items.map((cinema, index) => <CinemaCard key={cinema.id} cinema={cinema} index={index} />)}
            </div>
          )}
        </ResultList>
      </HomeSection>
      <HomeInfo />
    </>
  )
}

export function HomePage() {
  return <QueryClientProvider client={homeQueries}><Catalogue /></QueryClientProvider>
}

function MovieListing() {
  const searchInput = useRef<HTMLInputElement>(null)
  const location = new URLSearchParams(useSearch())
  const filters = [
    { value: '', label: 'Tất cả phim' },
    { value: 'nowShowing', label: 'Đang chiếu' },
    { value: 'comingSoon', label: 'Sắp chiếu' },
  ]
  const filter = filters.find(({ value }) => value === location.get('filter')) ?? filters[0]
  const term = (location.get('q') ?? '').replaceAll('\0', '').trim().slice(0, 200)
  useEffect(() => {
    if (searchInput.current) searchInput.current.value = term
  }, [term])
  const requestedPage = Number(location.get('page'))
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 21_474_837
    ? requestedPage
    : 1

  function listingParams(category: string, q: string, pageNumber = 1) {
    const params = new URLSearchParams()
    if (category) params.set('filter', category)
    if (q) params.set('q', q)
    if (pageNumber > 1) params.set('page', String(pageNumber))
    return params
  }

  function listingHref(category: string, q: string, pageNumber = 1) {
    const search = listingParams(category, q, pageNumber).toString()
    return search ? `/movies?${search}` : '/movies'
  }

  const movies = useQuery({
    queryKey: ['movie-listing', filter.value, term, page],
    queryFn: () => homeApi.movies(listingParams(filter.value, term, page)),
  })
  const totalPages = movies.data?.meta.totalPages ?? 0

  return (
    <section className="home-section home-listing" aria-labelledby="movie-listing-title">
      <h1 id="movie-listing-title">{filter.label}</h1>
      <form className="home-listing-search" role="search" action="/movies" onSubmit={(event) => {
        event.preventDefault()
        const query = String(new FormData(event.currentTarget).get('q') ?? '').trim()
        navigate(listingHref(filter.value, query))
      }}>
        <label htmlFor="movie-search">Tìm phim theo tên</label>
        <div>
          <input ref={searchInput} id="movie-search" name="q" type="search" maxLength={200} defaultValue={term} placeholder="Nhập tên phim" />
          {filter.value && <input type="hidden" name="filter" value={filter.value} />}
          <button className="home-button home-button-primary" type="submit">Tìm phim</button>
        </div>
      </form>
      <nav className="home-listing-filters" aria-label="Lọc danh sách phim">
        {filters.map(({ value, label }) => (
          <Link className="home-button" key={value} href={listingHref(value, term)} aria-current={filter.value === value ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {term && <p className="home-section-intro" aria-live="polite">
        {movies.data ? `${movies.data.meta.total} kết quả cho “${term}”` : `Tìm kiếm “${term}”`}
      </p>}
      {page > 1 && movies.data && !movies.data.data.length ? (
        <div className="home-status">
          <p>Trang này không có phim.</p>
          <Link className="home-button" href={listingHref(filter.value, term)}>Về trang đầu</Link>
        </div>
      ) : (
        <ResultList query={{ ...movies, data: movies.data?.data }} description="phim" empty="Không tìm thấy phim phù hợp.">
          {(items) => <MovieGrid movies={items} upcoming={filter.value === 'comingSoon'} checkReleaseDate={!filter.value} />}
        </ResultList>
      )}
      {totalPages > 1 && page <= totalPages && (
        <nav className="home-listing-pagination" aria-label="Phân trang danh sách phim">
          {page > 1 && <Link className="home-button" href={listingHref(filter.value, term, page - 1)}>Trang trước</Link>}
          <span>Trang {page} / {totalPages}</span>
          {page < totalPages && <Link className="home-button" href={listingHref(filter.value, term, page + 1)}>Trang sau</Link>}
        </nav>
      )}
    </section>
  )
}

export function MovieListingPage() {
  return <QueryClientProvider client={homeQueries}><MovieListing /></QueryClientProvider>
}

export function HomeFooter() {
  return (
    <footer className="home-footer">
      <div className="shell home-footer-inner">
        <div className="home-footer-brand">
          <HomeBrand />
          <p>Khám phá phim và lịch chiếu tại CineX.</p>
        </div>
        <nav className="home-footer-group" aria-labelledby="footer-discover">
          <h2 id="footer-discover">Khám phá</h2>
          <ul>
            <li><HomeLink href="#now-showing">Đang chiếu</HomeLink></li>
            <li><HomeLink href="#coming-soon">Sắp chiếu</HomeLink></li>
            <li><HomeLink href="#cinemas">Rạp chiếu</HomeLink></li>
            <li><HomeLink href="#promotions">Ưu đãi</HomeLink></li>
          </ul>
        </nav>
        <section className="home-footer-group" aria-labelledby="footer-account">
          <h2 id="footer-account">Tài khoản</h2>
          <ul>
            <li>Vé của tôi</li>
            <li>Cài đặt hồ sơ</li>
          </ul>
        </section>
        <section className="home-footer-group" aria-labelledby="footer-support">
          <h2 id="footer-support">Hỗ trợ</h2>
          <ul>
            <li><HomeLink href="#about">Giới thiệu</HomeLink></li>
            <li><HomeLink href="#contact">Liên hệ</HomeLink></li>
            <li>Thông báo</li>
          </ul>
        </section>
      </div>
      <div className="home-footer-bottom">
        <div className="shell home-footer-bottom-inner">
          <section className="home-credits" aria-labelledby="home-credits">
            <h2 id="home-credits">Nguồn dữ liệu</h2>
            <a href="https://www.themoviedb.org/">
              <img
                src="/tmdb.svg"
                alt="The Movie Database"
                width="70"
                height="12"
                loading="lazy"
              />
            </a>
            <p lang="en">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
          </section>
          <p className="home-copyright">© {new Date().getFullYear()} cineX. Bảo lưu mọi quyền.</p>
        </div>
      </div>
    </footer>
  )
}
