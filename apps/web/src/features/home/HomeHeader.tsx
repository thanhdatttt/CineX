import { useRef, type ComponentProps } from 'react'
import { accountPath } from '../../app/routes'
import { usePath } from '../../shared/hooks/use-path'
import { Link } from '../../shared/ui/Link'
import { useCurrentUser } from '../auth'

const destinations = [
  { label: 'Khám phá', href: '#home' },
  { label: 'Phim', href: '#now-showing' },
  { label: 'Rạp chiếu', href: '#cinemas' },
  { label: 'Giá vé', href: '#ticket-prices' },
  { label: 'Ưu đãi', href: '#promotions' },
  { label: 'Giới thiệu', href: '#about' },
]

export function HomeLink(props: ComponentProps<typeof Link>) {
  const path = usePath()
  return <Link {...props} href={path === '/' ? props.href : `/${props.href}`} />
}

export function HomeBrand() {
  return (
    <HomeLink className="home-brand" href="#home" aria-label="Trang chủ CineX">
      <img src="/logo.svg" alt="" width="36" height="36" />
      <span>cine<span>X</span></span>
    </HomeLink>
  )
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePath()
  return destinations.map(({ label, href }) => (
    <HomeLink key={href} href={href} aria-current={path === '/' && href === '#home' ? 'page' : undefined} onClick={onNavigate}>
      {label}
    </HomeLink>
  ))
}

export function HomeHeader() {
  const user = useCurrentUser()
  const path = usePath()
  const mobileMenu = useRef<HTMLDetailsElement>(null)
  const menuToggle = useRef<HTMLElement>(null)

  function closeMenu() {
    if (mobileMenu.current) mobileMenu.current.open = false
    menuToggle.current?.focus()
  }

  return (
    <>
      <div id="home" />
      <header className="home-header">
        <div className="shell home-header-inner">
          <HomeBrand />
          <nav className="home-nav" aria-label="Điều hướng chính"><Navigation /></nav>
          <div className="home-header-actions">
            <HomeLink className="home-location" href="#cinemas">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z" />
                <circle cx="12" cy="10" r="2" />
              </svg>
              TP. Hồ Chí Minh
            </HomeLink>
            <Link className="home-button home-search-link" href={path === '/movies' ? '#movie-search' : '/movies#movie-search'} aria-label="Tìm phim">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6" />
                <path d="m15 15 4.5 4.5" />
              </svg>
            </Link>
            <details
              ref={mobileMenu}
              className="home-mobile-menu"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && mobileMenu.current?.open) closeMenu()
              }}
            >
              <summary ref={menuToggle} className="home-button" aria-label="Menu điều hướng">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </summary>
              <nav className="shell home-nav" aria-label="Điều hướng trên thiết bị di động">
                <Navigation onNavigate={closeMenu} />
              </nav>
            </details>
            <div className="home-auth-actions">
              {user ? (
                <Link className="home-button home-account-link" href={accountPath(user.role)}>
                  <span className="home-avatar" aria-hidden="true">{user.email.charAt(0).toUpperCase()}</span>
                  Hồ sơ của tôi
                </Link>
              ) : (
                <>
                  <Link className="home-button home-account-link" href="/login">Đăng nhập</Link>
                  <Link className="home-button home-button-primary home-account-link" href="/register">Đăng ký</Link>
                </>
              )}
            </div>
          </div>
        </div>
      </header>
    </>
  )
}
