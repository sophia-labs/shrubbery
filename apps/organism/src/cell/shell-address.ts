/**
 * shell-address.ts: where the desk is, in its address.
 *
 * The address names the app and the one thing open in the centre, beside the graph. This module reads it, and it is
 * the one writer of it: the shell says that something may have moved (`moved`), and once the turn is over the address
 * is made to say what is on screen. A person's move is a step that Back returns from; what follows from something
 * else (a pane taking the focus, a restored session, Back itself) rewrites the step it is in. Parameters that are not
 * named here are kept.
 *
 *   app      an app the desk draws (`appRootRegions`); absent for the desk itself
 *   doc      the open document
 *   wb, wf   the open board, the open workflow
 *   object   the object page, over the board or workflow that waits beneath it
 */
import { gardenGraphLocation, gardenGraphPath } from './garden-home-route.js'
import { linkableDocumentId } from './notebook-links.js'

export const PLACE_KEYS = ['app', 'doc', 'wb', 'wf', 'object'] as const
export type ShellPlace = Readonly<Record<(typeof PLACE_KEYS)[number], string | null>>
export const NOWHERE: ShellPlace = Object.freeze({ app: null, doc: null, wb: null, wf: null, object: null })

const APP_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i

/** What an address names. The Explorer's first links said `explorerDocument`; they are read for ever. */
export function placeOfAddress(url: URL): ShellPlace {
  const value = (name: string): string | null => url.searchParams.get(name)?.trim() || null
  const app = value('app')
  return {
    app: app && APP_ID.test(app) && app !== 'garden' ? app : null,
    doc: value('doc') ?? value('explorerDocument'),
    wb: value('wb'),
    wf: value('wf'),
    object: value('object'),
  }
}

export function samePlace(a: ShellPlace, b: ShellPlace): boolean {
  return PLACE_KEYS.every(key => a[key] === b[key])
}

/** The graph an address names, in either form: `/g/<id>`, or `?graph=<id>` (Sophia.app and a self-host). */
export function graphOfAddress(url: URL): string | null {
  return gardenGraphLocation(url)?.graphId
    ?? (url.searchParams.get('graph')?.trim() || url.searchParams.get('graph_id')?.trim() || null)
}

/**
 * The document a page was opened at, if its address names one of this graph. Opening a document connects to it, which
 * would make one that is not there: the shell waits for the document in the workspace's own list.
 */
export function documentOfArrival(url: URL, graphId: string): string | null {
  const named = graphOfAddress(url)
  const { doc, wb, wf, object } = placeOfAddress(url)
  if (!doc || !linkableDocumentId(doc) || (named !== null && named !== graphId) || wb || wf || object) return null
  return doc
}

/** `url` naming `place` in `graphId`. A place in no graph would open nothing, so the graph is always there with one. */
export function addressOfPlace(url: URL, place: ShellPlace, graphId: string): URL {
  const next = new URL(url)
  if (place.wf !== (url.searchParams.get('wf')?.trim() || null)) next.searchParams.delete('wfinput')
  next.searchParams.delete('explorerDocument')
  for (const key of PLACE_KEYS) {
    const value = place[key]
    if (value) next.searchParams.set(key, value)
    else next.searchParams.delete(key)
  }
  const named = graphOfAddress(url)
  if (named !== graphId && (named !== null || !samePlace(place, NOWHERE))) {
    if (gardenGraphLocation(url)) next.pathname = gardenGraphPath(graphId)
    else {
      next.searchParams.delete('graph_id')
      next.searchParams.set('graph', graphId)
    }
  }
  return next
}

export interface ShellAddressHost {
  readonly window: Pick<Window, 'location' | 'history'>
  /** What is on screen now, or null while the address must be left alone (another page's, or an arrival still awaited). */
  now(): { readonly place: ShellPlace; readonly graphId: string } | null
}

export interface ShellAddress {
  /** Something may have moved: the address follows at the end of this turn. */
  moved(): void
  /** The same, as a consequence of something else: no step of its own. */
  follow(): void
  /** A parameter that is a detail of the place (the zoomed block, the right panel), written with it. */
  set(name: string, value: string | null): void
  /** What the address says of a parameter, one that is about to be written included. */
  get(name: string): string | null
  /** Write now, before the address is read by somebody else. */
  settle(): void
}

export function createShellAddress(host: ShellAddressHost): ShellAddress {
  const details = new Map<string, string | null>()
  let queued = false
  let following = true // the first address written is the arrival's own
  let graph: string | null = null

  const settle = (): void => {
    queued = false
    const before = new URL(host.window.location.href)
    let next = new URL(before)
    for (const [name, value] of details) {
      if (value) next.searchParams.set(name, value)
      else next.searchParams.delete(name)
    }
    details.clear()
    const now = host.now()
    let step = false
    if (now) {
      step = !following && graph === now.graphId && !samePlace(placeOfAddress(before), now.place)
      next = addressOfPlace(next, now.place, now.graphId)
      following = false
      graph = now.graphId
    }
    if (next.href === before.href) return
    try {
      if (!step) host.window.history.replaceState(host.window.history.state, '', next)
      else {
        // The step that is left keeps the address it had, its own details among them.
        host.window.history.pushState(null, '', next)
      }
    } catch { /* a browser may refuse a burst of history writes; the shell's state stands */ }
  }
  const queue = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(() => { if (queued) settle() })
  }
  return {
    moved: queue,
    follow() { following = true; queue() },
    set(name, value) { details.set(name, value); queue() },
    get: name => details.has(name) ? details.get(name) ?? null : new URL(host.window.location.href).searchParams.get(name),
    settle() { if (queued) settle() },
  }
}

/** The window's name for what is on screen. The desk with nothing open is named by itself. */
export function shellTitle(parts: { readonly app: string; readonly open?: string | null; readonly workspace?: string | null }): string {
  const names = [parts.open?.trim() || parts.app, parts.workspace?.trim()].filter(Boolean)
  return [...names, ...(parts.open?.trim() || !parts.app.startsWith('Sophia') ? ['Sophia'] : [])].join(' · ')
}
