/**
 * graph-index.ts: what a graph holds, by id: its documents, folders and files,
 * with their titles, kinds and parents. For anything that has an id and needs a
 * name for it, or needs to know what it is before it opens it.
 *
 * Nothing here reads the engine. Whoever reads the graph (the shell for its
 * sidebar, a leaf page for its leaf) publishes the entries, and every reader
 * then sees the same ones at the same moment. A face gets one through its
 * resource adapter, as it gets its other data.
 */
import type { Disposer } from '@shrubbery/nucleus'

interface EntryBase {
  readonly id: string
  readonly title: string
  readonly parentId: string | null
  readonly order: number
}

export interface GraphDocumentEntry extends EntryBase {
  readonly kind: 'document'
  /** The engine's `documentKind` (`workflow`, `whiteboard`, …). Null for an ordinary document. */
  readonly documentKind: string | null
  /** An imported document: its text cannot be edited, but it moves and is renamed like any other. */
  readonly textReadOnly: boolean
  /** Epoch milliseconds. */
  readonly createdAt?: number
  readonly sourceFile: GraphSourceFile | null
}

export interface GraphSourceFile {
  readonly storageKey?: string
  readonly originalFilename?: string
  readonly mimeType?: string
  readonly sizeBytes?: number
  readonly fileType?: string
}

export interface GraphFolderEntry extends EntryBase {
  readonly kind: 'folder'
  readonly section: 'documents' | 'artifacts'
}

export interface GraphArtifactEntry extends EntryBase {
  readonly kind: 'artifact'
  readonly mimeType: string
  readonly fileType: string | null
  readonly status: string
}

export type GraphIndexEntry = GraphDocumentEntry | GraphFolderEntry | GraphArtifactEntry

export interface GraphIndex {
  readonly graphId: string
  /** False until the graph has been read. Until then a missing entry means nothing. */
  readonly ready: boolean
  entry(id: string): GraphIndexEntry | null
  /** Every entry, each folder before what is in it. The same array until something changes. */
  entries(): readonly GraphIndexEntry[]
  /** Called after each change, and not when a new read found nothing new. */
  subscribe(listener: () => void): Disposer
}

export interface GraphIndexLease {
  readonly index: GraphIndex
  release(): void
}

export interface GraphIndexService {
  /** A graph that nothing on the page has read gives an index that is not ready. */
  acquire(graphId: string): GraphIndexLease
}

/** The writing side, for whoever reads the graph. A lease from it holds nothing: the page reads the graph anyway. */
export interface GraphIndexes extends GraphIndexService {
  /** The one index of this graph on this page. It outlives the graph being left and opened again. */
  index(graphId: string): GraphIndex
  publish(graphId: string, entries: readonly GraphIndexEntry[]): void
  /** The graph is no longer followed: its index has no entries and is not ready. */
  clear(graphId: string): void
}

const NOTHING: readonly GraphIndexEntry[] = Object.freeze([])

export function createGraphIndexes(): GraphIndexes {
  interface Held {
    readonly index: GraphIndex
    set(entries: readonly GraphIndexEntry[] | null): void
  }
  const held = new Map<string, Held>()

  const open = (graphId: string): Held => {
    let entries: readonly GraphIndexEntry[] | null = null
    let signature = ''
    let byId: ReadonlyMap<string, GraphIndexEntry> = new Map()
    const listeners = new Set<() => void>()
    return {
      index: {
        graphId,
        get ready() { return entries !== null },
        entry: (id) => byId.get(id) ?? null,
        entries: () => entries ?? NOTHING,
        subscribe(listener) {
          // Its own function, so that one listener subscribed twice is two subscriptions.
          const call = (): void => listener()
          listeners.add(call)
          return () => { listeners.delete(call) }
        },
      },
      set(next) {
        const nextSignature = next ? JSON.stringify(next) : ''
        if (nextSignature === signature) return
        signature = nextSignature
        entries = next
        const map = new Map<string, GraphIndexEntry>()
        // An id twice in a graph is the first of them, as in the tree.
        for (const entry of next ?? NOTHING) if (!map.has(entry.id)) map.set(entry.id, entry)
        byId = map
        for (const listener of [...listeners]) {
          try {
            if (listeners.has(listener)) listener()
          } catch (error) {
            // One reader's failure is not the next one's, nor the publisher's.
            queueMicrotask(() => { throw error })
          }
        }
      },
    }
  }
  const of = (graphId: string): Held => {
    let found = held.get(graphId)
    if (!found) held.set(graphId, found = open(graphId))
    return found
  }

  return {
    acquire: (graphId) => ({ index: of(graphId).index, release() {} }),
    index: (graphId) => of(graphId).index,
    publish: (graphId, entries) => of(graphId).set(entries),
    clear: (graphId) => held.get(graphId)?.set(null),
  }
}

/** True once the index is ready; false if that takes longer than `timeoutMs`. */
export function graphIndexReady(index: GraphIndex, timeoutMs: number): Promise<boolean> {
  if (index.ready) return Promise.resolve(true)
  return new Promise((resolve) => {
    const settle = (ready: boolean): void => {
      clearTimeout(timer)
      stop()
      resolve(ready)
    }
    const timer = setTimeout(() => settle(false), timeoutMs)
    const stop = index.subscribe(() => { if (index.ready) settle(true) })
  })
}
