import { useEffect } from 'react'
import { AccountPage, AuthPage, useCurrentUser, useLogoutError, useSessionRefresh } from '../features/auth'
import { HomeHeader } from '../features/home/HomeHeader'
import { HomeFooter, HomePage } from '../features/home/HomePage'
import { MovieDetailPage } from '../features/movies/MovieDetailPage'
import { MovieListingPage } from '../features/movies/MovieListingPage'
import { movieIdIsValid } from '../features/home/home-api'
import { ReservationPage } from '../features/reservations/ReservationPage'
import { AuthLayout } from '../layouts/AuthLayout'
import { SiteLayout } from '../layouts/SiteLayout'
import { usePath, useSearch } from '../shared/hooks/use-path'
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

function reservationRoute(path: string) {
  const seats = /^\/showtimes\/([^/]+)\/seats$/.exec(path)
  if (seats) return { id: seats[1], held: false }
  const hold = /^\/reservations\/([^/]+)$/.exec(path)
  if (hold) return { id: hold[1], held: true }
}

function App() {
  const path = usePath()
  const search = useSearch()
  const isHome = path === '/'
  const movieId = /^\/movies\/([^/]+)\/?$/.exec(path)?.[1]
  const reservation = reservationRoute(path)
  const candidate = new URLSearchParams(search).get('returnTo')
  const returnRoute = candidate && reservationRoute(candidate)
  const returnTo = returnRoute && movieIdIsValid(returnRoute.id) ? candidate ?? undefined : undefined
  const user = useCurrentUser()
  const logoutError = useLogoutError()
  const rolePage = path === '/admin' || path === '/staff' ? rolePages[path] : undefined
  const protectedPage = path === '/account' || Boolean(rolePage)
  const needsSignIn = !user && protectedPage
  const entryMode = authMode(path, needsSignIn)

  useSessionRefresh(redirectToLogin)

  useEffect(() => {
    if (needsSignIn) redirectToLogin()
    else if (user && entryMode) navigate((user.role === 'CUSTOMER' && returnTo) || accountPath(user.role), true)
  }, [needsSignIn, user, entryMode, returnTo])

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
          returnTo={returnTo}
          onRegistered={() => navigate(returnTo ? `/login?${new URLSearchParams({ returnTo })}` : '/login', true)}
          onSignedIn={(role) => navigate((role === 'CUSTOMER' && returnTo) || accountPath(role), true)}
        />
      </AuthLayout>
    )
  }

  if (isHome || path === '/movies' || movieId || reservation) {
    return (
      <SiteLayout path={path} header={<HomeHeader />} footer={<HomeFooter />} pageClassName="home-page">
        {isHome ? <HomePage /> : movieId ? <MovieDetailPage movieId={movieId} />
          : reservation ? <ReservationPage {...reservation} /> : <MovieListingPage />}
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
