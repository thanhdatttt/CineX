import type { ReactNode } from 'react'
import { AuthIcon } from '../shared/ui/AuthIcon'
import { Link } from '../shared/ui/Link'
import './auth.css'

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <section className="auth-layout" aria-labelledby="page-title">
      <div className="cinema-panel">
        <Link className="cinema-brand" href="/" aria-label="Trang chủ CineX">
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <span>cine<strong>X</strong></span>
        </Link>
        <div className="cinema-copy">
          <p className="cinema-kicker">Dành cho người yêu điện ảnh</p>
          <p className="cinema-title">Phim bạn chọn <span>Khoảnh khắc của bạn</span></p>
          <p className="cinema-description">Tìm suất chiếu và đặt chỗ ngồi bạn yêu thích.</p>
        </div>
      </div>
      <div className="auth-side">
        <div className="auth-meta">
          <Link className="auth-home" href="/" aria-label="Về trang chủ" title="Về trang chủ">
            <AuthIcon name="back" />
          </Link>
        </div>
        <div className="auth-panel">{children}</div>
        <footer className="auth-footer">
          <span>© {new Date().getFullYear()} cineX</span>
          <span>Hẹn gặp bạn tại rạp.</span>
        </footer>
      </div>
    </section>
  )
}
