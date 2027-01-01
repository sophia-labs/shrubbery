/**
 * marks.ts: the marks of what is open, as the document's comments and what is still waiting here make them together,
 * and the one road by which a mark reaches the document. What is written is exactly the comment that the Reader in the
 * app writes (`madeIn: 'reader'`, its colour, where it was made), so it is one mark everywhere.
 */
import { t } from '@shrubbery/nucleus'
import type { WorkspaceComment } from '@shrubbery/runtime'
import type { DocumentCommentData, DocumentComments } from '@shrubbery/runtime/editor-services/document-comments'
import type { ReaderAnnotateDetail, ReaderAnnotationChangeDetail } from '../cell/reader/reader-model.js'
import { readerColor } from '../cell/reader/reader-model.js'
import type { GraphDoor } from './engine.js'
import { isPassing, newMarkId, WaitingMarks, type WaitingEntry, type WaitingMark } from './queue.js'

/** The document's room, when there is one. */
export interface MarkedRoom {
  readonly comments: DocumentComments
  /** The room is open and has said what it holds: what is set in it now arrives. */
  live(): boolean
}

export interface MarksOptions {
  readonly door: GraphDoor
  readonly graphId: string
  readonly waiting: WaitingMarks
  readonly author: () => { readonly author: string; readonly authorId: string }
  /** The document that holds the marks. For a file this makes its page of notes, at the first mark. */
  readonly documentId: () => Promise<string>
  /** The marked words are in that document's text, where the engine is to find them. False for a file. */
  readonly inText: boolean
  readonly room: () => MarkedRoom | null
  readonly changed: () => void
}

export interface MarksState {
  readonly waiting: number
  readonly refused: number
  readonly reason: string
  /** The last attempt reached nobody. */
  readonly offline: boolean
  /** The sign-in has run out. */
  readonly signedOut: boolean
  /** This browser keeps what waits, also when the page is closed. */
  readonly kept: boolean
}

const RETRY_MS = 15_000
/** What a live room is given before the engine is asked to sign and place the mark (as the app gives it). */
const SETTLE_MS = 400
const ANSWER_MS = 60_000

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const anchorOf = ({ mark }: WaitingMark): NonNullable<DocumentCommentData['anchor']> => ({
  ...(mark.place.kind === 'page' ? { page: mark.place.page } : { chapter: mark.place.chapterIndex }),
  prefix: mark.prefix,
  suffix: mark.suffix,
})

const commentData = (entry: WaitingMark): DocumentCommentData => ({
  author: entry.author, authorId: entry.authorId, text: entry.mark.text, quotedText: entry.mark.quote,
  createdAt: entry.at, updatedAt: entry.at, resolved: false,
  kind: entry.mark.kind, color: entry.mark.color, anchor: anchorOf(entry), madeIn: 'reader',
})

const asComment = (entry: WaitingMark): WorkspaceComment => ({
  id: entry.id, author: entry.author, text: entry.mark.text, quotedText: entry.mark.quote, createdAt: entry.at, updatedAt: entry.at,
  resolved: false, forViewer: true, kind: entry.mark.kind, color: entry.mark.color, anchor: anchorOf(entry), madeInReader: true,
})

export class Marks {
  private running: Promise<void> | null = null
  private timer = 0
  private offline = false
  private signedOut = false
  private closed = false
  /** Taken by the engine, and not yet seen in the room: still shown from here, so that nothing blinks. */
  private readonly settling = new Map<string, WaitingEntry>()

  constructor(private readonly options: MarksOptions) {
    window.addEventListener('online', this.now)
    document.addEventListener('visibilitychange', this.now)
    window.addEventListener('storage', this.elsewhere)
    void this.flush()
  }

  close(): void {
    this.closed = true
    window.clearTimeout(this.timer)
    window.removeEventListener('online', this.now)
    document.removeEventListener('visibilitychange', this.now)
    window.removeEventListener('storage', this.elsewhere)
  }

  private readonly now = (): void => { if (document.visibilityState === 'visible') void this.flush() }
  private readonly elsewhere = (event: StorageEvent): void => { if (event.key === this.options.waiting.key) this.options.changed() }

  get state(): MarksState {
    const entries = this.options.waiting.list()
    const refused = entries.filter((entry) => entry.refused !== undefined)
    return {
      waiting: entries.length - refused.length, refused: refused.length, reason: refused[0]?.refused ?? '',
      offline: this.offline, signedOut: this.signedOut, kept: this.options.waiting.kept,
    }
  }

  stateOf(id: string): 'waiting' | 'refused' | null {
    const entry = this.options.waiting.list().find((item) => item.id === id)
    return entry ? entry.refused === undefined ? 'waiting' : 'refused' : null
  }

  /** The document's comments with what is waiting laid over them. */
  list(): readonly WorkspaceComment[] {
    const held = this.options.room()?.comments.list ?? []
    for (const [id, entry] of this.settling) {
      const comment = held.find((item) => item.id === id)
      const arrived = entry.op === 'mark' ? comment !== undefined
        : entry.patch === 'delete' ? comment === undefined
        : comment?.text === entry.patch.text && comment.color === entry.patch.color
      if (arrived) this.settling.delete(id)
    }
    const over = new Map([...this.settling, ...this.options.waiting.list().map((entry) => [entry.id, entry] as const)])
    const shown: WorkspaceComment[] = []
    for (const comment of held) {
      const entry = over.get(comment.id)
      over.delete(comment.id)
      if (entry?.op === 'change') {
        if (entry.patch !== 'delete') shown.push({ ...comment, ...entry.patch })
      } else if (entry?.op === 'mark') {
        shown.push({ ...comment, text: entry.mark.text, color: entry.mark.color, kind: entry.mark.kind })
      } else shown.push(comment)
    }
    for (const entry of over.values()) if (entry.op === 'mark') shown.push(asComment(entry))
    return shown
  }

