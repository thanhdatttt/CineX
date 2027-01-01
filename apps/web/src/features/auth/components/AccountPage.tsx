import { Link } from '../../../shared/ui/Link'
import type { User } from '../api/auth-api'

interface RolePage {
  role: User['role']
  title: string
  detail: string
}

const roleNames: Record<User['role'], string> = {
  CUSTOMER: 'Khách hàng',
  ADMIN: 'Quản trị viên',
  STAFF: 'Nhân viên rạp',
}

export function AccountPage({ user, rolePage }: { user: User; rolePage?: RolePage }) {
  const denied = rolePage && rolePage.role !== user.role
  const title = denied ? 'Không có quyền truy cập' : rolePage?.title ?? 'Tài khoản'

  return (
    <section className="account-panel" aria-labelledby="page-title">
      <h1 id="page-title">{title}</h1>
      {denied ? (
        <p className="intro" role="alert">Tài khoản của bạn không có quyền truy cập trang này.</p>
      ) : rolePage ? (
        <p className="intro">{rolePage.detail}</p>
      ) : (
        <dl className="account-details">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Vai trò</dt><dd>{roleNames[user.role]}</dd></div>
        </dl>
      )}
      {rolePage && <Link className="text-link" href="/account">Về trang tài khoản</Link>}
    </section>
  )
}
