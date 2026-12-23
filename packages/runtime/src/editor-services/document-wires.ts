/**
 * document-wires.ts: the wires of a document, or of a board, for anything that
 * shows them. Everyone on the page who asks for one document's wires shares one
 * reading, so a list, a count and a mark beside a paragraph cannot disagree.
 *
 * The rows are read from the engine's projection of the workspace. The wires
 * themselves live in the workspace, whose room says when one of them changes,
 * whoever changed it: this page, another window or an agent. The projection can
 * be written a moment after the room has spoken, so a reading that does not yet
 * hold what the room said is repeated.
 */
import type { Disposer, RestClient, WireWriter } from '@shrubbery/nucleus'
import type { Doc as YDoc, Map as YMap, YEvent } from 'yjs'
import type { EditorRoomPool } from '../collab/editor-room-pool.js'
import type { WireContextBlock, WireContextData } from '../wires-panel/wires-panel.js'
import { makeWireBundleService, type WireBundle, type WireSummary } from './wire-bundle-service.js'

export interface DocumentWires {
  readonly graphId: string
  readonly documentId: string
  /** Null until they have been read. A later reading that fails leaves what was read before. The same object until something changes. */
  readonly bundle: WireBundle | null
  /** Why the last reading failed, once nothing more is tried by itself. */
  readonly error: unknown
  /** The passages read at the other ends, by wire: kept here so that a panel shown again need not read them again. */
  readonly contexts: Map<string, WireContextData>
  /** Settles when the first reading has ended, well or badly. */
  readonly ready: Promise<void>
  /** Read them again. Never rejects: a failure is `error`. */
  refresh(): Promise<void>
  /** Have the engine take the titles and passages these wires quote afresh from their documents, and read them again. */
  refreshSnapshots(wireIds: readonly string[]): Promise<void>
  /** Delete a wire. */
  remove(wireId: string): Promise<void>
  /** Called after each change of `bundle` or `error`. */
  subscribe(listener: () => void): Disposer
}

export interface DocumentWiresLease {
  readonly wires: DocumentWires
  release(): void
}

/** A passage at the end of a wire, with what is around it. */
export interface WirePassage {
  readonly graphId: string
  readonly documentId: string
  readonly blockId?: string
}

export interface DocumentWiresService {
  /** One reading for each document, for as long as anyone holds a lease on it. */
  acquire(graphId: string, documentId: string): DocumentWiresLease
  context(passage: WirePassage): Promise<WireContextData>
}

export interface DocumentWiresOptions {
  readonly rest: Pick<RestClient, 'query'>
  readonly wire: Pick<WireWriter, 'delete'>
  readonly pool: Pick<EditorRoomPool, 'acquire'>
  /** Where the engine's own REST routes begin for a graph, and what a request to them carries. */
  readonly baseUrl: (graphId: string) => string
  readonly headers: () => Readonly<Record<string, string>>
  /**
   * The engine itself, for a page whose `rest` may answer from a copy of the graph. Asked once the room has said, or
   * this page has done, something that the copy does not hold.
   */
  readonly live?: Pick<RestClient, 'query'>
  readonly fetch?: typeof fetch
}

/** After the room has spoken: wait for the rest of a burst, then read, and read again while the projection is behind. */
const HEARD_MS = [120, 400, 1_000, 2_500] as const

type WireEntry = Readonly<Record<string, unknown>>

const textOr = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** The projection writes a time without its last zeros: the room's `09.860Z` is `09.86Z` there. */
const sameMoment = (one: string, other: string): boolean => one === other || Date.parse(one) === Date.parse(other)

/** The engine's `block-context` answer. */
export function wireContextOf(value: unknown): WireContextData {
  const answer = (value && typeof value === 'object' ? value : {}) as WireEntry
  const blocks = Array.isArray(answer.blocks) ? answer.blocks : []
  return {
    mode: textOr(answer.mode) ?? 'context',
    title: textOr(answer.title),
    blocks: blocks.map((entry): WireContextBlock => {
      const block = (entry && typeof entry === 'object' ? entry : {}) as WireEntry
      return {
        id: textOr(block.id) ?? '',
        type: textOr(block.type) ?? 'paragraph',
        level: typeof block.level === 'number' && Number.isFinite(block.level) ? block.level : null,
        text: textOr(block.text) ?? '',
        isTarget: block.isTarget === true || block.is_target === true,
      }
    }),
  }
}

