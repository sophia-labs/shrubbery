/**
 * reading.ts: one thing that is being read, wherever it is read: on the reading room's own page (main.ts) or in a pane
 * of the app (pane.ts). It stands between `<mn-reading-room>`, which draws, and the engine: the comments of the
 * document, its wires, and the marks that wait (marks.ts). Where it stands is the host's: the address, the title, and
 * what opens when something else is asked for.
 */
import '@shrubbery/components/context-menu'
import { claimedWriterName, t, writerByline } from '@shrubbery/nucleus'
import { EditorRoomPool, type EditorRoomLease } from '@shrubbery/runtime/collab/editor-room-pool'
import type { WorkspaceComment } from '@shrubbery/runtime'
import { createDocumentComments, type DocumentCommentsLease } from '@shrubbery/runtime/editor-services/document-comments'
import { createDocumentWires, type DocumentWiresLease } from '@shrubbery/runtime/editor-services/document-wires'
import { documentQuoteState } from '../cell/document-quote-sources.js'
import type { ReaderAskDetail, ReaderScanState } from '../cell/reader/mn-reader.js'
import { readerAnnotationsFor } from '../cell/reader/reader-annotations.js'
import type { ReaderAnnotateDetail, ReaderAnnotationChangeDetail } from '../cell/reader/reader-model.js'
import type { OcrTextLayer } from '../cell/reader/ocr-text-layer.js'
import { readHref } from './address.js'
import type { GraphDoor, ReadEngine, ReadGraph } from './engine.js'
import { documentOfFile } from './first-mark.js'
import { rememberRecent } from './library.js'
import { Marks } from './marks.js'
import { languageOf, nativeBook, picturesOf } from './native-book.js'
import { WaitingMarks, waitingKey } from './queue.js'
import './room.js'
import type { NoteFacts, RoomPlace, RoomWire, WholeNote } from './room.js'
import { originalBytes, originalSource, type Subject } from './subjects.js'

/** Who reads. */
export type Reader = Pick<ReadEngine, 'userId' | 'author' | 'viewerIds'>

/** Where it is read: what becomes of whatever leads away from the page. */
export interface ReadingHost {
  /** The rooms of the documents, when the place has them open already. */
  readonly pool?: EditorRoomPool
  /** The room is ready to be looked at. */
  place(room: Reading['room']): void
  open(graphId: string, documentId: string): void
  /** The text made from the original, or the original again; `mark` is the one to go to. */
  view(to: 'text' | 'original', documentId: string, mark: string | null): void
  /** Left out, the question goes on up the page as the event it is. */
  ask?(detail: ReaderAskDetail, documentId: string | null): void
  /** The file has been written on, and is this document from here on. */
  became(documentId: string): void
  /** It was called a text, and there are no words in it. */
  noWords?(): void
}

const isAgent = (comment: WorkspaceComment): boolean =>
  Boolean(claimedWriterName(comment) || comment.agentLabel || comment.agentApp || comment.authorVia)

export class Reading {
  readonly room = document.createElement('mn-reading-room')
  private readonly pool: EditorRoomPool
  private readonly marks: Marks
  private documentId: string | null
  private comments: DocumentCommentsLease | null = null
  private lease: EditorRoomLease | null = null
  private making: Promise<string> | null = null
  private bytes: Uint8Array | null = null
  private wires: DocumentWiresLease | null = null
  private letGo: (() => void)[] = []
  private closed = false
  private readonly pictures = new Map<string, string | null>()
  private bookTimer = 0
  private scanTimer = 0
  private where: RoomPlace | null = null
  private signature = ''

  constructor(
    private readonly engine: Reader,
    private readonly door: GraphDoor,
    private readonly graph: ReadGraph,
    private readonly subject: Subject,
    private readonly asText: boolean,
    private readonly host: ReadingHost,
  ) {
    this.documentId = subject.documentId
    this.pool = host.pool ?? new EditorRoomPool(door.crdt, { unsyncedLingerMs: 60_000 })
    const whose = { graphId: graph.graphId, owner: graph.owner }
    const storage = ((): Storage | null => { try { return window.localStorage } catch { return null } })()
    const waiting = new WaitingMarks(storage, waitingKey(engine.userId, { ...whose, documentId: subject.documentId, artifactId: subject.artifactId }))
    // Marks made on the file, before it was this document.
    if (subject.documentId && subject.artifactId) {
      waiting.adopt(new WaitingMarks(storage, waitingKey(engine.userId, { ...whose, documentId: null, artifactId: subject.artifactId })))
    }
    if (this.documentId) this.openRoom(this.documentId)
    this.marks = new Marks({
      door, graphId: graph.graphId, waiting,
      author: () => engine.author(),
      documentId: () => this.ensureDocument(),
      room: () => this.comments && { comments: this.comments.comments, live: () => this.live() },
      changed: () => this.refresh(),
    })
  }

