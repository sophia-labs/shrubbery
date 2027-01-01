/**
 * document-comments.ts: the comments of a document, for anything that shows
 * them. Everyone on the page who asks for one document's comments shares one
 * reading, so a list, a count and a mark in the text cannot disagree.
 *
 * What was said lives in the document's own Y.Doc, in its `comments` map; the
 * passage it was said of carries a mark that holds only the comment's id. The
 * room tells every change of either, whoever made it: this page, another window
 * or an agent. No editor is needed for any of it.
 */
import type { Disposer, ReactiveSource } from '@shrubbery/nucleus'
import type { Doc as YDoc, Map as YMap, XmlElement as YXmlElement, XmlFragment as YXmlFragment, XmlText as YXmlText } from 'yjs'
import type { EditorRoomPool } from '../collab/editor-room-pool.js'
import type { WorkspaceComment } from '../render-workspace.js'
import type { GraphIndexLease, GraphIndexService } from './graph-index.js'

export interface DocumentCommentData {
  readonly text: string
  readonly author: string
  readonly authorId: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly resolved: boolean
  readonly quotedText?: string
  readonly documentPosition?: number
  readonly blockId?: string
  /** A highlight made over an original in the Reader (no words of its own). Absent: a comment. */
  readonly kind?: 'comment' | 'highlight'
  readonly color?: string
  /** Where on the original it was made: a PDF page or an EPUB chapter, and the words around the quote. */
  readonly anchor?: { readonly page?: number; readonly chapter?: number; readonly prefix?: string; readonly suffix?: string }
  /** `reader` when a person made it in the Reader. */
  readonly madeIn?: string
  /** What an agent or workflow called itself; gardend signs the entry as the person behind it. */
  readonly claimedAuthor?: string
  /** The label an agent gave itself (claimed) and the connected app (proven by the door). */
  readonly agentLabel?: string
  readonly agentApp?: string
  /** `service:<id>` when a delegated service wrote on the person's credential. */
  readonly authorVia?: string
}

export interface DocumentCommentsOptions {
  /** The principals this browser is signed in as, as gardend records them in `authorId`. */
  readonly viewerIds?: () => readonly string[]
}

function commentAnchor(value: unknown): WorkspaceComment['anchor'] {
  if (!value || typeof value !== 'object') return null
  const anchor = value as Record<string, unknown>
  const count = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null
  const words = (v: unknown) => typeof v === 'string' ? v.slice(0, 200) : null
  return { page: count(anchor.page), chapter: count(anchor.chapter), prefix: words(anchor.prefix), suffix: words(anchor.suffix) }
}

export interface DocumentCommentsSource extends ReactiveSource<readonly WorkspaceComment[]> {
  set(commentId: string, data: DocumentCommentData): void
  update(commentId: string, patch: Partial<DocumentCommentData>): boolean
  /** Delete a comment and its mark in the text, in one change. */
  delete(commentId: string): DeletedComment
  commentsMap(): YMap<DocumentCommentData>
  destroy(): void
}

export interface DeletedComment {
  /** There was such a comment. */
  readonly existed: boolean
  /** A passage of the text was marked with it. */
  readonly marked: boolean
}

type CommentedDoc = Pick<YDoc, 'getMap' | 'getXmlFragment' | 'transact'>

function asYDoc(doc: unknown): CommentedDoc {
  const candidate = doc as Partial<CommentedDoc> | null
  if (typeof candidate?.getMap !== 'function' || typeof candidate.getXmlFragment !== 'function' || typeof candidate.transact !== 'function') {
    throw new Error('createDocumentCommentsSource: this is not a Y.Doc')
  }
  return candidate as CommentedDoc
}

/** The editor's binding writes a mark as a formatting attribute, and adds `--<hash>` where several of one kind may overlap. */
const isCommentMark = (name: string): boolean => name === 'commentMark' || name.startsWith('commentMark--')

/** Take a comment's mark off the text, wherever it is. The Y types are read by shape: whose copy of yjs made them is not known. */
function unmark(parent: YXmlFragment | YXmlElement, commentId: string): boolean {
  let found = false
  for (const child of parent.toArray() as (YXmlElement | YXmlText)[]) {
    if (!('toDelta' in child)) {
      if ('toArray' in child && unmark(child, commentId)) found = true
      continue
    }
    let at = 0
    for (const { insert, attributes } of child.toDelta() as { insert: unknown; attributes?: Record<string, { commentId?: unknown } | null> }[]) {
      const length = typeof insert === 'string' ? insert.length : 1
      const names = Object.keys(attributes ?? {}).filter((name) => isCommentMark(name) && attributes?.[name]?.commentId === commentId)
      if (names.length > 0) {
        child.format(at, length, Object.fromEntries(names.map((name) => [name, null])))
        found = true
      }
      at += length
    }
  }
  return found
}

