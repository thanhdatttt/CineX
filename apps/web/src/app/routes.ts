import type { User } from '../features/auth'

export const rolePages = {
  '/admin': { role: 'ADMIN', title: 'Administration', detail: 'Movie, cinema, and showtime management will be available in a future update.' },
  '/staff': { role: 'STAFF', title: 'Ticket validation', detail: 'Ticket validation will be available in a future update.' },
} as const

const accountPaths = {
  CUSTOMER: '/account',
  ADMIN: '/admin',
  STAFF: '/staff',
} as const satisfies Record<User['role'], string>

export function accountPath(role: User['role']) {
  return accountPaths[role]
}
