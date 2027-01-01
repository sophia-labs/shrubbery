import { afterEach, describe, expect, it } from 'vitest'
import '@shrubbery/components'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, type CommandContext, type ShellServices, type ShrubberyContract } from '@shrubbery/nucleus'
import { noFaceParams, type FaceRegistration } from '@shrubbery/runtime/layout/types'
import { detectOrganismAppRoute, mountOrganismAppRoute } from '../app-routes.js'
import { shellApps } from '../app-list.js'
import { registryDocumentShortcutId } from '../keyboard-shortcuts.js'
import { createDefaultSettingsService } from '../settings-service.js'
import { leafFaces } from '../../leaf/catalogue.js'
import { register as tides } from '../../../tests/support/tides-extension/index.js'
import {
  addShellExtensionCommands,
  registerShellExtensions,
  shellExtensionFaces,
  shellExtensionSettingsSections,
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

const shell = (): ShellServices => ({ context: createContextChannels(), navigation: createShellNavigation({}), commands: new CommandRegistryImpl() })
const at = { selection: null, graphId: 'notes', documentId: 'first', rightPanelMode: 'none', posture: 'application' } satisfies CommandContext
const face = (faceId: string, resourceAdapterId = 'workbench.document'): FaceRegistration => ({
  faceId, resourceAdapterId, persistence: 'stamp', accepts: () => true, paramsSchema: noFaceParams,
  mount: ({ descriptor }) => ({ focus: () => false, blur() {}, resize() {}, serialize: () => descriptor, dispose() {} }),
})

describe('what else an extension may add', () => {
  it('one of each is there in a build with it, and absent from a build without it', async () => {
    registerShellExtensions([])
    expect(shellExtensionFaces()).toEqual([])
    expect(Object.keys(leafFaces())).not.toContain('tides.reading')
    expect((await createDefaultSettingsService({ runtimeMode: 'local' }).load()).sections.map(section => section.id)).not.toContain('ext:tides.readings')

    registerShellExtensions([{ register: tides }])
    expect(shellExtensionRoutes().map(route => route.id)).toEqual(['tides'])
    expect(shellExtensionFaces().map(({ registration }) => registration.faceId)).toEqual(['tides.reading'])
    expect(leafFaces()['tides.reading']).toMatchObject({ title: 'Tides', example: 'document' })
    const services = shell()
    addShellExtensionCommands(services.commands, () => services)
    expect(services.commands.available(at).map(command => command.id)).toEqual(['tides.read'])
    expect(shellExtensionSettingsSections().map(section => section.id)).toEqual(['tides.readings'])
  })

  it('a command is given the services of the page it is run on', async () => {
    const opened: unknown[] = []
    registerShellExtensions([{ register: tides }])
    const services: ShellServices = { ...shell(), navigation: createShellNavigation({ document: request => { opened.push(request); return { status: 'opened', leafId: null } } }) }
    addShellExtensionCommands(services.commands, () => services)
    await services.commands.exec('tides.read', at)
    expect(opened).toEqual([{ target: { kind: 'document', graphId: 'notes', documentId: 'first' }, view: { faceId: 'tides.reading' } }])
  })

  it('its key runs it, also while someone is writing', () => {
    registerShellExtensions([{ register: tides }])
    const services = shell()
    addShellExtensionCommands(services.commands, () => services)
    const field = document.body.appendChild(document.createElement('textarea'))
    const pressed: (string | null)[] = []
    field.addEventListener('keydown', event => pressed.push(registryDocumentShortcutId(event, services.commands, at)))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: '∆', code: 'KeyJ', metaKey: true, altKey: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', metaKey: true }))
    field.remove()
    expect(pressed).toEqual(['tides.read', null])
  })

  it.each([
    ['a face', (host: ShellExtensionHost) => host.addFace({ registration: face('other.list'), adapters: () => [] }), /"workbench": face "other\.list" must start "workbench\."/],
    ['a face that reads as another', (host: ShellExtensionHost) => host.addFace({ registration: face('workbench.list', 'doc.outline'), adapters: () => [] }), /"workbench": face "workbench\.list" reads through "doc\.outline"/],
    ['a command', (host: ShellExtensionHost) => host.addCommands([{ id: 'app.switcher', label: 'x', category: 'Go', surfaces: ['palette'], run() {} }]), /"workbench": command "app\.switcher" must start/],
    ['a settings section', (host: ShellExtensionHost) => host.addSettingsSection({ id: 'account', title: 'x', icon: 'user', load: () => ({}) }), /"workbench": settings section "account" must start/],
  ])('refuses %s that is not named under its extension', (_what, add, refusal) => {
    expect(() => registerShellExtensions([{ id: 'workbench', register: add }])).toThrow(refusal)
  })

  it('refuses a second registration, one before the extension has a name, and one after boot, by name', () => {
    const list = { registration: face('workbench.list'), adapters: () => [] }
    expect(() => registerShellExtensions([{ id: 'workbench', register(host: ShellExtensionHost) { host.addFace(list); host.addFace(list) } }])).toThrow(/"workbench": face "workbench\.list" is registered twice/)
    expect(() => registerShellExtensions([{ register(host: ShellExtensionHost) { host.addFace(list) } }])).toThrow(/must export its id, or add its route, before face "workbench\.list"/)
    let kept: ShellExtensionHost | undefined
    registerShellExtensions([{ id: 'late', register(host: ShellExtensionHost) { kept = host } }])
    expect(() => kept!.addFace(list)).toThrow(/"late": face "workbench\.list" was added after boot/)
  })

  it('refuses a key or an id that is taken, and says by whom', () => {
    registerShellExtensions([{ register: tides }])
    const services = shell()
    expect(() => addShellExtensionCommands(services.commands, () => services, ['Alt+Mod+j'])).toThrow(/"tides": the key Mod\+Alt\+J of "tides\.read" belongs to the shell/)
    services.commands.register({ id: 'mine', label: 'x', category: 'Go', surfaces: [], shortcut: 'Mod+Alt+J', run() {} })
    expect(() => addShellExtensionCommands(services.commands, () => services)).toThrow(/belongs to "mine"/)
  })

  it('its settings section answers for itself, and one that cannot be read says why without closing Settings', async () => {
    registerShellExtensions([{ register: tides }, {
      id: 'broken',
      register(host: ShellExtensionHost) { host.addSettingsSection({ id: 'broken.part', title: 'Broken', icon: 'x', load() { throw new Error('The sea is closed.') } }) },
    }])
    const service = createDefaultSettingsService({ runtimeMode: 'local' })
    const read = async (id: string) => (await service.load()).sections.find(section => section.id === id)
    const before = Number((await read('ext:tides.readings'))!.metrics![0]!.value)
    await service.action({ sectionId: 'ext:tides.readings', actionId: 'count' })
    expect(Number((await read('ext:tides.readings'))!.metrics![0]!.value)).toBe(before + 1)
    expect(await read('ext:broken.part')).toMatchObject({ title: 'Broken', notes: ['The sea is closed.'] })
    await expect(service.toggle({ sectionId: 'ext:broken.part', settingId: 'x', checked: true })).rejects.toThrow(/"broken\.part" has no toggle/)
  })

  it('in Settings it stands in the group it names, and what it draws goes when another section opens', async () => {
    registerShellExtensions([{ register: tides }])
    const host = document.createElement('div')
    document.body.append(host)
    const mount = mountOrganismAppRoute(host, {
      location: new URL('https://example.test/settings#ext:tides.readings'),
      settingsService: createDefaultSettingsService({ runtimeMode: 'local', mcpUrl: 'http://x/mcp', apiBaseUrl: 'http://x' }),
    })
    await mount?.ready
    const page = host.querySelector('mn-settings-page')!
    await page.updateComplete
    const groups = [...page.shadowRoot!.querySelectorAll('.nav-group')].map(group => group.textContent!.replace(/\s+/g, ' ').trim())
    expect(groups.find(group => group.includes('Tides'))).toMatch(/^Integrations/)
    expect(page.querySelector('[slot="ext:tides.readings"]')?.textContent).toBe('Drawn by Tides itself.')
    page.dispatchEvent(new CustomEvent('mn-settings-section-change', { detail: { sectionId: 'account' } }))
    expect(page.querySelector('[slot="ext:tides.readings"]')).toBeNull()
    mount?.destroy()
    host.remove()
  })

  it('its header is a row between the bar and the page, and a route without one has no row', async () => {
    registerShellExtensions([{ register: tides }, extension({ id: 'workbench' })])
    const host = document.createElement('div')
    document.body.append(host)
    const services = shell()
    const mount = mountOrganismAppRoute(host, { location: new URL('https://example.test/tides?graph=notes'), extensionShell: services })
    await mount?.ready
    const row = host.querySelector<HTMLElement>('[data-extension-header="tides"]')!
    expect(row.previousElementSibling?.localName).toBe('mn-top-bar')
    expect([...row.querySelectorAll('button')].map(tab => tab.textContent)).toEqual(['Today', 'This week'])
    mount?.destroy()
    expect(row.dataset.closed).toBe('')
    const other = document.createElement('div')
    document.body.append(other)
    const bare = mountOrganismAppRoute(other, { location: new URL('https://example.test/workbench') })
    await bare?.ready
    expect(other.querySelector('.organism-extension-route')).not.toBeNull()
    expect(other.querySelector('[data-extension-header]')).toBeNull()
    bare?.destroy()
    host.remove()
    other.remove()
  })
})
