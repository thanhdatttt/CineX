import { useEffect } from 'react'
import { AccountPage, AuthPage, useCurrentUser, useLogoutError, useSessionRefresh } from '../features/auth'
import { AuthLayout } from '../layouts/AuthLayout'
import { SiteLayout } from '../layouts/SiteLayout'
import { usePath } from '../shared/hooks/use-path'
import { navigate } from '../shared/lib/navigation'
import { Link } from '../shared/ui/Link'
import { SiteHeader } from './SiteHeader'
import { accountPath, rolePages } from './routes'

function redirectToLogin() {
  navigate('/login', true)
}

function authMode(path: string, needsSignIn: boolean) {
  if (path === '/register') return 'register'
  if (path === '/forgot-password') return 'recovery'
  if (path === '/' || path === '/login' || needsSignIn) return 'login'
}

function App() {
  const path = usePath()
  const user = useCurrentUser()
  const logoutError = useLogoutError()
  const rolePage = path === '/admin' || path === '/staff' ? rolePages[path] : undefined
  const protectedPage = path === '/account' || Boolean(rolePage)
  const needsSignIn = !user && protectedPage
  const entryMode = authMode(path, needsSignIn)

  useSessionRefresh(redirectToLogin)

  useEffect(() => {
    if (needsSignIn) redirectToLogin()
    else if (user && entryMode && path !== '/') navigate(accountPath(user.role), true)
  }, [needsSignIn, user, entryMode, path])

  let page = (
    <section className="account-panel" aria-labelledby="page-title">
      <h1 id="page-title">Page not found</h1>
      <Link className="text-link" href={user ? '/account' : '/login'}>{user ? 'Back to account' : 'Back to sign in'}</Link>
    </section>
  )
  if (user && (protectedPage || entryMode)) page = <AccountPage user={user} rolePage={rolePage} />
  if (!user && entryMode) {
    page = (
      <AuthLayout>
        <AuthPage
          mode={entryMode}
          onRegistered={redirectToLogin}
          onSignedIn={(role) => navigate(accountPath(role), true)}
        />
      </AuthLayout>
    )
  }

  return (
    <SiteLayout path={path} header={<SiteHeader path={path} authPage={user ? undefined : entryMode} />}>
      {logoutError && user && <p className="notice notice-error" role="alert">{logoutError}</p>}
      {page}
    </SiteLayout>
  )
}

export default App
