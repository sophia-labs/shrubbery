/** Leaves in a real interpreter with a real page around them: following, activation, view state. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CommandRegistryImpl,
  createContextChannels,
  createShellNavigation,
  type SelectedObject,
  type ShellServices,
} from '@shrubbery/nucleus'
import type { LayoutDocument, ViewDescriptor } from '@shrubbery/nucleus/layout'
import { FaceRegistry } from '../face-registry.js'
import { LayoutInterpreter } from '../layout-interpreter.js'
import { createLeafHosts, type LeafHost, type LeafHosts } from '../leaf-host.js'
import { createMemoryLeafViewStateStore, type LeafViewStateStore } from '../leaf-view-state.js'
import { LayoutResourceBroker } from '../resource-broker.js'
import { locatorKey } from '../resource-key.js'
import { LayoutSurfaceController } from '../surface-host.js'
import { noFaceParams, type FaceRegistration, type FaceView } from '../types.js'
import { collectionGridChildren, createBlobAdapter, createDocumentAdapter, createGridCollectionAdapter, fixedGridChildren, freshDocument, gridCell, gridNode, leafNode, splitNode } from './fixtures.js'

const FACE = 'test.follower'
const doc = (documentId: string) => ({ kind: 'document', graphId: 'g1', documentId }) as const
const marsh = { kind: 'tag', graphId: 'g1', tagName: 'marsh' } as const
const following: ViewDescriptor = { schemaVersion: 1, faceId: FACE, resource: { kind: 'channel', channel: 'active-document' } }
const fixed = (documentId: string): ViewDescriptor => ({ schemaVersion: 1, faceId: FACE, resource: doc(documentId) })

interface Mounted {
  readonly host: LeafHost
  readonly subjects: string[]
  readonly log: string[]
  readonly input: HTMLInputElement
  state: unknown
}

/** A face that says what happened to it. `rebinds` decides whether it can take a new subject in place. A document called `breaks` breaks it. */
function followerFace(options: { readonly rebinds?: boolean; readonly selects?: boolean } = {}) {
  const mounts: Mounted[] = []
  const registration: FaceRegistration = {
    faceId: FACE,
    persistence: 'persistent-relocatable',
    resourceAdapterId: 'test.document-store',
    accepts: (locator) => locator.kind === 'document' && locator.documentId !== 'refused',
    // `selects`: it follows what is selected, and with nothing selected the open document.
    ...(options.selects
      ? { follows: ['selection', 'active-document'] as const, followsElse: { channel: 'selection', fallback: 'active-document' } as const }
      : { follows: ['active-document'] as const }),
    emptyText: () => 'Open something.',
    paramsSchema: noFaceParams,
    mount({ target, descriptor, host }) {
      const input = document.createElement('input')
      target.append(input)
      const subject = (from: ViewDescriptor) => (from.resource.kind === 'document' ? from.resource.documentId : from.resource.kind)
      const mounted: Mounted = { host, subjects: [subject(descriptor)], log: [], input, state: undefined }
      mounts.push(mounted)
      if (mounted.subjects[0] === 'breaks') {
        host.publish({ selection: marsh })
        throw new Error('broken')
      }
      const view: FaceView = {
        focus: () => { input.focus(); return true },
        activated: () => void mounted.log.push('activated'),
        blur: () => void mounted.log.push('blur'),
        resize: () => void mounted.log.push('resize'),
        serialize: () => descriptor,
        serializeViewState: () => mounted.state,
        hydrateViewState: (state, { sameSubject }) => {
          mounted.state = state
          mounted.log.push(`hydrate ${JSON.stringify(state)} ${sameSubject ? 'same' : 'other'}`)
        },
        dispose: (reason) => { mounted.log.push(`dispose ${reason}`); input.remove() },
        ...(options.rebinds
          ? { rebind: (_lease: unknown, next: ViewDescriptor) => { mounted.subjects.push(subject(next)); return true } }
          : {}),
      }
      return view
    },
  }
  return { registration, mounts }
}

