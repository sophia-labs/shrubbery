/**
 * address.ts: where one is among the vocabularies, as an address. In Sophia it is a path, `/emporium/workflow/AgentNode`.
 * On Emporium's own page, a file that any server can hand out, it is the same path after a `#`, as it always was.
 */

export type Route =
  | { readonly kind: 'catalogue' }
  | { readonly kind: 'pack'; readonly pack: string; readonly version?: string }
  | { readonly kind: 'class'; readonly pack: string; readonly cls: string; readonly version?: string }

/** `/emporium[/<vocabulary>[/<class>]]`, after a `#` or without one. A version stands in `?version=` of a URL. */
export function parseRoute(address: string, version?: string | null): Route {
  const [root, pack, cls] = address.replace(/^#/, '').split('/').filter(Boolean).map((part) => {
    try { return decodeURIComponent(part) } catch { return part }
  })
  if (root !== 'emporium' || !pack) return { kind: 'catalogue' }
  const older = version ? { version } : {}
  return cls ? { kind: 'class', pack, cls, ...older } : { kind: 'pack', pack, ...older }
}

export function routePath(route: Route): string {
  if (route.kind === 'catalogue') return '/emporium'
  const pack = `/emporium/${encodeURIComponent(route.pack)}`
  return route.kind === 'pack' ? pack : `${pack}/${encodeURIComponent(route.cls)}`
}

export function routeToHash(route: Route): string {
  return `#${routePath(route)}`
}

/** What a person reads above the page: each place on the way here, the last one being here. */
export function routeCrumbs(route: Route, root: string): readonly { readonly label: string; readonly route: Route }[] {
  const crumbs: { label: string; route: Route }[] = [{ label: root, route: { kind: 'catalogue' } }]
  if (route.kind === 'catalogue') return crumbs
  const { version } = route
  crumbs.push({ label: route.pack, route: { kind: 'pack', pack: route.pack, ...(version ? { version } : {}) } })
  if (route.kind === 'class') crumbs.push({ label: route.cls, route })
  return crumbs
}
