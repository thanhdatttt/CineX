import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from '../../shared/ui/Link'
import { ApiError } from '../../shared/lib/http'
import { genreLabel, homeQueries, movieDuration, releaseDate, screeningLabel } from '../home/catalogue'
import { MovieImage, ResultList, ShowtimePrices } from '../home/catalogue-ui'
import { imageUrl, movieApi, movieIdIsValid, type HomeMovie } from '../home/home-api'
import { seatPath } from '../reservations/reservation-api'
import './movies.css'

function MovieDetail({ movieId }: { movieId: string }) {
  const valid = movieIdIsValid(movieId)
  const query = useQuery({
    queryKey: ['movies', 'detail', movieId],
    queryFn: ({ signal }) => movieApi.detail(movieId, signal),
    enabled: valid,
  })
  const movie = query.data
  const missing = !valid || (query.error instanceof ApiError && query.error.status === 404)

  return (
    <div className="movie-detail">
      <nav aria-label="Đường dẫn"><Link className="home-text-action" href="/movies">← Danh sách phim</Link></nav>
      {missing ? (
        <div className="home-status">
          <h1>Không tìm thấy phim</h1>
          <p>Phim này có thể đã được gỡ khỏi danh mục.</p>
        </div>
      ) : movie ? (
        <MovieOverview movie={movie} />
      ) : query.isPending ? (
        <p className="home-status" role="status">Đang tải thông tin phim…</p>
      ) : (
        <div className="home-status" role="status">
          <h1>Không thể tải thông tin phim</h1>
          <button className="home-button" type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>Thử lại</button>
        </div>
      )}
    </div>
  )
}

function MovieOverview({ movie }: { movie: HomeMovie }) {
  const backdrop = imageUrl(movie.backdropUrl)
  const poster = imageUrl(movie.posterUrl)
  const trailer = imageUrl(movie.trailerUrl)
  const genres = movie.genres.map(genreLabel).join(' · ')

  return (
    <>
      <section className="movie-detail-hero" aria-labelledby="movie-title">
        <div className="movie-detail-backdrop" aria-hidden="true"><MovieImage src={backdrop} eager /></div>
        <div className="home-art movie-detail-poster">
          <span className="home-art-placeholder" aria-hidden="true">cine<span>X</span></span>
          <MovieImage src={poster ?? backdrop} />
        </div>
        <div className="movie-detail-intro">
          {movie.ageRating && <span className="home-tag">{movie.ageRating}</span>}
          <h1 id="movie-title">{movie.title}</h1>
          {movie.synopsis && <p className="movie-detail-preview">{movie.synopsis}</p>}
          <dl className="movie-metadata">
            <div><dt>Thể loại</dt><dd>{genres || 'Chưa cập nhật'}</dd></div>
            <div><dt>Thời lượng</dt><dd>{movieDuration(movie.durationMins)}</dd></div>
            <div>
              <dt>Khởi chiếu</dt>
              <dd>{movie.releaseDate
                ? <time dateTime={movie.releaseDate.slice(0, 10)}>{releaseDate.format(new Date(movie.releaseDate))}</time>
                : 'Chưa cập nhật'}</dd>
            </div>
            <div><dt>Độ tuổi</dt><dd>{movie.ageRating ?? 'Chưa cập nhật'}</dd></div>
          </dl>
          <div className="movie-detail-actions">
            <a className="home-button home-button-primary" href="#movie-showtimes">Đặt vé</a>
            {trailer && <a className="home-button" href="#movie-trailer">Xem trailer</a>}
          </div>
        </div>
      </section>
      <MovieShowtimes movieId={movie.id} />
      <div className="movie-detail-sections">
        <section className="movie-panel" aria-labelledby="synopsis-title">
          <h2 id="synopsis-title">Nội dung phim</h2>
          <p className="movie-synopsis">{movie.synopsis || 'Nội dung phim đang được cập nhật.'}</p>
        </section>
        <section className="movie-panel" id="movie-trailer" tabIndex={-1} aria-labelledby="trailer-title">
          <h2 id="trailer-title">Trailer</h2>
          {trailer ? (
            <div className="home-art movie-trailer">
              <MovieImage src={backdrop ?? poster} />
              <a className="home-button" href={trailer} target="_blank" rel="noopener noreferrer">
                Phát trailer <span className="sr-only">(mở trong thẻ mới)</span>
              </a>
            </div>
          ) : <p>Phim này chưa có trailer.</p>}
        </section>
      </div>
    </>
  )
}

