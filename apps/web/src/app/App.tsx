import { useEffect } from 'react'
import { AccountPage, AuthPage, useCurrentUser, useLogoutError, useSessionRefresh } from '../features/auth'
import { HomeHeader } from '../features/home/HomeHeader'
import { HomeFooter, HomePage, MovieListingPage } from '../features/home/HomePage'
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
  if (path === '/login' || needsSignIn) return 'login'
}

function App() {
  const path = usePath()
  const isHome = path === '/'
  const user = useCurrentUser()
  const logoutError = useLogoutError()
  const rolePage = path === '/admin' || path === '/staff' ? rolePages[path] : undefined
  const protectedPage = path === '/account' || Boolean(rolePage)
  const needsSignIn = !user && protectedPage
  const entryMode = authMode(path, needsSignIn)

  useSessionRefresh(redirectToLogin)

  useEffect(() => {
    if (needsSignIn) redirectToLogin()
    else if (user && entryMode) navigate(accountPath(user.role), true)
  }, [needsSignIn, user, entryMode])

  let page = (
    <section className="account-panel" aria-labelledby="page-title">
      <h1 id="page-title">Không tìm thấy trang</h1>
      <Link className="text-link" href={user ? '/account' : '/login'}>{user ? 'Về trang tài khoản' : 'Về trang đăng nhập'}</Link>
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

  if (isHome || path === '/movies') {
    return (
      <SiteLayout path={path} header={<HomeHeader />} footer={<HomeFooter />} pageClassName="home-page">
        {isHome ? <HomePage /> : <MovieListingPage />}
      </SiteLayout>
    )
  }

  return (
    <SiteLayout path={path} header={!user && entryMode ? null : <SiteHeader path={path} />}>
      {logoutError && user && <p className="notice notice-error" role="alert">{logoutError}</p>}
      {page}
    </SiteLayout>
  )
}

export default App
