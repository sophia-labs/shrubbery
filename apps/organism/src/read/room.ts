/**
 * `<mn-reading-room>`: the Reader with the window to itself, and its margin.
 *
 * It is the Reader (`<mn-reader>`): the same pages and chapters, the same marks and events, the same finding and type.
 * What it draws in its own way is what the Reader floats over the page. Here the marks, the remarks of others and what
 * can be done with a selection stand beside the words; where the window is too narrow for that they open beneath the
 * paragraph, or in a strip that takes its own room. Nothing lies over the words.
 */
import { t } from '@shrubbery/nucleus'
import { placeMarginBoxes, type MarginBoxInput } from '@shrubbery/runtime/margins/margin-placement'
import { html, nothing, render as draw, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { repeat } from 'lit/directives/repeat.js'
import { MnReader, type ReaderSource } from '../cell/reader/mn-reader.js'
import type { PdfOutlineItem, PdfZoom } from '../cell/reader/pdf-surface.js'
import { READER_COLORS, rangeContainsPoint, selectionIn, selectionQuote, type ReaderAnnotation, type ReaderColor } from '../cell/reader/reader-model.js'
import type { ReaderBook, ReaderTocEntry } from '../cell/reader/epub-book.js'
import { bookColumns, FOLD, GAP, marginOpens, marginWidth, typeScale } from './layout.js'
import type { MarksState } from './marks.js'
import { languageOf } from './native-book.js'
import { installPencil, installPinch } from './pencil.js'
import { FOLD_STYLES, NOTE_STYLES, ROOM_STYLES, SIGN_STYLES } from './room-styles.js'

/** What the margin knows of a mark beyond the mark itself. */
export interface NoteFacts {
  /** Whose it is, as everybody reads it. */
  readonly who: string
  readonly agent: boolean
  /** The reader's own: no name is needed. */
  readonly own: boolean
  readonly state: 'waiting' | 'refused' | null
}

/** A remark on the document as a whole. */
export interface WholeNote { readonly id: string; readonly text: string; readonly who: string; readonly agent: boolean; readonly own: boolean }

/** A wire of the document, beside the paragraph that carries it or after the text. */
export interface RoomWire {
  readonly id: string
  readonly words: string
  readonly title: string
  readonly href: string | null
  readonly blockId: string | null
  readonly incoming: boolean
  readonly documentId?: string | null
  readonly graphId?: string | null
}

/** In a pane of the app: the way out of it, and what else can be done from there. */
export interface RoomCorner {
  readonly back: { readonly label: string; run(): void }
  readonly acts: readonly { readonly id: string; readonly label: string; run(): void }[]
}

export type RoomTheme = 'light' | 'dark' | 'system'
export interface RoomPlace { readonly where: string; readonly fraction: number }

interface Group {
  readonly key: string
  /** In the order of the text. */
  readonly people: readonly ReaderAnnotation[]
  readonly agents: readonly ReaderAnnotation[]
  readonly range: Range
}

const PREFS = 'mn-read:v1:room'
interface Prefs { color?: ReaderColor; margin?: { book?: boolean; pdf?: boolean }; printed?: boolean }
function prefs(): Prefs {
  try { return JSON.parse(localStorage.getItem(PREFS) ?? '{}') as Prefs } catch { return {} }
}
function keepPrefs(patch: Prefs): void {
  try { localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), ...patch })) } catch { /* the room works without it */ }
}

const colorName = (color: ReaderColor): string => t(`read.color.${color}`)
const sheets = new Map<string, CSSStyleSheet>()
function sheet(name: string, text: string): CSSStyleSheet {
  let made = sheets.get(name)
  if (!made) { made = new CSSStyleSheet(); made.replaceSync(text); sheets.set(name, made) }
  return made
}

@customElement('mn-reading-room')
export class MnReadingRoom extends MnReader {
  static override styles = [...[MnReader.styles].flat(), NOTE_STYLES, ROOM_STYLES]

  @property({ attribute: false }) facts: ReadonlyMap<string, NoteFacts> = new Map()
  @property({ attribute: false }) whole: readonly WholeNote[] = []
  @property({ attribute: false }) wires: readonly RoomWire[] = []
  @property({ attribute: false }) marks: MarksState | null = null
  @property({ attribute: false }) libraryHref = '/read.html'
  /** Set: it stands in a pane of the app, which has its own light and its own window. */
  @property({ attribute: false }) corner: RoomCorner | null = null
  /** The same document in the app, when it is one. */
  @property({ attribute: false }) appHref: string | null = null
  /** This is the text made from an original, which can be gone back to. */
  @property({ type: Boolean }) originalView = false
  @property({ attribute: false }) theme: RoomTheme = 'system'
  @property({ type: Boolean }) dark = false

  @state() protected groups: readonly Group[] = []
  @state() protected panel: 'contents' | 'type' | null = null
  @state() protected marginOn: boolean | null = null
  @state() protected size = { width: 0, height: 0 }
  /** The groups whose agents' remarks are open. */
  @state() protected remarks: ReadonlySet<string> = new Set()
  /** In a window without a margin: every note is open at once. */
  @state() protected allOpen = false
  @state() protected printed = prefs().printed === true

  private frame = 0
  private boxes: ResizeObserver | null = null
  private folds = new Map<Element, { sign: HTMLElement; note: HTMLElement | null }>()
  private signature = ''
  private holding = 0
  private busyAtPress = false
  private letGo: (() => void)[] = []
  private heldPlace: { chapter: number; offset: number } | null = null
  private placeSaid = ''
  private begun = false

  // --- the window ---------------------------------------------------------------------------------------------------------

