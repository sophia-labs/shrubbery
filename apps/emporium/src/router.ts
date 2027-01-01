/**
 * router.ts: where one is on Emporium's own page, kept in the hash. The page is a file that any server can hand out, so
 * the path is not its to use; what comes after the `#` reads as the path does in Sophia (address.ts).
 */
import { parseRoute, routeToHash, type Route } from '@shrubbery/emporium-views/address'

export { parseRoute, routeToHash, type Route }

/** What the router needs of a window. */
export interface RouterWindow {
  readonly location: { hash: string }
  addEventListener(type: 'hashchange', listener: () => void): void
}

export interface Router {
  current(): Route
  navigate(route: Route): void
  /** Called at once, then whenever the place changes. */
  subscribe(cb: (route: Route) => void): () => void
}

export function createRouter(win: RouterWindow = window): Router {
  const subs = new Set<(r: Route) => void>()
  // An older version has no address here: this page is of no graph, and only a graph's own vocabularies have them.
  const current = (): Route => parseRoute(win.location.hash)
  const emit = (): void => {
    for (const cb of subs) cb(current())
  }
  win.addEventListener('hashchange', emit)
  return {
    current,
    navigate(route) {
      const next = routeToHash(route)
      // The same hash is no hashchange.
      if (win.location.hash === next) emit()
      else win.location.hash = next
    },
    subscribe(cb) {
      subs.add(cb)
      cb(current())
      return () => subs.delete(cb)
    },
  }
}