let element: HTMLElement
let controllers: LayoutSurfaceController[]
beforeEach(() => {
  element = document.createElement('div')
  document.body.append(element)
  controllers = []
})
afterEach(async () => {
  for (const controller of controllers) await controller.dispose()
  element.remove()
})

function surface(face: ReturnType<typeof followerFace>, viewState: LeafViewStateStore | null = null) {
  const shell: ShellServices = {
    context: createContextChannels(),
    navigation: createShellNavigation({}),
    commands: new CommandRegistryImpl(),
  }
  const hosts: LeafHosts = createLeafHosts({ shell, viewState })
  const registry = new FaceRegistry()
  registry.register(face.registration)
  const broker = new LayoutResourceBroker()
  const adapter = createDocumentAdapter()
  broker.registerAdapter({ ...adapter.adapter, async load(locator) {
    if (locator.kind === 'document' && locator.documentId === 'lost') throw new Error('document not found: lost')
    return adapter.adapter.load(locator)
  } })
  const controller = new LayoutSurfaceController(element, { registry, broker, leafHosts: () => hosts })
  controllers.push(controller)
  controller.setSize(800, 600)
  const show = async (document: LayoutDocument) => {
    controller.setDocument(document)
    await controller.whenReady()
  }
  const setActive = async (documentId: string | null) => {
    shell.context.set('active-document', documentId === null ? null : doc(documentId))
    await controller.whenReady()
  }
  const wrapper = (leafId: string) => controller.currentInterpreter().leafWrapperElement(leafId)!
  return { shell, hosts, broker, adapter, controller, show, setActive, wrapper }
}

const pair = (left: ViewDescriptor, right: ViewDescriptor) => freshDocument('s', {
  s: splitNode('s', 'horizontal', 'left', 'right'),
  left: leafNode('left', left),
  right: leafNode('right', right),
})