  override connectedCallback(): void {
    super.connectedCallback()
    this.boxes = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect
      if (Math.round(width) !== this.size.width || Math.round(height) !== this.size.height) this.size = { width: Math.round(width), height: Math.round(height) }
    })
    this.boxes.observe(this)
    document.addEventListener('keydown', this.onDocumentKey)
    // The keyboard of a tablet covers the page and does not make it smaller.
    window.visualViewport?.addEventListener('resize', this.onViewport)
  }

  override disconnectedCallback(): void {
    this.boxes?.disconnect()
    document.removeEventListener('keydown', this.onDocumentKey)
    window.visualViewport?.removeEventListener('resize', this.onViewport)
    cancelAnimationFrame(this.frame)
    for (const undo of this.letGo.splice(0)) undo()
    super.disconnectedCallback()
  }

  private readonly onViewport = (): void => {
    if (this.corner) return
    const viewport = window.visualViewport
    // Zoomed in, the visible part is not the window.
    if (viewport && viewport.scale <= 1.01 && window.innerHeight - viewport.height > 80) {
      this.style.setProperty('--room-h', `${Math.round(viewport.height)}px`)
      window.scrollTo(0, 0)
    } else this.style.removeProperty('--room-h')
  }

  private readonly onDocumentKey = (event: KeyboardEvent): void => {
    // In a pane, what is pressed elsewhere is meant for elsewhere.
    if (!this.corner && !event.defaultPrevented && !event.composedPath().includes(this)) this.key(event)
  }

  protected override firstUpdated(): void {
    super.firstUpdated()
    const own = new CSSStyleSheet()
    const name = this.highlights.prefix
    // The mark in hand is underlined in the red, over whatever colour it has. A note is a pencil line.
    own.replaceSync(`
      ::highlight(${name}-note) { text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--rd-ink) 62%, transparent); text-decoration-thickness: 1.5px; text-underline-offset: 0.22em; }
      ::highlight(${name}-active) { background-color: transparent; text-decoration: underline; text-decoration-color: var(--room-red); text-decoration-thickness: 2px; text-underline-offset: 0.22em; }
    `)
    this.shadowRoot!.adoptedStyleSheets = [...this.shadowRoot!.adoptedStyleSheets, own]
    const stage = this.renderRoot.querySelector<HTMLElement>('.stage')!
    const press = (): void => {
      this.busyAtPress = Boolean(this.pop || this.active || this.panel || this.menu || (this.shadowRoot && selectionIn(this.shadowRoot)))
    }
    stage.addEventListener('pointerdown', press, { capture: true })
    // A picture that arrives moves what is below it.
    stage.addEventListener('load', this.schedule, { capture: true })
    this.letGo.push(
      () => stage.removeEventListener('pointerdown', press, { capture: true }),
      () => stage.removeEventListener('load', this.schedule, { capture: true }),
      installPencil(stage, {
        scope: () => this.source?.kind === 'pdf' ? '.textLayer' : '.chapter',
        root: () => this.shadowRoot,
        enabled: () => this.canAnnotate && !this.composer,
        drawing: (range) => { this.highlights.paint('active', range ? [range] : []) },
        mark: (range) => this.markRange(range),
        tap: (x, y) => this.tapAt(x, y),
      }),
      installPinch(stage, {
        scale: () => this.pdfState?.scale ?? 1,
        zoomAt: (factor, x, y) => this.surface?.zoomAt(factor, x, y),
      }),
    )
  }

  protected get book(): ReaderBook | null { return this.source?.kind === 'epub' ? this.source.book : null }
  protected get kindOf(): 'book' | 'pdf' { return this.source?.kind === 'pdf' ? 'pdf' : 'book' }
  protected get marginShown(): boolean {
    const { width } = this.size
    return width >= FOLD && (this.marginOn ?? prefs().margin?.[this.kindOf] ?? marginOpens(width, this.kindOf))
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('source')) {
      const before = changed.get('source') as ReaderSource | null | undefined
      if (before && this.source && before.key === this.source.key && before.kind === 'epub' && this.source.kind === 'epub') {
        // The same document, edited meanwhile: the words are read again and the page stays where it is.
        this.heldPlace = this.captureAnchor()
        this.chapterTexts.clear()
        this.bookChapterOf.clear()
        const count = this.source.book.chapters.length
        if (this.win.last >= count) this.win = { first: Math.max(0, Math.min(this.win.first, count - 1)), last: count - 1 }
      } else if (before?.key !== this.source?.key) {
        this.groups = []
        this.signature = ''
        this.remarks = new Set()
        this.allOpen = false
        this.begun = false
      }
    }
    super.willUpdate(changed)
    this.toggleAttribute('data-night', this.dark)
    this.toggleAttribute('data-pane', this.corner !== null)
    this.toggleAttribute('data-printed', this.printed)
    this.toggleAttribute('data-scan', this.source?.kind === 'pdf' && (Boolean(this.source.ocr) || this.pdfState?.hasText === false))
    this.divide()
  }

  /** Text and margin, for the width there is. */
  private divide(): void {
    const { width, height } = this.size
    if (!width) return
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const size = Number.parseFloat(this.style.getPropertyValue('--rd-type-size')) * rem * typeScale(width, height)
    const ems = Number.parseFloat(this.style.getPropertyValue('--rd-measure'))
    const margin = this.marginShown ? marginWidth(width) : 0
    this.style.setProperty('--rd-type-size', `${size.toFixed(2)}px`)
    if (this.source?.kind === 'pdf') {
      const reserve = margin ? margin + GAP : 0
      this.style.setProperty('--room-reserve', `${reserve}px`)
      this.style.removeProperty('--room-left')
      this.style.removeProperty('--room-text')
      return
    }
    const columns = bookColumns(width, ems * size, margin)
    this.style.setProperty('--room-left', `${Math.round(columns.left)}px`)
    this.style.setProperty('--room-text', `${Math.round(columns.text)}px`)
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed)
    if (this.source?.kind === 'pdf') this.surface?.setReserve(this.marginShown ? marginWidth(this.size.width) + GAP : 0)
    // What was said of a text may be known before the text is.
    if (changed.has('source') && this.book && !this.heldPlace) void this.placeAnnotations()
    if (this.pdfState?.ready && !this.begun) {
      this.begun = true
      // pdf.js brings a page to the very top. The first page begins with the space above it.
      const box = this.scrollBox()
      if (box && this.pdfState.page === 1) box.scrollTop = 0
    }
    if (this.heldPlace) {
      const held = this.heldPlace
      this.heldPlace = null
      this.restoreAnchor(held)
      void this.placeAnnotations()
    }
    if (changed.has('size') && changed.get('size') && this.book) { this.measuredHeights.clear(); this.trackBookProgress() }
    if (changed.has('annotations')) this.forgetGone()
    this.place()
    this.schedule()
    this.sayPlace()
  }

  /** What was in hand has been removed, here or elsewhere. */
  private forgetGone(): void {
    if (this.active && !this.shown.some(({ id }) => id === this.active)) { this.active = null; this.paint() }
  }

  private sayPlace(): void {
    const place = this.placeNow()
    if (!place) return
    const said = `${this.source?.key}|${place.where}|${Math.round(place.fraction * 100)}`
    if (said === this.placeSaid) return
    this.placeSaid = said
    this.say('room-place', place)
  }

  protected placeNow(): RoomPlace | null {
    if (this.book) return { where: this.book.chapters.length > 1 ? this.book.chapters[this.chapter]?.title ?? '' : '', fraction: this.progress }
    const pdf = this.pdfState
    if (!pdf?.ready) return null
    return { where: t('read.pageOf', { page: pdf.pageLabel ?? pdf.page, count: pdf.pageCount }), fraction: pdf.pageCount > 1 ? (pdf.page - 1) / (pdf.pageCount - 1) : 0 }
  }

  // --- the margin ---------------------------------------------------------------------------------------------------------

  /** The keys are for the page from here on. */
  takeKeys(): void { this.scrollBox()?.focus({ preventScroll: true }) }

  private scrollBox(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(this.source?.kind === 'pdf' ? '.pdf' : '.book') ?? null
  }

  protected override paint(): void {
    super.paint()
    this.schedule()
  }

  /** After whatever moved has come to rest: where everything stands now. */
  private readonly schedule = (): void => {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      this.regroup()
      this.place()
    })
  }

  private agent(annotation: ReaderAnnotation): boolean { return this.facts.get(annotation.id)?.agent ?? false }

  /** Notes on one passage gather: what begins before the passage above it has ended is about the same words. */
  private regroup(): void {
    const ranges = this.allRanges()
    const placed = this.shown.flatMap((annotation) => {
      const range = ranges.get(annotation.id)
      // A highlight has no words of its own. It comes to the margin when it is taken in hand.
      return range?.startContainer.isConnected && (annotation.kind === 'comment' || annotation.id === this.active) ? [{ annotation, range }] : []
    }).sort((a, b) => a.range.compareBoundaryPoints(Range.START_TO_START, b.range))
    const gathered: { range: Range; notes: ReaderAnnotation[] }[] = []
    for (const { annotation, range } of placed) {
      const last = gathered[gathered.length - 1]
      if (last?.range.comparePoint(range.startContainer, range.startOffset) === 0) last.notes.push(annotation)
      else gathered.push({ range, notes: [annotation] })
    }
    const groups = gathered.map(({ range, notes }): Group => ({
      key: notes[0]!.id, range,
      people: notes.filter((note) => !this.agent(note)),
      agents: notes.filter((note) => this.agent(note)),
    }))
    const signature = groups.map(({ people, agents }) => [people, '|', agents].flat().map((note) => typeof note === 'string' ? note : note.id).join(',')).join(';')
    if (signature !== this.signature || groups.some(({ range }, index) => range !== this.groups[index]?.range)) {
      const redraw = signature !== this.signature
      this.signature = signature
      if (redraw) this.groups = groups
      else groups.forEach((group, index) => { (this.groups as Group[])[index] = group })
    }
    if (!this.marginShown && this.book) this.foldNotes()
  }

  /** Put every entry of the margin at the height of its words, and none over another. */
  private place(): void {
    const box = this.scrollBox()
    if (!box) return
    const frame = box.getBoundingClientRect()
    const down = box.scrollTop - frame.top
    const across = box.scrollLeft - frame.left
    const column = this.renderRoot.querySelector<HTMLElement>('.margin, .ticks')
    if (!column) { if (this.book) this.foldNotes(); return }
    let x: number
    if (this.book) x = box.clientWidth - Math.max(28, (box.clientWidth - (this.textWidth() + GAP + marginWidth(this.size.width))) / 2) - marginWidth(this.size.width)
    else {
      const page = this.surface?.pageElement(this.pdfState?.page ?? 1)?.getBoundingClientRect()
      const right = page ? page.right + across : box.clientWidth
      x = column.classList.contains('ticks') ? Math.min(right, box.scrollLeft + box.clientWidth) - 44 : right + GAP - 4
    }
    column.style.left = `${Math.round(x)}px`
    const tops = new Map<string, { top: number; height: number }>()
    for (const { key, range } of this.groups) {
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
      if (rect.height) tops.set(key, { top: rect.top + down, height: rect.height })
    }
    for (const wire of this.wires) {
      const block = wire.blockId ? this.blockOf(wire.blockId) : null
      if (block) tops.set(`wire:${wire.id}`, { top: block.getBoundingClientRect().top + down, height: 0 })
    }
    const entries = Array.from(column.querySelectorAll<HTMLElement>(':scope > .entry'))
    if (column.classList.contains('ticks')) {
      for (const entry of entries) { const at = tops.get(entry.dataset.key!); entry.hidden = !at; if (at) entry.style.top = `${Math.round(at.top + at.height / 2)}px` }
      return
    }
    const inputs: MarginBoxInput[] = entries.filter((entry) => tops.has(entry.dataset.key!))
      .map((entry) => ({ id: entry.dataset.key!, column: 'outer', anchorBlockIds: [entry.dataset.key!], height: entry.offsetHeight }))
    const width = column.offsetWidth
    const { entries: placed } = placeMarginBoxes({
      center: { x: 0, y: 0, width: x - GAP, height: 0 }, anchors: tops, entries: inputs,
      columnWidth: { inner: 0, outer: width, apparatus: 0 }, gutter: GAP, gap: 14,
    })
    const at = new Map(placed.map((entry) => [entry.id, entry]))
    for (const entry of entries) {
      const spot = at.get(entry.dataset.key!)
      entry.toggleAttribute('data-away', !spot)
      entry.style.top = spot ? `${Math.round(spot.y)}px` : '0'
    }
  }

  private textWidth(): number { return Number.parseFloat(this.style.getPropertyValue('--room-text')) || 0 }
  private blockOf(id: string): Element | null { return this.renderRoot.querySelector(`.chapter [data-block="${CSS.escape(id)}"]`) }

  /** Without a margin: a sign at the end of the paragraph, and the note beneath it once it is asked for. */
  private foldNotes(): void {
    const wanted = new Map<Element, { groups: Group[]; wires: RoomWire[] }>()
    const at = (block: Element): { groups: Group[]; wires: RoomWire[] } => {
      let found = wanted.get(block)
      if (!found) wanted.set(block, found = { groups: [], wires: [] })
      return found
    }
    if (!this.marginShown && this.book) {
      for (const group of this.groups) {
        if (![...group.people, ...group.agents].some(({ kind }) => kind === 'comment')) continue
        const end = group.range.endContainer
        const block = (end instanceof Element ? end : end.parentElement)?.closest('p, li, blockquote, h1, h2, h3, h4, h5, h6, pre, td, figcaption, .rd-item, .chapter > *')
        if (block?.isConnected) at(block).groups.push(group)
      }
      for (const wire of this.wires) {
        const block = wire.blockId ? this.blockOf(wire.blockId) : null
        if (block) at(block).wires.push(wire)
      }
    }
    for (const [block, fold] of this.folds) {
      if (wanted.has(block) && block.isConnected) continue
      fold.sign.remove()
      fold.note?.remove()
      this.folds.delete(block)
    }
    for (const [block, { groups, wires }] of wanted) {
      let fold = this.folds.get(block)
      if (!fold) {
        const sign = document.createElement('rd-sign')
        sign.attachShadow({ mode: 'open' }).adoptedStyleSheets = [sheet('notes', NOTE_STYLES.cssText), sheet('sign', SIGN_STYLES.cssText)]
        this.folds.set(block, fold = { sign, note: null })
      }
      if (fold.sign.parentElement !== block) block.append(fold.sign)
      const ids = groups.flatMap((group) => [...group.people, ...group.agents]).filter(({ kind }) => kind === 'comment').map(({ id }) => id)
      const open = this.allOpen || (this.active !== null && ids.includes(this.active)) || wires.some(({ id }) => this.remarks.has(`wire:${id}`))
      const count = ids.length + wires.length
      draw(html`<button type="button" class="dot" aria-expanded=${open ? 'true' : 'false'} aria-label=${t('read.notesHere', { count })}
        @click=${(event: Event) => {
          event.stopPropagation()
          this.allOpen = false
          this.remarks = new Set(open ? [] : wires.map(({ id }) => `wire:${id}`))
          this.takeInHand(open ? null : ids[0] ?? null)
        }}>•${count > 1 ? count : ''}</button>`, fold.sign.shadowRoot!)
      if (!open) { fold.note?.remove(); fold.note = null; continue }
      if (!fold.note) {
        fold.note = document.createElement('rd-fold')
        fold.note.attachShadow({ mode: 'open' }).adoptedStyleSheets = [sheet('notes', NOTE_STYLES.cssText), sheet('fold', FOLD_STYLES.cssText)]
      }
      const last = block.closest('.chapter > *') ?? block
      if (fold.note.previousElementSibling !== last) last.after(fold.note)
      draw(html`${groups.map((group) => this.entry(group, true))}${wires.map((wire) => this.wire(wire))}`, fold.note.shadowRoot!)
    }
  }

  protected takeInHand(id: string | null): void {
    this.active = id
    this.activePop = null
    this.pop = null
    const group = id ? this.groups.find(({ agents }) => agents.some((note) => note.id === id)) : undefined
    if (group) this.remarks = new Set([...this.remarks, group.key])
    this.paint()
    this.requestUpdate()
  }

  protected override showAnnotation(id: string, _range: Range): void { this.takeInHand(id) }

  // --- touching the words -------------------------------------------------------------------------------------------------

  /** Scrolling takes nothing out of the hand: what is beside the words goes with them. */
  protected override readonly onScroll = (): void => { if (this.book) this.trackBookProgress() }

  protected override readonly onSelectionChange = (): void => {
    if (this.composer || !this.shadowRoot) return
    window.clearTimeout(this.settleTimer)
    if (!selectionIn(this.shadowRoot)) {
      // A touch on what can be done with the words lets go of the words before it is a click.
      if (this.pop && Date.now() > this.holding) this.pop = null
      return
    }
    if (this.lastPointer !== 'mouse') this.settleTimer = window.setTimeout(() => this.selectionPop(), 350)
  }

  /** The height in the text, not in the window: the page may move. */
  protected override selectionPop(): void {
    const box = this.scrollBox()
    const found = box && !this.composer ? this.readSelection() : null
    if (!found) { if (Date.now() > this.holding) this.pop = null; return }
    const { rect, ...quoted } = found
    this.active = null
    this.pop = { x: 0, y: rect.top - box!.getBoundingClientRect().top + box!.scrollTop, below: false, ...quoted }
    super.paint()
  }

  private markRange(range: Range): void {
    const scope = this.scopeOf(range.startContainer)
    const place = this.placeOf(range.startContainer)
    if (!scope || !place) return
    if (!scope.contains(range.endContainer)) range.setEnd(scope, scope.childNodes.length)
    const quoted = selectionQuote(scope, range)
    if (quoted) this.highlight(prefs().color ?? 'yellow', { ...quoted, place })
  }

  protected override highlight(color: ReaderColor, from: Parameters<MnReader['highlight']>[1] = this.pop): void {
    keepPrefs({ color })
    super.highlight(color, from)
    this.holding = 0
  }

  protected override onStageClick(event: MouseEvent): void {
    const target = event.composedPath()[0] as Element | null
    if (target?.closest?.('.margin, .ticks, .after, .banner, .chapter-nav, rd-sign, rd-fold') || event.composedPath().some((node) => node instanceof Element && /^RD-/.test(node.tagName))) return
    if (this.book) this.onBookClick(event)
    // A link of the page itself (a PDF's own).
    if (event.defaultPrevented || target?.closest?.('a')) return
    if (this.shadowRoot && selectionIn(this.shadowRoot)) return
    this.tapAt(event.clientX, event.clientY, this.lastPointer !== 'mouse')
  }

  protected tapAt(x: number, y: number, turns = true): void {
    if (this.panel) { this.panel = null; return }
    if (this.composer) return
    const ranges = this.allRanges()
    const hit = this.shown.find(({ id }) => { const range = ranges.get(id); return range && rangeContainsPoint(range, x, y) })
    if (hit) { this.takeInHand(hit.id === this.active ? null : hit.id); return }
    if (this.active || this.pop) { this.takeInHand(null); return }
    // The touch that put something away has done its work.
    if (!turns || this.busyAtPress) return
    const box = this.scrollBox()?.getBoundingClientRect()
    if (!box) return
    const height = (y - box.top) / box.height
    if (height > 2 / 3) this.turn(1)
    else if (height < 1 / 3) this.turn(-1)
  }

  protected override onBookClick(event: MouseEvent): void {
    const link = (event.target as Element | null)?.closest?.('a[data-rd-doc]')
    if (!link) { super.onBookClick(event); return }
    event.preventDefault()
    this.say('room-open', { documentId: link.getAttribute('data-rd-doc'), graphId: link.getAttribute('data-rd-graph') })
  }

  /** A screen further, less two lines, so that the eye finds its place. */
  protected turn(way: 1 | -1): void {
    const box = this.scrollBox()
    if (!box) return
    const chapter = this.book ? this.renderRoot.querySelector('.chapter') : null
    const line = chapter ? Number.parseFloat(getComputedStyle(chapter).lineHeight) || 30 : 24
    const before = box.scrollTop
    box.scrollTop += way * (box.clientHeight - 2 * line)
    if (box.scrollTop !== before || !this.book || this.continuous) return
    const index = this.chapter
    if (way > 0) this.goChapter(index + 1)
    else if (index > 0) this.goChapter(index - 1, null, () => { box.scrollTop = box.scrollHeight }, false)
  }

  protected override key(event: KeyboardEvent): void {
    const target = event.composedPath()[0]
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)
    if (event.key === 'Escape') {
      if (this.composer) { this.leaveComposer(); event.preventDefault(); return }
      if (this.findOpen) { this.closeFind(); event.preventDefault(); return }
      if (this.panel || this.active || this.pop || this.allOpen) {
        this.panel = null
        this.allOpen = false
        this.takeInHand(null)
        event.preventDefault()
      }
      return
    }
    const mod = event.metaKey || event.ctrlKey
    if (!typing && mod && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      this.goFraction(event.key === 'ArrowUp' ? 0 : 1)
      return
    }
    if (typing || mod || event.altKey || !this.source) { super.key(event); return }
    // A button that is in focus has the space bar.
    const pressed = target instanceof Element && target.closest('button, a')
    const act: (() => void) | null =
      event.key === 'ArrowRight' || event.key === 'PageDown' || (event.key === ' ' && !event.shiftKey && !pressed) ? () => this.turn(1)
      : event.key === 'ArrowLeft' || event.key === 'PageUp' || (event.key === ' ' && !pressed) ? () => this.turn(-1)
      : event.key === 'm' && this.canAnnotate ? () => this.withSelection(() => this.highlight(prefs().color ?? 'yellow'))
      : event.key === 'n' && this.canAnnotate ? () => this.withSelection(() => this.write())
      : event.key === ']' ? () => this.step(1)
      : event.key === '[' ? () => this.step(-1)
      : null
    if (!act) { super.key(event); return }
    event.preventDefault()
    act()
  }

  private withSelection(act: () => void): void {
    if (!this.pop) this.selectionPop()
    if (this.pop) act()
  }

  /** The next mark, or the one before. */
  protected step(way: 1 | -1): void {
    const ranges = this.allRanges()
    const marks = [...this.ordered()].filter(({ id }) => (this.book ? this.bookChapterOf : this.pdfPages).has(id))
      .sort((a, b) => {
        const [x, y] = [ranges.get(a.id), ranges.get(b.id)]
        return x && y && x.startContainer.getRootNode() === y.startContainer.getRootNode() ? x.compareBoundaryPoints(Range.START_TO_START, y) : 0
      })
    if (!marks.length) return
    const index = marks.findIndex(({ id }) => id === this.active)
    this.reveal(marks[index < 0 ? (way > 0 ? 0 : marks.length - 1) : (index + way + marks.length) % marks.length]!)
  }

  protected goFraction(fraction: number): void {
    if (this.source?.kind === 'pdf') {
      this.surface?.goToPage(1 + Math.round(fraction * ((this.pdfState?.pageCount ?? 1) - 1)))
      return
    }
    const book = this.book
    if (!book) return
    const total = book.chapters.reduce((sum, { wordCount }) => sum + Math.max(1, wordCount), 0)
    let left = Math.max(0, Math.min(1, fraction)) * total
    let index = 0
    while (index < book.chapters.length - 1 && left >= Math.max(1, book.chapters[index]!.wordCount)) { left -= Math.max(1, book.chapters[index]!.wordCount); index += 1 }
    const within = left / Math.max(1, book.chapters[index]!.wordCount)
    this.goChapter(index, null, () => this.placeAt(index, within), false)
  }

  // --- writing ------------------------------------------------------------------------------------------------------------

  protected write(annotation: ReaderAnnotation | null = null): void {
    const box = this.scrollBox()
    if (annotation) {
      const rect = this.rangeOf(annotation.id)?.getBoundingClientRect()
      this.openComposer({
        x: 0, y: rect && box ? rect.top - box.getBoundingClientRect().top + box.scrollTop : 0, below: false,
        quote: annotation.quote, prefix: annotation.prefix ?? '', suffix: annotation.suffix ?? '',
        place: annotation.place ?? (this.book ? { kind: 'chapter', chapterIndex: this.chapter } : { kind: 'page', page: this.pdfState?.page ?? 1 }),
      }, annotation.color, annotation.id, annotation.text ?? '')
    } else if (this.pop) this.openComposer(this.pop, prefs().color ?? 'yellow', null, '')
  }

  /** Words that were begun and not kept: still there when the same passage is written on again. */
  private draftKey(): string { return `mn-read:v1:draft:${this.source?.key ?? ''}` }

  protected override openComposer(...[from, color, editing, draft]: Parameters<MnReader['openComposer']>): void {
    let words = draft
    try {
      const kept = JSON.parse(localStorage.getItem(this.draftKey()) ?? 'null') as { quote?: string; editing?: string | null; draft?: string } | null
      if (kept?.draft && kept.quote === from.quote && (kept.editing ?? null) === editing) words = kept.draft
    } catch { /* begin with what is there */ }
    super.openComposer(from, color, editing, words)
    this.holding = 0
  }

  protected typed(draft: string): void {
    if (!this.composer) return
    this.composer = { ...this.composer, draft }
    try {
      const { quote, editing } = this.composer
      localStorage.setItem(this.draftKey(), JSON.stringify({ quote, editing, draft }))
    } catch { /* they are on the page */ }
  }

  private dropDraft(): void { try { localStorage.removeItem(this.draftKey()) } catch { /* none was kept */ } }

  protected leaveComposer(): void {
    this.dropDraft()
    this.composer = null
    this.clearSelection()
  }

  protected override saveComposer(): void {
    if (!this.composer?.draft.trim()) return
    super.saveComposer()
    this.dropDraft()
  }

  // --- render -------------------------------------------------------------------------------------------------------------

  private readonly hold = (): void => { this.holding = Date.now() + 900 }

  private inks(pressed: ReaderColor | null, act: (color: ReaderColor) => void, off = false): TemplateResult {
    return html`${READER_COLORS.map((color) => html`<button type="button" class="ink" data-color=${color} ?disabled=${off}
      aria-label=${pressed === null ? t('read.markIn', { color: colorName(color) }) : t('read.makeIt', { color: colorName(color) })}
      aria-pressed=${pressed === color ? 'true' : 'false'} @click=${(event: Event) => { event.stopPropagation(); act(color) }}><i></i></button>`)}`
  }

  /** What can be done with the words that are selected. */
  protected selectionActs(): TemplateResult {
    const off = !this.canAnnotate
    return html`<div class="acts" role="toolbar" aria-label=${t('Selection')} @pointerdown=${this.hold}>
      ${this.inks(null, (color) => this.highlight(color), off)}
      <button type="button" data-act="note" ?disabled=${off} @click=${() => this.write()}>${t('Note')}</button>
      <button type="button" data-act="ask" @click=${() => this.askSophia(this.pop)}>${t('read.ask')}</button>
      <button type="button" data-act="copy" @click=${() => { void navigator.clipboard?.writeText(this.pop?.quote ?? ''); this.pop = null; this.clearSelection() }}>${t('Copy')}</button>
      ${off ? html`<p class="hint">${this.annotateNote}</p>` : nothing}
    </div>`
  }

  /** What can be done with the mark in hand. */
  private markActs(note: ReaderAnnotation): TemplateResult {
    const own = note.mine !== false && this.canAnnotate
    const act = (run: () => void) => (event: Event): void => { event.stopPropagation(); run() }
    return html`<div class="acts do" @pointerdown=${this.hold}>
      ${own ? this.inks(note.color, (color) => this.change({ id: note.id, action: 'recolor', color })) : nothing}
      ${own ? html`<button type="button" data-act="write" @click=${act(() => this.write(note))}>${note.kind === 'comment' ? t('read.change') : t('Note')}</button>` : nothing}
      <button type="button" data-act="ask" @click=${act(() => this.askSophia({ quote: note.quote, prefix: note.prefix ?? '', suffix: note.suffix ?? '', place: note.place ?? { kind: 'page', page: 1 } }))}>${t('read.ask')}</button>
      <button type="button" data-act="copy" @click=${act(() => { void navigator.clipboard?.writeText(note.quote) })}>${t('Copy')}</button>
      ${this.textView ? html`<button type="button" data-act="text" @click=${act(() => this.say('reader-show-in-text', { id: note.id }))}>${t('Show in text')}</button>` : nothing}
      ${own ? html`<button type="button" data-act="remove" @click=${act(() => { this.change({ id: note.id, action: 'delete' }); this.takeInHand(null) })}>${t('Remove')}</button>` : nothing}
    </div>`
  }

  private note(note: ReaderAnnotation, open: boolean): TemplateResult {
    const facts = this.facts.get(note.id)
    const inHand = this.active === note.id
    const own = facts?.own ?? note.mine !== false
    return html`<div class="m ${own ? 'note' : 'voice'}" data-id=${note.id} ?data-on=${inHand}
        @click=${(event: Event) => { event.stopPropagation(); this.takeInHand(inHand ? null : note.id) }}>
      ${note.text ? html`<p class=${open || inHand ? '' : 'clamp'}>${note.text}</p>` : nothing}
      ${own || !facts?.who ? nothing : html`<div class="sig">${facts.who}</div>`}
      ${facts?.state ? html`<div class="wait" data-state=${facts.state}>${facts.state === 'refused' ? t('read.notTaken') : t('read.waits')}</div>` : nothing}
      ${inHand ? this.markActs(note) : nothing}
    </div>`
  }

  /** Everything said of one passage. Agents' remarks are a sign until they are asked for. */
  private entry(group: Group, open = false): TemplateResult {
    const { people, agents } = group
    const inHand = [...people, ...agents].some(({ id }) => id === this.active)
    const shown = open || inHand ? people : people.slice(0, 1)
    const more = people.length - shown.length
    const told = this.remarks.has(group.key) || agents.some(({ id }) => id === this.active)
    return html`
      ${inHand && this.marginShown ? html`<span class="tie"></span>` : nothing}
      ${shown.map((note) => this.note(note, false))}
      ${more ? html`<button type="button" class="more" @click=${() => this.takeInHand(people[1]!.id)}>${t('read.moreHere', { count: more })}</button>` : nothing}
      ${agents.length ? html`<button type="button" class="sign" data-remarks=${agents.length} aria-expanded=${told ? 'true' : 'false'} aria-label=${t('read.remarks', { count: agents.length })}
          @click=${(event: Event) => {
            event.stopPropagation()
            const next = new Set(this.remarks)
            if (told) next.delete(group.key); else next.add(group.key)
            this.remarks = next
            this.takeInHand(told ? null : agents[0]!.id)
          }}>• ${agents.length}</button>
        ${told ? agents.map((note) => this.note(note, true)) : nothing}` : nothing}`
  }

  private wire(wire: RoomWire): TemplateResult {
    const { documentId = null, graphId = null } = wire
    const follow = (event: MouseEvent): void => {
      // With a key held it is the browser's: another tab, another window.
      if (!documentId || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      this.say('room-open', { documentId, graphId })
    }
    const title = wire.href ? html`<a href=${wire.href} @click=${follow}>${wire.title}</a>` : wire.title
    return html`<div class="wire" data-wire=${wire.id}>${wire.incoming ? html`${title} <i>${wire.words}</i>` : html`<i>${wire.words}</i> ${title}`}</div>`
  }

  private composerText(): TemplateResult | typeof nothing {
    const composer = this.composer
    if (!composer) return nothing
    return html`<div class="write" role="group" aria-label=${composer.editing ? t('Edit note') : t('New note')}>
      <q>${composer.quote}</q>
      <textarea rows="3" aria-label=${t('Note')} placeholder=${t('read.writeHere')} .value=${composer.draft}
        @input=${(event: Event) => this.typed((event.target as HTMLTextAreaElement).value)}
        @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); this.saveComposer() } }}></textarea>
      <div class="acts"><button type="button" class="primary" data-act="keep" ?disabled=${!composer.draft.trim()} @click=${() => this.saveComposer()}>${t('read.keep')}</button>
        <button type="button" data-act="cancel" @click=${() => this.leaveComposer()}>${t('Cancel')}</button></div>
    </div>`
  }

  protected override beside(): TemplateResult {
    const over = this.composer ? { y: this.composer.y, what: this.composerText() } : this.pop ? { y: this.pop.y, what: this.selectionActs() } : null
    const column = this.marginShown
      ? html`<aside class="margin" aria-label=${t('Margin')} style=${`width:${marginWidth(this.size.width)}px`}>
          ${repeat(this.groups, ({ key }) => key, (group) => html`<div class="entry" data-key=${group.key}>${this.entry(group)}</div>`)}
          ${repeat(this.wires.filter(({ blockId }) => blockId), ({ id }) => id, (wire) => html`<div class="entry" data-key=${`wire:${wire.id}`}>${this.wire(wire)}</div>`)}
          ${over ? html`<div class="over" style=${`top:${Math.round(over.y)}px`}>${over.what}</div>` : nothing}
        </aside>`
      : this.source?.kind === 'pdf' && this.size.width >= FOLD ? html`<div class="ticks">${repeat(this.groups, ({ key }) => key, (group) => html`<button type="button" class="entry" data-key=${group.key}
          aria-label=${t('read.notesHere', { count: group.people.length + group.agents.length })} aria-pressed=${[...group.people, ...group.agents].some(({ id }) => id === this.active) ? 'true' : 'false'}
          @click=${() => this.takeInHand((group.people[0] ?? group.agents[0])!.id)}></button>`)}</div>` : nothing
    return html`${column}${this.afterText()}`
  }

  /** After the text: what is about all of it, and notes whose passage is not in it. */
  private afterText(): TemplateResult | typeof nothing {
    const book = this.book
    if (book ? this.win.last < book.chapters.length - 1 : !this.pdfState?.ready) return nothing
    const found: ReadonlyMap<string, number> = book ? this.bookChapterOf : this.pdfPages
    const lost = found.size || !this.shown.length ? this.shown.filter(({ id, kind, text }) => !found.has(id) && (kind === 'comment' || text)) : []
    const wires = this.wires.filter(({ blockId }) => !blockId || !book?.chapters.some(({ html: text }) => text.includes(`data-block="${blockId}"`)))
    const people = this.whole.filter(({ agent }) => !agent)
    const agents = this.whole.filter(({ agent }) => agent)
    const told = this.remarks.has('whole')
    if (!lost.length && !wires.length && !this.whole.length) return nothing
    const one = ({ id, text, who, own }: WholeNote): TemplateResult => html`<div class="m ${own ? 'note' : 'voice'}" data-id=${id}><p>${text}</p>${own ? nothing : html`<div class="sig">${who}</div>`}</div>`
    return html`<section class="after">
      ${this.whole.length || wires.length ? html`<h2>${t('read.ofTheWhole')}</h2>` : nothing}
      ${people.map(one)}
      ${agents.length ? html`<div><button type="button" class="sign" aria-expanded=${told ? 'true' : 'false'} aria-label=${t('read.remarks', { count: agents.length })}
        @click=${() => { const next = new Set(this.remarks); if (told) next.delete('whole'); else next.add('whole'); this.remarks = next }}>• ${agents.length}</button></div>${told ? agents.map(one) : nothing}` : nothing}
      ${wires.map((wire) => this.wire(wire))}
      ${lost.length ? html`<h2>${t('read.passageGone')}</h2>${lost.map((note) => html`<div><q>${note.quote}</q>${this.note(note, true)}</div>`)}` : nothing}
    </section>`
  }

  protected override floating(): typeof nothing { return nothing }

  /** With no margin beside the words, what it would hold stands between them and the foot. */
  private under(): TemplateResult | typeof nothing {
    if (this.marginShown || !this.source) return nothing
    if (this.composer) return html`<div class="under" data-under="write">${this.composerText()}</div>`
    if (this.pop) return html`<div class="under" data-under="selection">${this.selectionActs()}</div>`
    const active = this.active ? this.shown.find(({ id }) => id === this.active) : null
    if (this.book) return active?.kind === 'highlight' ? html`<div class="under" data-under="mark">${this.markActs(active)}</div>` : nothing
    const groups = active ? this.groups.filter(({ people, agents }) => [...people, ...agents].some(({ id }) => id === active.id))
      : this.allOpen ? this.groups.filter(({ range }) => this.placeOf(range.startContainer)?.kind === 'page' && (this.placeOf(range.startContainer) as { page: number }).page === this.pdfState?.page) : []
    if (!groups.length) return this.allOpen ? html`<div class="under"><p class="hint">${t('read.noNotesPage')}</p></div>` : nothing
    return html`<div class="under" data-under="notes">${groups.map((group) => html`<div class="entry">${this.entry(group, true)}</div>`)}</div>`
  }

  private head(): TemplateResult {
    const margin = this.size.width >= FOLD ? this.marginShown : this.allOpen
    const off = !this.source
    const title = this.source || this.title ? this.displayTitle(this.book) : ''
    return html`<header class="head">
      ${this.corner ? html`<button type="button" data-room="back" @click=${() => this.corner?.back.run()}>${this.corner.back.label}</button>`
        : html`<a href=${this.libraryHref} data-room="library">${t('read.library')}</a>`}
      <h1 lang=${languageOf(title) || nothing}>${title}</h1>
      <nav aria-label=${t('read.room')}>
        <button type="button" data-room="contents" ?disabled=${off} aria-expanded=${this.panel === 'contents' ? 'true' : 'false'} @click=${() => this.toggle('contents')}>${t('Contents')}</button>
        <button type="button" data-room="find" ?disabled=${off} aria-expanded=${this.findOpen ? 'true' : 'false'} @click=${() => { this.panel = null; if (this.findOpen) this.closeFind(); else this.openFind() }}>${t('Find')}</button>
        <button type="button" data-room="type" ?disabled=${off} aria-label=${t('read.type')} aria-expanded=${this.panel === 'type' ? 'true' : 'false'} @click=${() => this.toggle('type')}>Aa</button>
        <button type="button" data-room="margin" ?disabled=${off} aria-pressed=${margin ? 'true' : 'false'} @click=${() => this.toggleMargin()}>${t('Margin')}</button>
      </nav>
    </header>`
  }

  private toggle(panel: 'contents' | 'type'): void { this.panel = this.panel === panel ? null : panel }

  protected toggleMargin(): void {
    if (this.size.width < FOLD) { this.allOpen = !this.allOpen; if (!this.allOpen) this.takeInHand(null); return }
    const anchor = this.captureAnchor()
    this.marginOn = !this.marginShown
    keepPrefs({ margin: { ...prefs().margin, [this.kindOf]: this.marginOn } })
    this.measuredHeights.clear()
    void this.updateComplete.then(() => this.restoreAnchor(anchor))
  }

  /** A text that is all in view has no place in it to tell. */
  private get scrolls(): boolean { const box = this.scrollBox(); return Boolean(box && box.scrollHeight > box.clientHeight + 4) }

  private foot(): TemplateResult {
    const place = this.placeNow()
    return html`<footer class="foot">
      <span class="where">${place?.where ?? ''}</span>
      ${this.waitingWords()}
      <span class="far">${place && this.scrolls ? `${Math.round(place.fraction * 100)}%` : ''}</span>
    </footer>`
  }

  /** What has not reached the engine, said as long as it is so. */
  private waitingWords(): TemplateResult | typeof nothing {
    const marks = this.marks
    if (!marks) return nothing
    const { waiting, refused, offline, signedOut, kept } = marks
    const words = refused ? t('read.refused', { count: refused, reason: marks.reason })
      : signedOut && waiting ? t('read.signedOut', { count: waiting })
      : offline && waiting ? t('read.offline', { count: waiting }) : ''
    const lasts = waiting + refused > 0 && !kept ? t('read.notKept') : ''
    if (!words && !lasts) return nothing
    return html`<span class="waiting" role="status" data-waiting=${waiting} data-refused=${refused}><span>${words} ${lasts}</span>
      ${words ? html`<button type="button" @click=${() => this.say('room-again', {})}>${t('Try again')}</button>` : nothing}</span>`
  }

  private contentsPanel(): TemplateResult {
    const pdf = this.source?.kind === 'pdf' ? this.pdfState : null
    const book = this.book
    const counts = new Map<number, number>()
    for (const { id } of this.shown) { const chapter = this.bookChapterOf.get(id); if (chapter !== undefined) counts.set(chapter, (counts.get(chapter) ?? 0) + 1) }
    const go = (run: () => void) => (): void => { if (this.size.width < 1000) this.panel = null; run() }
    const chapters = (items: readonly ReaderTocEntry[]): TemplateResult => html`<ol>${items.map((item) => html`<li>
      <button type="button" aria-current=${item.chapterIndex === this.chapter && !item.anchor ? 'true' : 'false'} @click=${go(() => this.goChapter(item.chapterIndex, item.anchor))}>${item.label}${!item.anchor && counts.get(item.chapterIndex) ? html`<span aria-label=${t('read.marksHere', { count: counts.get(item.chapterIndex)! })}>${counts.get(item.chapterIndex)}</span>` : nothing}</button>
      ${item.children.length ? chapters(item.children) : nothing}</li>`)}</ol>`
    const outline = (items: readonly PdfOutlineItem[]): TemplateResult => html`<ol>${items.map((item) => html`<li>
      <button type="button" @click=${go(() => this.surface?.goToDestination(item.dest))}>${item.title || '–'}</button>${item.items.length ? outline(item.items) : nothing}</li>`)}</ol>`
    const place = this.placeNow()
    const several = pdf ? pdf.pageCount > 1 : (book?.chapters.length ?? 0) > 1
    return html`<aside class="panel left" aria-label=${t('Contents')}><div class="side-scroll">
      ${pdf ? html`<h2>${t('read.goToPage')}</h2><div class="goto">
          <input type="text" inputmode="numeric" aria-label=${t('Page')} .value=${pdf.pageLabel ?? String(pdf.page)}
            @focus=${(event: FocusEvent) => (event.target as HTMLInputElement).select()}
            @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') { const { value } = event.target as HTMLInputElement; go(() => this.surface?.goToLabel(value))() } }}>
          <span>${t('read.ofCount', { count: pdf.pageCount })}</span>
          <button type="button" aria-label=${t('Previous page')} ?disabled=${pdf.page <= 1} @click=${() => this.surface?.goToPage(pdf.page - 1)}>${t('Previous')}</button>
          <button type="button" aria-label=${t('Next page')} ?disabled=${pdf.page >= pdf.pageCount} @click=${() => this.surface?.goToPage(pdf.page + 1)}>${t('Next')}</button></div>` : nothing}
      ${book && several ? html`<div class="goto">
          <button type="button" aria-label=${t('Previous chapter')} ?disabled=${this.chapter <= 0} @click=${() => this.goChapter(this.chapter - 1)}>${t('Previous')}</button>
          <button type="button" aria-label=${t('Next chapter')} ?disabled=${this.chapter >= book.chapters.length - 1} @click=${() => this.goChapter(this.chapter + 1)}>${t('Next')}</button></div>` : nothing}
      ${book?.toc.length ? html`<h2>${t('Chapters')}</h2>${chapters(book.toc)}` : nothing}
      ${pdf?.outline.length ? html`<h2>${t('Contents')}</h2>${outline(pdf.outline)}` : nothing}
      <h2>${t('read.whereMarked')}</h2>
      <div class="longrule" @click=${(event: MouseEvent) => { const rule = (event.currentTarget as Element).getBoundingClientRect(); this.goFraction((event.clientX - rule.left) / rule.width) }}>
        ${this.markPlaces().map((at) => html`<i style=${`left:${(at * 100).toFixed(2)}%`}></i>`)}
        ${place ? html`<i class="here" style=${`left:${(place.fraction * 100).toFixed(2)}%`}></i>` : nothing}</div>
      <small>${this.shown.length ? t('read.marksHere', { count: this.shown.length }) : t('read.noMarks')}</small>
      <div class="words"><button type="button" ?disabled=${!this.shown.length} @click=${() => this.step(-1)}>${t('read.markBefore')}</button><button type="button" ?disabled=${!this.shown.length} @click=${() => this.step(1)}>${t('read.markNext')}</button></div>
      ${pdf ? html`<h2>${t('Pages')}</h2>${this.thumbs()}` : nothing}
    </div></aside>`
  }

  /** How far into the whole each mark is, from nought to one. */
  private markPlaces(): readonly number[] {
    if (this.source?.kind === 'pdf') {
      const count = Math.max(1, (this.pdfState?.pageCount ?? 1) - 1)
      return [...this.pdfPages.values()].map((page) => Math.min(1, (page - 1) / count))
    }
    const book = this.book
    if (!book) return []
    const words = book.chapters.map(({ wordCount }) => Math.max(1, wordCount))
    const total = words.reduce((sum, count) => sum + count, 0)
    return this.shown.flatMap((mark) => {
      const chapter = this.bookChapterOf.get(mark.id)
      if (chapter === undefined) return []
      const { folded } = this.chapterText(book, chapter)
      const within = Math.max(0, folded.indexOf(mark.quote.replace(/\s+/g, ' ').trim().toLowerCase())) / Math.max(1, folded.length)
      return [(words.slice(0, chapter).reduce((sum, count) => sum + count, 0) + within * words[chapter]!) / total]
    })
  }

  private typePanel(): TemplateResult {
    const pdf = this.source?.kind === 'pdf' ? this.pdfState : null
    const type = this.type
    const choice = <K extends keyof typeof type>(key: K, value: (typeof type)[K], label: string): TemplateResult => html`<button type="button" aria-pressed=${type[key] === value ? 'true' : 'false'}
      @click=${() => this.setType({ [key]: value })}>${label}</button>`
    const zoom = (value: PdfZoom, label: string): TemplateResult => html`<button type="button" aria-pressed=${pdf?.zoom === value ? 'true' : 'false'} @click=${() => this.surface?.setZoom(value)}>${label}</button>`
    const light = (value: RoomTheme, label: string): TemplateResult => html`<button type="button" aria-pressed=${this.theme === value ? 'true' : 'false'} @click=${() => this.say('room-theme', { theme: value })}>${label}</button>`
    return html`<aside class="panel right" aria-label=${t('read.type')}><div class="side-scroll">
      ${this.corner ? nothing : html`<h2>${t('read.light')}</h2><div class="words">${light('light', t('read.day'))}${light('dark', t('read.night'))}${light('system', t('read.asSystem'))}</div>`}
      ${pdf ? html`
        ${this.dark ? html`<div class="words"><button type="button" aria-pressed=${this.printed ? 'true' : 'false'} @click=${() => { this.printed = !this.printed; keepPrefs({ printed: this.printed }) }}>${t('read.asPrinted')}</button></div>` : nothing}
        <h2>${t('Size')} <span>${Math.round(pdf.scale * 100)}%</span></h2>
        <div class="words"><button type="button" aria-label=${t('Zoom out')} @click=${() => this.surface?.zoomBy(1 / 1.15)}>A−</button><button type="button" aria-label=${t('Zoom in')} @click=${() => this.surface?.zoomBy(1.15)}>A+</button></div>
        <div class="words">${zoom('auto', t('read.automatic'))}${zoom('page-width', t('Fit width'))}${zoom('page-fit', t('Fit page'))}${zoom(1, t('Actual size'))}${zoom(1.5, '150%')}${zoom(2, '200%')}</div>` : nothing}
      ${this.book ? html`
        <h2>${t('Size')}</h2><div class="words"><button type="button" aria-label=${t('Smaller')} @click=${() => this.bigger(-1)}>A−</button><button type="button" aria-label=${t('Larger')} @click=${() => this.bigger(1)}>A+</button></div>
        <h2>${t('Face')}</h2><div class="words">${choice('face', 'serif', t('read.serif'))}${choice('face', 'sans', t('read.sans'))}</div>
        <h2>${t('Line length')}</h2><div class="words">${choice('measure', 'narrow', t('Narrow'))}${choice('measure', 'medium', t('Medium'))}${choice('measure', 'wide', t('Wide'))}</div>
        <h2>${t('Alignment')}</h2><div class="words">${choice('justify', true, t('read.justified'))}${choice('justify', false, t('read.ragged'))}</div>
        ${this.book.chapters.length > 1 ? html`<h2>${t('Layout')}</h2><div class="words">${choice('layout', 'continuous', t('read.continuous'))}${choice('layout', 'chapter', t('By chapter'))}</div>` : nothing}` : nothing}
      <h2>${t('read.thisDocument')}</h2>
      <div class="words does">
        <button type="button" @click=${() => this.askSophia(null)}>${this.source?.kind === 'pdf' ? t('read.askPage') : t('read.askChapter')}</button>
        ${this.textView ? html`<button type="button" data-room="text" @click=${() => this.say('mn-editor-original-view-toggle', {})}>${t('Show the text')}</button>` : nothing}
        ${this.originalView ? html`<button type="button" data-room="original" @click=${() => this.say('mn-editor-original-view-toggle', {})}>${t('read.showOriginal')}</button>` : nothing}
        ${this.downloadable ? html`<button type="button" @click=${() => this.say('mn-original-viewer-download', {})}>${t('Download original')}</button>` : nothing}
        ${this.appHref ? html`<a href=${this.appHref} data-room="app">${t('read.openInApp')}</a>` : nothing}
        ${this.corner?.acts.map(({ id, label, run }) => html`<button type="button" data-act=${id} @click=${run}>${label}</button>`) ?? nothing}
        ${this.corner ? html`<a href=${this.libraryHref} target="_blank" rel="noopener" data-room="window">${t('read.ownWindow')}</a>` : nothing}
      </div>
    </div></aside>`
  }

  protected override render(): TemplateResult {
    return html`
      ${this.head()}
      ${this.findBar()}
      <div class="body">
        ${this.stage()}
        ${this.panel === 'contents' ? this.contentsPanel() : this.panel === 'type' ? this.typePanel() : nothing}
      </div>
      ${this.under()}
      ${this.foot()}
      <mn-context-menu class="ctx" @mn-select=${(event: CustomEvent) => this.onContextSelect(event)}></mn-context-menu>`
  }
}

declare global {
  interface HTMLElementTagNameMap { 'mn-reading-room': MnReadingRoom }
}
