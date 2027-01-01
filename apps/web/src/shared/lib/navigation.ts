export function navigate(path: string, replace = false) {
  const { pathname, search, hash } = window.location
  if (pathname + search + hash === path) return
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