describe('following a channel', () => {
  it('a change remounts followers and only followers, each handed a concrete subject', async () => {
    const face = followerFace()
    const { show, setActive, broker, controller } = surface(face)
    await setActive('a')
    await show(pair(fixed('fixed'), following))
    expect(face.mounts.map(({ subjects }) => subjects)).toEqual([['fixed'], ['a']])

    await setActive('b')
    expect(face.mounts.map(({ subjects }) => subjects)).toEqual([['fixed'], ['a'], ['b']])
    expect(face.mounts[1].log.at(-1)).toBe('dispose replaced')
    expect(face.mounts[0].log).not.toContain('dispose replaced')

    await controller.dispose()
    expect(broker.diagnostics().outstandingLeases).toBe(0)
  })

  it('nothing open, or something the face cannot show, is an empty leaf and not an error', async () => {
    const face = followerFace()
    const { show, setActive, wrapper, adapter } = surface(face)
    await show(pair(fixed('fixed'), following))
    expect(wrapper('right').getAttribute('data-layout-empty-reason')).toBe('no-subject')
    expect(wrapper('right').textContent).toBe('Open something.')
    expect(wrapper('right').hasAttribute('data-layout-error-reason')).toBe(false)

    await setActive('a')
    expect(wrapper('right').hasAttribute('data-layout-empty-reason')).toBe(false)
    expect(face.mounts).toHaveLength(2)
    await setActive('refused')
    expect(wrapper('right').textContent).toBe('Open something.')
    await setActive(null)
    expect(wrapper('right').textContent).toBe('Open something.')
    expect(adapter.loadCalls.map((locator) => locator.kind)).toEqual(['document', 'document'])
  })

  it('a leaf that can rebind keeps its view, and the old lease goes back', async () => {
    const face = followerFace({ rebinds: true })
    const { show, setActive, broker, controller } = surface(face)
    await setActive('a')
    await show(freshDocument('only', { only: leafNode('only', following) }))
    await setActive('b')
    expect(face.mounts).toHaveLength(1)
    expect(face.mounts[0].subjects).toEqual(['a', 'b'])
    expect(broker.diagnostics().durableRefCounts).toEqual({ '["test.document-store","document:g1:b"]': 1 })
    await setActive(null)
    expect(face.mounts[0].log.at(-1)).toBe('dispose replaced')
    await controller.dispose()
    expect(broker.diagnostics().outstandingLeases).toBe(0)
  })

  it('stops listening to a channel the document no longer names', async () => {
    const face = followerFace()
    const { show, setActive } = surface(face)
    await setActive('a')
    await show(pair(fixed('x'), following))
    const settled = pair(fixed('x'), fixed('y'))
    await show({ ...settled, nodes: { ...settled.nodes, right: leafNode('right', fixed('y'), 1) } })
    const { log } = face.mounts[0]
    const before = log.length
    await setActive('b')
    expect(face.mounts.map(({ subjects }) => subjects)).toEqual([['x'], ['a'], ['y']])
    expect(log).toHaveLength(before)
  })

  it('a grid cell follows too', async () => {
    const face = followerFace()
    const { show, setActive } = surface(face)
    await setActive('a')
    await show(freshDocument('grid', {
      grid: gridNode('grid', fixedGridChildren([gridCell('one', fixed('fixed')), gridCell('two', following)])),
    }))
    await setActive('b')
    expect(face.mounts.map(({ subjects }) => subjects)).toEqual([['fixed'], ['a'], ['b']])
    face.mounts[0].host.publish({ document: doc('never-active') })
    expect(face.mounts[0].host.leafId).toBe('grid/one')
  })

  it('without a page, a follower is empty and every host refuses', async () => {
    const face = followerFace()
    const registry = new FaceRegistry()
    registry.register(face.registration)
    const broker = new LayoutResourceBroker()
    broker.registerAdapter(createDocumentAdapter().adapter)
    const controller = new LayoutSurfaceController(element, { registry, broker })
    controllers.push(controller)
    controller.setDocument(pair(fixed('a'), following))
    await controller.whenReady()
    expect(face.mounts).toHaveLength(1)
    expect(await face.mounts[0].host.confirm({ message: 'Sure?' })).toBe(false)
    face.mounts[0].input.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(face.mounts[0].log).not.toContain('activated')
  })
})

describe('a follower with somewhere else to look', () => {
  const selecting: ViewDescriptor = { schemaVersion: 1, faceId: FACE, resource: { kind: 'channel', channel: 'selection' } }

  it('shows what is selected, and the open document when nothing it can show is', async () => {
    const face = followerFace({ rebinds: true, selects: true })
    const { shell, show, setActive, controller } = surface(face)
    const select = async (selection: SelectedObject | null) => {
      shell.context.set('selection', selection)
      await controller.whenReady()
    }
    const chosen = (documentId: string): SelectedObject => ({ kind: 'document', graphId: 'g1', documentId })
    await setActive('a')
    await show(pair(fixed('x'), selecting))
    const { subjects } = face.mounts[1]
    expect(subjects).toEqual(['a'])
    await select(chosen('s'))
    expect(subjects).toEqual(['a', 's'])
    // The open document changes under a selection: the subject does not.
    await setActive('b')
    expect(subjects).toEqual(['a', 's'])
    // A document this face refuses, a tag it does not show and a run no locator names all leave the open document.
    await select(chosen('refused'))
    expect(subjects).toEqual(['a', 's', 'b'])
    await select({ kind: 'tag', graphId: 'g1', tagName: 'marsh' })
    await select({ kind: 'run', graphId: 'g1' })
    await select(null)
    expect(subjects).toEqual(['a', 's', 'b'])
    await select(chosen('c'))
    expect(subjects).toEqual(['a', 's', 'b', 'c'])
    await setActive(null)
    expect(subjects).toEqual(['a', 's', 'b', 'c'])
    await select(null)
    expect(face.mounts).toHaveLength(2)
    expect(controller.currentInterpreter().leafWrapperElement('right')!.getAttribute('data-layout-empty-reason')).toBe('no-subject')
  })

  it('is refused a fallback it does not follow', () => {
    const { registration } = followerFace()
    expect(() => new FaceRegistry().register({ ...registration, followsElse: { channel: 'selection', fallback: 'active-document' } }))
      .toThrow(/must follow both/)
  })

  it('keeps a channel\'s suffix when it falls back', () => {
    const registry = new FaceRegistry()
    registry.register(followerFace({ selects: true }).registration)
    const of = (channel: string) => registry.channelsOf({ ...selecting, resource: { kind: 'channel', channel } } as ViewDescriptor)
    expect(of('selection')).toEqual(['selection', 'active-document'])
    expect(of('selection/left')).toEqual(['selection/left', 'active-document/left'])
    expect(of('active-document')).toEqual(['active-document'])
    expect(registry.channelsOf(fixed('a'))).toEqual([])
  })
})

