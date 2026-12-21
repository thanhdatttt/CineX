import { useRef } from 'react'
import { accountPath } from '../../app/routes'
import { Link } from '../../shared/ui/Link'
import { useCurrentUser } from '../auth'

const destinations = [
  { label: 'Khám phá', href: '#home' },
  { label: 'Phim', href: '#now-showing' },
  { label: 'Rạp chiếu', href: '#cinemas' },
  { label: 'Ưu đãi', href: '#promotions' },
]

export function HomeBrand() {
  return (
    <a className="home-brand" href="#home" aria-label="Trang chủ CineX">
      <img src="/logo.svg" alt="" width="36" height="36" />
      <span>cine<span>X</span></span>
    </a>
  )
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return destinations.map(({ label, href }) => (
    <a key={href} href={href} aria-current={href === '#home' ? 'page' : undefined} onClick={onNavigate}>
      {label}
    </a>
  ))
}

export function HomeHeader() {
  const user = useCurrentUser()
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
            <a className="home-location" href="#cinemas">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z" />
                <circle cx="12" cy="10" r="2" />
              </svg>
              TP. Hồ Chí Minh
            </a>
            <Link className="home-button home-account-link" href={user ? accountPath(user.role) : '/login'}>
              {user && <span className="home-avatar" aria-hidden="true">{user.email.charAt(0).toUpperCase()}</span>}
              {user ? 'Hồ sơ của tôi' : 'Đăng nhập'}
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
          </div>
        </div>
      </header>
    </>
  )
}
