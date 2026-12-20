import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function SiteLayout({
  path,
  header,
  children,
}: {
  path: string
  header: ReactNode
  children: ReactNode
}) {
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef(path)

  useLayoutEffect(() => {
    if (previousPath.current === path) return
    previousPath.current = path
    const page = main.current
    if (!page) return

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
      <a className="skip-link" href="#main">Skip to main content</a>
      {header}
      <main id="main" ref={main} tabIndex={-1} className="shell page">{children}</main>
    </div>
  )
}