  add(detail: ReaderAnnotateDetail): string {
    const id = newMarkId()
    const { kind, color, quote, prefix, suffix, place, text } = detail
    this.options.waiting.mark(id, { kind, color, quote, prefix, suffix, place, text }, this.options.author())
    this.options.changed()
    void this.flush()
    return id
  }

  change(detail: ReaderAnnotationChangeDetail): void {
    const comment = this.list().find(({ id }) => id === detail.id)
    if (!comment) return
    if (detail.action === 'delete') this.options.waiting.change(detail.id, 'delete')
    else {
      const text = detail.action === 'edit' ? detail.text ?? '' : comment.text
      this.options.waiting.change(detail.id, {
        text,
        color: detail.action === 'recolor' && detail.color ? detail.color : readerColor(comment.color),
        // A highlight that is given words is a note on its passage.
        kind: text.trim() ? 'comment' : 'highlight',
      })
    }
    this.options.changed()
    void this.flush()
  }

  again(): void {
    this.options.waiting.again()
    this.options.changed()
    void this.flush()
  }

  /** Send what waits. One sending at a time; what comes meanwhile goes in the next. */
  flush(): Promise<void> {
    if (this.closed) return Promise.resolve()
    this.running ??= this.send().finally(() => {
      this.running = null
      window.clearTimeout(this.timer)
      const left = this.options.waiting.list().filter((entry) => entry.refused === undefined)
      if (left.length && !this.closed) this.timer = window.setTimeout(() => void this.flush(), this.offline || this.signedOut ? RETRY_MS : 50)
      this.options.changed()
    })
    return this.running
  }

  private async send(): Promise<void> {
    const entries = this.options.waiting.list().filter((entry) => entry.refused === undefined)
    if (!entries.length) { this.offline = false; return }
    let batch: readonly WaitingEntry[] = entries
    try {
      const documentId = await this.options.documentId()
      const room = this.options.room()
      const marks = entries.filter((entry): entry is WaitingMark => entry.op === 'mark')
      if (marks.length) {
        batch = marks
        this.options.waiting.sending(marks.map(({ id }) => id))
        if (room?.live()) {
          for (const entry of marks) if (!room.comments.entry(entry.id)) room.comments.set(entry.id, commentData(entry))
          await wait(SETTLE_MS)
        }
        await this.place(documentId, marks)
      }
      for (const entry of entries) {
        if (entry.op !== 'change') continue
        batch = [entry]
        await this.edit(documentId, entry.id, entry.patch === 'delete' ? { action: 'delete' } : { ...entry.patch })
        this.taken(entry)
      }
      this.offline = false
      this.signedOut = false
    } catch (error) {
      if (isPassing(error)) {
        this.signedOut = (error as { status?: unknown }).status === 401
        this.offline = !this.signedOut
        return
      }
      this.offline = false
      const reason = error instanceof Error ? error.message : String(error)
      for (const entry of batch) this.options.waiting.refuse(entry, reason)
    }
  }

  /** The engine finds each passage in the text, marks it there, and signs the comment. */
  private async place(documentId: string, marks: readonly WaitingMark[]): Promise<void> {
    if (!this.options.inText) {
      for (const entry of marks) { await this.keep(documentId, entry); this.taken(entry) }
      return
    }
    const answer = await this.call('document.editComments', documentId, {
      comments: marks.map((entry) => ({
        commentId: entry.id, text: entry.mark.text, find: entry.mark.quote, quotedText: entry.mark.quote,
        kind: entry.mark.kind, color: entry.mark.color, anchor: anchorOf(entry), madeIn: 'reader',
      })),
    })
    const placed = new Set((answer.placed as { commentId?: string }[] | undefined ?? []).map(({ commentId }) => commentId))
    const lost = new Map((answer.notFound as { commentId?: string; reason?: string }[] | undefined ?? []).map(({ commentId, reason }) => [commentId, reason ?? '']))
    for (const entry of marks) {
      if (placed.has(entry.id)) { this.taken(entry); continue }
      const why = lost.get(entry.id)
      if (why === undefined) { this.options.waiting.refuse(entry, t('read.unsaid')); continue }
      // The engine would take a comment for a document that is not there, and nobody would ever see it.
      if (/is not in graph/.test(why)) { this.options.waiting.refuse(entry, why); continue }
      // The words are on the original and not in the text made from it. The mark is kept with where it was made.
      await this.keep(documentId, entry)
      this.taken(entry)
    }
  }

  /** Signed by the engine, with its words and where they stand, and no place in the document's own text. */
  private keep(documentId: string, entry: WaitingMark): Promise<unknown> {
    return this.edit(documentId, entry.id, {
      text: entry.mark.text, quotedText: entry.mark.quote, kind: entry.mark.kind, color: entry.mark.color, anchor: anchorOf(entry), madeIn: 'reader',
    })
  }

  private edit(documentId: string, commentId: string, fields: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    return this.call('document.editComment', documentId, { commentId, ...fields })
  }

  private async call(kind: string, documentId: string, payload: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
    let timer = 0
    const late = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(Object.assign(new Error('The engine did not answer.'), { name: 'TimeoutError' })), ANSWER_MS)
    })
    try {
      return await Promise.race([
        this.options.door.call(this.options.graphId, 'crdt_operation', { kind, documentId, payload: { documentId, ...payload } }),
        late,
      ])
    } finally { window.clearTimeout(timer) }
  }

  private taken(entry: WaitingEntry): void {
    this.settling.set(entry.id, entry)
    this.options.waiting.done(entry)
  }
}
