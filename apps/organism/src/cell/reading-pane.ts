/**
 * reading-pane.ts: the Reader as a pane of the app: in the editor's place for a document, in the Files pane for a file.
 * It is the same Reader as on the page of its own (src/read/), and is loaded when something is first read.
 *
 * The pane is an element that stays the same while whoever holds it draws itself anew.
 */
import { t } from '@shrubbery/nucleus'
import type { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import type { GraphDoor, ReadGraph } from '../read/engine.js'
import { HAS_WORDS } from '../read/has-words.js'
import type { Reader, Reading } from '../read/reading.js'
import type { FilesTypeFacts } from './files-policy.js'
import { viewerKindOf, type FileViewerKind } from './files-viewers/registry.js'

/** What the app gives it to read with: the app's own sign-in, its open rooms, and its ways of going elsewhere. */
export interface ReadingPlace {
  /** Null while the app has no engine to read from. */
  engine(graphId: string, documentId: string | null): {
    readonly door: GraphDoor
    readonly pool: EditorRoomPool
    readonly reader: Reader
    readonly graph: ReadGraph
  } | null
  openDocument(graphId: string, documentId: string): void
}

/** One more thing that can be done from here, said in the panel of the document. */
export interface ReadingAct { readonly id: string; readonly label: string; run(): void }

export interface ReadingCorner {
  readonly graphId: string
  readonly documentId: string | null
  readonly artifactId: string | null
  /** What the file was found to be, when its name does not say. */
  readonly as?: FileViewerKind
  /** The way out, and its name. */
  readonly back: { readonly label: string; run(): void }
  readonly acts?: readonly ReadingAct[]
  /** The text made from the original, in the editor; `mark` is the one to go to. */
  showText(documentId: string, mark: string | null): void
  /** It is not what its name says: there are no words in it. */
  noWords?(): void
}

/** Can the Reader show this file? */
export function readable(file: FilesTypeFacts): boolean {
  const kind = viewerKindOf(file)
  return kind.viewer === 'pdf' || kind.id === 'epub' || HAS_WORDS.has(kind.viewer)
}

const modules = () => Promise.all([import('../read/reading.js'), import('../read/subjects.js'), import('../read/address.js')])

export class ReadingPane {
  readonly element = document.createElement('div')
  private reading: Reading | null = null
  private closed = false
  private readonly light = new MutationObserver(() => this.dark())

  constructor(private readonly place: ReadingPlace, private readonly corner: ReadingCorner) {
    this.element.dataset.readingPane = 'loading'
    this.element.style.cssText = 'display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:100%;min-width:0;min-height:0;background:var(--mn-color-surface-editor,var(--mn-color-surface-base))'
    this.say(t('Opening…'))
    this.light.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    void this.open().catch((error: unknown) => {
      if (!this.closed) this.say(t('read.cannotOpen', { reason: error instanceof Error ? error.message : String(error) }), true)
    })
  }

  /** The room, once there is one. */
  get room(): Reading['room'] | null { return this.reading?.room ?? null }

  close(): void {
    this.closed = true
    this.light.disconnect()
    this.reading?.close()
    this.element.remove()
  }

  private dark(): void {
    const room = this.room
    if (room) room.dark = document.documentElement.getAttribute('data-theme') === 'dark'
  }

  /** Before there is a room there is still the way out. */
  private say(words: string, problem = false): void {
    const back = document.createElement('button')
    back.type = 'button'
    back.dataset.room = 'back'
    back.textContent = this.corner.back.label
    back.style.cssText = 'align-self:flex-start;min-height:46px;padding:0 22px;border:0;background:none;color:var(--mn-color-text-secondary);font:13px/1.3 var(--mn-font-chrome,system-ui);cursor:pointer'
    back.addEventListener('click', () => this.corner.back.run())
    const line = document.createElement('p')
    line.setAttribute('role', problem ? 'alert' : 'status')
    line.textContent = words
    line.style.cssText = 'margin:22vh auto 0;max-width:32em;padding:0 22px;color:var(--mn-color-text-secondary);font:16px/1.5 var(--mn-font-prose,serif)'
    this.element.replaceChildren(back, line)
    if (problem) this.element.dataset.readingPane = 'error'
  }

  private async open(): Promise<void> {
    const { corner, place } = this
    const { graphId } = corner
    const engine = place.engine(graphId, corner.documentId)
    if (!engine) throw new Error(t('read.noEngine'))
    const [{ Reading }, { findSubject, NothingThere }, { readHref }] = await modules()
    const subject = await findSubject(engine.door, graphId, corner).catch((error: unknown) => {
      if (error instanceof NothingThere) throw new Error(t('read.notHereWhy'))
      throw error
    })
    if (this.closed) return
    const { graph } = engine
    const href = (documentId: string | null): string => readHref({ graphId, owner: graph.owner, documentId, artifactId: subject.artifactId })
    const reading = this.reading = new Reading(engine.reader, engine.door, graph, subject, false, {
      pool: engine.pool,
      place: (room) => {
        room.corner = { back: corner.back, acts: corner.acts ?? [] }
        room.libraryHref = href(subject.documentId)
        this.dark()
        this.element.replaceChildren(room)
        this.element.dataset.readingPane = 'reading'
      },
      open: (to, documentId) => place.openDocument(to, documentId),
      view: (_to, documentId, mark) => corner.showText(documentId, mark),
      became: (documentId) => { reading.room.libraryHref = href(documentId) },
      noWords: corner.noWords,
    })
    await reading.open()
    // The arrows, the space bar and the letters are for the page, unless somebody has gone elsewhere meanwhile.
    const held = document.activeElement
    if (!held || held === document.body || !held.isConnected) void reading.room.updateComplete.then(() => reading.room.takeKeys())
  }
}

/** The original, saved as a file, from wherever the document is shown. */
export async function saveOriginal(place: ReadingPlace, graphId: string, documentId: string): Promise<void> {
  const engine = place.engine(graphId, documentId)
  if (!engine) return
  const [, { findSubject, originalBytes }] = await modules()
  const subject = await findSubject(engine.door, graphId, { documentId, artifactId: null })
  const bytes = await originalBytes(engine.door, graphId, subject)
  const { saveBlob } = await import('./document-transfer.js')
  await saveBlob(new Blob([bytes.slice()], { type: subject.mimeType }), subject.filename)
}
