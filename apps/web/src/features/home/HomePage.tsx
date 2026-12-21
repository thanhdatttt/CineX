import { QueryClient, QueryClientProvider, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AuthIcon } from '../../shared/ui/AuthIcon'
import { HomeBrand } from './HomeHeader'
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
  const [autoplay, setAutoplay] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const rotationButton = useRef<HTMLButtonElement>(null)
  const index = Math.max(0, movies.findIndex((movie) => movie.id === selectedId))
  const movie = movies[index]
  const trailer = imageUrl(movie?.trailerUrl)
  const multiple = movies.length > 1
  const rotating = multiple && autoplay && !hovered
  const nextId = multiple ? movies[(index + 1) % movies.length].id : undefined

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

  function move(offset: number) {
    setSelectedId(movies[(index + offset + movies.length) % movies.length].id)
  }

  return (
    <section
      className="home-hero"
      aria-label="Phim đang chiếu"
      aria-roledescription="trình chiếu"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true) }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHovered(false) }}
      onFocus={(event) => {
        if (event.target !== rotationButton.current) setAutoplay(false)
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
            ) : <>Xem danh sách phim <AuthIcon name="arrow" /></>}
          </a>
          {trailer && (
            <a className="home-button" href={trailer} target="_blank" rel="noopener noreferrer">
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
          className="home-carousel-controls"
          role="group"
          aria-label="Chọn phim"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            setAutoplay(false)
            move(event.key === 'ArrowLeft' ? -1 : 1)
          }}
        >
          <div className="home-carousel-pagination">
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
          <div className="home-carousel-transport">
            <button
              ref={rotationButton}
              type="button"
              className="home-carousel-pause"
              aria-label={autoplay ? 'Dừng tự động chuyển phim' : 'Bật tự động chuyển phim'}
              onClick={() => setAutoplay((enabled) => !enabled)}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d={autoplay ? 'M8 5h3v14H8zm5 0h3v14h-3z' : 'M9 5v14l11-7z'} />
              </svg>
            </button>
            <button type="button" className="home-carousel-arrow home-carousel-previous" aria-label="Phim trước" onClick={() => move(-1)}>
              <AuthIcon name="arrow" />
            </button>
            <button type="button" className="home-carousel-arrow" aria-label="Phim tiếp theo" onClick={() => move(1)}>
              <AuthIcon name="arrow" />
            </button>
          </div>
        </div>
      )}
      {loading && <span className="sr-only" role="status">Đang tải phim…</span>}
    </section>
  )
}

function HomeSection({ id, title, subtitle, children }: {
  id: string
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <section id={id} className="home-section" aria-labelledby={`${id}-title`}>
      <div className="home-section-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <p className="home-section-intro">{subtitle}</p>
      </div>
      {children}
    </section>
  )
}

function ResultList<T>({ query, description, empty, children }: {
  query: UseQueryResult<T[]>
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
        <a className="home-button home-button-primary" href="#cinemas">
          Tìm suất chiếu <span className="sr-only">tại các rạp CineX</span> <AuthIcon name="arrow" />
        </a>
      )}
    </article>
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
            Suất chiếu <span className="sr-only">tại {cinema.name}</span> <AuthIcon name="arrow" />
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

const movieTabs = [
  { id: 'now-showing', title: 'Đang chiếu' },
  { id: 'coming-soon', title: 'Sắp chiếu' },
] as const

type MovieTab = typeof movieTabs[number]['id']