/** The ids of the wires an event in the workspace's `wires` map is about. */
function changedWireIds(events: readonly YEvent<YMap<unknown>>[], wires: YMap<unknown>): string[] {
  return events.flatMap((event) => event.target === wires
    ? [...event.changes.keys.keys()]
    : event.path.slice(0, 1).map(String))
}

interface Held {
  readonly wires: DocumentWires
  holders: number
  close(): void
}

/** A fresh room attachment per opening: a reacquired key must not meet the one being released. */
let nextAttachment = 0

export function createDocumentWires(options: DocumentWiresOptions): DocumentWiresService {
  const { rest, wire, pool, baseUrl, headers, live } = options
  const request = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const reader = makeWireBundleService(rest as RestClient)
  const liveReader = live ? makeWireBundleService(live as RestClient) : null
  /** The graphs whose copy is known to lack a change of a wire. */
  const outdated = new Set<string>()
  const held = new Map<string, Held>()

  async function ask(graphId: string, path: string, method: 'GET' | 'POST'): Promise<Response> {
    const response = await request(`${baseUrl(graphId).replace(/\/+$/, '')}${path}`, { method, headers: { ...headers() } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response
  }

  function open(graphId: string, documentId: string): Held {
    let bundle: WireBundle | null = null
    let error: unknown = null
    let signature = ''
    let latest = 0
    let closed = false
    const contexts = new Map<string, WireContextData>()
    const listeners = new Set<() => void>()

    const tell = (): void => {
      for (const listener of [...listeners]) {
        try {
          if (listeners.has(listener)) listener()
        } catch (failure) {
          // One reader's failure is not the next one's.
          queueMicrotask(() => { throw failure })
        }
      }
    }

    const load = async (): Promise<WireBundle> => {
      if (!liveReader || !outdated.has(graphId)) return reader.loadBundle(graphId, documentId)
      try {
        return await liveReader.loadBundle(graphId, documentId)
      } catch (failure) {
        // An older list is better than none, and worse than the one that is held.
        if (bundle) throw failure
        return reader.loadBundle(graphId, documentId)
      }
    }

    /**
     * `quiet`: nobody asked, and it will be tried again, so a failure is not told. False when it failed, and what was
     * read before still stands.
     */
    async function read(quiet = false): Promise<boolean> {
      const reading = ++latest
      let next: WireBundle | null = null
      let failure: unknown = null
      try {
        next = await load()
      } catch (caught) {
        failure = caught ?? new Error('The wires could not be read.')
      }
      if (closed || reading !== latest) return !failure
      if (!next) {
        if (quiet) return false
        error = failure
        tell()
        return false
      }
      const nextSignature = JSON.stringify(next)
      if (nextSignature === signature && !error) return true
      if (nextSignature !== signature) bundle = next
      error = null
      signature = nextSignature
      tell()
      return true
    }

    const lease = pool.acquire({ kind: 'workspace', graphId }, `document-wires:${JSON.stringify([graphId, documentId])}#${nextAttachment++}`)
    // The contract hands a room's document over opaque; in this package it is always Yjs's.
    const workspace = (lease.provider.doc as YDoc).getMap<unknown>('wires')
    const entryOf = (wireId: string): WireEntry | null => {
      const entry = workspace.get(wireId) as { toJSON?(): WireEntry } | WireEntry | undefined
      if (!entry || typeof entry !== 'object') return null
      return typeof entry.toJSON === 'function' ? (entry.toJSON as () => WireEntry)() : entry as WireEntry
    }
    const isOurs = (entry: WireEntry): boolean =>
      [entry.sourceDocumentId, entry.targetDocumentId, entry.sceneDocumentId].includes(documentId)
    const listed = (wireId: string): WireSummary | undefined =>
      bundle?.outgoingWires.find(({ id }) => id === wireId) ?? bundle?.incomingWires.find(({ id }) => id === wireId)

    /** The reading does not hold what the room has said of this wire. */
    function isBehind(wireId: string): boolean {
      const entry = entryOf(wireId)
      const row = listed(wireId)
      if (!entry || !isOurs(entry)) return row !== undefined
      if (!row) return true
      const said = textOr(entry.snapshotAt) ?? textOr(entry.createdAt)
      return said !== null && row.snapshotAt !== undefined && !sameMoment(row.snapshotAt, said)
    }

    const heard = new Set<string>()
    /** The first reading, and work on several wires, end with a reading of their own: what is heard meanwhile waits. */
    let busy = 1
    const forgetWhatIsRead = (): void => {
      for (const wireId of [...heard]) if (!isBehind(wireId)) heard.delete(wireId)
    }
    const readWhatIsHeard = (): void => {
      if (closed || busy > 0 || heard.size === 0) return
      outdated.add(graphId)
      readSoon(0)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const readSoon = (attempt: number): void => {
      clearTimeout(timer)
      const mine = setTimeout(async () => {
        if (busy > 0) return
        const last = attempt + 1 === HEARD_MS.length
        const done = await read(!last || error !== null)
        // Something more was heard during the reading, and will be read for itself.
        if (closed || timer !== mine) return
        if (done) forgetWhatIsRead()
        if (heard.size > 0 && !last) readSoon(attempt + 1)
        else heard.clear()
      }, HEARD_MS[attempt])
      timer = mine
    }
    const onWorkspace = (events: YEvent<YMap<unknown>>[]): void => {
      const about = changedWireIds(events, workspace).filter((wireId) => isBehind(wireId))
      if (about.length === 0) return
      for (const wireId of about) heard.add(wireId)
      readWhatIsHeard()
    }
    workspace.observeDeep(onWorkspace as Parameters<typeof workspace.observeDeep>[0])

    const restAfter = (): void => {
      busy -= 1
      forgetWhatIsRead()
      readWhatIsHeard()
    }
    const ready = read().then(restAfter)
    return {
      holders: 0,
      wires: {
        graphId,
        documentId,
        get bundle() { return bundle },
        get error() { return error },
        contexts,
        ready,
        refresh: async () => void await read(),
        async refreshSnapshots(wireIds) {
          busy += 1
          try {
            for (const wireId of wireIds) {
              await ask(graphId, `/wires/${encodeURIComponent(graphId)}/${encodeURIComponent(wireId)}/refresh`, 'POST')
              outdated.add(graphId)
              contexts.delete(wireId)
            }
            await read()
          } finally {
            restAfter()
          }
        },
        async remove(wireId) {
          await wire.delete(graphId, wireId)
          contexts.delete(wireId)
          await read()
        },
        subscribe(listener) {
          // Its own function, so that one listener subscribed twice is two subscriptions.
          const call = (): void => listener()
          listeners.add(call)
          return () => { listeners.delete(call) }
        },
      },
      close() {
        closed = true
        clearTimeout(timer)
        listeners.clear()
        workspace.unobserveDeep(onWorkspace as Parameters<typeof workspace.unobserveDeep>[0])
        lease.release()
      },
    }
  }

  return {
    acquire(graphId, documentId) {
      const key = JSON.stringify([graphId, documentId])
      let holding = held.get(key)
      if (!holding) {
        holding = open(graphId, documentId)
        held.set(key, holding)
      }
      holding.holders += 1
      const mine = holding
      let released = false
      return {
        wires: mine.wires,
        release() {
          if (released) return
          released = true
          mine.holders -= 1
          if (mine.holders > 0) return
          held.delete(key)
          mine.close()
        },
      }
    },
    async context({ graphId, documentId, blockId }) {
      const at = blockId ? `?block_id=${encodeURIComponent(blockId)}` : ''
      const response = await ask(graphId, `/documents/${encodeURIComponent(graphId)}/${encodeURIComponent(documentId)}/block-context${at}`, 'GET')
      return wireContextOf(await response.json())
    },
  }
}
