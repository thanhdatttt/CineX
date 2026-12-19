import { useEffect, useRef, type ReactNode } from 'react'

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

  useEffect(() => {
    if (previousPath.current === path) return
    previousPath.current = path
    main.current?.focus()
    window.scrollTo(0, 0)
  }, [path])

  return (
    <div className="site">
      <a className="skip-link" href="#main">Skip to main content</a>
      {header}
      <main id="main" ref={main} tabIndex={-1} className="shell page">{children}</main>
    </div>
  )
}