function recorded(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function workspaceCommentFromEntry(id: string, data: DocumentCommentData, viewerIds: readonly string[]): WorkspaceComment {
  const claimedAuthor = recorded(data.claimedAuthor)
  const agentLabel = recorded(data.agentLabel)
  const agentApp = recorded(data.agentApp)
  const authorVia = recorded(data.authorVia)
  return {
    id,
    author: data.author || '',
    text: data.text ?? '',
    quotedText: data.quotedText ?? null,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    resolved: data.resolved,
    documentPosition: data.documentPosition ?? null,
    blockId: data.blockId ?? null,
    // What the Reader adds, only when an entry carries it (an ordinary comment projects as it always has).
    ...(claimedAuthor ? { claimedAuthor } : {}),
    ...(agentLabel ? { agentLabel } : {}),
    ...(agentApp ? { agentApp } : {}),
    ...(authorVia ? { authorVia } : {}),
    ...(viewerIds.includes(data.authorId) ? { forViewer: true } : {}),
    ...(data.kind === 'highlight' ? { kind: 'highlight' as const } : {}),
    ...(typeof data.color === 'string' ? { color: data.color } : {}),
    ...(data.anchor ? { anchor: commentAnchor(data.anchor) } : {}),
    ...(data.madeIn === 'reader' ? { madeInReader: true } : {}),
  }
}

export function commentsFromYMap(
  comments: YMap<DocumentCommentData>,
  viewerIds: readonly string[] = [],
): readonly WorkspaceComment[] {
  return Array.from(comments.entries()).map(([id, data]) => workspaceCommentFromEntry(id, data, viewerIds))
}

export function createDocumentCommentsSource(
  doc: unknown,
  options: DocumentCommentsOptions = {},
): DocumentCommentsSource {
  const room = asYDoc(doc)
  const comments = room.getMap<DocumentCommentData>('comments')
  const subscribers = new Set<(comments: readonly WorkspaceComment[]) => void>()
  const read = (): readonly WorkspaceComment[] => commentsFromYMap(comments, options.viewerIds?.() ?? [])
  const notify = (): void => {
    const snapshot = read()
    for (const subscriber of subscribers) subscriber(snapshot)
  }
  const observer = (): void => notify()
  comments.observe(observer)

  return {
    get: read,
    subscribe(cb) {
      subscribers.add(cb)
      return () => subscribers.delete(cb)
    },
    set(commentId, data) {
      comments.set(commentId, data)
    },
    update(commentId, patch) {
      const existing = comments.get(commentId)
      if (!existing) return false
      const next: Record<string, unknown> = { ...existing, ...patch }
      // A claimed name belongs to the words it was given with. New words drop it, as gardend's own signing does.
      if (patch.text !== undefined && patch.text.trim() !== (existing.text ?? '').trim()) {
        delete next.claimedAuthor
        delete next.agentLabel
        delete next.agentApp
      }
      comments.set(commentId, next as unknown as DocumentCommentData)
      return true
    },
    delete(commentId) {
      // Not an edit of the text, so undo does not reverse it. Undoing an earlier edit of the same passage puts the passage
      // back as it was, though, and the mark with it.
      return room.transact(() => {
        const existed = comments.has(commentId)
        comments.delete(commentId)
        return { existed, marked: unmark(room.getXmlFragment('content'), commentId) }
      })
    },
    commentsMap: () => comments,
    destroy() {
      comments.unobserve(observer)
      subscribers.clear()
    },
  }
}

/** Words that a person is typing on a comment and has not saved. */
export interface CommentDraft {
  readonly commentId: string
  readonly text: string
}

export interface DocumentComments {
  readonly graphId: string
  readonly documentId: string
  /** The same array until something in it changes. */
  readonly list: readonly WorkspaceComment[]
  /** The room, or a copy of it that can be trusted, has been read: an empty list means that there are none. */
  readonly ready: boolean
  /**
   * Why there is nothing to read: the room was refused, and `missing` when the graph is known to have no such document.
   * It goes on trying, and comes to be null once it is read.
   */
  readonly problem: 'missing' | 'unreachable' | null
  /** The comment that is pointed at, in a list or in the text: whoever draws either lights it. */
  readonly pointed: string | null
  point(commentId: string | null): void
  /** Outlives everyone who shows these comments, so that a pane that comes back finds the words again. */
  draft: CommentDraft | null
  /** As the room holds it. */
  entry(commentId: string): DocumentCommentData | null
  set(commentId: string, data: DocumentCommentData): void
  update(commentId: string, patch: Partial<Omit<DocumentCommentData, 'updatedAt'>>): boolean
  /** Give a comment its words. A highlight that is given some becomes a comment on its passage, and keeps its colour. */
  edit(commentId: string, text: string): boolean
  resolve(commentId: string, resolved: boolean): boolean
  /** Delete a comment, and the mark of its passage. */
  remove(commentId: string): DeletedComment
  /** Called after each change of `list`, `ready`, `problem` or `pointed`. */
  subscribe(listener: () => void): Disposer
}

export interface DocumentCommentsLease {
  readonly comments: DocumentComments
  release(): void
}

export interface DocumentCommentsService {
  /** One reading for each document, for as long as anyone holds a lease on it. */
  acquire(graphId: string, documentId: string): DocumentCommentsLease
}

export interface DocumentCommentsServiceOptions extends DocumentCommentsOptions {
  readonly pool: Pick<EditorRoomPool, 'acquire'>
  /** False for what has no text to comment on, such as a board: it has no comments, and its room is not opened. */
  readonly hasText?: (graphId: string, documentId: string) => boolean
  /** Tells a document that is not there from one that cannot be reached. It is asked only once a room has been refused. */
  readonly graphIndexes?: GraphIndexService
}

interface Held {
  readonly comments: DocumentComments
  holders: number
  close(): void
}

/** A fresh room attachment per opening: a reacquired key must not meet the one being released. */
let nextAttachment = 0

export function createDocumentComments({ pool, viewerIds, hasText, graphIndexes }: DocumentCommentsServiceOptions): DocumentCommentsService {
  const held = new Map<string, Held>()
  const drafts = new Map<string, CommentDraft>()

  function open(key: string, graphId: string, documentId: string): Held {
    const lease = hasText?.(graphId, documentId) === false
      ? null
      : pool.acquire({ kind: 'doc', graphId, docId: documentId }, `document-comments:${key}#${nextAttachment++}`)
    let source: DocumentCommentsSource | null
    try {
      source = lease && createDocumentCommentsSource(lease.provider.doc, { ...(viewerIds ? { viewerIds } : {}) })
    } catch (error) {
      lease?.release()
      throw error
    }
    let list = source?.get() ?? []
    let readFor = JSON.stringify(viewerIds?.() ?? [])
    let ready = !lease
    let pointed: string | null = null
    let closed = false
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
    const point = (commentId: string | null): void => {
      if (pointed === commentId) return
      pointed = commentId
      tell()
    }
    const update: DocumentComments['update'] = (commentId, patch) =>
      source?.update(commentId, { ...patch, updatedAt: Date.now() }) ?? false

    source?.subscribe((next) => {
      list = next
      if (pointed !== null && !next.some(({ id }) => id === pointed)) pointed = null
      tell()
    })
    let refused = false
    let graph: GraphIndexLease | null = null
    let stopNaming: Disposer | undefined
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
      tell()
    })
    return {
      holders: 0,
      comments: {
        graphId,
        documentId,
        get list() {
          // Whose browser this is can be learnt after the comments have been read.
          const viewers = JSON.stringify(viewerIds?.() ?? [])
          if (source && viewers !== readFor) {
            readFor = viewers
            list = source.get()
          }
          return list
        },
        get ready() { return ready },
        get problem() {
          if (ready || !refused) return null
          return graph?.index.ready && graph.index.entry(documentId)?.kind !== 'document' ? 'missing' : 'unreachable'
        },
        get pointed() { return pointed },
        point,
        get draft() { return drafts.get(key) ?? null },
        set draft(draft) {
          if (draft) drafts.set(key, draft)
          else drafts.delete(key)
        },
        entry: (commentId) => source?.commentsMap().get(commentId) ?? null,
        set: (commentId, data) => source?.set(commentId, data),
        update,
        edit(commentId, text) {
          const becomesComment = source?.commentsMap().get(commentId)?.kind === 'highlight' && text.trim().length > 0
          return update(commentId, { text, ...(becomesComment ? { kind: 'comment' as const } : {}) })
        },
        resolve: (commentId, resolved) => update(commentId, { resolved }),
        remove: (commentId) => source?.delete(commentId) ?? { existed: false, marked: false },
        subscribe(listener) {
          // Its own function, so that one listener subscribed twice is two subscriptions.
          const call = (): void => listener()
          listeners.add(call)
          return () => { listeners.delete(call) }
        },
      },
      close() {
        closed = true
        listeners.clear()
        stopWatching?.()
        letGraphGo()
        source?.destroy()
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
        comments: mine.comments,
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