describe('the registry', () => {
  it('accepts a channel only for a face that follows it', () => {
    const face = followerFace()
    const registry = new FaceRegistry()
    registry.register(face.registration)
    const at = (channel: string) => registry.validate({ ...following, resource: { kind: 'channel', channel } })
    expect(at('active-document').ok).toBe(true)
    expect(at('active-document/left').ok).toBe(true)
    expect(at('selection')).toEqual({ ok: false, reason: 'resource-rejected' })
    expect(at('active-document/')).toEqual({ ok: false, reason: 'not-well-shaped' })
    expect(at('weather')).toEqual({ ok: false, reason: 'not-well-shaped' })
    expect(registry.validate({ ...following, params: { stray: true } })).toEqual({ ok: false, reason: 'invalid-params' })
  })

  it('one key per resource, focus included', () => {
    const query = { kind: 'query', graphId: 'g', queryId: 'q' } as const
    expect(locatorKey({ ...query, focus: 'urn:a' })).not.toBe(locatorKey({ ...query, focus: 'urn:b' }))
    expect(locatorKey({ kind: 'document', graphId: 'a:b', documentId: 'c' })).not.toBe(locatorKey({ kind: 'document', graphId: 'a', documentId: 'b:c' }))
  })
})

describe('activation', () => {
  it('clicking or tabbing into a leaf makes it the active one and tells the one before', async () => {
    const face = followerFace()
    const { show, hosts, shell } = surface(face)
    await show(pair(fixed('a'), fixed('b')))
    const [left, right] = face.mounts
    left.host.publish({ document: doc('a') })
    right.host.publish({ document: doc('b') })

    left.input.focus()
    expect(hosts.activeLeafId()).toBe('left')
    expect(left.log.at(-1)).toBe('activated')
    right.input.focus()
    expect(hosts.activeLeafId()).toBe('right')
    expect(shell.context.get('active-document')).toEqual(doc('b'))
    expect(left.log.at(-1)).toBe('blur')
    expect(right.log.at(-1)).toBe('activated')
    expect(document.activeElement).toBe(right.input)
  })

  it('pressing in one leaf while another holds focus moves the channel, and leaves the focus', async () => {
    const face = followerFace()
    const { show, hosts, wrapper } = surface(face)
    await show(pair(fixed('a'), fixed('b')))
    const [left, right] = face.mounts
    left.input.focus()
    wrapper('right').dispatchEvent(new Event('pointerdown'))
    expect(hosts.activeLeafId()).toBe('right')
    expect(document.activeElement).toBe(left.input)
    expect(left.log).not.toContain('blur')
    left.input.blur()
    expect(left.log.at(-1)).toBe('blur')
    expect(right.log.at(-1)).toBe('activated')
  })

  it('a window that goes behind another takes no focus from the leaf that has it', async () => {
    const face = followerFace()
    const { show, hosts, wrapper } = surface(face)
    await show(pair(fixed('a'), fixed('b')))
    const [left] = face.mounts
    left.input.focus()
    wrapper('right').dispatchEvent(new Event('pointerdown'))
    // What a browser says then: focusout, with the active element still where it was.
    left.input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }))
    expect(document.activeElement).toBe(left.input)
    expect(left.log).not.toContain('blur')
    left.input.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
    expect(hosts.activeLeafId()).toBe('left')
  })

  it('focus() is activation too', async () => {
    const face = followerFace()
    const { show, hosts, controller } = surface(face)
    await show(pair(fixed('a'), fixed('b')))
    await controller.currentInterpreter().focus('right')
    expect(hosts.activeLeafId()).toBe('right')
  })
})

