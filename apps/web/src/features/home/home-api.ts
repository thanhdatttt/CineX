import { z } from 'zod'
import { requestJson } from '../../shared/lib/http'

const movie = z.object({
  id: z.string(),
  title: z.string(),
  synopsis: z.string().nullable(),
  durationMins: z.number(),
  ageRating: z.string().nullable(),
  genres: z.array(z.string()),
  posterUrl: z.string().nullable(),
  backdropUrl: z.string().nullable(),
  trailerUrl: z.string().nullish(),
  releaseDate: z.iso.datetime().nullable(),
})

const movies = z.object({ data: z.array(movie) })
const movieListing = movies.extend({
  meta: z.object({ total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative() }),
})
const cinemas = z.object({
  data: z.array(z.object({ id: z.uuid(), name: z.string(), address: z.string() })),
})
const showtimes = z.object({
  data: z.array(z.object({
    id: z.string(),
    startsAt: z.iso.datetime(),
    movie: z.object({ title: z.string() }),
    room: z.object({ cinema: z.object({ timezone: z.string() }) }),
  })),
})
const seatPrices = z.object({
  data: z.object({
    seats: z.array(z.object({
      seatType: z.enum(['STANDARD', 'VIP', 'COUPLE']),
      priceMinor: z.number().int().nonnegative(),
      currency: z.literal('VND'),
    })),
  }),
})

export type HomeMovie = z.infer<typeof movie>
export type HomeCinema = z.infer<typeof cinemas>['data'][number]

export const homeApi = {
  nowShowing: async () => (await requestJson('/movies?filter=nowShowing&limit=4', movies)).data,
  comingSoon: async () => (await requestJson('/movies?filter=comingSoon&limit=3', movies)).data,
  movies: (params: URLSearchParams) => requestJson(`/movies?${params}`, movieListing),
  cinemas: async () => (await requestJson('/cinemas?limit=3', cinemas)).data,
  showtimes: async (cinemaId: string) =>
    (await requestJson(`/cinemas/${encodeURIComponent(cinemaId)}/showtimes?limit=4`, showtimes)).data,
  seatPrices: async (showtimeId: string) =>
    (await requestJson(`/showtimes/${encodeURIComponent(showtimeId)}/seats`, seatPrices)).data.seats,
}

export function imageUrl(value: string | null | undefined) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {
    return undefined
  }
}
