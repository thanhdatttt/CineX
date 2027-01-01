import { QueryClient } from '@tanstack/react-query'
import type { HomeMovie, MovieShowtime } from './home-api'

export const homeQueries = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
})

export const seatLabels = { STANDARD: 'Ghế thường', VIP: 'Ghế VIP', COUPLE: 'Ghế đôi' }

export const releaseDate = new Intl.DateTimeFormat('vi-VN', {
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

export function genreLabel(genre: string) {
  return genreLabels[genre.toLowerCase()] ?? genre
}

export function movieGenres(movie: HomeMovie) {
  return movie.genres.slice(0, 2).map(genreLabel).join(' · ')
}

export function movieDuration(minutes: number) {
  return `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`
}

export function screeningLabel(showtime: MovieShowtime) {
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: showtime.room.cinema.timezone,
  }).format(new Date(showtime.startsAt))
}
