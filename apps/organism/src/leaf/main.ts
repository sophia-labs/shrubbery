/**
 * main.ts: one leaf, alone, at an address.
 *
 * It must not load the shell's main module, or the root barrels of the runtime
 * and components packages, which hold every face and component there is
 * (closure.test.ts keeps this).
 */
import '@shrubbery/tokens/tokens.css'
// Before the list of faces is read: a build's extensions add to it.
import '../cell/shell-extensions-boot.js'
import { html } from 'lit'
import {
  CommandRegistryImpl,
  createContextChannels,
  createShellNavigation,
  type ChannelId,
  type Command,
  type CommandContext,
  type ContextValues,
  type NavigationRequest,
} from '@shrubbery/nucleus'
import { createValidatedLayoutDocument, type ConcreteResourceLocator, type ViewDescriptor } from '@shrubbery/nucleus/layout'
import { FaceRegistry } from '@shrubbery/runtime/layout/face-registry'
import { createLeafHosts, type LeafHeader } from '@shrubbery/runtime/layout/leaf-host'
import { LayoutResourceBroker } from '@shrubbery/runtime/layout/resource-broker'
import { LayoutSurfaceController } from '@shrubbery/runtime/layout/surface-host'
import { applySkinTheme } from '@shrubbery/tokens'
import { presentGardenConfirmation, presentGardenPrompt } from '../cell/garden-dialogs.js'
import { leafAddress, type LeafAddress } from './address.js'
import { leafFaces } from './catalogue.js'
import { claimKey, findLeafEngine, SignInNeeded, type LeafEngine } from './engine.js'
import { renderFrame, renderMessage } from './frame.js'
import { createAddressViewStateStore } from './view-state.js'

export type LeafPageState = 'loading' | 'ready' | 'empty' | 'error'

/** The page's handle for scripts. It can do nothing the page cannot. */
export interface LeafPage {
  setContext(channel: ChannelId, value: ContextValues[keyof ContextValues]): void
  readonly navigations: readonly NavigationRequest[]
  commands(): readonly { readonly id: string; readonly label: string }[]
  run(commandId: string): Promise<void>
  readonly header: LeafHeader | null
  viewState(): unknown
}

declare global {
  interface Window {
    __leaf?: LeafPage
  }
}

const LEAF_ID = 'leaf'
const LAYOUT_ID = 'leaf-page'

const frame = document.querySelector<HTMLElement>('#frame')!
const stage = document.querySelector<HTMLElement>('#stage')!
const message = document.querySelector<HTMLElement>('#message')!

const setState = (state: LeafPageState): void => {
  if (document.body.dataset.leaf !== state) document.body.dataset.leaf = state
}

/** A page with something to say and no leaf. */
function say(state: LeafPageState, title: string, body: Parameters<typeof renderMessage>[2]): void {
  frame.hidden = true
  stage.hidden = true
  renderMessage(message, title, body)
  setState(state)
}
const fail = (title: string, body: Parameters<typeof renderMessage>[2]): void => say('error', title, body)

/** The address is wrong, or names something that is not here. */
class BadAddress extends Error {
  constructor(readonly parameter: string, problem: string) {
    super(problem)
  }
}

const failAddress = (parameter: string, problem: string): void => fail(
  'This address does not open a leaf',
  html`<p>The problem is in <code>${parameter}</code>. ${problem}</p><p><a href="/leaf.html">What this page can show</a></p>`,
)

const LEAF_FACES = leafFaces()

async function drawList(): Promise<void> {
  let engine: LeafEngine | null = null
  let why = ''
  try {
    engine = await findLeafEngine()
  } catch (error) {
    if (error instanceof SignInNeeded) throw error
    why = (error as Error).message
  }
  const graph = [...engine?.graphs ?? []].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
  const document = graph && engine ? await engine.firstDocument(graph.graphId) : null
  say('ready', 'Leaves', html`
    <p>Each of these opens alone, at its own address.</p>
    ${Object.entries(LEAF_FACES).map(([faceId, { title, about }]) => {
      const address = new URLSearchParams({
        face: faceId, resource: 'document', graph: graph?.graphId ?? 'GRAPH', document: document ?? 'DOCUMENT',
      })
      const href = `/leaf.html?${address}`
      return html`<section data-face=${faceId}>
        <h2>${title}</h2><p>${about}</p>
        ${graph && document ? html`<a href=${href}>${href}</a>` : html`<code>${href}</code>`}
      </section>`
    })}
    ${why ? html`<p>These links name no real document, because no engine answered. (${why})</p>` : ''}
  `)
}

