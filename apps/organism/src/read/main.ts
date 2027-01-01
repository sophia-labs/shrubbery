/**
 * main.ts: the reading room's page. It reads the address, finds the document, and stands between `<mn-reading-room>`,
 * which draws, and the engine: the comments of the document, its wires, and the marks that wait (marks.ts).
 *
 * It must not load the shell's main module or a root barrel (closure.test.ts).
 */
import '@shrubbery/runtime/locale'
import '@shrubbery/tokens/tokens.css'
import '@shrubbery/components/context-menu'
import { claimedWriterName, localeSource, resolveLocale, t, writerByline } from '@shrubbery/nucleus'
import { html, render, type TemplateResult } from 'lit'
import { EditorRoomPool, type EditorRoomLease } from '@shrubbery/runtime/collab/editor-room-pool'
import type { WorkspaceComment } from '@shrubbery/runtime'
import { createDocumentComments, type DocumentCommentsLease } from '@shrubbery/runtime/editor-services/document-comments'
import { createDocumentWires, type DocumentWires } from '@shrubbery/runtime/editor-services/document-wires'
import { documentQuoteState } from '../cell/document-quote-sources.js'
import type { ReaderAskDetail, ReaderScanState, ReaderSource } from '../cell/reader/mn-reader.js'
import { readerAnnotationsFor } from '../cell/reader/reader-annotations.js'
import type { ReaderAnnotateDetail, ReaderAnnotationChangeDetail } from '../cell/reader/reader-model.js'
import type { OcrTextLayer } from '../cell/reader/ocr-text-layer.js'
import { appHref, readAddress, readHref, type ReadAddress } from './address.js'
import { carryAsk } from './ask.js'
import { openReadEngine, signInHref, SignInNeeded, type GraphDoor, type ReadEngine, type ReadGraph } from './engine.js'
import { documentOfFile } from './first-mark.js'
import { rememberRecent, showLibrary } from './library.js'
import { Marks } from './marks.js'
import { languageOf, nativeBook, picturesOf } from './native-book.js'
import { WaitingMarks, waitingKey } from './queue.js'
import './room.js'
import type { MnReadingRoom, NoteFacts, RoomPlace, RoomTheme, RoomWire, WholeNote } from './room.js'
import { findSubject, NothingThere, originalBytes, originalSource, type Subject } from './subjects.js'

const library = document.querySelector<HTMLElement>('#library')!
const message = document.querySelector<HTMLElement>('#say')!
const path = window.location.pathname
const setState = (state: 'loading' | 'library' | 'reading' | 'error'): void => { document.body.dataset.read = state }

function say(title: string, body: TemplateResult): void {
  document.querySelector('mn-reading-room')?.remove()
  library.hidden = true
  message.hidden = false
  render(html`<h1>${title}</h1>${body}`, message)
  setState('error')
}

// --- day and night: the one record the whole app keeps (settings-service.ts owns it, first-paint.js reads it) -----------

const APPEARANCE = 'shrubbery.organism.settings.v1'
const darkAround = window.matchMedia('(prefers-color-scheme: dark)')
function appearance(): { theme?: unknown; skin?: unknown } {
  try { return (JSON.parse(localStorage.getItem(APPEARANCE) ?? 'null') ?? {}) as { theme?: unknown; skin?: unknown } } catch { return {} }
}
const themeNow = (): RoomTheme => { const { theme } = appearance(); return theme === 'light' || theme === 'dark' ? theme : 'system' }
function light(room: MnReadingRoom | null, asked: RoomTheme = themeNow()): void {
  // One skin has a single light.
  const dark = (asked === 'dark' || (asked === 'system' && darkAround.matches)) && appearance().skin !== 'mithras'
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  const paper = getComputedStyle(document.body).backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper)
  if (room) { room.theme = asked; room.dark = dark }
}
function chooseLight(theme: RoomTheme): void {
  try { localStorage.setItem(APPEARANCE, JSON.stringify({ ...appearance(), theme })) } catch { /* for this page */ }
  light(document.querySelector('mn-reading-room'), theme)
}

// --- one document -------------------------------------------------------------------------------------------------------

const isAgent = (comment: WorkspaceComment): boolean =>
  Boolean(claimedWriterName(comment) || comment.agentLabel || comment.agentApp || comment.authorVia)

class Reading {
  readonly room = document.createElement('mn-reading-room')
  private readonly pool: EditorRoomPool
  private readonly marks: Marks
  private documentId: string | null
  private comments: DocumentCommentsLease | null = null
  private lease: EditorRoomLease | null = null
  private making: Promise<string> | null = null
  private bytes: Uint8Array | null = null
  private wires: DocumentWires | null = null
  private readonly pictures = new Map<string, string | null>()
  private bookTimer = 0
  private scanTimer = 0
  private where: RoomPlace | null = null
  private signature = ''

