/**
 * document-outline.ts: the headings of a document, for anything that shows
 * them. Everyone on the page who asks for one document's outline shares one
 * reading.
 *
 * They are read from the document's own Y.Doc, whose room tells every change,
 * whoever made it: this page, another window or an agent. No editor is needed.
 * What an editor would leave out is left out here too: a heading folded away
 * under a block above it, and one that has no id to go to.
 */
import type { Disposer } from '@shrubbery/nucleus'
import type { Doc as YDoc, XmlElement as YXmlElement, XmlFragment as YXmlFragment, XmlText as YXmlText, YEvent } from 'yjs'
import type { EditorRoomPool } from '../collab/editor-room-pool.js'
import type { GraphIndexLease, GraphIndexService } from './graph-index.js'

export interface OutlineHeading {
  readonly id: string
  readonly level: number
  readonly text: string
}

export interface DocumentOutline {
  readonly graphId: string
  readonly documentId: string
  /** False for what has no text, such as a board. */
  readonly hasText: boolean
  /** The room, or a copy of it that can be trusted, has been read: no headings means that there are none. */
  readonly ready: boolean
  /**
   * Why it is not ready, once its room has refused: the graph has no such document, or it cannot be reached now. The
   * room is asked again and again, so either can pass.
   */
  readonly problem: 'missing' | 'unreachable' | null
  /**
   * The headings in order. `within`: only those of this block and of what is indented under it, for an editor that is
   * zoomed into it. The same array until something in it changes.
   */
  headings(within?: string | null): readonly OutlineHeading[]
  /** Which of `among` a block stands under: itself, or the last one before it. Null before the first. */
  headingOf(blockId: string, among: readonly OutlineHeading[]): string | null
  /** Called after each change of the document that can change an answer, once it has paused. */
  subscribe(listener: () => void): Disposer
}

export interface DocumentOutlineLease {
  readonly outline: DocumentOutline
  release(): void
}

export interface DocumentOutlineService {
  /** One reading for each document, for as long as anyone holds a lease on it. */
  acquire(graphId: string, documentId: string): DocumentOutlineLease
}

export interface DocumentOutlineOptions {
  readonly pool: Pick<EditorRoomPool, 'acquire'>
  /** What the graph holds, asked only when a room refuses. Without it, a document that is missing is one that cannot be reached. */
  readonly graphIndexes?: GraphIndexService
  /** False for what has no text, such as a board: its room is not opened. */
  readonly hasText?: (graphId: string, documentId: string) => boolean
}

/** How long a change of a heading, or of the blocks, is left to settle. Typing in a paragraph is no such change. */
const PAUSE_MS = 140

/** The blocks that can be indented under one another, as in editor-kernel's outliner-tree.ts, which a page without an editor does not load. */
const OUTLINER_NODES: ReadonlySet<string> = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'table'])

interface Block {
  readonly id: string | null
  readonly indent: number
  readonly folded: boolean
  readonly heading: OutlineHeading | null
}

type YNode = YXmlElement | YXmlText

// The Y types are read by shape: whose copy of yjs made them is not known.
const isElement = (node: YNode): node is YXmlElement => 'getAttribute' in node && !('toDelta' in node)

function textOf(parent: YXmlElement): string {
  return (parent.toArray() as YNode[]).map((child) => isElement(child)
    ? textOf(child)
    : 'toDelta' in child
      ? (child.toDelta() as { insert?: unknown }[]).map(({ insert }) => (typeof insert === 'string' ? insert : '')).join('')
      : '').join('')
}

function blocksOf(content: YXmlFragment): Block[] {
  return (content.toArray() as YNode[]).filter(isElement).filter(({ nodeName }) => OUTLINER_NODES.has(nodeName)).map((element) => {
    const attribute = (name: string): unknown => element.getAttribute(name)
    const given = attribute('data-block-id')
    const id = typeof given === 'string' && given ? given : null
    return {
      id,
      indent: Number(attribute('indent')) || 0,
      folded: Boolean(attribute('collapsed')),
      heading: id && element.nodeName === 'heading' ? { id, level: Number(attribute('level')) || 1, text: textOf(element) } : null,
    }
  })
}

/** Where the blocks indented under the one at `at` end. */
function endOfSubtree(blocks: readonly Block[], at: number): number {
  let end = at + 1
  while (end < blocks.length && blocks[end]!.indent > blocks[at]!.indent) end += 1
  return end
}