describe('what a leaf says, once it has gone', () => {
  it('is withdrawn when its place ends up empty, unavailable or broken', async () => {
    const face = followerFace()
    const { show, setActive, shell, wrapper } = surface(face)
    await setActive('a')
    await show(pair(fixed('x'), following))
    const said = () => shell.context.get('selection')

    face.mounts[1].host.publish({ selection: marsh })
    expect(said()).toEqual(marsh)
    await setActive(null)
    expect(wrapper('right').hasAttribute('data-layout-empty-reason')).toBe(true)
    expect(said()).toBeNull()

    face.mounts[0].host.publish({ selection: marsh })
    const lost = pair(fixed('lost'), following)
    await show({ ...lost, nodes: { ...lost.nodes, left: leafNode('left', fixed('lost'), 1) } })
    expect(wrapper('left').getAttribute('data-layout-error-reason')).toBe('resource-unavailable')
    expect(said()).toBeNull()

    await setActive('breaks')
    expect(wrapper('right').getAttribute('data-layout-error-reason')).toBe('mount-failed')
    expect(said()).toBeNull()
  })
})

describe('a grid cell whose mount is overtaken', () => {
  afterEach(() => void vi.useRealTimers())

  it.each(['mounting', 'loading'] as const)('while it is still %s leaves the cell that replaced it alone', async (stage) => {
    vi.useFakeTimers()
    const item = 'urn:test:item'
    const log: string[] = []
    const hosts: LeafHost[] = []
    let arrive = (): void => {}
    let slow = false
    const once = async (): Promise<void> => {
      if (!slow) return
      slow = false
      await new Promise<void>((resolve) => { arrive = resolve })
    }
    const registry = new FaceRegistry()
    registry.register({
      faceId: FACE,
      persistence: 'persistent-relocatable',
      resourceAdapterId: 'test.blob-store',
      accepts: (locator) => locator.kind === 'iri',
      paramsSchema: noFaceParams,
      async mount({ target, descriptor, host }) {
        const name = `mount ${hosts.push(host)}`
        if (stage === 'mounting') await once()
        host.publish({ selection: { ...marsh, tagName: name } })
        const element = document.createElement('p')
        target.append(element)
        return {
          focus: () => true,
          activated: () => void log.push(`${name} activated`),
          blur() {},
          resize() {},
          serialize: () => descriptor,
          serializeViewState: () => name,
          dispose: () => { log.push(`${name} disposed`); element.remove() },
        }
      },
    })
    const broker = new LayoutResourceBroker()
    const blobs = createBlobAdapter().adapter
    broker.registerAdapter({ ...blobs, load: async (locator) => {
      if (stage === 'loading') await once()
      return blobs.load(locator)
    } })
    const collection = createGridCollectionAdapter()
    broker.registerAdapter(collection.adapter)
    const shell: ShellServices = { context: createContextChannels(), navigation: createShellNavigation({}), commands: new CommandRegistryImpl() }
    const store = createMemoryLeafViewStateStore()
    const leaves = createLeafHosts({ shell, viewState: store })
    const interpreter = new LayoutInterpreter(element, { registry, broker, leafHosts: () => leaves, gridCollectionResourceAdapterId: collection.adapter.adapterId })
    const show = (maxItems: number) => interpreter.reconcile(freshDocument('grid', {
      grid: gridNode('grid', collectionGridChildren({ itemFaceId: FACE, maxItems, refreshSeconds: 5 })),
    }), { width: 800, height: 600 })

    await show(10)
    collection.setRows([{ item }])
    slow = true
    await vi.advanceTimersByTimeAsync(5_000)
    expect(slow).toBe(false) // a refresh is mounting the item now

    // Another binding shows the same item. With the first load still under way both wait for it.
    const second = show(5)
    if (stage === 'mounting') await second
    arrive()
    await second
    await vi.advanceTimersByTimeAsync(0)

    const newest = `mount ${hosts.length}`
    expect(log.filter((line) => line.startsWith(newest))).toEqual([])
    const wrapper = interpreter.gridCellWrapperElement('grid', item)!
    expect(wrapper.isConnected).toBe(true)
    expect(wrapper.childElementCount).toBe(1)
    expect(shell.context.get('selection')).toMatchObject({ tagName: newest })
    wrapper.dispatchEvent(new Event('pointerdown'))
    expect(log.at(-1)).toBe(`${newest} activated`)
    expect(leaves.activeLeafId()).toBe(`grid/${item}`)
    hosts.at(-1)!.viewStateChanged()
    await vi.advanceTimersByTimeAsync(500)
    expect(store.read(`test-layout/grid/${item}`)?.state).toBe(newest)

    await interpreter.dispose()
    expect(log.filter((line) => line.endsWith('disposed')).sort()).toEqual(hosts.map((_, index) => `mount ${index + 1} disposed`))
    for (const host of hosts) host.setHeader({ title: 'Still here' })
    expect(leaves.header(`grid/${item}`)).toBeNull()
    expect(broker.diagnostics().outstandingLeases).toBe(0)
  })
})

