import { z } from 'zod'

const attempt = z.object({
  key: z.uuid(),
  seatIds: z.array(z.uuid()).min(1).max(10),
  createdAt: z.number(),
})
export type HoldAttempt = z.infer<typeof attempt>

export function newHoldAttempt(seatIds: string[]): HoldAttempt {
  return { key: crypto.randomUUID(), seatIds, createdAt: Date.now() }
}

export function loadHoldAttempt(storageKey: string) {
  try {
    const item = attempt.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'))
    // The server only guarantees replay for seven days.
    if (item.success && Date.now() - item.data.createdAt < 7 * 24 * 60 * 60 * 1000) return item.data
  } catch {
    // Storage can be disabled. The active screen can still retry its in-memory request.
  }
}

export function saveHoldAttempt(storageKey: string, item?: HoldAttempt) {
  try {
    if (item) sessionStorage.setItem(storageKey, JSON.stringify(item))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // A retry still uses the key held by the active screen.
  }
}
