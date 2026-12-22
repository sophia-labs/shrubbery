/**
 * document-comments.ts — shell-side comments metadata adapter.
 *
 * Garden stores comment metadata in the open document Y.Doc's `comments` Y.Map;
 * the editor mark stores only `commentId`. Shrubbery keeps the same persistence
 * model here, in the concrete app shell, and projects it into backend-free
 * `mn-comments-panel` props through renderWorkspace.
 */

import * as Y from 'yjs'
import type { ReactiveSource } from '@shrubbery/nucleus'
import type { WorkspaceComment } from '@shrubbery/runtime'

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
  delete(commentId: string): boolean
  commentsMap(): Y.Map<DocumentCommentData>
  destroy(): void
}

function asYDoc(doc: unknown): Pick<Y.Doc, 'getMap'> {
  const candidate = doc as { getMap?: unknown } | null
  if (!candidate || typeof candidate.getMap !== 'function') {
    throw new Error('createDocumentCommentsSource: provider doc does not expose Y.Doc#getMap')
  }
  return candidate as Pick<Y.Doc, 'getMap'>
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
  comments: Y.Map<DocumentCommentData>,
  viewerIds: readonly string[] = [],
): readonly WorkspaceComment[] {
  return Array.from(comments.entries()).map(([id, data]) => workspaceCommentFromEntry(id, data, viewerIds))
}

export function createDocumentCommentsSource(
  doc: unknown,
  options: DocumentCommentsOptions = {},
): DocumentCommentsSource {
  const comments = asYDoc(doc).getMap<DocumentCommentData>('comments')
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
      const existed = comments.has(commentId)
      comments.delete(commentId)
      return existed
    },
    commentsMap: () => comments,
    destroy() {
      comments.unobserve(observer)
      subscribers.clear()
    },
  }
}
