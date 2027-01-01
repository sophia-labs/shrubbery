/** One leaf inside what another leaf of the Surface draws: the real Surface, with a face that records what happens to it. */
import { CommandRegistryImpl, createContextChannels, createShellNavigation } from '@shrubbery/nucleus'
import type { LayoutDocument } from '@shrubbery/nucleus/layout'
import { html, nothing } from 'lit'
import { afterEach, describe, expect, it } from 'vitest'
import type { SurfaceLeaf, SurfaceLeafElement } from '../surface-leaf-element.js'
import { noFaceParams, type FaceRegistration } from '../types.js'
import { defineWorkspaceSurfaceElement, type WorkspaceSurfaceElement } from '../workspace-surface-element.js'

const within: SurfaceLeaf = {
  id: 'pane:within',
  descriptor: { schemaVersion: 1, faceId: 'test.within', resource: { kind: 'channel', channel: 'active-document' } },
}
const layout: LayoutDocument = {
  schemaVersion: 1, layoutId: 'pane', scope: 'session', graphId: null, rootNodeId: 'pane',
  createdAt: '2026-12-23T00:00:00.000Z', updatedAt: '2026-12-23T00:00:00.000Z',
  nodes: { pane: { kind: 'leaf', id: 'pane', descriptorRevision: 0, descriptor: { schemaVersion: 1, faceId: 'test.pane', resource: { kind: 'iri', iri: 'test:pane' }, params: { bindingId: 'pane' } } } },
}
let tags = 0

function page() {
  const log: string[] = []
  const face: FaceRegistration = {
    faceId: 'test.within',
    persistence: 'persistent-relocatable',
    resourceAdapterId: 'test.within',
    accepts: ({ kind }) => kind === 'document',
    follows: ['active-document'],
    paramsSchema: noFaceParams,
    mount({ target, descriptor, lease, host }) {
      target.append(document.createElement('button'))
      log.push(`mount ${String(lease.value)}`)
      return {
        focus: () => false, blur() {}, resize() {}, serialize: () => descriptor,
        activated: () => void log.push('activated'),
        rebind(next) {
          log.push(`rebind ${String(next.value)}`)
          host.setHeader({ title: String(next.value) })
          return true
        },
        dispose: () => void log.push('dispose'),
      }
    },
  }
  const tag = `test-surface-with-leaf-${++tags}`
  defineWorkspaceSurfaceElement(tag, [{
    faceId: 'test.pane',
    persistence: 'stamp',
    accepts: ({ kind }) => kind === 'iri',
    render: (_target, value) => [html`<em></em>`, value ? html`<sh-surface-leaf .leaf=${within}></sh-surface-leaf>` : nothing],
  }], {
    faces: [face],
    createAdapters: (service) => [{
      adapterId: 'test.within', shape: 'durable', accepts: ({ kind }) => kind === 'document',
      resourceKey: (locator) => JSON.stringify(locator),
      load: async (locator) => `${locator.kind === 'document' ? locator.documentId : ''} from ${String(service())}`,
      dispose() {},
    }],
  })
  const context = createContextChannels()
  const shell = { context, navigation: createShellNavigation({}), commands: new CommandRegistryImpl() }
  const surface = document.createElement(tag) as WorkspaceSurfaceElement
  document.body.append(surface)
  return {
    log, context, surface,
    async show(open: boolean, service = 'one') {
      surface.model = { build: () => ({ document: layout, bindings: new Map([['pane', open]]), metadata: null, engineService: service, shell }) }
      await surface.whenReady()
      await new Promise((resolve) => setTimeout(resolve, 20))
    },
  }
}

const open = (documentId: string) => ({ kind: 'document', graphId: 'g', documentId }) as const
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('a leaf within a leaf', () => {
  afterEach(() => document.body.replaceChildren())

  it('is mounted through the Surface around it, follows its channel, and goes with its element', async () => {
    const { log, context, surface, show } = page()
    context.set('active-document', open('a'))
    await show(true)
    expect(log).toEqual(['mount a from one'])
    context.set('active-document', open('b'))
    await settled()
    expect(log.slice(1)).toEqual(['rebind b from one'])
    const pane = surface.querySelector('em')
    await show(false)
    expect(log.slice(2)).toEqual(['dispose'])
    expect(surface.querySelector('em')).toBe(pane)
  })

  it('is mounted again for a new session, and kept when the pane is only drawn again or moved', async () => {
    const { log, context, surface, show } = page()
    context.set('active-document', open('a'))
    await show(true)
    await show(true)
    const element = surface.querySelector('sh-surface-leaf') as SurfaceLeafElement
    element.leaf = structuredClone(within) as SurfaceLeaf
    element.parentElement!.prepend(element)
    await settled()
    expect(log).toEqual(['mount a from one'])
    await show(true, 'two')
    expect(log.slice(1)).toEqual(['dispose', 'mount a from two'])
    // Its host is the new one's, not taken away by the one that left.
    context.set('active-document', open('b'))
    await settled()
    expect(log.at(-1)).toBe('rebind b from two')
    expect(surface.leafHosts()!.header(within.id)).toEqual({ title: 'b from two' })
  })

  it('is the active leaf whenever the person works in it, also after they worked in the pane around it', async () => {
    const { log, context, surface, show } = page()
    context.set('active-document', open('a'))
    await show(true)
    const press = (selector: string): string | null => {
      surface.querySelector(selector)!.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
      return surface.leafHosts()!.activeLeafId()
    }
    expect([press('button'), press('em'), press('button')]).toEqual(['pane:within', 'pane', 'pane:within'])
    expect(log.slice(1)).toEqual(['activated'])
  })

  it('draws nothing where there is no Surface', () => {
    defineWorkspaceSurfaceElement(`test-surface-with-leaf-${++tags}`, [])
    const alone = document.createElement('sh-surface-leaf') as SurfaceLeafElement
    alone.leaf = within
    document.body.append(alone)
    expect(alone.childElementCount).toBe(0)
  })
})
