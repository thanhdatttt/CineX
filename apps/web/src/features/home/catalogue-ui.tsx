import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { formatVnd } from '../../shared/lib/money'
import { Link } from '../../shared/ui/Link'
import { movieDuration, movieGenres, releaseDate, seatLabels } from './catalogue'
import { HomeLink } from './HomeHeader'
import { homeApi, imageUrl, type HomeMovie } from './home-api'

export function MovieImage({ src, eager = false }: { src: string | undefined; eager?: boolean }) {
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

export function ResultList<T>({ query, description, empty, children }: {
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

function MovieCard({ movie, upcoming = false, detailHref }: { movie: HomeMovie; upcoming?: boolean; detailHref?: string }) {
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
        {detailHref ? <h2>{movie.title}</h2> : <h3>{movie.title}</h3>}
        {movie.genres.length > 0 && <p>{movieGenres(movie)}</p>}
        <p>{movieDuration(movie.durationMins)}</p>
      </div>
      {date && (
        <div className="home-release-date">
          <span>Khởi chiếu</span>
          <time dateTime={movie.releaseDate?.slice(0, 10)}>{date}</time>
        </div>
      )}
      {detailHref && (
        <Link className="home-button" href={detailHref} aria-label={`Xem chi tiết phim ${movie.title}`}>Xem chi tiết</Link>
      )}
      {!detailHref && !upcoming && (
        <HomeLink className="home-button home-button-primary" href="#cinemas">
          Tìm suất chiếu <span className="sr-only">tại các rạp CineX</span>
        </HomeLink>
      )}
    </article>
  )
}


export function ShowtimePrices({ showtimeId }: { showtimeId: string }) {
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
                    <dd>{low === high ? formatVnd(low) : `${formatVnd(low)} – ${formatVnd(high)}`}</dd>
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

export function MovieGrid({ movies, upcoming, checkReleaseDate = false, detailHref }: {
  movies: HomeMovie[]
  upcoming?: boolean
  checkReleaseDate?: boolean
  detailHref?: (movie: HomeMovie) => string
}) {
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="home-movie-grid">
      {movies.map((movie) => (
        <MovieCard
          key={movie.id}
          movie={movie}
          detailHref={detailHref?.(movie)}
          upcoming={upcoming || (checkReleaseDate && !!movie.releaseDate && movie.releaseDate.slice(0, 10) > today)}
        />
      ))}
    </div>
  )
}
