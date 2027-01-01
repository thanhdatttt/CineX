import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '../../shared/ui/Link'
import { HomeBrand, HomeLink } from './HomeHeader'
import { homeQueries, movieDuration, movieGenres } from './catalogue'
import { MovieGrid, MovieImage, ResultList, ShowtimePrices } from './catalogue-ui'
import { homeApi, imageUrl, type HomeCinema, type HomeMovie } from './home-api'
import './home.css'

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