  private get reads(): 'original' | 'text' { return this.subject.original && !this.asText ? 'original' : 'text' }
  /** As the Reader in the app names it, so that a page remembered there is the page here. */
  private key(documentId: string | null): string {
    const name = `${this.graph.graphId}:${documentId ?? `file:${this.subject.artifactId}`}`
    return this.reads === 'text' ? `${name}:text` : name
  }
  private live(): boolean {
    const now = this.lease?.provider.lifecycle.get()
    return now?.connection === 'connected' && now.synchronized === true
  }

  get document(): string | null { return this.documentId }

  /** Nothing more is heard or drawn. What was marked and has not arrived waits in this browser, as ever. */
  close(): void {
    this.closed = true
    window.clearTimeout(this.bookTimer)
    window.clearTimeout(this.scanTimer)
    this.marks.close()
    for (const undo of this.letGo.splice(0)) undo()
    this.comments?.release()
    this.wires?.release()
    this.lease?.release()
    for (const url of this.pictures.values()) if (url) URL.revokeObjectURL(url)
    this.room.remove()
  }

  private openRoom(documentId: string): void {
    const { graphId } = this.graph
    const comments = createDocumentComments({ pool: this.pool, viewerIds: () => this.engine.viewerIds() })
    this.comments = comments.acquire(graphId, documentId)
    this.letGo.push(this.comments.comments.subscribe(() => this.refresh()))
    this.lease = this.pool.acquire({ kind: 'doc', graphId, docId: documentId }, `reading-room:${documentId}`)
    this.wires = createDocumentWires({
      rest: { query: (graph: string, sparql: string) => this.door.query(graph, sparql) } as Parameters<typeof createDocumentWires>[0]['rest'],
      wire: { delete: () => Promise.reject(new Error('The reading room removes no wires.')) } as unknown as Parameters<typeof createDocumentWires>[0]['wire'],
      pool: this.pool,
      baseUrl: () => this.door.base(graphId),
      headers: () => this.door.headers(),
    } as unknown as Parameters<typeof createDocumentWires>[0]).acquire(graphId, documentId)
    this.letGo.push(this.wires.wires.subscribe(() => this.showWires()))
  }

  async open(): Promise<void> {
    const { room, subject, graph } = this
    room.title = subject.title
    room.status = 'loading'
    room.downloadable = Boolean(subject.original)
    room.textView = this.reads === 'original' && Boolean(this.documentId)
    room.originalView = this.reads === 'text' && Boolean(subject.original)
    room.canAnnotate = graph.canWrite
    room.annotateNote = graph.canWrite ? '' : t('read.onlyRead')
    this.listen()
    this.host.place(room)
    this.refresh()
    this.showWires()
    try {
      if (this.reads === 'original') {
        this.bytes = await originalBytes(this.door, graph.graphId, subject)
        room.source = await originalSource(subject, this.key(this.documentId), this.bytes)
      } else await this.openText()
      room.status = 'ready'
    } catch (error) {
      if (this.closed) return
      if (this.host.noWords && subject.original === 'words' && (await import('./file-book.js')).isNoWords(error)) { this.host.noWords(); return }
      room.status = 'error'
      room.error = (error as { status?: unknown }).status === 404 ? t('read.fileGone') : t('read.cannotOpen', { reason: error instanceof Error ? error.message : String(error) })
    }
  }

  private async openText(): Promise<void> {
    const provider = this.lease!.provider
    await provider.whenRenderable
    if (this.closed) return
    const doc = provider.doc as unknown as { on(name: 'update', listener: () => void): void }
    this.setBook()
    doc.on('update', () => {
      window.clearTimeout(this.bookTimer)
      this.bookTimer = window.setTimeout(() => this.setBook(), 400)
    })
  }

  private content(): readonly unknown[] {
    return (this.lease!.provider.doc as unknown as { getXmlFragment(name: string): { toArray(): readonly unknown[] } }).getXmlFragment('content').toArray()
  }