function MovieCatalogue({ now, soon }: {
  now: UseQueryResult<HomeMovie[]>
  soon: UseQueryResult<HomeMovie[]>
}) {
  const [activeTab, setActiveTab] = useState<MovieTab>(() =>
    window.location.hash === '#coming-soon' ? 'coming-soon' : 'now-showing',
  )
  const tabs = useRef<HTMLDivElement>(null)
  const lastFocusedMovie = useRef('')

  useEffect(() => {
    function followMovieLink() {
      const hash = window.location.hash
      if (hash === '#coming-soon') setActiveTab('coming-soon')
      if (hash === '#now-showing' || hash.startsWith('#movie-')) setActiveTab('now-showing')
    }
    window.addEventListener('hashchange', followMovieLink)
    return () => window.removeEventListener('hashchange', followMovieLink)
  }, [])

  useEffect(() => {
    const hash = window.location.hash
    if (activeTab !== 'now-showing' || !hash.startsWith('#movie-')) {
      lastFocusedMovie.current = ''
      return
    }
    if (lastFocusedMovie.current === hash) return
    const card = document.getElementById(hash.slice(1))
    if (!card) return
    lastFocusedMovie.current = hash
    card.focus({ preventScroll: true })
    card.scrollIntoView({ block: 'start' })
  }, [activeTab, now.data])

  function selectTab(id: MovieTab) {
    setActiveTab(id)
    const hash = window.location.hash
    if (hash === '#now-showing' || hash === '#coming-soon' || hash.startsWith('#movie-')) {
      window.history.replaceState(window.history.state, '', `#${id}`)
    }
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, id: MovieTab) {
    const [first, last] = movieTabs
    let next: MovieTab
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        next = id === first.id ? last.id : first.id
        break
      case 'Home':
        next = first.id
        break
      case 'End':
        next = last.id
        break
      default:
        return
    }
    event.preventDefault()
    selectTab(next)
    tabs.current?.querySelector<HTMLButtonElement>(`#tab-${next}`)?.focus()
  }

  return (
    <section className="home-section home-catalogue" id="now-showing" aria-labelledby="home-movies-title">
      <span className="home-section-anchor" id="coming-soon" />
      <div className="home-section-heading home-catalogue-heading">
        <div>
          <h2 id="home-movies-title">{activeTab === 'now-showing' ? 'Đang chiếu' : 'Sắp chiếu'}</h2>
          <p className="home-section-intro">
            {activeTab === 'now-showing' ? 'Khám phá các phim đang chiếu tại CineX.' : 'Xem trước các phim sắp ra mắt.'}
          </p>
        </div>
        <div ref={tabs} className="home-tabs" role="tablist" aria-label="Danh sách phim theo lịch chiếu">
          {movieTabs.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls={`panel-${id}`}
              tabIndex={activeTab === id ? 0 : -1}
              onClick={() => selectTab(id)}
              onKeyDown={(event) => handleTabKey(event, id)}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id="panel-now-showing" aria-labelledby="tab-now-showing" hidden={activeTab !== 'now-showing'} tabIndex={0}>
        <ResultList query={now} description="phim" empty="Hiện chưa có phim đang chiếu.">
          {(items) => <div className="home-movie-grid">{items.map((movie) => <MovieCard key={movie.id} movie={movie} />)}</div>}
        </ResultList>
      </div>
      <div role="tabpanel" id="panel-coming-soon" aria-labelledby="tab-coming-soon" hidden={activeTab !== 'coming-soon'} tabIndex={0}>
        <ResultList query={soon} description="phim sắp chiếu" empty="Hiện chưa có phim sắp chiếu.">
          {(items) => (
            <div className="home-movie-grid home-upcoming-grid">
              {items.map((movie) => <MovieCard key={movie.id} movie={movie} upcoming />)}
            </div>
          )}
        </ResultList>
      </div>
    </section>
  )
}

function Catalogue() {
  const now = useQuery({ queryKey: ['home', 'nowShowing'], queryFn: homeApi.nowShowing })
  const soon = useQuery({ queryKey: ['home', 'comingSoon'], queryFn: homeApi.comingSoon })
  const cinemas = useQuery({ queryKey: ['home', 'cinemas'], queryFn: homeApi.cinemas })

  return (
    <>
      <Hero movies={now.data ?? []} loading={now.isPending} />
      <MovieCatalogue now={now} soon={soon} />
      <HomeSection id="promotions" title="Khuyến mãi" subtitle="Ưu đãi vé xem phim và bắp nước tại CineX.">
        <div className="home-promotion">
          <img src="/home/promotions.webp" alt="" loading="lazy" />
          <div>
            <h3>Chưa có ưu đãi</h3>
            <p>Hãy quay lại để xem các ưu đãi mới.</p>
            <a className="home-button" href="#now-showing">Xem danh sách phim <AuthIcon name="arrow" /></a>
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
    </>
  )
}

export function HomePage() {
  return <QueryClientProvider client={homeQueries}><Catalogue /></QueryClientProvider>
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
            <li><a href="#now-showing">Đang chiếu</a></li>
            <li><a href="#coming-soon">Sắp chiếu</a></li>
            <li><a href="#cinemas">Rạp chiếu</a></li>
            <li><a href="#promotions">Ưu đãi</a></li>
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
          <ul><li>Thông báo</li></ul>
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