function MovieShowtimes({ movieId }: { movieId: string }) {
  const [cinema, setCinema] = useState('')
  const [date, setDate] = useState('')
  const [selection, setSelection] = useState('')
  const cinemas = useQuery({
    queryKey: ['movies', 'cinemas'],
    queryFn: ({ signal }) => movieApi.cinemas(signal),
  })
  const cinemaId = cinemas.data?.find(({ id }) => id === cinema)?.id ?? cinemas.data?.[0]?.id ?? ''
  const showtimes = useQuery({
    queryKey: ['movies', 'showtimes', movieId, cinemaId, date],
    queryFn: ({ signal }) => movieApi.showtimes(cinemaId, movieId, date, signal),
    enabled: Boolean(cinemaId),
  })
  const selected = showtimes.data?.find(({ id }) => id === selection)

  return (
    <section className="movie-panel movie-screenings" id="movie-showtimes" tabIndex={-1} aria-labelledby="showtimes-title">
      <h2 id="showtimes-title">Lịch chiếu</h2>
      <ResultList query={cinemas} description="rạp chiếu" empty="Hiện chưa có rạp chiếu đang hoạt động.">
        {(locations) => (
          <>
            <div className="movie-controls movie-showtime-filters">
              <div className="movie-control">
                <label htmlFor="movie-cinema">Rạp chiếu</label>
                <select id="movie-cinema" value={cinemaId} onChange={(event) => { setCinema(event.target.value); setSelection('') }}>
                  {locations.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
                </select>
              </div>
              <div className="movie-control">
                <label htmlFor="movie-date">Ngày chiếu</label>
                <input id="movie-date" type="date" value={date} max="9999-12-31" onChange={(event) => {
                  if (!event.currentTarget.validity.valid) return
                  setDate(event.target.value)
                  setSelection('')
                }} />
              </div>
              {date && <button className="home-button" type="button" onClick={() => { setDate(''); setSelection('') }}>Mọi ngày</button>}
            </div>
            <ResultList query={showtimes} description="suất chiếu" empty={date
              ? 'Phim chưa có suất tại rạp này vào ngày đã chọn. Thử chọn ngày hoặc rạp khác.'
              : 'Phim chưa có suất sắp tới tại rạp này. Thử chọn rạp khác.'}>
              {(times) => (
                <ul className="movie-showtime-list" aria-label="Suất chiếu có thể chọn">
                  {times.map((time) => (
                    <li key={time.id}>
                      <button className="home-button movie-showtime" type="button" aria-pressed={time.id === selection} onClick={() => setSelection(time.id)}>
                        <time dateTime={time.startsAt}>{screeningLabel(time)}</time>
                        <span>{time.room.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ResultList>
            {selection && (selected ? (
              <SelectedShowtime key={selection} showtimeId={selection} />
            ) : !showtimes.isPending && <p className="home-status" role="status">Suất chiếu đã chọn không còn khả dụng. Hãy chọn suất khác.</p>)}
          </>
        )}
      </ResultList>
    </section>
  )
}

function SelectedShowtime({ showtimeId }: { showtimeId: string }) {
  const query = useQuery({
    queryKey: ['movies', 'showtime', showtimeId],
    queryFn: ({ signal }) => movieApi.showtime(showtimeId, signal),
    staleTime: 0,
  })
  return (
    <div className="movie-selected-showtime" role="status">
      {query.isPending ? 'Đang kiểm tra suất chiếu…' : query.isError ? (
        query.error instanceof ApiError && query.error.status === 404
          ? 'Suất chiếu này không còn khả dụng. Hãy chọn suất khác.'
          : <>
              <p>Không thể kiểm tra suất chiếu.</p>
              <button className="home-button" type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>Thử lại</button>
            </>
      ) : (
        <>
          <strong>Suất đã chọn · <time dateTime={query.data.startsAt}>{screeningLabel(query.data)}</time></strong>
          <ShowtimePrices showtimeId={showtimeId} />
          <Link className="home-button home-button-primary" href={seatPath(showtimeId)}>Chọn ghế</Link>
        </>
      )}
    </div>
  )
}

export function MovieDetailPage({ movieId }: { movieId: string }) {
  return <QueryClientProvider client={homeQueries}><MovieDetail key={movieId} movieId={movieId} /></QueryClientProvider>
}