function visibleHeadings(blocks: readonly Block[], within: string | null): OutlineHeading[] {
  const root = within === null ? -1 : blocks.findIndex(({ id }) => id === within)
  const [start, end] = root < 0 ? [0, blocks.length] : [root, endOfSubtree(blocks, root)]
  const found: OutlineHeading[] = []
  let at = 0
  while (at < end) {
    const { heading, folded } = blocks[at]!
    if (heading && at >= start) found.push(heading)
    at = folded ? endOfSubtree(blocks, at) : at + 1
  }
  return found
}

/** Whether a change can be one of the headings, or of which are folded away. */
function concernsOutline(event: YEvent<YXmlElement | YXmlText>, content: YXmlFragment): boolean {
  const { target } = event
  if ((target as unknown) === content) return true
  let block = target as YNode
  while (block.parent && (block.parent as unknown) !== content) block = block.parent as YNode
  if (!isElement(block)) return false
  return block.nodeName === 'heading' || ((block as YNode) === target && event.changes.keys.size > 0)
}

interface Held {
  readonly outline: DocumentOutline
  holders: number
  close(): void
}

/** A fresh room attachment per opening: a reacquired key must not meet the one being released. */
let nextAttachment = 0

export function createDocumentOutlines({ pool, graphIndexes, hasText }: DocumentOutlineOptions): DocumentOutlineService {
  const held = new Map<string, Held>()

  function open(key: string, graphId: string, documentId: string): Held {
    const lease = hasText?.(graphId, documentId) === false
      ? null
      : pool.acquire({ kind: 'doc', graphId, docId: documentId }, `document-outline:${key}#${nextAttachment++}`)
    // The contract hands a room's document over opaque; in this package it is always Yjs's.
    const content = lease ? (lease.provider.doc as YDoc).getXmlFragment('content') : null
    let blocks = content ? blocksOf(content) : []
    let signature = JSON.stringify(blocks)
    const lists = new Map<string | null, { readonly of: readonly Block[]; readonly list: readonly OutlineHeading[] }>()
    let ready = !lease
    let refused = false
    let graph: GraphIndexLease | null = null
    let stopNaming: Disposer | undefined
    let closed = false
    let timer: ReturnType<typeof setTimeout> | undefined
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
    /** True when something is new. */
    const read = (): boolean => {
      clearTimeout(timer)
      const next = content ? blocksOf(content) : []
      const nextSignature = JSON.stringify(next)
      if (nextSignature === signature) return false
      blocks = next
      signature = nextSignature
      return true
    }
    const onChange = (events: YEvent<YXmlElement | YXmlText>[]): void => {
      if (!content || !events.some((event) => concernsOutline(event, content))) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (read()) tell()
      }, PAUSE_MS)
    }
    content?.observeDeep(onChange as Parameters<typeof content.observeDeep>[0])
    const letGraphGo = (): void => {
      stopNaming?.()
      graph?.release()
      graph = null
    }
    const stopWatching = lease?.provider.lifecycle.subscribe(({ connection }) => {
      if (connection !== 'disconnected' || refused || ready || closed) return
      refused = true
      graph = graphIndexes?.acquire(graphId) ?? null
      stopNaming = graph?.index.subscribe(tell)
      tell()
    })
    // It never rejects: a room that cannot be reached goes on trying, and is not ready.
    void lease?.provider.whenRenderable.then(() => {
      if (closed) return
      ready = true
      letGraphGo()
      read()
      tell()
    })

    return {
      holders: 0,
      outline: {
        graphId,
        documentId,
        hasText: lease !== null,
        get ready() { return ready },
        get problem() {
          if (ready || !refused) return null
          return graph?.index.ready && graph.index.entry(documentId)?.kind !== 'document' ? 'missing' : 'unreachable'
        },
        headings(within = null) {
          const last = lists.get(within)
          if (last?.of === blocks) return last.list
          const next = visibleHeadings(blocks, within)
          const list = last && JSON.stringify(last.list) === JSON.stringify(next) ? last.list : next
          lists.set(within, { of: blocks, list })
          return list
        },
        headingOf(blockId, among) {
          const shown = new Set(among.map(({ id }) => id))
          const at = blocks.findIndex(({ id }) => id === blockId)
          return blocks.slice(0, at + 1).filter(({ id }) => id !== null && shown.has(id)).at(-1)?.id ?? null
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
        content?.unobserveDeep(onChange as Parameters<typeof content.unobserveDeep>[0])
        stopWatching?.()
        letGraphGo()
        lease?.release()
      },
    }
  }

  return {
    acquire(graphId, documentId) {
      const key = JSON.stringify([graphId, documentId])
      let holding = held.get(key)
      if (!holding) {
        holding = open(key, graphId, documentId)
        held.set(key, holding)
      }
      holding.holders += 1
      const mine = holding
      let released = false
      return {
        outline: mine.outline,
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
  }
}
