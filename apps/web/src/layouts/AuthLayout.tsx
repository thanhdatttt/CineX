import type { ReactNode } from 'react'

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <section className="auth-layout" aria-labelledby="page-title">
      <div className="cinema-panel" aria-hidden="true">
        <div className="cinema-screen"><img src="/CineX-Logo.png" alt="" width="1536" height="1024" /></div>
      </div>
      <div className="auth-panel">{children}</div>
    </section>
  )
}
