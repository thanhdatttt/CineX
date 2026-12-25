import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function SiteLayout({
  path,
  header,
  footer,
  pageClassName,
  children,
}: {
  path: string
  header: ReactNode
  footer?: ReactNode
  pageClassName?: string
  children: ReactNode
}) {
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef<string>(null)

  useLayoutEffect(() => {
    if (previousPath.current === path) return
    const initial = previousPath.current === null
    previousPath.current = path
    const page = main.current
    if (!page) return

    const target = document.getElementById(window.location.hash.slice(1))
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView()
      return
    }
    if (initial) return

    page.focus()
    window.scrollTo(0, 0)

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const content = page.querySelector('.auth-panel, .account-panel') ?? page
    const animation = content.animate(
      [
        { opacity: 0.55, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 1000, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
    )

    return () => animation.cancel()
  }, [path])

  return (
    <div className="site">
      <a className="skip-link" href="#main">Chuyển đến nội dung chính</a>
      {header}
      <main id="main" ref={main} tabIndex={-1} className={pageClassName ? `shell page ${pageClassName}` : 'shell page'}>
        {children}
      </main>
      {footer}
    </div>
  )
}
