/**
 * app-registry: every Sophia app, in one list.
 *
 * What an app is called, how it is drawn, where it stands in the list, what it is about and how it opens are written
 * here and nowhere else. `listApps` answers the one question every bar, palette and address asks: which apps does
 * this person have, here, and where does each lead. Two shells that ask it the same question draw the same rows.
 *
 * Ids are code names and are kept for ever: graphs, addresses and stored layouts hold them. Names are what a person
 * reads, and may change here.
 *
 * Who may use an unreleased app is not decided here: the audience table is `@shrubbery/source/features`, and its
 * answer comes in as `allows`. An app that a build carries as an extension needs no entry; its route says what it is.
 *
 * Backend-free: pure data and pure functions. No lit, no stores.
 */

import { t } from '@shrubbery/nucleus'

/**
 * Release stage shown beside an app's name in the launcher. Absent = a
 * released app with no tag. Data, not a special case: any entry (or
 * a shell's ChromeAppTab) may carry one.
 */
export type SophiaAppStage = 'experimental' | 'beta' | 'preview'

/** What an app opens on: the graph the person is in, a graph of its own, or none. */
export type AppSubject = 'graph' | 'own' | 'none'

/** How an app opens where nothing draws it in the window: inside Sophia Desk, at a path of this site, or on a site of its own. */
export type AppOpening =
  | { readonly kind: 'in-shell' }
  | { readonly kind: 'route'; readonly path: string }
  | { readonly kind: 'site'; readonly href: string }

/** Launcher identity for one app. */
export interface SophiaAppIdentity {
  readonly id: string
  readonly label: string
  /** An icons.ts glyph name. */
  readonly icon: string
  /** One line for the launcher. */
  readonly description: string
  /** Release stage tag for the launcher (see SophiaAppStage). */
  readonly stage?: SophiaAppStage
}

export interface AppEntry extends SophiaAppIdentity {
  readonly subject: AppSubject
  readonly open: AppOpening
  /** Is its page or site there for this person? An app the graph itself declares is listed without asking. */
  offered(facts: AppFacts): boolean
}

/** What a page knows about the person, the build and the services when it lists the apps. */
export interface AppFacts {
  readonly mode: 'hosted' | 'local'
  /** May this session use the feature? (`isEnabled` of `@shrubbery/source/features`.) */
  allows(feature: string): boolean
  /** Ids of the apps with files of their own that are served beside this page. */
  readonly served: readonly string[]
  /** A local Sophia that has a Sophia Compute, running or not. */
  readonly compute: boolean
  /** The extension routes compiled into this build. */
  readonly routes: readonly AppRoute[]
  /** A development server: apps with servers of their own are reached there. */
  readonly dev: boolean
}

/** An extension route as the list needs it (the shell's `ShellExtensionRoute` has this shape). */
export interface AppRoute {
  readonly id: string
  readonly label: string
  readonly icon: string
  readonly description?: string
  readonly stage?: string
  readonly subject?: AppSubject
}

const byRoute = (id: string) => (facts: AppFacts): boolean => facts.routes.some(route => route.id === id)
const inShellOnly = (): boolean => false

/**
 * Every known app, in the order the list shows them: the desk first, then the
 * apps that work on its graph, then those that stand apart. An app that is not
 * here comes after all of these, in the order it was given.
 */
