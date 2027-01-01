import { afterEach, describe, expect, it } from 'vitest'

import { detectOrganismAppRoute } from '../app-routes.js'
import { appAddresses } from '../served-apps.js'
import { registerShellExtensions, resetShellExtensions } from '../shell-extensions.js'
import { choreographRouteAppLinks, choreographSuiteHref, hojaSuiteHref, suiteAppLinks } from '../hoja-suite.js'

const VERA = 'e9e949fe-0091-7015-0ab8-10bf259084ab'

/** A hosted build that has Hoja's files beside it says so; none does today. */
const SERVED = { VITE_SHRUBBERY_SERVED_APPS: 'hoja' }

describe('hojaSuiteHref: the Garden picker entry for Hoja, where Hoja is served', () => {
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
      const rows = suiteAppLinks({ deploymentMode: 'hosted', userId, env, dev: false, graphId: 'notes' })
      expect(rows.map(row => row.id)).toContain('workbench')
      const nowhere = rows
        .map(row => new URL(row.href, 'https://garden.example.test'))
        .filter(url => detectOrganismAppRoute(url) === null && !listed.includes(url.pathname))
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

describe('suiteAppLinks — one gated catalogue, pointed at the current workspace', () => {
  const base = { deploymentMode: 'hosted' as const, env: SERVED, dev: false }

  it('operator on a Garden-only workspace: Choreograph (route) + Hoja, both carrying ?graph=', () => {
    expect(suiteAppLinks({ ...base, userId: VERA, graphId: 'angels', shellApps: ['garden'] }).map(l => [l.id, l.href])).toEqual([
      ['choreograph', '/choreograph?graph=angels'],
      ['hoja', '/hoja/?graph=angels'],
    ])
  })

  it('a workspace config that declares Choreograph keeps its in-graph tab (no duplicate link)', () => {
    expect(suiteAppLinks({ ...base, userId: VERA, graphId: 'angels', shellApps: ['garden', 'choreograph'] }).map(l => l.id)).toEqual(['hoja'])
  })

  it('non-operators get Hoja but not Choreograph', () => {
    expect(suiteAppLinks({ ...base, userId: 'another-sub', graphId: 'g', shellApps: ['garden'] }).map(l => [l.id, l.href])).toEqual([['hoja', '/hoja/?graph=g']])
    expect(choreographSuiteHref({ ...base, userId: 'another-sub' })).toBe('')
  })

  it('local builds: off unless the build opts in per feature', () => {
    const local = { deploymentMode: 'playground' as const, userId: null, dev: false, graphId: 'g' }
    expect(suiteAppLinks({ ...local, env: {} })).toEqual([])
    expect(suiteAppLinks({ ...local, env: { VITE_SHRUBBERY_FEATURES: 'choreograph' } }).map(l => l.id)).toEqual(['choreograph'])
  })

  it('a self-host that has a Sophia Compute lists its page once, with no opt-in; the hosted service does not go by it', () => {
    const selfHost = { deploymentMode: 'playground' as const, userId: null, dev: false, env: {}, graphId: 'g' }
    expect(suiteAppLinks({ ...selfHost, choreographConfigured: true }).map(l => [l.id, l.href])).toEqual([['choreograph', '/choreograph?graph=g']])
    expect(suiteAppLinks({ ...selfHost, choreographConfigured: true, shellApps: ['garden', 'choreograph'] })).toEqual([])
    expect(suiteAppLinks({ ...selfHost, choreographConfigured: false })).toEqual([])
    expect(choreographSuiteHref({ ...base, userId: 'another-sub', choreographConfigured: true })).toBe('')
  })

  it('the Choreograph route leads back to Garden in the same workspace, then Hoja', () => {
    expect(choreographRouteAppLinks({ ...base, userId: VERA, graphId: 'angels' }).map(l => [l.id, l.href])).toEqual([
      ['garden', '/?graph=angels'],
      ['hoja', '/hoja/?graph=angels'],
    ])
    expect(choreographRouteAppLinks({ ...base, userId: 'another-sub', graphId: '' }).map(l => [l.id, l.href])).toEqual([['garden', '/'], ['hoja', '/hoja/']])
  })
})
