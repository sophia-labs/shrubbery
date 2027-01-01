/** in-sophia.ts: the page and the faces that register.ts names, loaded when one of them opens. */
import { localeSource, t } from '@shrubbery/nucleus'
import type { FaceMountContext, FaceView } from '@shrubbery/runtime/layout/types'
import { createEmporiumStore, type EmporiumStore } from '@shrubbery/source/emporium'
import { parseRoute, routePath, type Route } from './address.js'
import { CATALOGUE_FACE, VOCABULARY_FACE } from './register.js'
import type { EmporiumRouteContext } from './shell.js'
import { EMPORIUM_GO, EMPORIUM_SEARCH, type EmporiumCatalogue, type EmporiumVocabulary } from './vocabularies.js'

/** The vocabularies of a graph over the shell's own tool calls, which carry the reader's session wherever Sophia runs. */
export function storeOf(toolsCall: (name: string, args: Record<string, unknown>) => Promise<unknown>, graphId: string): EmporiumStore {
  return createEmporiumStore({
    transport: {
      graphId,
      async callTool(name, args) {
        const answer = await toolsCall(name, args) as { isError?: boolean; structuredContent?: unknown; content?: readonly { text?: string }[] }
        if (answer.isError) throw new Error(answer.content?.[0]?.text ?? name)
        return answer.structuredContent ?? JSON.parse(answer.content?.[0]?.text ?? 'null')
      },
    },
  })
}

export function mountEmporium(place: HTMLElement, row: HTMLElement | null, context: EmporiumRouteContext): () => void {
  const contract = context.contract as { rawMcp?: { callTool(name: string, args: Record<string, unknown>): Promise<unknown> } } | null
  const { rawMcp } = contract ?? {}
  if (!rawMcp || !context.graphId) {
    const note = document.createElement('p')
    note.style.cssText = 'margin:0;padding:var(--mn-space-5)'
    const say = (): void => { note.textContent = t('Open a workspace first, to see its vocabularies.') }
    say()
    place.replaceChildren(note)
    const stop = localeSource.subscribe(say)
    return () => { stop(); note.remove() }
  }
  const store = createEmporiumStore({ transport: { graphId: context.graphId, callTool: (name, args) => rawMcp.callTool(name, args) } })
  const page = document.createElement('emporium-vocabularies')
  const head = document.createElement('emporium-head')
  page.store = store
  const here = (): Route => {
    const url = new URL(window.location.href)
    return parseRoute(url.pathname, url.searchParams.get('version'))
  }
  const show = (route: Route): void => {
    page.route = head.route = route
    page.searching = false
  }
  const addressOf = (route: Route): URL => {
    const url = new URL(window.location.href)
    url.pathname = routePath(route)
    url.hash = ''
    if (route.kind !== 'catalogue' && route.version) url.searchParams.set('version', route.version)
    else url.searchParams.delete('version')
    return url
  }
  const go = (event: Event): void => {
    const route = (event as CustomEvent<Route>).detail
    window.history.pushState(window.history.state, '', addressOf(route))
    show(route)
  }
  const back = (): void => {
    if (/^\/emporium(\/|$)/.test(window.location.pathname)) show(here())
  }
  // A link of Emporium's own page, `#/emporium/workflow`, read once.
  if (/^#\/emporium(\/|$)/.test(window.location.hash)) {
    window.history.replaceState(window.history.state, '', addressOf(parseRoute(window.location.hash)))
  }
  page.addEventListener(EMPORIUM_GO, go)
  head.addEventListener(EMPORIUM_GO, go)
  head.addEventListener(EMPORIUM_SEARCH, (event) => {
    page.query = head.query = (event as CustomEvent<string>).detail
    page.searching = true
  })
  window.addEventListener('popstate', back)
  show(here())
  row?.replaceChildren(head)
  place.replaceChildren(page)
  return () => {
    window.removeEventListener('popstate', back)
    head.remove()
    page.remove()
  }
}

export function mountVocabularies({ target, descriptor, lease, host }: FaceMountContext): FaceView {
  const store = lease.value as EmporiumStore
  const { resource } = descriptor
  const stops: (() => void)[] = []

  const draw = (faceId: string, params: { name?: string; version?: string; class?: string }): void => {
    const element = document.createElement(faceId === CATALOGUE_FACE ? 'emporium-catalogue' : 'emporium-vocabulary') as EmporiumCatalogue | EmporiumVocabulary
    element.store = store
    if (faceId === VOCABULARY_FACE) Object.assign(element, { name: params.name ?? '', version: params.version ?? '', cls: params.class ?? '', back: true })
    element.addEventListener(EMPORIUM_GO, (event) => void go((event as CustomEvent<Route>).detail))
    const title = (): void => host.setHeader({ title: params.name ?? t('Vocabularies'), icon: 'layers', status: params.name ? t('Vocabulary') : '' })
    for (const stop of stops.splice(0)) stop()
    stops.push(localeSource.subscribe(title))
    title()
    target.replaceChildren(element)
  }

  // Opened as any other thing beside the document is. A page that has no such place shows it in this one.
  const go = async (route: Route): Promise<void> => {
    const faceId = route.kind === 'catalogue' ? CATALOGUE_FACE : VOCABULARY_FACE
    const params = route.kind === 'catalogue' ? {} : {
      name: route.pack,
      ...(route.version ? { version: route.version } : {}),
      ...(route.kind === 'class' ? { class: route.cls } : {}),
    }
    const outcome = resource.kind === 'document'
      ? await host.navigation.open({ target: resource, view: { faceId, ...(route.kind === 'catalogue' ? {} : { params }) } })
      : null
    if (outcome?.status !== 'opened' || !outcome.leafId) draw(faceId, params)
  }

  draw(descriptor.faceId, descriptor.params ?? {})
  return {
    focus: () => false,
    blur() {},
    resize() {},
    serialize: () => descriptor,
    dispose() {
      for (const stop of stops) stop()
      target.replaceChildren()
    },
  }
}
