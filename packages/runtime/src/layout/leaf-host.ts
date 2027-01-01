/**
 * leaf-host.ts: what a leaf may say to, and ask of, the page around it.
 *
 * Data does not come this way; it arrives through the leaf's resource lease. A
 * leaf that could reach the backend from here would have needs nobody can see.
 */
import {
  sameContextValue,
  type Command,
  type ConfirmOpts,
  type ContextName,
  type ContextReader,
  type ContextValues,
  type Disposer,
  type PromptOpts,
  type SelectedObject,
  type ShellNavigation,
  type ShellServices,
  type UiServices,
} from '@shrubbery/nucleus'
import type { ResourceLocator } from '@shrubbery/nucleus/layout'
import type { LeafViewStateStore } from './leaf-view-state.js'

export type { Disposer } from '@shrubbery/nucleus'

export interface LeafHost {
  readonly leafId: string
  /** Read any channel. Most leaves need none of this: they follow through their subject. */
  readonly context: ContextReader
  /** Say what this leaf shows. Merges; null withdraws one key. */
  publish(publication: Partial<LeafPublication>): void
  /** Open or reveal something. */
  readonly navigation: ShellNavigation
  /** Commands that live exactly as long as this leaf. */
  registerCommands(commands: readonly Command[]): Disposer
  /** What this leaf puts in its own head. Merges. */
  setHeader(header: Partial<LeafHeader>): void
  confirm(options: ConfirmOpts): Promise<boolean>
  prompt(options: PromptOpts): Promise<string | null>
  pick(request: PickRequest): Promise<ResourceLocator | null>
  /** Something `serializeViewState` returns has changed. */
  viewStateChanged(): void
}

export interface LeafPublication {
  readonly document: Extract<ResourceLocator, { kind: 'document' }> | null
  readonly selection: SelectedObject | null
}

export interface LeafHeader {
  readonly title: string
  readonly icon?: string
  /** One short fact, such as "12 versions". */
  readonly status?: string
  readonly controls?: readonly LeafControl[]
}

/** A control is a button for a command, so it also appears in the palette and has one implementation. */
export interface LeafControl {
  readonly commandId: string
  readonly icon: string
  readonly pressed?: boolean
}

export interface PickRequest {
  readonly kind: 'document' | 'folder'
  readonly title: string
}

/** The side of a host the interpreter holds. A face is given only `LeafHost`. */
export interface ManagedLeafHost extends LeafHost {
  /** The person is working in this leaf now. */
  activate(): void
  /** From here on the host refuses everything. */
  dispose(): void
}

export interface LeafHostHooks {
  viewStateChanged(): void
}

/** The hosts of one surface's leaves, and the arbiter between them. */
export interface LeafHosts {
  readonly context: ContextReader
  readonly viewState: LeafViewStateStore | null
  hostFor(leafId: string, hooks: LeafHostHooks): ManagedLeafHost
  /** This leaf's mount has ended, with a view or without one: forget what an earlier host published here and this one did not. */
  settle(leafId: string): void
  /** The leaf has left the layout. */
  close(leafId: string): void
  /** The leaf last worked in, which `CommandContext.leafId` names. Focus moving out of every leaf keeps it. */
  activeLeafId(): string | null
  /** Null until the leaf has given itself a title. */
  header(leafId: string): LeafHeader | null
  subscribeHeaders(listener: (leafId: string) => void): Disposer
}

export interface LeafHostsOptions {
  readonly shell: ShellServices
  /** Read at each request, because a page's backend may arrive after its first leaf. */
  readonly ui?: () => Pick<UiServices, 'confirm' | 'prompt'> | null
  readonly viewState?: LeafViewStateStore | null
}

const EMPTY_CONTEXT: ContextReader = { get: () => null, subscribe: () => () => {} }
const REFUSING_NAVIGATION: ShellNavigation = { open: async () => ({ status: 'refused', reason: 'not-connected' }) }

export interface DetachedLeafHost extends ManagedLeafHost {
  readonly header: Partial<LeafHeader>
  readonly commands: readonly Command[]
}

/** An honest host for a page with no shell: nothing is open, and everything asked is refused. */
export function createDetachedLeafHost(leafId = 'detached'): DetachedLeafHost {
  let header: Partial<LeafHeader> = {}
  let commands: readonly Command[] = []
  let disposed = false
  return {
    leafId,
    context: EMPTY_CONTEXT,
    navigation: REFUSING_NAVIGATION,
    publish() {},
    registerCommands(added) {
      if (disposed) return () => {}
      const mine = [...added]
      commands = [...commands, ...mine]
      return () => {
        commands = commands.filter((command) => !mine.includes(command))
      }
    },
    setHeader(change) {
      if (!disposed) header = { ...header, ...change }
    },
    confirm: async () => false,
    prompt: async () => null,
    pick: async () => null,
    viewStateChanged() {},
    activate() {},
    dispose() {
      disposed = true
      commands = []
    },
    get header() {
      return header
    },
    get commands() {
      return commands
    },
  }
}

const CHANNEL_OF = { document: 'active-document', selection: 'selection' } as const satisfies Record<keyof LeafPublication, ContextName>
type PublishedKey = keyof LeafPublication
const PUBLISHED_KEYS = Object.keys(CHANNEL_OF) as readonly PublishedKey[]

/**
 * Several leaves may publish the same key. Its channel shows what the most
 * recently activated of them says; the others are remembered, and take over when
 * that one closes. Whoever writes a channel directly (the shell, while it still
 * does) counts as one more publisher, activated by each write.
 */
