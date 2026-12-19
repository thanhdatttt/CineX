import { Link } from '../../../shared/ui/Link'
import type { User } from '../api/auth-api'

interface RolePage {
  role: User['role']
  title: string
  detail: string
}

const roleNames: Record<User['role'], string> = {
  CUSTOMER: 'Customer',
  ADMIN: 'Administrator',
  STAFF: 'Cinema staff',
}

export function AccountPage({ user, rolePage }: { user: User; rolePage?: RolePage }) {
  const denied = rolePage && rolePage.role !== user.role
  const title = denied ? 'Access denied' : rolePage?.title ?? 'Account'

  return (
    <section className="account-panel" aria-labelledby="page-title">
      <h1 id="page-title">{title}</h1>
      {denied ? (
        <p className="intro" role="alert">Your role does not have permission to access this page.</p>
      ) : rolePage ? (
        <p className="intro">{rolePage.detail}</p>
      ) : (
        <dl className="account-details">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Role</dt><dd>{roleNames[user.role]}</dd></div>
        </dl>
      )}
      {rolePage && <Link className="text-link" href="/account">Back to account</Link>}
    </section>
  )
}
