/** Leaves in a real interpreter with a real page around them: following, activation, view state. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CommandRegistryImpl,
  createContextChannels,
  createShellNavigation,
  type ShellServices,
} from '@shrubbery/nucleus'
import type { LayoutDocument, ViewDescriptor } from '@shrubbery/nucleus/layout'
import { FaceRegistry } from '../face-registry.js'
import { createLeafHosts, type LeafHost, type LeafHosts } from '../leaf-host.js'
import { createMemoryLeafViewStateStore, type LeafViewStateStore } from '../leaf-view-state.js'
import { LayoutResourceBroker } from '../resource-broker.js'
import { locatorKey } from '../resource-key.js'
import { LayoutSurfaceController } from '../surface-host.js'
import { noFaceParams, type FaceRegistration, type FaceView } from '../types.js'
import { createDocumentAdapter, fixedGridChildren, freshDocument, gridCell, gridNode, leafNode, splitNode } from './fixtures.js'

const FACE = 'test.follower'
const doc = (documentId: string) => ({ kind: 'document', graphId: 'g1', documentId }) as const
const following: ViewDescriptor = { schemaVersion: 1, faceId: FACE, resource: { kind: 'channel', channel: 'active-document' } }
const fixed = (documentId: string): ViewDescriptor => ({ schemaVersion: 1, faceId: FACE, resource: doc(documentId) })

interface Mounted {
  readonly host: LeafHost
  readonly subjects: string[]
  readonly log: string[]
  readonly input: HTMLInputElement
  state: unknown
}

/** A face that says what happened to it. `rebinds` decides whether it can take a new subject in place. */
function followerFace(options: { readonly rebinds?: boolean } = {}) {
  const mounts: Mounted[] = []
  const registration: FaceRegistration = {
    faceId: FACE,
    persistence: 'persistent-relocatable',
    resourceAdapterId: 'test.document-store',
    accepts: (locator) => locator.kind === 'document' && locator.documentId !== 'refused',
    follows: ['active-document'],
    emptyText: () => 'Open something.',
    paramsSchema: noFaceParams,
    mount({ target, descriptor, host }) {
      const input = document.createElement('input')
      target.append(input)
      const subject = (from: ViewDescriptor) => (from.resource.kind === 'document' ? from.resource.documentId : from.resource.kind)
      const mounted: Mounted = { host, subjects: [subject(descriptor)], log: [], input, state: undefined }
      mounts.push(mounted)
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
  broker.registerAdapter(adapter.adapter)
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

  it('focus() is activation too', async () => {
    const face = followerFace()
    const { show, hosts, controller } = surface(face)
    await show(pair(fixed('a'), fixed('b')))
    await controller.currentInterpreter().focus('right')
    expect(hosts.activeLeafId()).toBe('right')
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