export function createLeafHosts({ shell, ui, viewState = null }: LeafHostsOptions): LeafHosts {
  /** `claimedAt`: when this leaf spoke first on a silent channel, which counts as being activated for that one key. */
  type Publication = { readonly value: unknown; readonly host: object; readonly claimedAt: number }
  let clock = 0
  let activeLeaf: string | null = null
  const activated = new Map<string, number>()
  const published = new Map<PublishedKey, Map<string, Publication>>(PUBLISHED_KEYS.map((key) => [key, new Map()]))
  const outside = new Map<PublishedKey, { readonly value: unknown; readonly at: number }>()
  /** What this arbiter last put in each channel. Anything else found there came from outside. */
  const written = new Map<PublishedKey, unknown>()
  const headers = new Map<string, Partial<LeafHeader>>()
  const headerListeners = new Set<(leafId: string) => void>()

  const noticeOutside = (): void => {
    for (const key of PUBLISHED_KEYS) {
      const value = shell.context.get(CHANNEL_OF[key])
      if (sameContextValue(value, written.get(key) ?? null)) continue
      outside.set(key, { value, at: ++clock })
      written.set(key, value)
    }
  }

  const winner = (key: PublishedKey): { readonly value: unknown } | null => {
    let best: { readonly value: unknown; readonly at: number } | null = outside.get(key) ?? null
    for (const [leafId, { value, claimedAt }] of published.get(key)!) {
      const at = Math.max(activated.get(leafId) ?? 0, claimedAt)
      if (!best || at > best.at) best = { value, at }
    }
    return best
  }

  const arbitrate = (): void => {
    shell.context.transact(() => {
      for (const key of PUBLISHED_KEYS) {
        const value = winner(key)?.value ?? null
        written.set(key, value)
        shell.context.set(CHANNEL_OF[key], value as ContextValues[ContextName])
      }
    })
  }

  const withdraw = (leafId: string, except?: object): void => {
    noticeOutside()
    for (const publications of published.values()) {
      if (publications.get(leafId)?.host !== except || except === undefined) publications.delete(leafId)
    }
    arbitrate()
  }

  /** The live host of each leaf. A replaced leaf has had several, and one that ended up empty or broken has none. */
  const current = new Map<string, object>()

  const tellHeader = (leafId: string): void => {
    for (const listener of [...headerListeners]) listener(leafId)
  }

  return {
    context: shell.context,
    viewState,
    hostFor(leafId, hooks) {
      const identity = {}
      const disposers = new Set<Disposer>()
      let disposed = false
      current.set(leafId, identity)
      /** Disposed, or overtaken by a later mount of the same leaf. */
      const gone = (): boolean => disposed || current.get(leafId) !== identity

      const owned = (dispose: Disposer): Disposer => {
        const once = (): void => {
          if (disposers.delete(once)) dispose()
        }
        disposers.add(once)
        return once
      }

      return {
        leafId,
        context: {
          get: (channel) => shell.context.get(channel),
          subscribe: (channel, listener) => (gone() ? () => {} : owned(shell.context.subscribe(channel, listener))),
        },
        navigation: {
          open: (request) => (gone() ? REFUSING_NAVIGATION.open(request) : shell.navigation.open(request)),
        },
        publish(publication) {
          if (gone()) return
          noticeOutside()
          for (const key of PUBLISHED_KEYS) {
            const value = publication[key]
            if (value === undefined) continue
            const publications = published.get(key)!
            if (value === null) {
              publications.delete(leafId)
              continue
            }
            // Nobody is saying anything here, so the first to speak is heard.
            const claimedAt = winner(key)?.value ? publications.get(leafId)?.claimedAt ?? 0 : ++clock
            publications.set(leafId, { value, host: identity, claimedAt })
          }
          arbitrate()
        },
        registerCommands(commands) {
          if (gone()) return () => {}
          return owned(shell.commands.register(commands.map((command) => ({ ...command, scope: leafId }))))
        },
        setHeader(change) {
          if (gone()) return
          const before = headers.get(leafId) ?? {}
          const next = { ...before, ...change }
          if (sameContextValue(before, next)) return
          headers.set(leafId, next)
          tellHeader(leafId)
        },
        // A person can answer after the leaf that asked has gone. That answer is no longer about anything.
        async confirm(options) {
          const answer = gone() ? false : await (ui?.()?.confirm(options) ?? false)
          return answer && !gone()
        },
        async prompt(options) {
          const answer = gone() ? null : await (ui?.()?.prompt?.(options) ?? null)
          return gone() ? null : answer
        },
        pick: async () => null,
        viewStateChanged() {
          if (!gone()) hooks.viewStateChanged()
        },
        activate() {
          if (gone()) return
          activeLeaf = leafId
          noticeOutside()
          activated.set(leafId, ++clock)
          arbitrate()
        },
        dispose() {
          if (disposed) return
          disposed = true
          for (const dispose of [...disposers]) dispose()
          if (current.get(leafId) !== identity) return
          current.delete(leafId)
          if (headers.delete(leafId)) tellHeader(leafId)
        },
      }
    },
    settle: (leafId) => withdraw(leafId, current.get(leafId)),
    close(leafId) {
      current.delete(leafId)
      if (headers.delete(leafId)) tellHeader(leafId)
      withdraw(leafId)
      activated.delete(leafId)
      if (activeLeaf === leafId) activeLeaf = null
    },
    activeLeafId: () => activeLeaf,
    header(leafId) {
      const header = headers.get(leafId)
      return header?.title === undefined ? null : { ...header, title: header.title }
    },
    subscribeHeaders(listener) {
      headerListeners.add(listener)
      return () => void headerListeners.delete(listener)
    },
  }
}
