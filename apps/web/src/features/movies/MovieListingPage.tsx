import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { genreLabel, homeQueries } from '../home/catalogue'
import { MovieGrid, ResultList } from '../home/catalogue-ui'
import { movieApi } from '../home/home-api'
import { useSearch } from '../../shared/hooks/use-path'
import { navigate } from '../../shared/lib/navigation'
import { Link } from '../../shared/ui/Link'
import './movies.css'

const filters = [
  { value: '', label: 'Tất cả phim' },
  { value: 'nowShowing', label: 'Đang chiếu' },
  { value: 'comingSoon', label: 'Sắp chiếu' },
]
const sorts = [
  { value: '', label: 'Mặc định' },
  { value: 'title', label: 'Tên phim A–Z' },
  { value: 'newest', label: 'Ngày khởi chiếu mới nhất' },
]
const pageSize = 12
const byTitle = new Intl.Collator('vi-VN', { sensitivity: 'base', numeric: true }).compare

function MovieListing() {
  const location = new URLSearchParams(useSearch())
  const filter = filters.find(({ value }) => value === location.get('filter'))?.value ?? ''
  const sort = sorts.find(({ value }) => value === location.get('sort'))?.value ?? ''
  const term = (location.get('q') ?? '').replaceAll('\0', '').trim().slice(0, 200)
  const genre = location.get('genre') ?? ''
  const requestedPage = Number(location.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const query = useQuery({
    queryKey: ['movies', 'listing', filter, term],
    queryFn: ({ signal }) => movieApi.list(filter, term, signal),
  })
  const categories = [...new Set(query.data?.flatMap((movie) => movie.genres.map(genreLabel)).filter(Boolean))]
    .sort(byTitle)

  const matches = query.data?.filter((movie) => !genre || movie.genres.some((value) => genreLabel(value) === genre))
  const listed = sort === 'title'
    ? matches?.toSorted((a, b) => byTitle(a.title, b.title))
    : sort === 'newest'
      ? matches?.toSorted((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') || byTitle(a.title, b.title))
      : matches
  const totalPages = Math.ceil((listed?.length ?? 0) / pageSize)
  const currentPage = Math.min(page, Math.max(1, totalPages))

  function listingHref(changes: Partial<{ filter: string; q: string; genre: string; sort: string; page: number }> = {}) {
    const values = { filter, q: term, genre, sort, page: 1, ...changes }
    const params = new URLSearchParams()
    for (const key of ['filter', 'q', 'genre', 'sort'] as const) {
      if (values[key]) params.set(key, values[key])
    }
    if (values.page > 1) params.set('page', String(values.page))
    return params.size ? `/movies?${params}` : '/movies'
  }

  return (
    <section className="movie-listing" aria-labelledby="movie-listing-title">
      <header className="movie-listing-heading">
        <h1 id="movie-listing-title">Phim tại CineX</h1>
        <p>Khám phá phim đang chiếu, phim sắp ra mắt và tìm suất chiếu phù hợp.</p>
      </header>
      <nav className="home-listing-filters" aria-label="Lịch phát hành">
        {filters.map(({ value, label }) => (
          <Link className="home-button" key={value} href={listingHref({ filter: value })} aria-current={filter === value ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="movie-controls">
        <MovieSearch key={term} term={term} onSearch={(q) => navigate(listingHref({ q }))} />
        <div className="movie-control">
          <label htmlFor="movie-genre">Thể loại</label>
          <select id="movie-genre" value={genre} onChange={(event) => navigate(listingHref({ genre: event.target.value }))}>
            <option value="">Tất cả thể loại</option>
            {genre && !categories.includes(genre) && <option value={genre}>{genre}</option>}
            {categories.map((value) => <option key={value}>{value}</option>)}
          </select>
        </div>
        <div className="movie-control">
          <label htmlFor="movie-sort">Sắp xếp</label>
          <select id="movie-sort" value={sort} onChange={(event) => navigate(listingHref({ sort: event.target.value }))}>
            {sorts.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>

      {query.isPending ? (
        <>
          <p className="movie-results-count" role="status">Đang tải danh sách phim…</p>
          <div className="home-movie-grid" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="movie-skeleton" />)}
          </div>
        </>
      ) : listed?.length === 0 ? (
        <div className="home-status movie-empty" role="status">
          <h2>{term || genre ? 'Không tìm thấy phim phù hợp' : 'Chưa có phim trong danh mục này'}</h2>
          {(term || genre) ? (
            <Link className="home-button" href={listingHref({ q: '', genre: '' })}>Xóa bộ lọc</Link>
          ) : filter && <Link className="home-button" href={listingHref({ filter: '' })}>Xem tất cả phim</Link>}
        </div>
      ) : (
        <ResultList
          query={{ ...query, data: listed?.slice((currentPage - 1) * pageSize, currentPage * pageSize) }}
          description="danh sách phim"
          empty="Chưa có phim để hiển thị."
        >
          {(movies) => (
            <>
              <p className="movie-results-count" role="status">{listed?.length} phim{term ? ` cho “${term}”` : ''}</p>
              <MovieGrid
                movies={movies}
                upcoming={filter === 'comingSoon'}
                checkReleaseDate={!filter}
                detailHref={(movie) => `/movies/${encodeURIComponent(movie.id)}`}
              />
            </>
          )}
        </ResultList>
      )}
      {totalPages > 1 && (
        <nav className="home-listing-pagination" aria-label="Phân trang danh sách phim">
          {currentPage > 1 && <Link className="home-button" href={listingHref({ page: currentPage - 1 })}>Trang trước</Link>}
          <span>Trang {currentPage} / {totalPages}</span>
          {currentPage < totalPages && <Link className="home-button" href={listingHref({ page: currentPage + 1 })}>Trang sau</Link>}
        </nav>
      )}
    </section>
  )
}

function MovieSearch({ term, onSearch }: { term: string; onSearch: (q: string) => void }) {
  const [value, setValue] = useState(term)
  return (
    <form role="search" onSubmit={(event) => {
      event.preventDefault()
      onSearch(value.replaceAll('\0', '').trim())
    }}>
      <label htmlFor="movie-search">Tìm phim theo tên</label>
      <div className="movie-search-field">
        <input id="movie-search" type="search" maxLength={200} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Nhập tên phim" />
        <button className="home-button home-button-primary" type="submit">Tìm phim</button>
      </div>
    </form>
  )
}

export function MovieListingPage() {
  return <QueryClientProvider client={homeQueries}><MovieListing /></QueryClientProvider>
}
