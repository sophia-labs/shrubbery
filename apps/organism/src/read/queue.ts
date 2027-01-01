/**
 * queue.ts: what a person has marked here and the engine has not yet said it holds. A mark is written down in this
 * browser before anything is sent, and crossed out only when the engine answers that it has it. So a page that is
 * closed, a network that goes, or an engine that refuses takes no words away.
 *
 * Two windows on one document share one list: every change reads it afresh, and sending a mark twice leaves one mark,
 * because a mark keeps its id.
 */
import type { ReaderColor, ReaderPlace } from '../cell/reader/reader-model.js'

export interface MarkWords {
  readonly kind: 'highlight' | 'comment'
  readonly color: ReaderColor
  readonly quote: string
  readonly prefix: string
  readonly suffix: string
  readonly place: ReaderPlace
  readonly text: string
}

interface Waiting {
  /** The comment's id, here and in the document. */
  readonly id: string
  readonly at: number
  /** Changes with the entry, so that an answer about older words does not cross out newer ones. */
  readonly rev: string
  /** It has been sent at least once: the engine may hold it, whatever became of the answer. */
  readonly sent?: boolean
  /** The engine's own words for why it will not take this. */
  readonly refused?: string
}
export interface WaitingMark extends Waiting {
  readonly op: 'mark'
  readonly mark: MarkWords
  readonly author: string
  readonly authorId: string
}
export interface WaitingChange extends Waiting {
  readonly op: 'change'
  readonly patch: { readonly text: string; readonly color: ReaderColor; readonly kind: 'highlight' | 'comment' } | 'delete'
}
export type WaitingEntry = WaitingMark | WaitingChange

const isEntry = (value: unknown): value is WaitingEntry => {
  const entry = value as Partial<WaitingEntry> | null
  return typeof entry?.id === 'string' && typeof entry.rev === 'string' && (entry.op === 'mark' || entry.op === 'change')
}

let revs = 0
const nextRev = (): string => `${Date.now().toString(36)}-${(revs += 1).toString(36)}-${Math.random().toString(36).slice(2, 6)}`

export const newMarkId = (): string => `rd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export class WaitingMarks {
  /** What this browser would not keep, so that the page still does. */
  private unkept: readonly WaitingEntry[] | null = null

  constructor(
    private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
    readonly key: string,
    private readonly changed: () => void = () => {},
  ) {}

  /** False when this browser refused to keep the list: it lasts only as long as the page. */
  get kept(): boolean { return this.unkept === null }

  list(): readonly WaitingEntry[] {
    if (this.unkept) return this.unkept
    try {
      const value: unknown = JSON.parse(this.storage?.getItem(this.key) ?? '[]')
      return Array.isArray(value) ? value.filter(isEntry) : []
    } catch { return [] }
  }

  private save(entries: readonly WaitingEntry[]): void {
    try {
      if (!this.storage) throw new Error('no storage')
      if (entries.length) this.storage.setItem(this.key, JSON.stringify(entries))
      else this.storage.removeItem(this.key)
      this.unkept = null
    } catch { this.unkept = entries }
    this.changed()
  }

  private put(entry: WaitingEntry): void {
    this.save([...this.list().filter(({ id }) => id !== entry.id), entry])
  }

  mark(id: string, mark: MarkWords, author: { readonly author: string; readonly authorId: string }): void {
    this.put({ op: 'mark', id, mark, author: author.author, authorId: author.authorId, at: Date.now(), rev: nextRev() })
  }

  /** Change a mark, whether the engine holds it or it is still waiting here. */
  change(id: string, patch: WaitingChange['patch']): void {
    const waiting = this.list().find((entry) => entry.id === id)
    if (waiting?.op === 'mark') {
      if (patch !== 'delete') {
        this.put({ ...waiting, refused: undefined, mark: { ...waiting.mark, ...patch }, rev: nextRev() })
        return
      }
      // Never sent: there is nothing anywhere to delete.
      if (!waiting.sent) { this.save(this.list().filter((entry) => entry.id !== id)); return }
    }
    this.put({ op: 'change', id, patch, at: waiting?.at ?? Date.now(), rev: nextRev() })
  }

  sending(ids: readonly string[]): void {
    this.save(this.list().map((entry) => ids.includes(entry.id) ? { ...entry, sent: true } : entry))
  }

  /** The engine has this entry, as it was when it was sent. */
  done(entry: WaitingEntry): void {
    this.save(this.list().filter(({ id, rev }) => id !== entry.id || rev !== entry.rev))
  }

  refuse(entry: WaitingEntry, reason: string): void {
    this.save(this.list().map((item) => item.id === entry.id && item.rev === entry.rev ? { ...item, refused: reason } : item))
  }

  /** Ask again for everything that was refused. */
  again(): void {
    this.save(this.list().map((entry) => entry.refused === undefined ? entry : { ...entry, refused: undefined }))
  }

  /** Take over what was waiting under another name: a file's marks, once the file is a document. */
  adopt(other: WaitingMarks): void {
    const theirs = other.list()
    if (!theirs.length) return
    const mine = new Set(this.list().map(({ id }) => id))
    this.save([...theirs.filter(({ id }) => !mine.has(id)), ...this.list()])
    // Only once they are kept here.
    if (this.kept) other.save([])
  }
}

/** Whose marks, of what. */
export function waitingKey(userId: string, item: {
  readonly graphId: string; readonly owner: string | null; readonly documentId: string | null; readonly artifactId: string | null
}): string {
  const what = item.documentId ? `doc:${item.documentId}` : `file:${item.artifactId ?? ''}`
  return ['mn-read:v1:waiting', userId, item.owner ?? '', item.graphId, what].map(encodeURIComponent).join('/')
}

/** The engine is putting its own house in order, and says to ask again in a moment. */
export const isBusy = (error: unknown): boolean => /replay in progress|retry after completion/i.test(error instanceof Error ? error.message : '')

/** No answer, or an answer that says "not now": the same words may be taken later. Anything else is a refusal. */
export function isPassing(error: unknown): boolean {
  const { status, name, message } = (error ?? {}) as { status?: unknown; name?: unknown; message?: unknown }
  if (typeof status === 'number') return status === 401 || status === 408 || status === 425 || status === 429 || status >= 500
  if (isBusy(error)) return true
  // What a fetch that reached nobody throws, in each engine's words.
  return name === 'TypeError' || name === 'TimeoutError' || name === 'AbortError' || name === 'NetworkError'
    || /failed to fetch|load failed|networkerror|timed? ?out/i.test(String(message ?? ''))
}
