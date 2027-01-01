import { afterEach, describe, expect, it } from 'vitest'
import '@shrubbery/components'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import { detectOrganismAppRoute, mountOrganismAppRoute } from '../app-routes.js'
import { shellApps } from '../app-list.js'
import {
  registerShellExtensions,
  resetShellExtensions,
  type ShellExtensionHost,
  type ShellExtensionRoute,
  type ShellExtensionRouteContext,
  shellExtensionRoutes,
} from '../shell-extensions.js'

const links = { deploymentMode: 'playground' as const, userId: null, env: {}, dev: false, graphId: 'notes', declared: ['garden'], inShell: true, current: 'garden' }

function extension(route: Partial<ShellExtensionRoute> & Pick<ShellExtensionRoute, 'id'>) {
  return {
    register(host: ShellExtensionHost) {
      host.addRoute({ label: 'Workbench', icon: 'layers', mount: () => () => {}, ...route })
    },
  }
}

afterEach(() => resetShellExtensions())

describe('shell extensions', () => {
  it('a build without extensions has no extension routes', () => {
    registerShellExtensions([])
    expect(shellExtensionRoutes()).toEqual([])
    expect(detectOrganismAppRoute(new URL('https://example.test/workbench'))).toBeNull()
    expect(shellApps(links).map(link => link.id)).not.toContain('workbench')
  })

  it('refuses a module without register, a malformed id and a second registration of an id', () => {
    expect(() => registerShellExtensions([{}])).toThrow(/must export register/)
    expect(() => registerShellExtensions([extension({ id: 'Work Bench' })])).toThrow(/must match/)
    registerShellExtensions([extension({ id: 'workbench' })])
    expect(() => registerShellExtensions([extension({ id: 'workbench' })])).toThrow(/registered twice/)
  })

  it('detects its route last, so the shell keeps its own paths', () => {
    registerShellExtensions([extension({ id: 'workbench' }), extension({ id: 'settings' })])
    expect(detectOrganismAppRoute(new URL('https://example.test/workbench?graph=notes'))).toEqual({
      kind: 'extension',
      id: 'workbench',
      graphId: 'notes',
    })
    expect(detectOrganismAppRoute(new URL('https://example.test/workbench/page/7'))).toEqual({
      kind: 'extension',
      id: 'workbench',
      graphId: '',
    })
    expect(detectOrganismAppRoute(new URL('https://example.test/settings'))?.kind).toBe('settings')
    expect(detectOrganismAppRoute(new URL('https://example.test/workbenches'))).toBeNull()
  })

  it('lists its app, in the same workspace, and leads back to Garden from its route', () => {
    registerShellExtensions([extension({ id: 'workbench', stage: 'experimental', description: 'One line' })])
    expect(shellApps(links).find(link => link.id === 'workbench')).toEqual({
      id: 'workbench',
      label: 'Workbench',
      icon: 'layers',
      href: '/workbench?graph=notes',
      description: 'One line',
      stage: 'experimental',
      subject: 'graph',
      inPlace: false,
    })
    const own = shellApps({ ...links, inShell: false, current: 'workbench' })
    expect(own[0]).toMatchObject({ id: 'garden', label: 'Sophia Desk', icon: 'sprout', href: '/?graph=notes', inPlace: false })
    expect(own.find(link => link.id === 'workbench')?.inPlace).toBe(true)
  })

  it('an extension with a graph of its own says so, and its link names no workspace', () => {
    registerShellExtensions([extension({ id: 'workbench', subject: 'own' })])
    expect(shellApps(links).find(link => link.id === 'workbench')).toMatchObject({ subject: 'own', href: '/workbench' })
  })

  it('mounts in the standard route frame with the workspace and the contract, and tears down', async () => {
    const seen: { context?: ShellExtensionRouteContext; parent?: Element | null; tornDown: boolean } = { tornDown: false }
    registerShellExtensions([
      extension({
        id: 'workbench',
        async mount(host, context) {
          seen.context = context
          seen.parent = host.closest('[data-organism-route="extension"]')
          host.textContent = 'mounted'
          return () => {
            seen.tornDown = true
          }
        },
      }),
    ])
    const contract = { crdt: {} } as unknown as ShrubberyContract
    const host = document.createElement('div')
    document.body.append(host)
    const mount = mountOrganismAppRoute(host, {
      location: new URL('https://example.test/workbench'),
      extensionContract: contract,
      extensionGraphId: 'current',
    })
    expect(mount?.route).toEqual({ kind: 'extension', id: 'workbench', graphId: '' })
    await mount?.ready
    expect(seen.context?.graphId).toBe('current')
    expect(seen.context?.contract).toBe(contract)
    expect(seen.context?.url.pathname).toBe('/workbench')
    expect(seen.parent?.getAttribute('data-extension-route')).toBe('workbench')
    expect(host.querySelector('mn-top-bar')?.getAttribute('active-app')).toBe('workbench')
    expect(host.querySelector('.organism-extension-route')?.textContent).toBe('mounted')
    mount?.destroy()
    expect(seen.tornDown).toBe(true)
    host.remove()
  })
})
