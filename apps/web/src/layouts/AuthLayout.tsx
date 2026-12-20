import type { ReactNode } from 'react'
import { AuthIcon } from '../shared/ui/AuthIcon'
import { Link } from '../shared/ui/Link'
import './auth.css'

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <section className="auth-layout" aria-labelledby="page-title">
      <div className="cinema-panel">
        <Link className="cinema-brand" href="/" aria-label="CineX home">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <span>cine<strong>X</strong></span>
        </Link>
        <div className="cinema-copy">
          <p className="cinema-kicker">Made for movie lovers</p>
          <p className="cinema-title">Your Movie <span>Your Moment</span></p>
          <p className="cinema-description">Explore showtimes and book your perfect seat. Your next cinema experience starts here.</p>
        </div>
      </div>
      <div className="auth-side">
        <div className="auth-meta">
          <span>CineX account</span>
          <span><AuthIcon name="lock" />Secure access</span>
        </div>
        <div className="auth-panel">{children}</div>
        <footer className="auth-footer">
          <span>© {new Date().getFullYear()} cineX</span>
          <span>See you at the movies.</span>
        </footer>
      </div>
    </section>
  )
}