/** The first graph a locator names that is not here. */
function requireGraph(engine: LeafEngine, locator: ConcreteResourceLocator | null): void {
  if (!locator || locator.kind === 'iri') return
  if (engine.graphs.some(({ graphId }) => graphId === locator.graphId)) return
  throw new BadAddress('graph', `There is no graph “${locator.graphId}” here, or you may not open it.`)
}

async function openLeaf(address: Extract<LeafAddress, { kind: 'leaf' }>): Promise<void> {
  const { faceId, subject, first, params } = address
  if (!Object.hasOwn(LEAF_FACES, faceId)) {
    throw new BadAddress('face', `There is no face “${faceId}” here. There is ${Object.keys(LEAF_FACES).map((id) => `“${id}”`).join(', ')}.`)
  }
  const [engine, face] = await Promise.all([findLeafEngine(), LEAF_FACES[faceId]!.load()])

  const registry = new FaceRegistry()
  registry.register(face.registration)
  registry.seal()
  const descriptor: ViewDescriptor = {
    schemaVersion: 1,
    faceId,
    resource: subject,
    ...(Object.keys(params).length > 0 ? { params } : {}),
  }
  const verdict = registry.validate(descriptor)
  if (!verdict.ok) {
    if (verdict.reason === 'invalid-params') throw new BadAddress('params', `“${faceId}” does not take ${JSON.stringify(params)}.`)
    throw subject.kind === 'channel'
      ? new BadAddress('follow', `“${faceId}” cannot follow “${subject.channel}”.`)
      : new BadAddress('resource', `“${faceId}” does not show a ${subject.kind}.`)
  }
  if (first && !face.registration.accepts(first)) throw new BadAddress('resource', `“${faceId}” does not show a ${first.kind}.`)
  requireGraph(engine, subject.kind === 'channel' ? first : subject)

  // What a page offers whatever is drawn on it.
  const context = createContextChannels()
  const commands = new CommandRegistryImpl()
  const navigations: NavigationRequest[] = []
  const navigation = createShellNavigation({
    document(request) {
      navigations.push(request)
      context.set('active-document', request.target)
      return { status: 'opened', leafId: null }
    },
  })
  if (subject.kind === 'channel') context.set(subject.channel, first as ContextValues[keyof ContextValues])

  let note: string | null = null
  const viewState = createAddressViewStateStore({
    faceId,
    initial: address.viewState,
    location: window.location,
    history: window.history,
    storage: () => window.sessionStorage,
    onOverflow(overflow) {
      note = overflow ? 'This view is too long for the address, so a copied link will not carry it. It stays in this tab.' : null
      drawFrame()
    },
  })
  const hosts = createLeafHosts({
    shell: { context, navigation, commands },
    // The dialogs are loaded when one is first needed.
    ui: () => ({
      async confirm(options) {
        await import('@shrubbery/components/confirmation-dialog')
        return presentGardenConfirmation(options)
      },
      async prompt(options) {
        await import('@shrubbery/components/input-dialog')
        return presentGardenPrompt(options)
      },
    }),
    viewState,
  })

  const commandContext = (): CommandContext => {
    const active = context.get('active-document')
    return {
      selection: context.get('selection'),
      graphId: active?.graphId ?? null,
      documentId: active?.documentId ?? null,
      rightPanelMode: 'none',
      posture: 'application',
      // The only leaf there is.
      leafId: LEAF_ID,
    }
  }
  const available = (): readonly Command[] => commands.available(commandContext())
  const run = (commandId: string): Promise<void> => commands.exec(commandId, commandContext())

  /** Where the face looks for its subject, in order: a face may fall back from one channel to another. */
  const followed = registry.channelsOf(descriptor)
  const following = (): string | null => {
    if (subject.kind !== 'channel') return null
    const channel = followed.find((name) => context.get(name) !== null) ?? subject.channel
    const value = context.get(channel) as unknown as Record<string, unknown> | null
    const holds = value ? Object.entries(value).filter(([key]) => key !== 'kind').map(([, part]) => String(part)).join(' / ') : 'nothing'
    return `Following ${channel}: ${holds}`
  }
  function drawFrame(): void {
    const header = hosts.header(LEAF_ID)
    renderFrame(
      frame,
      { header: header ?? { title: LEAF_FACES[faceId]!.title }, following: following(), note },
      { commands: available, run: (id) => void run(id) },
    )
    document.title = [header?.status, header?.title ?? LEAF_FACES[faceId]!.title].filter(Boolean).join(' · ')
  }
  hosts.subscribeHeaders(drawFrame)
  commands.subscribe(drawFrame)
  for (const channel of followed) context.subscribe(channel, drawFrame)
  drawFrame()

  const broker = new LayoutResourceBroker()
  for (const adapter of face.adapters(engine)) broker.registerAdapter(adapter)
  const now = new Date().toISOString()
  const layout = createValidatedLayoutDocument({
    schemaVersion: 1,
    layoutId: LAYOUT_ID,
    scope: 'session',
    graphId: null,
    rootNodeId: LEAF_ID,
    nodes: { [LEAF_ID]: { kind: 'leaf', id: LEAF_ID, descriptor, descriptorRevision: 0 } },
    createdAt: now,
    updatedAt: now,
  }, { isFaceRegistered: registry.toFaceRegistrationPredicate() })
  if (!layout.ok) throw new Error(layout.diagnostics.map(({ message: text }) => text).join(' '))

  // A face says that its first load has ended by setting `aria-busy` to `false` on its root.
  const readState = (): void => {
    const leaf = stage.querySelector(`[data-layout-node-id="${LEAF_ID}"]`)
    const root = leaf?.firstElementChild
    const reason = leaf?.getAttribute('data-layout-error-reason')
    if (reason) fail('This leaf could not open', html`<p>“${faceId}” did not start. (${reason})</p>`)
    else if (leaf?.hasAttribute('data-layout-empty-reason')) setState('empty')
    else setState(!root || root.getAttribute('aria-busy') === 'true' ? 'loading' : 'ready')
  }
  new MutationObserver(readState).observe(stage, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-busy', 'data-layout-error-reason', 'data-layout-empty-reason'],
  })

  window.__leaf = {
    setContext: (channel, value) => context.set(channel, value),
    navigations,
    commands: () => available().map(({ id, label }) => ({ id, label })),
    run,
    get header() {
      return hosts.header(LEAF_ID)
    },
    viewState: () => viewState.read(`${LAYOUT_ID}/${LEAF_ID}`)?.state ?? null,
  }

  new LayoutSurfaceController(stage, { registry, broker, leafHosts: () => hosts }).setDocument(layout.doc)
}

async function start(): Promise<void> {
  // Before anything can fail, so that no message is ever shown above an address with a key in it.
  claimKey()
  const address = leafAddress(new URL(window.location.href))
  const { skin, theme, width, height } = address.appearance
  applySkinTheme({ skin, theme })
  if (width !== null) document.body.style.setProperty('--leaf-width', `${width}px`)
  if (height !== null) document.body.style.setProperty('--leaf-height', `${height}px`)
  try {
    if (address.kind === 'bad') failAddress(address.parameter, address.problem)
    else if (address.kind === 'list') await drawList()
    else await openLeaf(address)
  } catch (error) {
    if (error instanceof BadAddress) failAddress(error.parameter, error.message)
    else if (error instanceof SignInNeeded) {
      fail('Sign in first', html`<p>${error.message} <a href="/">Open Sophia</a> to sign in, then come back to this address.</p>`)
    } else {
      fail('This leaf could not open', html`<p>The engine did not answer as expected. (${(error as Error).message})</p>`)
    }
  }
}

void start()