export const APP_ENTRIES: readonly AppEntry[] = Object.freeze([
  {
    id: 'garden', label: 'Sophia Desk', icon: 'sprout', subject: 'graph',
    get description() { return t('Notes, documents and the knowledge graph') },
    open: { kind: 'route', path: '/' }, offered: () => true,
  },
  {
    id: 'choreograph', label: 'Compute', icon: 'workflow', subject: 'graph',
    get description() { return t('Agents, runs and workflows') },
    open: { kind: 'route', path: '/choreograph' }, offered: facts => facts.compute || facts.allows('choreograph'),
  },
  {
    id: 'grapevine', label: 'Chat', icon: 'message-circle', subject: 'graph',
    get description() { return t('Conversations with your agents') },
    open: { kind: 'in-shell' }, offered: inShellOnly,
  },
  {
    id: 'reader', label: 'Reader', icon: 'book-open', subject: 'none',
    get description() { return t('Read and mark documents, PDFs and books') },
    open: { kind: 'route', path: '/read.html' }, offered: facts => facts.served.includes('reader'),
  },
  {
    id: 'emporium', label: 'Emporium', icon: 'layers', subject: 'graph',
    get description() { return t('Vocabularies') },
    open: { kind: 'route', path: '/emporium' }, offered: byRoute('emporium'),
  },
  {
    id: 'explorer', label: 'Explorer', icon: 'network', subject: 'graph', stage: 'preview',
    get description() { return t('Map relationships, trace paths and query RDF in this workspace.') },
    open: { kind: 'route', path: '/explorer' }, offered: byRoute('explorer'),
  },
  {
    id: 'flow', label: 'Flow', icon: 'network', subject: 'graph',
    get description() { return t('Mithras Flow: systems, requirements and trades on one board') },
    open: { kind: 'in-shell' }, offered: inShellOnly,
  },
  {
    id: 'hoja', label: 'Hoja', icon: 'leaf', subject: 'graph', stage: 'experimental',
    get description() { return t('A quiet place for your notes') },
    open: { kind: 'route', path: '/hoja/' },
    offered: facts => facts.allows('hoja-v2') && (facts.mode !== 'hosted' || facts.dev || facts.served.includes('hoja')),
  },
  {
    // Listed once a build registers its route.
    id: 'koch', label: 'Koch', icon: 'audio-lines', subject: 'graph', stage: 'experimental',
    get description() { return t('Practise Morse by ear and by hand') },
    open: { kind: 'route', path: '/koch' }, offered: byRoute('koch'),
  },
  {
    id: 'ovillo', label: 'Ovillo', icon: 'ovillo', subject: 'none', stage: 'experimental',
    get description() { return t('Pieces played by Ariadne Worlds, and their energy') },
    open: { kind: 'site', href: 'https://ovillo.sophia-labs.com/' }, offered: () => true,
  },
] satisfies readonly AppEntry[])

/** The entries by id. */
export const SOPHIA_APPS: Readonly<Record<string, AppEntry>> = Object.freeze(Object.fromEntries(APP_ENTRIES.map(entry => [entry.id, entry])))

/** Canonical order. An id not listed here sorts after every known one, keeping the order it was given in. */
export const SOPHIA_APP_ORDER: readonly string[] = Object.freeze(APP_ENTRIES.map(entry => entry.id))

/** The registered identity for an id; an unknown id gets a title-cased label and a generic tile. */
export function sophiaApp(id: string): SophiaAppIdentity {
  if (Object.hasOwn(SOPHIA_APPS, id)) return SOPHIA_APPS[id] as AppEntry
  return {
    id,
    label: id.length > 0 ? id.charAt(0).toUpperCase() + id.slice(1) : id,
    icon: 'layers',
    description: '',
  }
}

/** The accessible name for an app in the launcher: "Hoja (experimental)" when staged. */
export function sophiaAppAccessibleName(label: string, stage: string | null | undefined): string {
  return stage ? `${label} (${stage})` : label
}

/** Sort entries by the canonical order; unknown ids keep their relative order at the end. */
export function orderSophiaApps<T extends { readonly id: string }>(entries: readonly T[]): T[] {
  const rank = (id: string): number => {
    const index = SOPHIA_APP_ORDER.indexOf(id)
    return index === -1 ? SOPHIA_APP_ORDER.length : index
  }
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry.id) - rank(b.entry.id) || a.index - b.index)
    .map(({ entry }) => entry)
}

/** The graph a link lands in, and whose it is: two people may each have a graph of the same name. */
export interface AppPlace {
  readonly graphId?: string | null
  /** The graph's owner when it is not the reader (`user:<sub>`). */
  readonly owner?: string | null
}

/**
 * `base` with the workspace in it: `?graph=<id>`, and `&owner=` for a graph that belongs to somebody else. Any other
 * query the base carries is kept, relative bases stay relative, and with no graph the base comes back untouched.
 */