describe('view state', () => {
  const layout = (descriptor: ViewDescriptor) => freshDocument('only', { only: leafNode('only', descriptor) })

  it('is given back before the first resize, saying whether the subject is the same', async () => {
    const store = createMemoryLeafViewStateStore()
    const face = followerFace()
    const { show, setActive } = surface(face, store)
    await setActive('a')
    await show(layout(following))
    face.mounts[0].state = { split: true }
    await setActive('b')
    expect(face.mounts[1].log.slice(0, 2)).toEqual(['hydrate {"split":true} other', 'resize'])

    await controllers[0].dispose()
    const again = surface(face, store)
    await again.setActive('b')
    await again.show(layout(following))
    expect(face.mounts[2].log[0]).toBe('hydrate {"split":true} same')
  })

  it('is written shortly after the leaf says it changed', async () => {
    const store = createMemoryLeafViewStateStore()
    const face = followerFace()
    const { show } = surface(face, store)
    const document = layout(fixed('a'))
    await show(document)
    face.mounts[0].state = 1
    face.mounts[0].host.viewStateChanged()
    face.mounts[0].state = 2
    face.mounts[0].host.viewStateChanged()
    const key = `${document.layoutId}/only`
    expect(store.read(key)).toBeNull()
    await expect.poll(() => store.read(key)?.state).toBe(2)
  })

  it('goes when the leaf is closed', async () => {
    const store = createMemoryLeafViewStateStore()
    const face = followerFace()
    const { show } = surface(face, store)
    const document = pair(fixed('a'), fixed('b'))
    await show(document)
    face.mounts[1].state = 'here'
    face.mounts[1].host.viewStateChanged()
    const key = `${document.layoutId}/right`
    await expect.poll(() => store.read(key)?.state).toBe('here')
    await show({ ...document, rootNodeId: 'left', nodes: { left: document.nodes.left } })
    expect(store.read(key)).toBeNull()
  })
})