  /** The document as a book. A change that leaves the words as they are (a comment's mark) draws nothing anew. */
  private setBook(): void {
    const content = this.content()
    for (const src of picturesOf(content)) void this.fetchPicture(src)
    const made = nativeBook(content, { title: this.subject.title, picture: (src) => this.pictures.get(src) ?? null })
    const signature = made.chapters.map((chapter) => chapter.html).join('\u0000')
    if (signature === this.signature) return
    this.signature = signature
    const language = languageOf(made.chapters[0]?.html.replace(/<[^>]+>/g, '') ?? '')
    this.room.source = { kind: 'epub', key: this.key(this.documentId), book: { ...made, language, chapters: made.chapters.map((chapter) => ({ ...chapter, language })) } }
  }

  /** A picture kept beside the document, fetched by its id with this sign-in, and only from this graph. */
  private async fetchPicture(src: string): Promise<void> {
    if (this.pictures.has(src)) return
    this.pictures.set(src, null)
    const { graphId } = this.graph
    let id: string | undefined
    try {
      const found = /\/artifacts\/([^/]+)\/images\/([0-9a-f-]{36})$/i.exec(new URL(src, 'http://localhost').pathname)
      if (found && decodeURIComponent(found[1]!) === graphId) id = found[2]
    } catch { return }
    if (!id) return
    const response = await fetch(`${this.door.base(graphId)}/artifacts/${encodeURIComponent(graphId)}/images/${id}`, { headers: this.door.headers() }).catch(() => null)
    if (!response?.ok) return
    const picture = await response.blob()
    if (this.closed) return
    this.pictures.set(src, URL.createObjectURL(picture))
    this.setBook()
  }

  // --- what is said of it -----------------------------------------------------------------------------------------------

  private refresh(): void {
    if (!this.marks) return
    const list = this.marks.list()
    const facts = new Map<string, NoteFacts>()
    const whole: WholeNote[] = []
    for (const comment of list) {
      const agent = isAgent(comment)
      const own = !agent && (comment.forViewer === true || comment.madeInReader === true && !comment.authorId)
      const who = writerByline(comment)
      facts.set(comment.id, { who, agent, own, state: this.marks.stateOf(comment.id) })
      if (!comment.resolved && !comment.quotedText?.trim() && comment.text.trim()) whole.push({ id: comment.id, text: comment.text, who, agent, own })
    }
    const doc = this.lease?.provider.doc
    const annotations = readerAnnotationsFor(list, doc ? documentQuoteState(doc as unknown as Parameters<typeof documentQuoteState>[0]) : null)
    const { room } = this
    room.facts = facts
    room.whole = whole
    room.marks = this.marks.state
    // The Reader places them anew when the list is another list.
    const said = JSON.stringify(annotations)
    if (said !== this.annotationsSaid) { this.annotationsSaid = said; room.annotations = annotations }
  }
  private annotationsSaid = '[]'

  private showWires(): void {
    const bundle = this.wires?.wires.bundle
    if (!bundle) return
    const wire = (incoming: boolean) => (summary: (typeof bundle.outgoingWires)[number]): RoomWire => ({
      id: summary.id, words: summary.predicateLabel || summary.predicate, incoming,
      title: summary.otherTitle || summary.otherSnippet || summary.otherDocumentId || summary.otherIri || '',
      href: summary.otherDocumentId ? readHref({ graphId: summary.otherGraphId || this.graph.graphId, owner: this.graph.owner, documentId: summary.otherDocumentId }) : null,
      documentId: summary.otherDocumentId ?? null, graphId: summary.otherGraphId ?? null,
      blockId: summary.localBlockId ?? null,
    })
    this.room.wires = [...bundle.outgoingWires.map(wire(false)), ...bundle.incomingWires.map(wire(true))]
  }

  /** The document to write on. A file becomes one here, at its first mark. */
  private ensureDocument(): Promise<string> {
    if (this.documentId) return Promise.resolve(this.documentId)
    this.making ??= this.makeDocument().catch((error: unknown) => { this.making = null; throw error })
    return this.making
  }

