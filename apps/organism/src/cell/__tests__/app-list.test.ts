import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { detectOrganismAppRoute } from '../app-routes.js'
import { appAddresses } from '../served-apps.js'
import { registerShellExtensions, resetShellExtensions } from '../shell-extensions.js'
import { barApps, shellApps, type ShellAppsInput } from '../app-list.js'

const VERA = 'e9e949fe-0091-7015-0ab8-10bf259084ab'

/** A hosted build that has Hoja's files beside it says so; none does today. */
const SERVED = { VITE_SHRUBBERY_SERVED_APPS: 'hoja' }

/** The list as the desk asks for it. */
const desk = (input: Partial<ShellAppsInput>) => shellApps({
  deploymentMode: 'hosted', userId: 'another-sub', env: {}, dev: false, graphId: 'notes', declared: ['garden'], inShell: true, current: 'garden', ...input,
})
const hojaSuiteHref = (input: Pick<ShellAppsInput, 'deploymentMode' | 'userId' | 'env' | 'dev'>): string =>
  desk({ ...input, graphId: null }).find(row => row.id === 'hoja')?.href ?? ''
/** A page that this build makes itself: its source stands beside index.html, and vite.config.ts has it as an entry. */
const ownPage = (pathname: string): boolean => pathname.endsWith('.html') && existsSync(resolve(import.meta.dirname, '../../..', `.${pathname}`))
const ids = (rows: readonly { readonly id: string }[]): string[] => rows.map(row => row.id)

describe('the row for Hoja, where Hoja is served', () => {
  it('hosted without Hoja in the build: no entry, for the operator too', () => {
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: VERA, env: {}, dev: false })).toBe('')
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: 'another-sub', env: {}, dev: false })).toBe('')
  })

  it('hosted with Hoja in the build: every user gets /hoja/ (and the dev server URL under vite dev)', () => {
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: VERA, env: SERVED, dev: false })).toBe('/hoja/')
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: 'another-sub', env: SERVED, dev: false })).toBe('/hoja/')
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: '', env: SERVED, dev: false })).toBe('/hoja/')
    expect(hojaSuiteHref({ deploymentMode: 'hosted', userId: VERA, env: {}, dev: true })).toBe('http://127.0.0.1:5190/')
  })

  it('playground/desktop: off by default, on with VITE_SHRUBBERY_FEATURES=hoja-v2', () => {
    expect(hojaSuiteHref({ deploymentMode: 'playground', userId: null, env: {}, dev: false })).toBe('')
    expect(hojaSuiteHref({ deploymentMode: 'playground', userId: null, env: { VITE_SHRUBBERY_FEATURES: 'hoja-v2' }, dev: false })).toBe('/hoja/')
  })
})

describe('no hosted row leads nowhere', () => {
  afterEach(() => resetShellExtensions())

  it.each([
    ['as it is built today', {}],
    ['with Hoja beside it', SERVED],
  ])('%s, every row opens a route of the shell or an app the bundle lists', (_name, env) => {
    registerShellExtensions([{ register: (host: { addRoute(route: object): void }) => host.addRoute({ id: 'workbench', label: 'Workbench', icon: 'layers', mount: () => () => {} }) }])
    const listed = appAddresses(env).apps.map(app => app.path)
    for (const userId of [VERA, 'another-sub', '']) {
      const rows = desk({ userId, env }).filter(row => !row.external)
      expect(rows.map(row => row.id)).toContain('workbench')
      const nowhere = rows
        .map(row => new URL(row.href, 'https://garden.example.test'))
        .filter(url => url.pathname !== '/' && detectOrganismAppRoute(url) === null && !listed.includes(url.pathname) && !ownPage(url.pathname))
        .map(url => url.pathname)
      expect(nowhere).toEqual([])
    }
  })

  it('a build cannot list an app that has no address', () => {
    expect(appAddresses({})).toEqual({ schema: 1, apps: [] })
    expect(appAddresses(SERVED)).toEqual({ schema: 1, apps: [{ id: 'hoja', path: '/hoja/' }] })
    expect(() => appAddresses({ VITE_SHRUBBERY_SERVED_APPS: 'hoja, orchard' })).toThrow(/orchard/)
  })
})

