import { useCurrentUser, useSignOut } from '../features/auth'
import { navigate } from '../shared/lib/navigation'
import { Link } from '../shared/ui/Link'
import { accountPath, rolePages } from './routes'

export function SiteHeader({ path }: { path: string }) {
  const user = useCurrentUser()
  const { signOut, operation } = useSignOut()
  const home = user ? accountPath(user.role) : '/'
  const rolePage = home === '/admin' || home === '/staff' ? rolePages[home] : undefined

  async function handleSignOut() {
    if (await signOut()) navigate('/login', true)
  }

  return (
    <header className="site-header">
      <div className="shell header-inner">
        <Link className="brand" href={home} aria-label="CineX home">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <span>Cine<span>X</span></span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          {user ? (
            <>
              <Link href="/account" aria-current={path === '/account' ? 'page' : undefined}>Account</Link>
              {rolePage && <Link href={home} aria-current={path === home ? 'page' : undefined}>{rolePage.title}</Link>}
              <button type="button" onClick={handleSignOut} disabled={operation !== null}>
                {operation === 'logout' ? 'Signing out…' : operation === 'refresh' ? 'Refreshing session…' : 'Sign out'}
              </button>
            </>
          ) : (
            <>
              <Link href="/login">Sign in</Link>
              <Link href="/register">Sign up</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}