  constructor(
    private readonly engine: ReadEngine,
    private readonly door: GraphDoor,
    private readonly graph: ReadGraph,
    private readonly subject: Subject,
    private readonly asText: boolean,
  ) {
    this.documentId = subject.documentId
    this.pool = new EditorRoomPool(door.crdt, { unsyncedLingerMs: 60_000 })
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

  private openRoom(documentId: string): void {
    const { graphId } = this.graph
    const comments = createDocumentComments({ pool: this.pool, viewerIds: () => this.engine.viewerIds() })
    this.comments = comments.acquire(graphId, documentId)
    this.comments.comments.subscribe(() => this.refresh())
    this.lease = this.pool.acquire({ kind: 'doc', graphId, docId: documentId }, `reading-room:${documentId}`)
    const wires = createDocumentWires({
      rest: { query: (graph: string, sparql: string) => this.door.query(graph, sparql) } as Parameters<typeof createDocumentWires>[0]['rest'],
      wire: { delete: () => Promise.reject(new Error('The reading room removes no wires.')) } as unknown as Parameters<typeof createDocumentWires>[0]['wire'],
      pool: this.pool,
      baseUrl: () => this.door.base(graphId),
      headers: () => this.door.headers(),
    } as unknown as Parameters<typeof createDocumentWires>[0]).acquire(graphId, documentId)
    this.wires = wires.wires
    this.wires.subscribe(() => this.showWires())
  }

  async open(): Promise<void> {
    const { room, subject, graph } = this
    room.title = subject.title
    room.status = 'loading'
    room.libraryHref = readHref(null, path)
    room.appHref = this.documentId ? appHref(graph.graphId, this.documentId, graph.owner) : null
    room.downloadable = Boolean(subject.original)
    room.textView = this.reads === 'original' && Boolean(this.documentId)
    room.originalView = this.reads === 'text' && Boolean(subject.original)
    room.canAnnotate = graph.canWrite
    room.annotateNote = graph.canWrite ? '' : t('read.onlyRead')
    this.listen()
    document.body.append(room)
    light(room)
    this.refresh()
    this.showWires()
    try {
      if (this.reads === 'original') {
        this.bytes = await originalBytes(this.door, graph.graphId, subject)
        room.source = await originalSource(subject.original!, this.key(this.documentId), this.bytes, subject.filename)
      } else await this.openText()
      room.status = 'ready'
    } catch (error) {
      room.status = 'error'
      room.error = (error as { status?: unknown }).status === 404 ? t('read.fileGone') : t('read.cannotOpen', { reason: error instanceof Error ? error.message : String(error) })
    }
  }

  private async openText(): Promise<void> {
    const provider = this.lease!.provider
    await provider.whenRenderable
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
    this.pictures.set(src, URL.createObjectURL(await response.blob()))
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
    const bundle = this.wires?.bundle
    if (!bundle) return
    const wire = (incoming: boolean) => (summary: (typeof bundle.outgoingWires)[number]): RoomWire => ({
      id: summary.id, words: summary.predicateLabel || summary.predicate, incoming,
      title: summary.otherTitle || summary.otherSnippet || summary.otherDocumentId || summary.otherIri || '',
      href: summary.otherDocumentId ? readHref({ graphId: summary.otherGraphId || this.graph.graphId, owner: this.graph.owner, documentId: summary.otherDocumentId }, path) : null,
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
    const file = new File([bytes.slice()], subject.filename, { type: subject.original === 'pdf' ? 'application/pdf' : 'application/epub+zip' })
    const documentId = await documentOfFile(this.door, graph.graphId, subject.artifactId!, file, this.engine.userId)
    this.documentId = documentId
    this.openRoom(documentId)
    // The page goes on as it is; from here on its address is the document's, and so is the place it remembers.
    for (const prefix of ['mn-reader:v1:book:', 'mn-pdf-reader:v1:']) {
      try {
        const place = localStorage.getItem(prefix + this.key(null))
        if (place) localStorage.setItem(prefix + this.key(documentId), place)
      } catch { /* it opens at the beginning */ }
    }
    history.replaceState(history.state, '', readHref({ graphId: graph.graphId, owner: graph.owner, documentId }, path))
    this.room.appHref = appHref(graph.graphId, documentId, graph.owner)
    this.room.textView = true
    this.remember()
    return documentId
  }

  private listen(): void {
    const { room, graph, subject } = this
    const on = <T>(type: string, act: (detail: T) => void): void => room.addEventListener(type, (event) => act((event as CustomEvent<T>).detail))
    on<ReaderAnnotateDetail>('reader-annotate', (detail) => this.marks.add(detail))
    on<ReaderAnnotationChangeDetail>('reader-annotation-change', (detail) => this.marks.change(detail))
    on('room-again', () => this.marks.again())
    on<{ theme: RoomTheme }>('room-theme', ({ theme }) => chooseLight(theme))
    on<RoomPlace>('room-place', (place) => { this.where = place; this.remember() })
    on<{ documentId: string; graphId: string | null }>('room-open', ({ documentId, graphId }) => {
      window.location.assign(readHref({ graphId: graphId ?? graph.graphId, owner: graph.owner, documentId }, path))
    })
    const view = (to: 'text' | 'original'): void => window.location.assign(readHref({ graphId: graph.graphId, owner: graph.owner, documentId: this.documentId, view: to }, path))
    on('mn-editor-original-view-toggle', () => view(this.reads === 'text' ? 'original' : 'text'))
    on<{ id: string }>('reader-show-in-text', ({ id }) => {
      try { sessionStorage.setItem(REVEAL, id) } catch { /* it opens at its place */ }
      view('text')
    })
    on<ReaderAskDetail>('reader-ask-sophia', (detail) => {
      carryAsk(detail)
      window.location.assign(appHref(graph.graphId, this.documentId, graph.owner))
    })
    on('mn-original-viewer-download', () => void this.download())
    on('reader-read-scan', () => this.readScan())
    try {
      const id = sessionStorage.getItem(REVEAL)
      if (id) { sessionStorage.removeItem(REVEAL); window.setTimeout(() => document.dispatchEvent(new CustomEvent('reader-reveal', { detail: { id } })), 600) }
    } catch { /* nothing was asked for */ }
    document.title = subject.title
  }

  private remember(): void {
    const { graph, subject } = this
    const item = { graphId: graph.graphId, owner: graph.owner, title: subject.title, kind: subject.original ?? 'document' as const, at: 0 }
    rememberRecent(this.engine.userId, {
      ...item, documentId: this.documentId, artifactId: this.documentId ? null : subject.artifactId,
      where: this.where?.where ?? '', fraction: this.where?.fraction ?? 0, seen: Date.now(),
    }, { ...item, documentId: null, artifactId: subject.artifactId })
  }

  private async download(): Promise<void> {
    const bytes = this.bytes ?? await originalBytes(this.door, this.graph.graphId, this.subject)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes.slice()], { type: this.subject.original === 'pdf' ? 'application/pdf' : 'application/epub+zip' }))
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

const REVEAL = 'mn-read:v1:reveal'

// --- the page -----------------------------------------------------------------------------------------------------------

async function openItem(engine: ReadEngine, address: Extract<ReadAddress, { kind: 'item' }>): Promise<void> {
  const graphs = await engine.graphs()
  const graph = graphs.find(({ graphId, owner }) => graphId === address.graphId && (address.owner ? owner === address.owner || (owner === null && engine.viewerIds().includes(address.owner)) : true))
  if (!graph) { say(t('read.noGraph'), html`<p>${t('read.noGraphWhy', { name: address.graphId })}</p>${toLibrary()}`); return }
  const door = engine.door(graph.owner)
  const subject = await findSubject(door, graph.graphId, address)
  const reading = new Reading(engine, door, graph, subject, address.view === 'text')
  await reading.open()
  setState('reading')
}

const toLibrary = (): TemplateResult => html`<p><a href=${readHref(null, path)}>${t('read.library')}</a></p>`

async function begin(): Promise<void> {
  const url = new URL(window.location.href)
  const language = url.searchParams.get('lang')
  if (language) localeSource.set(resolveLocale(language))
  document.title = t('read.reader')
  light(null)
  const again = (): void => light(document.querySelector('mn-reading-room'))
  darkAround.addEventListener('change', again)
  window.addEventListener('storage', (event) => { if (event.key === APPEARANCE) again() })

  const address = readAddress(url)
  try {
    const engine = await openReadEngine()
    if (address.kind === 'item') { await openItem(engine, address); return }
    library.hidden = false
    setState('library')
    await showLibrary(library, engine, path)
  } catch (error) {
    if (error instanceof SignInNeeded) {
      say(t('read.signIn'), html`<p>${t('read.signInWhy')}</p><p><a data-read-sign-in href=${signInHref(`${window.location.pathname}${window.location.search}`)}>${t('read.signIn')}</a></p>`)
      return
    }
    if (error instanceof NothingThere) { say(t('read.notHere'), html`<p>${t('read.notHereWhy')}</p>${toLibrary()}`); return }
    say(t('read.noAnswer'), html`<p>${t('read.noAnswerWhy', { reason: error instanceof Error ? error.message : String(error) })}</p>
      <p><button type="button" @click=${() => window.location.reload()}>${t('Try again')}</button></p>`)
  }
}

void begin()
