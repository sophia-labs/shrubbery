/**
 * context-channels.ts: named current values of the page, such as the active
 * document. A shell writes them; whatever follows one reads or subscribes.
 *
 * A change is news only when the value differs structurally (plain JSON), so a
 * writer may build a fresh object each time. Listeners hear once, after the
 * outermost `transact`, and a `set` made by a listener waits for the next round.
 *
 * Pure module: no component imports.
 */

import type { ConcreteResourceLocator, ResourceLocator } from './layout/types.js'
import { contextNameOf, isWellShapedResourceLocator } from './layout/validate.js'
import type { SelectedObject } from './selection.js'

export interface ContextValues {
  'active-document': Extract<ResourceLocator, { kind: 'document' }> | null
  selection: SelectedObject | null
  /** Where the person is within the active document. Written on a pause. No face follows it yet: it is read. */

  'active-block': { readonly kind: 'block'; readonly graphId: string; readonly documentId: string; readonly blockId: string } | null
}
export type ContextName = keyof ContextValues
/** A bare name is the shell's channel. A suffix names a second, independent one: 'active-document/left'. */
export type ChannelId<N extends ContextName = ContextName> = N | `${N}/${string}`

export type Disposer = () => void

/** Where a factory here says that a caller's function threw. */
export type ErrorReporter = (message: string, error: unknown) => void

export interface ContextReader {
  /** A channel nobody has written holds null. */
  get<N extends ContextName>(channel: ChannelId<N>): ContextValues[N]
  /** Hears changes from now on; it is not called with the current value. */
  subscribe<N extends ContextName>(channel: ChannelId<N>, listener: (value: ContextValues[N]) => void): Disposer
}
export interface ContextChannels extends ContextReader {
  set<N extends ContextName>(channel: ChannelId<N>, value: ContextValues[N]): void
  /** `get` is current inside; listeners hear once, after the outermost transaction, only of what really changed. */
  transact<T>(change: () => T extends PromiseLike<unknown> ? never : T): T
}

/** A listener that keeps writing what it listens to would otherwise never end. */
const MAX_ROUNDS = 20

/** Whether two channel values say the same thing: equal as plain JSON. */
export function sameContextValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((item, index) => sameContextValue(item, right[index]))
  }
  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  // As in JSON, a key holding undefined is an absent key.
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => sameContextValue(
    Object.hasOwn(a, key) ? a[key] : undefined,
    Object.hasOwn(b, key) ? b[key] : undefined,
  ))
}

export function createContextChannels(
  report: ErrorReporter = (message, error) => console.error(message, error),
): ContextChannels {
  const values = new Map<string, unknown>()
  const subscriptions = new Map<string, Set<{ readonly listener: (value: never) => void }>>()
  /** Channels written since the last round, each with the value listeners last knew. */
  let pending = new Map<string, unknown>()
  let depth = 0
  let delivering = false

  const read = (channel: string): unknown => values.get(channel) ?? null

  const deliver = (): void => {
    if (depth > 0 || delivering) return
    delivering = true
    try {
      for (let round = 1; pending.size > 0; round += 1) {
        const changed = [...pending]
          .filter(([channel, before]) => !sameContextValue(before, read(channel)))
          .map(([channel]) => [channel, read(channel)] as const)
        pending = new Map()
        if (changed.length > 0 && round > MAX_ROUNDS) {
          const names = changed.map(([channel]) => `"${channel}"`).join(', ')
          throw new Error(`context channel ${names} still changing after ${MAX_ROUNDS} rounds; a listener keeps setting it`)
        }
        for (const [channel, value] of changed) {
          const current = subscriptions.get(channel)
          for (const subscription of [...(current ?? [])]) {
            if (!current?.has(subscription)) continue
            try {
              subscription.listener(value as never)
            } catch (error) {
              report(`[context] a listener of "${channel}" threw`, error)
            }
          }
        }
      }
    } finally {
      delivering = false
    }
  }

  return {
    get<N extends ContextName>(channel: ChannelId<N>): ContextValues[N] {
      return read(channel) as ContextValues[N]
    },
    subscribe<N extends ContextName>(channel: ChannelId<N>, listener: (value: ContextValues[N]) => void): Disposer {
      const subscription = { listener }
      let current = subscriptions.get(channel)
      if (!current) subscriptions.set(channel, (current = new Set()))
      current.add(subscription)
      return () => {
        current.delete(subscription)
      }
    },
    set<N extends ContextName>(channel: ChannelId<N>, value: ContextValues[N]): void {
      const before = read(channel)
      if (sameContextValue(before, value)) return
      if (!pending.has(channel)) pending.set(channel, before)
      values.set(channel, value)
      deliver()
    },
    transact<T>(change: () => T extends PromiseLike<unknown> ? never : T): T {
      depth += 1
      try {
        return change() as T
      } finally {
        depth -= 1
        deliver()
      }
    },
  }
}

/** The locator a selection stands for, or null when no locator kind names that thing yet. */
function locatorForSelection(selection: Readonly<Record<string, unknown>>): unknown {
  switch (selection.kind) {
    case 'document': return { kind: 'document', graphId: selection.graphId, documentId: selection.documentId }
    case 'graph': return { kind: 'graph', graphId: selection.graphId }
    case 'artifact': return { kind: 'artifact', graphId: selection.graphId, artifactId: selection.artifactId }
    case 'tag': return { kind: 'tag', graphId: selection.graphId, tagName: selection.tagName }
    case 'wire': return { kind: 'wire', graphId: selection.graphId, wireId: selection.wireId }
    case 'comment':
      return { kind: 'comment', graphId: selection.graphId, documentId: selection.documentId, commentId: selection.commentId }
    case 'block':
      return { kind: 'block', graphId: selection.graphId, documentId: selection.documentId, blockId: selection.blockId }
    case 'folder': return { kind: 'folder', graphId: selection.graphId, folderId: selection.folderId }
    default: return null
  }
}

/**
 * The concrete resource a channel's value names, carrying only the locator's own
 * fields. Null when the channel holds nothing, or nothing a locator can name.
 */
export function resourceForChannel(channel: ChannelId, value: unknown): ConcreteResourceLocator | null {
  if (typeof value !== 'object' || value === null) return null
  const record = value as Readonly<Record<string, unknown>>
  const name = contextNameOf(channel)
  let candidate: unknown = null
  if (name === 'selection') candidate = locatorForSelection(record)
  else if (name === 'active-document' && record.kind === 'document') {
    candidate = { kind: 'document', graphId: record.graphId, documentId: record.documentId }
  }
  return isWellShapedResourceLocator(candidate) && candidate.kind !== 'channel' ? candidate : null
}