describe('the same apps in the same order, on every page', () => {
  afterEach(() => resetShellExtensions())
  const operator = { userId: VERA, env: SERVED, graphId: 'angels' } as const

  it('the operator, on a graph that declares only the desk', () => {
    expect(desk(operator).map(row => [row.id, row.label, row.href])).toEqual([
      ['garden', 'Sophia Desk', '/?graph=angels'],
      ['choreograph', 'Compute', '/choreograph?graph=angels'],
      ['reader', 'Reader', '/read.html'],
      ['hoja', 'Hoja', '/hoja/?graph=angels'],
      ['ovillo', 'Ovillo', 'https://ovillo.sophia-labs.com/'],
    ])
  })

  it('the desk, an app of its own page and Settings list the same rows', () => {
    registerShellExtensions([{ register: (host: { addRoute(route: object): void }) => host.addRoute({ id: 'workbench', label: 'Workbench', icon: 'layers', mount: () => () => {} }) }])
    const declared = ['garden', 'choreograph', 'grapevine', 'atelier']
    const onDesk = desk({ ...operator, declared })
    expect(ids(onDesk)).toEqual(['garden', 'choreograph', 'grapevine', 'reader', 'hoja', 'ovillo', 'workbench', 'atelier'])
    for (const current of ['choreograph', 'workbench', null]) {
      const page = desk({ ...operator, declared, inShell: false, current })
      expect(page.map(row => [row.id, row.label])).toEqual(onDesk.map(row => [row.id, row.label]))
      // Only the app on screen is here; everything else is a link.
      expect(ids(page.filter(row => row.inPlace))).toEqual(current ? [current] : [])
    }
  })

  it('an app the graph declares is drawn in place on the desk, and is an address of the desk anywhere else', () => {
    const declared = ['garden', 'choreograph', 'grapevine']
    expect(ids(desk({ ...operator, declared }).filter(row => row.inPlace))).toEqual(declared)
    const page = desk({ ...operator, declared, inShell: false, current: null })
    expect(page.find(row => row.id === 'choreograph')?.href).toBe('/?app=choreograph&graph=angels')
    expect(page.find(row => row.id === 'grapevine')?.href).toBe('/?app=grapevine&graph=angels')
  })

  it('the desk left on an app that the workspace does not have lists no row for it; that app\'s own page does', () => {
    expect(ids(desk({ current: 'choreograph' }))).not.toContain('choreograph')
    expect(ids(desk({ current: 'choreograph', inShell: false }))).toContain('choreograph')
    expect(desk({ userId: VERA, current: 'choreograph' }).find(row => row.id === 'choreograph')).toMatchObject({ inPlace: false })
  })

  it('a graph that belongs to somebody else is still theirs through every row', () => {
    const rows = desk({ ...operator, owner: 'user:other', declared: ['garden', 'grapevine'], inShell: false, current: 'hoja' })
    for (const row of rows.filter(row => row.subject === 'graph')) {
      expect(new URL(row.href, 'https://garden.example.test').searchParams.get('owner'), row.id).toBe('user:other')
    }
    expect(rows.find(row => row.id === 'ovillo')?.href).not.toContain('other')
  })

  it('Compute is the operator\'s on the hosted service, and a self-host\'s that has one', () => {
    expect(ids(desk({ env: SERVED }))).toEqual(['garden', 'reader', 'hoja', 'ovillo'])
    expect(ids(desk({ computeConfigured: true }))).not.toContain('choreograph')
    const local = { deploymentMode: 'playground' as const, userId: null }
    expect(ids(desk(local))).toEqual(['garden', 'reader', 'ovillo'])
    expect(ids(desk({ ...local, env: { VITE_SHRUBBERY_FEATURES: 'choreograph' } }))).toContain('choreograph')
    expect(ids(desk({ ...local, computeConfigured: true }))).toEqual(['garden', 'choreograph', 'reader', 'ovillo'])
    // A graph that arranges Compute itself does not get a second row for its page.
    expect(ids(desk({ ...local, computeConfigured: true, declared: ['garden', 'choreograph'] }))).toEqual(['garden', 'choreograph', 'reader', 'ovillo'])
  })

  it('an app that needs the hosted service is listed on a self-host with the reason', () => {
    const rows = desk({ deploymentMode: 'playground', userId: null, declared: ['garden', 'grapevine'] })
    expect(rows.find(row => row.id === 'grapevine')?.unavailable).toMatch(/needs Sophia on the web/)
    expect(desk({ declared: ['garden', 'grapevine'] }).find(row => row.id === 'grapevine')?.unavailable).toBeUndefined()
  })

  it('a bar takes what is here as its apps and the rest as links', () => {
    const bar = barApps(desk({ ...operator, declared: ['garden', 'grapevine'] }))
    expect(ids(bar.apps)).toEqual(['garden', 'grapevine'])
    expect(ids(bar.appLinks)).toEqual(['choreograph', 'reader', 'hoja', 'ovillo'])
  })
})
