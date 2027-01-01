import { z } from 'zod'
import { requestJson } from '../../shared/lib/http'

const seat = z.object({
  seatId: z.uuid(),
  rowLabel: z.string(),
  seatNumber: z.number().int().positive(),
  seatType: z.enum(['STANDARD', 'VIP', 'COUPLE']),
  status: z.enum(['AVAILABLE', 'HELD', 'BOOKED']),
  priceMinor: z.number().int().nonnegative(),
  currency: z.literal('VND'),
})

const seatMap = z.object({ data: z.object({ showtimeId: z.uuid(), seats: z.array(seat) }) })
const reservation = z.object({
  data: z.object({
    id: z.uuid(),
    showtimeId: z.uuid(),
    seatIds: z.array(z.uuid()),
    status: z.enum(['ACTIVE', 'PAYMENT_PENDING', 'CONFIRMED', 'EXPIRED', 'CANCELLED', 'FAILED']),
    expiresAt: z.iso.datetime(),
    price: z.object({ totalMinor: z.number().int().nonnegative(), currency: z.literal('VND') }),
  }),
})

export type Seat = z.infer<typeof seat>
export type Reservation = z.infer<typeof reservation>['data']

export const seatPath = (showtimeId: string) => `/showtimes/${encodeURIComponent(showtimeId)}/seats`
export const reservationPath = (id: string) => `/reservations/${encodeURIComponent(id)}`

export const reservationApi = {
  seatMap: async (showtimeId: string, signal: AbortSignal) =>
    (await requestJson(seatPath(showtimeId), seatMap, { signal })).data.seats,
  create: async (showtimeId: string, seatIds: string[], accessToken: string, idempotencyKey: string) =>
    (await requestJson('/reservations', reservation, {
      method: 'POST', body: { showtimeId, seatIds }, accessToken, idempotencyKey,
    })).data,
  detail: async (id: string, accessToken: string, signal: AbortSignal) =>
    (await requestJson(reservationPath(id), reservation, { accessToken, signal })).data,
  release: async (id: string, accessToken: string) =>
    (await requestJson(`${reservationPath(id)}/release`, reservation, { method: 'POST', accessToken })).data,
}
