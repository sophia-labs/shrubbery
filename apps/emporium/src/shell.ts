/**
 * shell.ts: Emporium on a page of its own: the bar of every Sophia page (search, where one is, day and night, the
 * skins) over the vocabularies, which are the same elements Sophia shows at /emporium. Here they are the built-in ones:
 * the page is of no graph.
 */
import '@shrubbery/components'
import '@shrubbery/emporium-views'
import { EMPORIUM_GO, routeCrumbs, type EmporiumVocabularies } from '@shrubbery/emporium-views'
import { t, localeSource } from '@shrubbery/nucleus'
import { createEmporiumStore, type EmporiumStore } from '@shrubbery/source/emporium'
import { applySkinTheme, isVisualIdentitySkin, type Skin, type Theme } from '@shrubbery/tokens'
import { createRouter, type Route, type Router } from './router.js'

export interface ShellElements {
  readonly appBarMount: HTMLElement
  readonly contentMount: HTMLElement
}

export interface ShellOptions {
  /** Where the engine's routes are. In a browser, the `/cell` proxy. */
  readonly cellBaseUrl?: string
  readonly skin?: Skin
  readonly theme?: Theme
  readonly router?: Router
  readonly store?: EmporiumStore
}

export interface EmporiumShell {
  readonly router: Router
  readonly store: EmporiumStore
  readonly vocabularies: EmporiumVocabularies
  query(): string
  destroy(): void
}

export function bootShell(els: ShellElements, opts: ShellOptions = {}): EmporiumShell {
  let skin: Skin = opts.skin ?? 'emporium'
  let theme: Theme = opts.theme ?? 'light'
  const router = opts.router ?? createRouter()
  const store = opts.store ?? createEmporiumStore({ transport: { baseUrl: opts.cellBaseUrl ?? '/cell' } })

  const bar = document.createElement('mn-app-bar')
  const vocabularies = document.createElement('emporium-vocabularies')
  bar.brand = 'Emporium'
  bar.glyph = 'layers'
  bar.controls = ['theme', 'skin']
  vocabularies.store = store

  const dress = (): void => {
    applySkinTheme({ skin, theme })
    bar.isDark = theme === 'dark'
    // Nidra's skin is an app's, not one of the bar's: under it the bar wears Garden's.
    bar.activeSkin = skin === 'nidra' ? 'garden' : skin
  }
  const words = (): void => {
    bar.searchPlaceholder = t('Search vocabularies')
    const crumbs = routeCrumbs(router.current(), 'Emporium')
    bar.crumbs = crumbs.map(({ label }, index) => index === crumbs.length - 1 && index > 0 ? { label } : { label, id: String(index) })
  }

  bar.addEventListener('mn-navigate-home', () => router.navigate({ kind: 'catalogue' }))
  bar.addEventListener('mn-search', (event) => {
    bar.query = vocabularies.query = (event as CustomEvent<{ query: string }>).detail.query
    vocabularies.searching = true
  })
  bar.addEventListener('mn-crumb', (event) => {
    const { id } = (event as CustomEvent<{ id?: string }>).detail
    const crumb = id === undefined ? undefined : routeCrumbs(router.current(), 'Emporium')[Number(id)]
    if (crumb) router.navigate(crumb.route)
  })
  bar.addEventListener('mn-theme-toggle', () => {
    theme = theme === 'dark' ? 'light' : 'dark'
    dress()
  })
  bar.addEventListener('mn-skin-select', (event) => {
    const chosen = (event as CustomEvent<{ skin?: unknown }>).detail?.skin
    if (!isVisualIdentitySkin(chosen)) return
    skin = chosen
    dress()
  })
  vocabularies.addEventListener(EMPORIUM_GO, (event) => router.navigate((event as CustomEvent<Route>).detail))

  dress()
  els.appBarMount.replaceChildren(bar)
  els.contentMount.replaceChildren(vocabularies)
  const stops = [
    router.subscribe((route) => {
      vocabularies.route = route
      vocabularies.searching = false
      words()
    }),
    localeSource.subscribe(words),
  ]

  return {
    router,
    store,
    vocabularies,
    query: () => vocabularies.query,
    destroy() {
      for (const stop of stops) stop()
      bar.remove()
      vocabularies.remove()
    },
  }
}