  private async makeDocument(): Promise<string> {
    const { graph, subject } = this
    const bytes = this.bytes ?? await originalBytes(this.door, graph.graphId, subject)
    const file = new File([bytes.slice()], subject.filename, { type: subject.mimeType })
    const documentId = await documentOfFile(this.door, graph.graphId, subject.artifactId!, file, this.engine.userId, subject.kind)
    this.documentId = documentId
    // Marked and then left at once: the mark is on its way, and there is no page to keep up.
    if (this.closed) return documentId
    this.openRoom(documentId)
    // The page goes on as it is; from here on its address is the document's, and so is the place it remembers.
    for (const prefix of ['mn-reader:v1:book:', 'mn-pdf-reader:v1:']) {
      try {
        const place = localStorage.getItem(prefix + this.key(null))
        if (place) localStorage.setItem(prefix + this.key(documentId), place)
      } catch { /* it opens at the beginning */ }
    }
    this.host.became(documentId)
    this.room.textView = true
    this.remember()
    return documentId
  }

  private listen(): void {
    const { room, graph } = this
    const on = <T>(type: string, act: (detail: T) => void): void => room.addEventListener(type, (event) => { event.stopPropagation(); act((event as CustomEvent<T>).detail) })
    on<ReaderAnnotateDetail>('reader-annotate', (detail) => this.marks.add(detail))
    on<ReaderAnnotationChangeDetail>('reader-annotation-change', (detail) => this.marks.change(detail))
    on('room-again', () => this.marks.again())
    on<RoomPlace>('room-place', (place) => { this.where = place; this.remember() })
    on<{ documentId: string; graphId: string | null }>('room-open', ({ documentId, graphId }) => this.host.open(graphId ?? graph.graphId, documentId))
    on('mn-editor-original-view-toggle', () => { if (this.documentId) this.host.view(this.reads === 'text' ? 'original' : 'text', this.documentId, null) })
    on<{ id: string }>('reader-show-in-text', ({ id }) => { if (this.documentId) this.host.view('text', this.documentId, id) })
    const { host } = this
    if (host.ask) on<ReaderAskDetail>('reader-ask-sophia', (detail) => host.ask!(detail, this.documentId))
    on('mn-original-viewer-download', () => void this.download())
    on('reader-read-scan', () => this.readScan())
  }

  private remember(): void {
    const { graph, subject } = this
    const item = { graphId: graph.graphId, owner: graph.owner, title: subject.title, kind: subject.original === null || subject.original === 'words' ? 'document' as const : subject.original, at: 0 }
    rememberRecent(this.engine.userId, {
      ...item, documentId: this.documentId, artifactId: this.documentId ? null : subject.artifactId,
      where: this.where?.where ?? '', fraction: this.where?.fraction ?? 0, seen: Date.now(),
    }, { ...item, documentId: null, artifactId: subject.artifactId })
  }

  private async download(): Promise<void> {
    const bytes = this.bytes ?? await originalBytes(this.door, this.graph.graphId, this.subject)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes.slice()], { type: this.subject.mimeType }))
    link.download = this.subject.filename
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }

  /** A scan's words: the engine reads them and keeps them with the document. A file alone has nowhere to keep them. */
  private readScan(): void {
    const { graphId } = this.graph
    const { documentId } = this
    const set = (scan: ReaderScanState): void => { this.room.scan = scan }
    if (!documentId) { set({ state: 'unavailable', message: t('read.scanFile') }); return }
    const look = async (first: boolean): Promise<void> => {
      const answer = await this.door.call(graphId, 'scan_text_layer', { documentId })
      const status = String(answer.status ?? 'none')
      if (status === 'done' && answer.layer && this.room.source?.kind === 'pdf') {
        this.room.source = { ...this.room.source, ocr: answer.layer as OcrTextLayer }
        return
      }
      if (status === 'none' && first && this.graph.canWrite) {
        set({ state: 'reading' })
        const begun = await this.door.call(graphId, 'read_scan_text', { documentId })
        const said = String(begun.status ?? '')
        if (said === 'failed' || said === 'unavailable') { set({ state: said, message: typeof begun.message === 'string' ? begun.message : undefined }); return }
      } else if (status === 'failed' || status === 'unavailable' || status === 'none') {
        set({ state: status === 'failed' ? 'failed' : 'unavailable', message: typeof answer.message === 'string' ? answer.message : undefined })
        return
      }
      const progress = (answer.progress ?? {}) as { done?: number; total?: number }
      set({ state: 'reading', done: progress.done, total: progress.total })
      window.clearTimeout(this.scanTimer)
      this.scanTimer = window.setTimeout(() => void look(false).catch(failed), 2000)
    }
    const failed = (error: unknown): void => set({ state: 'unavailable', message: error instanceof Error ? error.message : String(error) })
    void look(true).catch(failed)
  }
}
