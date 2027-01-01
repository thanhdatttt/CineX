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
const pagination = z.object({ totalPages: z.number().int().nonnegative() })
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
const screening = z.object({
  ...showtimes.shape.data.element.shape,
  movie: z.object({ id: z.uuid(), title: z.string() }),
  room: z.object({ name: z.string(), cinema: z.object({ name: z.string().optional(), timezone: z.string() }) }),
})

export type HomeMovie = z.infer<typeof movie>
export type HomeCinema = z.infer<typeof cinemas>['data'][number]

export const homeApi = {
  nowShowing: async () => (await requestJson('/movies?filter=nowShowing&limit=4', movies)).data,
  comingSoon: async () => (await requestJson('/movies?filter=comingSoon&limit=3', movies)).data,
  cinemas: async () => (await requestJson('/cinemas?limit=3', cinemas)).data,
  showtimes: async (cinemaId: string) =>
    (await requestJson(`/cinemas/${encodeURIComponent(cinemaId)}/showtimes?limit=4`, showtimes)).data,
  seatPrices: async (showtimeId: string) =>
    (await requestJson(`/showtimes/${encodeURIComponent(showtimeId)}/seats`, seatPrices)).data.seats,
}

export function movieIdIsValid(id: string) {
  return z.uuid().safeParse(id).success
}

async function allPages<T>(
  path: string,
  item: z.ZodType<T>,
  params: URLSearchParams,
  signal: AbortSignal,
) {
  const schema = z.object({ data: z.array(item), meta: pagination })
  const items: T[] = []
  const query = new URLSearchParams(params)
  query.set('limit', '100')
  let totalPages = 1

  // Apply movie-specific filtering and sorting after reading all API pages.
  for (let page = 1; page <= totalPages; page += 1) {
    query.set('page', String(page))
    const result = await requestJson(`${path}?${query}`, schema, { signal })
    items.push(...result.data)
    totalPages = result.meta.totalPages
  }
  return items
}

export const movieApi = {
  list: (filter: string, q: string, signal: AbortSignal) => {
    const params = new URLSearchParams()
    if (filter) params.set('filter', filter)
    if (q) params.set('q', q)
    return allPages('/movies', movie, params, signal)
  },
  detail: async (id: string, signal: AbortSignal) =>
    (await requestJson(`/movies/${encodeURIComponent(id)}`, z.object({ data: movie }), { signal })).data,
  cinemas: (signal: AbortSignal) =>
    allPages('/cinemas', cinemas.shape.data.element, new URLSearchParams(), signal),
  showtimes: async (cinemaId: string, movieId: string, date: string, signal: AbortSignal) => {
    const params = new URLSearchParams()
    if (z.iso.date().safeParse(date).success && !date.startsWith('0000')) params.set('date', date)
    const times = await allPages(`/cinemas/${encodeURIComponent(cinemaId)}/showtimes`, screening, params, signal)
    return times.filter((time) => time.movie.id === movieId)
  },
  showtime: async (id: string, signal: AbortSignal) =>
    (await requestJson(`/showtimes/${encodeURIComponent(id)}`, z.object({ data: screening }), { signal })).data,
}

export type MovieShowtime = z.infer<typeof screening>

export function imageUrl(value: string | null | undefined) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {
    return undefined
  }
}