export function sophiaAppHref(base: string, graphId: string | null | undefined, owner?: string | null): string {
  const graph = graphId?.trim() ?? ''
  if (!base || !graph) return base
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(base)
  const url = new URL(base, 'http://sophia.invalid')
  url.searchParams.set('graph', graph)
  if (owner?.trim()) url.searchParams.set('owner', owner.trim())
  if (absolute) return url.href
  return `${url.pathname}${url.search}${url.hash}`
}

/**
 * Where an app opens from outside the desk. An app about the graph carries the graph and its owner; an app that the
 * desk draws is the desk's own address with `?app=`; an app with a graph of its own, or none, carries neither.
 */
export function appHref(app: { readonly id: string; readonly subject: AppSubject; readonly open: AppOpening }, place: AppPlace, base?: string): string {
  if (app.open.kind === 'site') return app.open.href
  const path = base ?? (app.open.kind === 'route' ? app.open.path : `/?app=${encodeURIComponent(app.id)}`)
  return app.subject === 'graph' ? sophiaAppHref(path, place.graphId, place.owner) : path
}

export interface ListAppsInput extends AppFacts, AppPlace {
  /** The apps the graph's own layout declares (`deriveAppTabs`), with those the shell joins to it. */
  readonly declared: readonly string[]
  /** This page is the desk: it draws the declared apps in place. Any other page links to them. */
  readonly inShell: boolean
  /** The app on screen: its row is the current one, and leads nowhere. Null on a page that is no app (Settings). */
  readonly current: string | null
  /** Where an app is served when that is not its registered address (a development server). */
  readonly addresses?: Readonly<Record<string, string>>
  /** Apps that are listed and cannot be used here, each with the sentence that says why. */
  readonly unavailable?: Readonly<Record<string, string>>
}

/** One app as a bar lists it. */
export interface AppRow {
  readonly id: string
  readonly label: string
  readonly icon?: string
  readonly description?: string
  readonly stage?: string
  readonly subject: AppSubject
  /** Opens in this window. False: the row is a link that loads a page. */
  readonly inPlace: boolean
  readonly href: string
  /** A site of its own, opened beside this one. */
  readonly external?: boolean
  /** Why it cannot be used here; the row is then drawn dimmed, with this sentence. */
  readonly unavailable?: string
}

/** The apps this person has here, in order. Every gate is asked in this function. */
export function listApps(input: ListAppsInput): AppRow[] {
  const declared = new Set(input.declared)
  // An app's own page lists that app. The desk may be left on one that the workspace no longer has: that is no row.
  const ownPage = input.inShell ? null : input.current
  const rows: AppRow[] = []
  const add = (app: { readonly id: string; readonly label: string; readonly icon?: string; readonly description?: string; readonly stage?: string; readonly subject: AppSubject; readonly open: AppOpening }): void => {
    if (rows.some(row => row.id === app.id)) return
    const drawnHere = input.inShell && (declared.has(app.id) || app.id === 'garden')
    // An arrangement the graph holds is opened by the desk, in preference to a page of the same app.
    const open: AppOpening = declared.has(app.id) && app.id !== 'garden' ? { kind: 'in-shell' } : app.open
    const unavailable = input.unavailable?.[app.id]
    rows.push({
      id: app.id,
      label: app.label,
      ...(app.icon ? { icon: app.icon } : {}),
      ...(app.description ? { description: app.description } : {}),
      ...(app.stage ? { stage: app.stage } : {}),
      subject: app.subject,
      inPlace: drawnHere || ownPage === app.id,
      href: appHref({ id: app.id, subject: app.subject, open }, input, open.kind === 'route' ? input.addresses?.[app.id] : undefined),
      ...(open.kind === 'site' ? { external: true } : {}),
      ...(unavailable ? { unavailable } : {}),
    })
  }
  for (const entry of APP_ENTRIES) if (declared.has(entry.id) || ownPage === entry.id || entry.offered(input)) add(entry)
  for (const route of input.routes) add({ ...route, subject: route.subject ?? 'graph', open: { kind: 'route', path: `/${route.id}` } })
  // No icon: an app only the graph knows is drawn with the first letter of its name.
  for (const id of input.declared) add({ id, label: sophiaApp(id).label, subject: 'graph', open: { kind: 'in-shell' } })
  return rows
}
