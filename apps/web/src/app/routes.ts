import type { User } from '../features/auth'

export const rolePages = {
  '/admin': { role: 'ADMIN', title: 'Quản trị', detail: 'Tính năng quản lý phim, rạp và suất chiếu sẽ có trong bản cập nhật sau.' },
  '/staff': { role: 'STAFF', title: 'Kiểm vé', detail: 'Tính năng kiểm vé sẽ có trong bản cập nhật sau.' },
} as const

const accountPaths = {
  CUSTOMER: '/account',
  ADMIN: '/admin',
  STAFF: '/staff',
} as const satisfies Record<User['role'], string>

export function accountPath(role: User['role']) {
  return accountPaths[role]
}
