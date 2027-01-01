import { signInk } from '@shrubbery/nucleus/signs'
/**
 * editor-host.ts — <sh-editor-host>, the live Class-B EDITOR HOST (SE4).
 *
 * The editor stops being stamped INERT inside the split-tree arm (which made the
 * layout OWN the node — a violation of the Class-B law at component-library.ts:
 * "for classes B and C, the layout emits a position anchor and NEVER owns the
 * live node"). Instead:
 *   - the arm's center cell becomes an EMPTY position anchor (renderCenterSlotAnchor,
 *     in mount.ts), and
 *   - ONE <sh-editor-host> live node is mounted ONCE as a keyed sibling of the
 *     spine inside `.main` (mountEditorHost, in mount.ts).
 *
 * This element subscribes to an injected EditorHostBinding (a ReactiveSource —
 * D4, NOT @lit/context). Its body has TWO graduated states:
 *   - PRE-MOUNT (honest labelled placeholder): no-binding / error / loading /
 *     idle-with-no-provider render a labelled inert element (data-inert /
 *     data-mode probe attributes), never faked content;
 *   - LIVE (rung-3): when the binding carries an open `provider` (a contract.crdt
 *     ProviderHandle) and is ready, render() yields a STABLE mount-target <div>
 *     and a REAL collaborative TipTap Editor is imperatively mounted into it (via
 *     the sibling collab/ plane). The editor's recording history is owned by one
 *     room-level UndoManager — the kernel dropped its own (collaborative mode) —
 *     so undo is recorded EXACTLY once. See collab/live-editor + room-history.
 *
 * ISLAND DISCIPLINE: this top-level file is scanned by render-workspace-island.
 * test.ts and must import ONLY lit + @shrubbery/nucleus (+ sibling .js). It
 * therefore NEVER imports the collaboration runtime / @tiptap / the kernel
 * directly — the entire CRDT plane is delegated to the sibling subdir module
 * collab/live-editor.js (NOT top-level → not scanned → allowed the collab deps).
 * The opaque CrdtDoc never gets resolved to a concrete type here; that lives in
 * the collab module.
 *
 * NAMING: the element tag is `sh-editor-host` (sh- prefix), NOT `mn-`. The mn-
 * namespace is the Class-A/B/C vetted-library namespace resolved through
 * resolveSurfaceTag/COMPONENT_LIBRARY; the host is the POSITIONING AUTHORITY
 * that owns a Class-B node, so it must stay OFF persistenceOf by construction
 * (D7 — a pack can SELECT mn-document-editor but can never reach the host).
 *
 * POSITIONING: computeHostVars(anchorRect, mainRect) writes ONLY the four float
 * vars --editor-x/y/w/h relative to `.main`. R-FIXED-CB: it NEVER emits
 * transform/filter/clip-path/backdrop-filter/will-change/contain/perspective/
 * mask — any of those would establish a containing block and break the fixed/
 * absolute float. The element re-measures in updated()/ResizeObserver, finding
 * its anchor by getElementById('mn-main-editor') and its frame by closest('.main').
 *
 * HONEST CAVEAT: happy-dom has no layout engine (getBoundingClientRect → 0), so
 * the pixel positioning + a live EditorView's identity are Playwright/browser-
 * mode territory, DEFERRED not mocked. computeHostVars is proven via its pure
 * rect-math mirror; node-identity-survival is proven structurally in happy-dom.
 *
 * Dependencies: lit (+ lit/decorators.js) and a TYPE-ONLY import of
 * EditorHostState/EditorHostBinding from a sibling .js — no store/contract/CRDT.
 */

import { EDITOR_SHORTCUTS, LocaleController, ariaKeyShortcuts, formatShortcutLabel, localeSource, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, html, css, nothing, type TemplateResult } from 'lit'
import { classMap } from 'lit/directives/class-map.js'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import { customElement, property, state } from 'lit/decorators.js'
import { PDF_SOURCE_ANCHOR_ATTRIBUTE, pdfSourceText, type BlockScore } from '@shrubbery/nucleus'
import type { EditorHostState, EditorHostBinding } from './editor-host-binding.js'
import { installOutlinerGutter } from './outliner-gutter.js'
import { outlinerAppearance } from './outliner-appearance.js'
// The CRDT plane is quarantined to the collab/ SUBDIR (not island-scanned). The
// host knows only this factory + a structural Editor handle — no collab runtime
// or @tiptap import here.
import {
  collaborationCursorStyles,
  captureEditorSelection,
  editorBlockContext,
  editorBlockLabel,
  placeCaretInBlock,
  createLiveCollabEditor,
  editorSemanticStyles,
  liveHeadingOutline,
  liveRevealTarget,
  liveZoomSnapshot,
  type EditorKernelOptions,
  type LiveCitationAttrs,
  type LiveDocumentJSON,
  type LiveHeadingOutlineEntry,
  type LiveSlashCommandId,
  type LiveTagChipAttrs,
  type LiveWikiLinkAttrs,
  type LiveZoomSnapshot,
  setLiveValueMarks,
  setLiveValueMarksOpen,
  type LiveValueMark,
  setLiveWireHighlight,
  setLiveWiredBlocks,
} from './collab/live-editor.js'
import type { WireBundle, WireSummary } from './editor-services/wire-bundle-service.js'
import { linkedReferenceStyles, renderLinkedReferences, UnlinkedReferences, type MentionSource } from './linked-references.js'
import type { SalienceBundle } from './editor-services/salience-bundle-service.js'
import {
  signalIcon,
  nextImportance,
  nextValence,
  importanceIcon,
  isVeryImportant,
  hasUserImportance,
  valenceIcon,
  importanceLabel,
  valenceLabel,
  combinedImportance,
  combinedValence,
  canRenewFreshness,
  lastValuedLabel,
  renewLabel,
} from './editor-services/salience-bundle-service.js'
import {
  WIRE_HIGHLIGHT_BLOCK_EVENT,
  WIRE_DOCUMENT_REQUEST_EVENT,
  WIRE_PIN_WIRE_REQUEST_EVENT,
  type DocumentWireRequestDetail,
  type WireHighlightBlockDetail,
  type WirePinWireRequestDetail,
} from './wire-events.js'
import { OPEN_DOCUMENT_EVENT, type OpenDocumentDetail } from './editor-services/navigation-service.js'
import { randomUUID } from '@shrubbery/nucleus/web-crypto'

/** Controlled graph projections listen for invalidation; no editor state leaks. */
export const EDITOR_STRUCTURE_CHANGE_EVENT = 'mn-editor-structure-change'

export interface EditorStructureChangeDetail {
  readonly reason: 'mounted' | 'transaction' | 'selection'
  readonly activeBlockId: string | null
  /**
   * A cheap fingerprint of this editor's heading list (id, level, text of each).
   * Consumers that only render headings (the pane-header TOC)
   * re-render when it differs from the last one they saw from this editor, not on
   * every keystroke. Computed once per transaction by the heading observer sync.
   */
  readonly headingsSignature?: string
}

/** Fingerprint of a heading outline; changes when a heading is added, removed, moved, re-levelled or retyped. */
export function headingsSignature(headings: ReadonlyArray<{ id: string; level: number; text: string }>): string {
  let out = ''
  for (const h of headings) out += `${h.id}\u0001${h.level}\u0001${h.text}\u0002`
  return out
}

/**
 * Fires only when the topmost-in-view heading changes (IntersectionObserver-
 * driven), decoupled from EDITOR_STRUCTURE_CHANGE_EVENT so scroll-position
 * highlighting doesn't route through the shell's structure-change rerender
 * gate — a consumer (e.g. a sidebar outline panel) listens for this directly.
 */
export const EDITOR_HEADING_IN_VIEW_EVENT = 'mn-editor-heading-in-view-change'

export interface EditorHeadingInViewDetail {
  readonly blockId: string | null
}

/**
 * Gutter-icon click request to rate a block's importance/valence. The host
 * itself holds no contract reference (it only displays `salienceBundle` and
 * emits intent) — the shell listens, calls `contract.salience.setUserValue`,
 * and re-renders with the updated bundle.
 */
export const SALIENCE_RATE_REQUEST_EVENT = 'mn-salience-rate-request'

/**
 * Gutter request to renew a block's freshness without changing its rating
 * ("this still matters"). Same shape of contract as the rate request: the
 * shell calls `contract.salience.renew` and re-renders with the result.
 */
export const SALIENCE_RENEW_REQUEST_EVENT = 'mn-salience-renew-request'

export interface SalienceRenewRequestDetail {
  readonly blockId: string
}

export interface SalienceRateRequestDetail {
  readonly blockId: string
  /** null | 0 | 3 | 5 */
  readonly importance: number | null
  /** null | -4 | 0 | 4 */
  readonly valence: number | null
}


/** A block with no score yet, as a base for a rating made just now. */
function emptyBlockScore(blockId: string): BlockScore {
  return {
    blockId,
    documentId: '',
    cumulativeImportance: 0,
    cumulativeValence: 0,
    rawImportanceSum: 0,
    rawValenceSum: 0,
    importanceCount: 0,
    valenceCount: 0,
    compositeScore: 0,
    blockWireCount: 0,
    docWireCount: 0,
    lastValuatedAt: null,
    userImportance: null,
    userValence: null,
  }
}

function salienceIconSvg(name: string): string {
  const body = signInk(name) || signInk('flag-off')
  return `<svg class="salience-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`
}

function salienceIcon(name: string): ReturnType<typeof unsafeHTML> {
  return unsafeHTML(salienceIconSvg(name))
}

// Conservative estimates covering the EXPANDED popover (icon stack + numbers
// panel) — the hotspot that opens this is the block's right edge, so an
// unclamped anchor near a narrow pane's right edge routinely pushes the
// popover partially or fully off-screen (mirrors the clamping
// mn-wire-radial-overlay already does for the same reason).
const SALIENCE_GUTTER_WIDTH_ESTIMATE = 140
const SALIENCE_GUTTER_HEIGHT_ESTIMATE = 140
const SALIENCE_GUTTER_MARGIN = 8

function clampSalienceOverlayAnchor(x: number, y: number): { readonly x: number; readonly y: number } {
  const vw = globalThis.innerWidth || 1024
  const vh = globalThis.innerHeight || 768
  const clampedX = Math.max(
    SALIENCE_GUTTER_MARGIN,
    Math.min(vw - SALIENCE_GUTTER_WIDTH_ESTIMATE - SALIENCE_GUTTER_MARGIN, x),
  )
  // The gutter is vertically centered on its anchor (`transform: translateY(-50%)`),
  // so clamping the center must leave room for half the estimated height above and below.
  const halfHeight = SALIENCE_GUTTER_HEIGHT_ESTIMATE / 2
  const clampedY = Math.max(
    SALIENCE_GUTTER_MARGIN + halfHeight,
    Math.min(vh - SALIENCE_GUTTER_MARGIN - halfHeight, y),
  )
  return { x: clampedX, y: clampedY }
}

/**
 * The structural handle the host exposes over a live collab editor — the SHIPPED
 * public surface other shell code (e.g. the picker glue) reaches through.
 *
 *   - getText()/destroy() — the original rung-3 surface;
 *   - insertWikiLink(attrs) — a thin pass-through to the real editor's
 *     `commands.insertWikiLink` (boolean = whether the command applied). This is the
 *     L1 widening: the picker glue inserts a WikiLink node through THIS public handle,
 *     not a private `_editor` cast. The attrs type is the kernel's WikiLinkAttrs,
 *     carried OPAQUELY via the sibling collab module's alias (LiveWikiLinkAttrs) so the
 *     island-scanned host imports no @shrubbery/editor-kernel.
 *   - getJSON() — the LOSSLESS read (W14.1). See its own doc comment below.
 */
export interface LiveEditorHandle {
  getText(): string
  /**
   * The live document as TipTap JSON — the lossless read of what the editor
   * currently holds, byte-for-byte what the real `Editor.getJSON()` returns.
   *
   * WHY THIS EXISTS (W14.1): `getText()` was the handle's only content read, and
   * it is a FLATTENING one — it drops marks, node attributes, code-fence
   * boundaries, and every wikilink's target. Any consumer that needs the
   * document itself (the SEELe workbench's source projection is the first) had
   * to either re-derive ProseMirror JSON from the provider's shared CRDT
   * document (the collab plane's own binding, at its own field name) or cast to
   * the host's private `_editor`. This accessor is the supported path; the
   * re-derivation route stays available as a documented escape hatch, not the
   * expected one.
   *
   * Read-only and side-effect-free: it dispatches nothing, mutates nothing, and
   * cannot become ambient authority. Prefer the host-level
   * `ShEditorHost.getDocumentJSON()` when the consumer outlives one EditorView
   * (this handle's identity dies with the view; the host's does not).
   */
  getJSON(): LiveDocumentJSON
  getActiveBlockId(): string | null
  /** Current caret/selection anchor in viewport coordinates for shell popovers. */
  getOverlayAnchorRect(): EditorOverlayAnchorRect | null
  /** `focus: false` leaves the keyboard where it is. */
  restoreHtml(html: string, options?: { readonly focus?: boolean }): boolean
  insertWikiLink(attrs: LiveWikiLinkAttrs): boolean
  insertCitation(attrs: LiveCitationAttrs): boolean
  insertWikiLinkAt(range: { from: number; to: number }, attrs: LiveWikiLinkAttrs): boolean
  insertZoteroPromotion(promotion: LiveZoteroPromotion): LiveZoteroPromotionResult
  insertTagChipAt(range: { from: number; to: number }, attrs: LiveTagChipAttrs): boolean
  insertTagTextAt(range: { from: number; to: number }, name: string): boolean
  runSlashCommandAt(range: { from: number; to: number }, commandId: LiveSlashCommandId): Promise<boolean>
  setActiveComment(commentId: string | null, options?: { readonly scroll?: boolean }): boolean
  removeComment(commentId: string): boolean
  getZoomSnapshot(): LiveZoomSnapshot
  zoomIntoBlock(blockId: string): boolean
  zoomToAncestor(blockId: string): boolean
  zoomOut(): boolean
  /** Toggle inline editing while visual wire mode owns keyboard/pointer input. */
  setEditable(editable: boolean): void
  /** Resolve a rendered block by its stable id, including the historical block- alias. */
  getBlockElement(blockId: string): HTMLElement | null
  /** Return rendered wireable blocks in document order. */
  getOrderedBlockElements(): HTMLElement[]
  /** Focus the editor selection on a stable block id (graph → editor sync). */
  focusBlock(blockId: string): boolean
  /**
   * Show a block as an arrival does: scroll to it and pulse. The keyboard and the caret stay where they are, unless
   * `caret` asks for them there. For a block that is folded away, the nearest one above it that can be seen, and never
   * the caret. False when there is nothing to show: no such block, or the editor is zoomed into another part.
   */
  revealBlock(blockId: string, options?: { readonly caret?: boolean }): boolean
  /** The document's headings in order, for table-of-contents style navigation. */
  getHeadings(): LiveHeadingOutlineEntry[]
  /** The topmost-in-view heading's block id, or null (no headings / not scrolled to one yet). */
  getCurrentHeadingId(): string | null
  /** Run one of the outliner's structural commands (collapse/zoom/move/select). */
  runOutlinerCommand(command: LiveOutlinerCommand): void
  destroy(): void
}

/** How long the block that someone arrived at is highlighted. */
const ARRIVAL_PULSE_MS = 950

/** Re-exported so consumers can name what `getJSON()` returns without importing the collab plane. */
export type { LiveDocumentJSON }

/**
 * One content-change notification (W14.1(b)). `json` is the document AT THE
 * MOMENT the notification fired — carried, not merely pullable, so a consumer
 * cannot accidentally read a newer document than the one it was told about and
 * then attribute the newer bytes to the older event.
 *
 * `json` is `null` only for the "the pane no longer has a live body" edge (the
 * editor was torn down while subscribers remained). `reason` is the structural
 * trigger that ultimately produced the change; it is diagnostic, not a
 * contract — content-equality, not the reason, decides whether a notification
 * fires at all.
 */
export interface EditorContentChange {
  readonly json: LiveDocumentJSON | null
  readonly reason: EditorContentChangeReason
}

/**
 * The structure-change reasons, plus `'teardown'` — the one trigger that has no
 * structure-change counterpart because there is no longer an editor to describe.
 */
export type EditorContentChangeReason = EditorStructureChangeDetail['reason'] | 'teardown'

export interface EditorContentSubscribeOptions {
  /**
   * Trailing debounce window in ms (default 250). 0 still coalesces every
   * change made within one task, because the notification is scheduled on a
   * timer rather than delivered inline from the ProseMirror transaction.
   */
  readonly debounceMs?: number
}

/** Internal per-listener bookkeeping for `ShEditorHost.onDocumentContentChanged`. */
interface EditorContentSubscription {
  readonly listener: (change: EditorContentChange) => void
  readonly debounceMs: number
  timer: ReturnType<typeof setTimeout> | null
  /** Content signature last DELIVERED to this listener (baseline at subscribe time). */
  signature: string
  /** The reason of the most recent trigger inside the pending window. */
  pendingReason: EditorContentChangeReason
}

export type LiveOutlinerCommand =
  | 'toggleCollapse'
  | 'collapseAll'
  | 'expandAll'
  | 'moveUp'
  | 'moveDown'
  | 'selectParent'
  | 'selectAll'
  | 'zoomIn'
  | 'zoomOut'

/** Opaque viewport geometry projected from ProseMirror without exposing EditorView. */
export interface EditorOverlayAnchorRect {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

export interface LiveZoteroPromotion {
  readonly text: string
  readonly comment?: string | null
  readonly artifactId: string
  readonly zoteroKey: string
  readonly citation: string
}

export interface LiveZoteroPromotionResult {
  readonly applied: boolean
  readonly blockId: string | null
}

/** Plain controlled chapter projection for the shell-owned original reader. */
export interface EditorOriginalFileChapter {
  readonly id: string
  readonly title: string
  readonly href?: string | null
  readonly src?: string | null
  readonly srcdoc?: string | null
  readonly text?: string | null
}

/** Captured from this live editor, never inferred from a filename or viewer URL. */
export interface EditorPdfSourceLocation {
  readonly blockId: string
  readonly rawAnchor: unknown
  readonly text: string
  readonly pageNumber: number | null
}

export interface EditorOriginalPdfPage {
  readonly pageNumber: number
  readonly width: number
  readonly height: number
  readonly imageUrl: string
  readonly rectangles: readonly { left: number; top: number; width: number; height: number }[]
}

export interface EditorPdfSourceMapping {
  readonly status: 'mapped' | 'edited' | 'unmapped' | 'invalid' | 'unsupported' | 'source-mismatch'
  readonly message: string
  readonly pages: readonly number[]
}

/**
 * A comment or highlight of the document, shown over its original. Comments and
 * highlights are anchored by their quoted text; `anchor` says whether that text
 * was found in the original (`chapterId` names the EPUB chapter it is in).
 */
export interface EditorOriginalFileAnnotation {
  readonly id: string
  readonly label?: string | null
  readonly quote?: string | null
  readonly pageNumber?: number | null
  readonly sourceRef?: string | null
  readonly kind?: 'comment' | 'highlight' | null
  /** The comment's own words. */
  readonly body?: string | null
  readonly author?: string | null
  readonly chapterId?: string | null
  readonly chapterTitle?: string | null
  readonly anchor?: 'found' | 'not-found' | null
}

/**
 * Shell-owned original-file state reflected into the persistent editor host.
 * Auth, fetch, Blob/object-URL lifetime, and downloads remain outside runtime.
 */
export interface EditorOriginalFileView {
  readonly available: boolean
  readonly active: boolean
  readonly status: 'idle' | 'loading' | 'ready' | 'empty' | 'error' | 'unavailable'
  readonly graphId: string
  readonly documentId: string
  readonly title: string
  readonly filename: string
  readonly fileType: string
  readonly mimeType: string
  readonly src: string
  readonly srcdoc: string
  readonly text: string
  readonly error: string
  readonly selectedChapterId: string
  readonly downloadable: boolean
  readonly externalOpenable: boolean
  readonly chapters: readonly EditorOriginalFileChapter[]
  readonly pdfPages?: readonly EditorOriginalPdfPage[]
  readonly pdfPageCount?: number
  readonly pdfPageNumber?: number
  readonly pdfSourceMapping?: EditorPdfSourceMapping | null
  readonly annotations: readonly EditorOriginalFileAnnotation[]
  /**
   * `display`: the document's comments and highlights are drawn over the original (an EPUB), and new ones are
   * still made in Document View. `unavailable`: none are shown here. Either way the UI says so.
   */
  readonly annotationSupport: 'unavailable' | 'display'
  /**
   * The Reader's input, when the shell has the Reader (`<mn-reader>`, defined by the app): opaque here, it is the
   * PDF's bytes or the parsed book. Present: the original opens in the Reader instead of the original viewer.
   */
  readonly reader?: unknown
  /** The annotations the Reader draws (opaque here; the app's Reader types them). */
  readonly readerAnnotations?: readonly unknown[]
  /** May this person highlight and write notes on the original? */
  readonly readerCanAnnotate?: boolean
  /** The comments sidebar, where the Reader's notes and highlights are listed, is open. */
  readonly readerNotesOpen?: boolean
  /**
   * The shell has the Reader's bar (`<mn-reader-bar>`): a read-only document with an original shows it, in Text as in
   * Original, so the two views have one bar with the Original / Text control at one place.
   */
  readonly readerBar?: boolean
  /** The work's own title and author (the PDF's metadata, the book's package), when the Reader has read them. */
  readonly readerMeta?: { readonly title: string; readonly author: string } | null
  /** Reading a scan's text: offered, running (with pages done), failed, or not set up (opaque here; the Reader's). */
  readonly readerScan?: unknown
}

/** Shell-owned access state for the open document. */
export interface EditorDocumentAccess {
  readonly readOnly: boolean
  /** False hides "Make Editable" (a visitor of a public Sophia cannot take a document over). Default true. */
  readonly makeEditable?: boolean
  /** The read-only badge's words, when the shell has better ones than "View Only". */
  readonly readOnlyLabel?: string | null
  readonly makeEditableStatus?: 'idle' | 'saving' | 'error'
  readonly makeEditableError?: string | null
  /**
   * Whether this session may replace the graph-shared human salience rating.
   * This is distinct from document editability: imported source text may be
   * read-only while graph Editors can still curate its salience.
   */
  readonly salienceWritable?: boolean
  readonly salienceWriteReason?: string | null
}

export interface ZoomChangeDetail extends LiveZoomSnapshot {}

export interface EditorBlockFocusRequest {
  readonly blockId: string
  readonly token: number
  readonly durationMs?: number
}

export interface BlockWireRequestDetail {
  readonly graphId: string | null
  readonly documentId: string | null
  readonly blockId: string
  readonly clientX: number
  readonly clientY: number
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
}

export interface BlockWireMenuRequestDetail extends BlockWireRequestDetail {
  readonly wires: readonly WireSummary[]
}

export interface WireRadialContextBlock {
  readonly id: string
  readonly type?: string
  readonly level?: number | null
  readonly text: string
  readonly isTarget?: boolean
}

export interface WireRadialContextData {
  readonly mode?: string
  readonly title?: string | null
  readonly blocks: readonly WireRadialContextBlock[]
}

export type WireRadialContextState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message?: string }
  | { readonly status: 'ready'; readonly data: WireRadialContextData }

export type WireRadialContextMap =
  | ReadonlyMap<string, WireRadialContextState>
  | Readonly<Record<string, WireRadialContextState>>

interface WireRadialNavigateDetail {
  readonly wireId: string
  readonly graphId: string
  readonly documentId: string
  readonly blockId?: string
}

interface WireRadialSuggestionDetail {
  readonly docId: string
  readonly blockId: string | null
}

type EditorImageSize = 'small' | 'medium' | 'large'

function imageFiles(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter(file => file.type.startsWith('image/'))
}

const SCHEDULED_TAG_NAMES = new Set(['event', 'todo'])

export interface EditorImageInsert {
  readonly src: string
  readonly alt?: string
  readonly title?: string
  readonly size?: EditorImageSize
}

/** With a file (pasted or dropped), uploads it; without one, asks for it first. */
export type EditorImageInserter = (file?: File) =>
  | EditorImageInsert
  | Promise<EditorImageInsert | null>
  | null

export type EditorFootnoteInserter = () => string | Promise<string | null> | null

export interface EditorCommentInsertRequest {
  readonly selectedText: string
  readonly from: number
  readonly to: number
}

export interface EditorCommentInsert {
  readonly commentId: string
}

export interface EditorCommentInsertedDetail extends EditorCommentInsertRequest {
  readonly commentId: string
}

export type EditorCommentInserter = (
  request: EditorCommentInsertRequest,
) => string | EditorCommentInsert | Promise<string | EditorCommentInsert | null> | null

type TextAlignment = 'left' | 'center' | 'right'
type HeadingLevel = 0 | 1 | 2 | 3
type BlockToolbarValue =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock'

interface EditorFormatState {
  readonly bold: boolean
  readonly italic: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly highlight: boolean
  readonly fontFamily: string
  readonly fontSize: string
  readonly textAlign: TextAlignment
  readonly headingLevel: HeadingLevel
  readonly blockType: BlockToolbarValue
  readonly inTable: boolean
}

interface EditorToolbarFormatDetail {
  readonly command: 'bold' | 'italic' | 'strike' | 'code' | 'highlight'
}

interface EditorToolbarHistoryDetail {
  readonly command: 'undo' | 'redo'
}

interface EditorToolbarBlockTypeDetail {
  readonly blockType: BlockToolbarValue
}

interface EditorToolbarAlignDetail {
  readonly alignment: TextAlignment
}

interface EditorToolbarTextChangeDetail {
  readonly value: string
}

interface EditorToolbarTextStyleDetail {
  readonly value: string
}

interface EditorToolbarModifierDetail {
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
}

interface EditorToolbarKeyboardDetail {
  readonly keyboardEvent: KeyboardEvent
}

interface EditorInputDialogOptions {
  readonly title: string
  readonly message?: string
  readonly value?: string
  readonly placeholder?: string
  readonly confirmText?: string
}

interface EditorInputDialogConfirmDetail {
  readonly value: string
}

function defaultFormatState(): EditorFormatState {
  return {
    bold: false,
    italic: false,
    strike: false,
    code: false,
    highlight: false,
    fontFamily: '',
    fontSize: '',
    textAlign: 'left',
    headingLevel: 0,
    blockType: 'paragraph',
    inTable: false,
  }
}

function sameFormatState(a: EditorFormatState, b: EditorFormatState): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strike === b.strike &&
    a.code === b.code &&
    a.highlight === b.highlight &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.textAlign === b.textAlign &&
    a.headingLevel === b.headingLevel &&
    a.blockType === b.blockType &&
    a.inTable === b.inTable
  )
}

/**
 * The minimal structural shape of the REAL TipTap Editor the collab plane returns,
 * as the host needs it — WITHOUT importing @tiptap/core (forbidden in the island host).
 * The host holds the real Editor in `_editor` (so the existing `_editor.commands` test
 * probes keep working) and projects the narrow public LiveEditorHandle from it.
 */
interface RawLiveEditor {
  readonly isEmpty?: boolean
  readonly state: {
    readonly doc?: RawDocNode
    readonly tr?: RawTransaction
    readonly selection: RawSelection
  }
  readonly view?: {
    focus(): void
    nodeDOM(pos: number): Node | null
    dispatch(tr: RawTransaction): void
    readonly dom: HTMLElement
    posAtDOM(node: Node, offset: number, bias?: number): number
    coordsAtPos?(pos: number, side?: number): EditorOverlayAnchorRect
    posAtCoords?(at: { readonly left: number; readonly top: number }): { readonly pos: number } | null
  }
  readonly storage: {
    readonly search?: {
      readonly results?: readonly unknown[]
      readonly currentIndex?: number
    }
  }
  getText(): string
  getJSON(): LiveDocumentJSON
  setEditable(editable: boolean): void
  getAttributes(typeOrName: string): Record<string, unknown>
  isActive(typeOrName: string, attributes?: Record<string, unknown>): boolean
  destroy(): void
  on(event: 'transaction' | 'selectionUpdate' | 'focus', cb: () => void): void
  off(event: 'transaction' | 'selectionUpdate' | 'focus', cb: () => void): void
  readonly commands: {
    increaseIndent(): boolean
    decreaseIndent(): boolean
    focus(): boolean
    setTextSelection(position: number | { from: number; to: number }): boolean
    toggleBold(): boolean
    toggleItalic(): boolean
    toggleStrike(): boolean
    toggleCode(): boolean
    toggleHighlight(): boolean
    undo(): boolean
    redo(): boolean
    setFontFamily(fontFamily: string): boolean
    unsetFontFamily(): boolean
    setFontSize(fontSize: string): boolean
    unsetFontSize(): boolean
    setParagraph(): boolean
    setContent(content: unknown): boolean
    deleteRange(range: { from: number; to: number }): boolean
    unsetAllMarks(): boolean
    toggleHeading(attrs: { level: 1 | 2 | 3 }): boolean
    toggleBulletItem(): boolean
    toggleOrderedItem(): boolean
    toggleTaskItem(): boolean
    toggleBlockquote(): boolean
    toggleCodeBlock(): boolean
    toggleCollapse(): boolean
    collapseAll(): boolean
    expandAll(): boolean
    moveBlockUp(): boolean
    moveBlockDown(): boolean
    selectParentBlock(): boolean
    selectAllBlocks(): boolean
    setTextAlign(alignment: TextAlignment): boolean
    insertTable(options: { rows: number; cols: number; withHeaderRow: boolean }): boolean
    deleteTable(): boolean
    setHorizontalRule(): boolean
    insertQueryBlock(): boolean
    insertObjectEmbed(attrs: { readonly iri: string; readonly graphId?: string | null; readonly slot?: 'inline' | 'card' | 'pane'; readonly label?: string; readonly classLabel?: string }): boolean
    insertBlockMath(src: string): boolean
    insertImage(attrs: EditorImageInsert): boolean
    insertFootnote(attrs: { content: string }): boolean
    setComment(attrs: { commentId: string }): boolean
    setSearchTerm(searchTerm: string, caseSensitive?: boolean): boolean
    clearSearch(): boolean
    nextSearchResult(): boolean
    prevSearchResult(): boolean
    replaceCurrentSearchResult(replaceWith: string): boolean
    replaceAllSearchResults(replaceWith: string): boolean
    updateMarginGloss(outgoing: readonly WireSummary[], incoming: readonly WireSummary[]): boolean
    insertWikiLink(attrs: LiveWikiLinkAttrs): boolean
    insertCitation(attrs: LiveCitationAttrs): boolean
    insertContentAt(range: { from: number; to: number }, value: unknown): boolean
    toggleCollapseAt(pos: number): boolean
    zoomIntoCurrent(): boolean
    zoomIntoBlock(blockId: string): boolean
    zoomToAncestor(blockId: string): boolean
    zoomOut(): boolean
  }
  chain(): RawLiveEditorChain
}

interface RawResolvedPos {
  readonly depth: number
  node(depth: number): RawDocNode
}

interface RawSelection {
  readonly $from: RawResolvedPos
  readonly from?: number
  readonly empty?: boolean
  readonly node?: { readonly attrs?: Record<string, unknown> }
}

interface ShadowCaretPoint {
  readonly offsetNode: Node
  readonly offset: number
}

interface ShadowCaretDocument {
  caretPositionFromPoint?: (
    x: number,
    y: number,
    options?: { readonly shadowRoots?: readonly ShadowRoot[] },
  ) => ShadowCaretPoint | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

/** Blocks whose content is a run of text, for "click right of the last line". */
const TEXT_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6'

const EDITOR_CARET_BLOCKED_SELECTOR = [
  'button',
  'input',
  'select',
  'textarea',
  '[contenteditable="false"]',
  '[data-node-view-wrapper]',
  '.block-drag-handle',
  '.outliner-fold-button',
  '.code-copy-btn',
].join(',')

interface RawLiveEditorChain {
  focus(position?: 'start' | 'end' | number): RawLiveEditorChain
  insertContent(value: unknown): RawLiveEditorChain
  insertCitation(attrs: LiveCitationAttrs): RawLiveEditorChain
  run(): boolean
}

interface RawMarkType {
  readonly name?: string
}

interface RawMark {
  readonly type?: RawMarkType
  readonly attrs?: Record<string, unknown>
}

interface RawDocNode {
  readonly type?: { readonly name: string }
  readonly attrs?: Record<string, unknown>
  readonly nodeSize?: number
  readonly textContent?: string
  readonly marks?: readonly RawMark[]
  descendants(cb: (node: RawDocNode, pos: number) => boolean | void): void
}

interface RawTransaction {
  readonly docChanged?: boolean
  removeMark(from: number, to: number, mark: RawMark | RawMarkType): RawTransaction
  setNodeMarkup(
    pos: number,
    type: unknown,
    attrs: Record<string, unknown>,
    marks?: unknown,
  ): RawTransaction
}

/** The four float vars the host writes — relative to `.main`. */
export interface EditorHostVars {
  readonly '--editor-x': string
  readonly '--editor-y': string
  readonly '--editor-w': string
  readonly '--editor-h': string
}

/**
 * Compute the host's float position from the anchor box and the `.main` frame.
 * PURE: rects in, the four CSS vars out — relative to `.main`.
 *
 * R-FIXED-CB: this returns ONLY --editor-x/y/w/h. It NEVER returns any
 * containing-block-establishing property (transform/filter/clip-path/
 * backdrop-filter/will-change/contain/perspective/mask). The forbidden-prop
 * guard test asserts this against both this function's output AND the host's
 * template strings.
 */
export function computeHostVars(
  anchorRect: { left: number; top: number; width: number; height: number },
  mainRect: { left: number; top: number },
): EditorHostVars {
  return {
    '--editor-x': `${anchorRect.left - mainRect.left}px`,
    '--editor-y': `${anchorRect.top - mainRect.top}px`,
    '--editor-w': `${anchorRect.width}px`,
    '--editor-h': `${anchorRect.height}px`,
  }
}

/** The id of the empty position anchor the arm emits (garden-reference token). */
const ANCHOR_ID = 'mn-main-editor'

/**
 * <sh-editor-host> — the one live editor node. Subscribes to its injected
 * EditorHostBinding and renders the honest labelled placeholder. Owns its float
 * position via computeHostVars on updated()/ResizeObserver. NEVER stamps faked
 * editor content.
 */
@customElement('sh-editor-host')
export class ShEditorHost extends LitElement {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${collaborationCursorStyles}
    ${editorSemanticStyles}
    :host {
      /* Float over the measured anchor box. ONLY the four vars position it;
         no containing-block-establishing property here (R-FIXED-CB). */
      position: absolute;
      left: var(--editor-x, 0px);
      top: var(--editor-y, 0px);
      width: var(--editor-w, 100%);
      height: var(--editor-h, 100%);
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
    }
    :host([hidden]) { display: none !important; }
    :host([layout-mode='contained']) {
      position: absolute;
      left: 0;
      top: 0;
      width: 100%;
      height: 100%;
    }
    .placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      padding: 1rem;
      color: var(--sh-muted, #888);
      font: italic 0.9rem/1.4 system-ui, sans-serif;
      text-align: center;
    }
    .doc-ref {
      display: block;
      margin-top: 0.5rem;
      font-style: normal;
      font-size: 0.8rem;
      opacity: 0.7;
    }
    /* The live editor mount target — fills the float box. It may anchor purely
       decorative absolute furniture, but never establishes a fixed containing
       block (R-FIXED-CB stays honored). */
    .editor-mount {
      position: relative;
      container: editor-sheet / inline-size;
      width: 100%;
      height: 100%;
      min-height: 0;
      flex: 1 1 auto;
      box-sizing: border-box;
      overflow: auto;
      background-color: var(--mn-editor-canvas-surface, var(--mn-color-surface-canvas, var(--mn-color-surface-base, #fffdf8)));
      background-image: var(--mn-editor-canvas-image, var(--mn-atmosphere, none));
      color: var(--mn-color-text-primary, #1f2933);
      /* Appearance > Editor font and Text size set --mn-editor-font and
         --mn-editor-text-scale on the root. They reach only the document:
         the app's own chrome keeps the skin's faces and sizes. */
      font: calc(var(--mn-text-base, 16px) * var(--mn-editor-text-scale, 1)) / var(--mn-editor-line-height, var(--mn-leading-prose, 1.72))
        var(--mn-editor-font, var(--mn-font-prose, Georgia, 'Times New Roman', serif));
      scrollbar-color: var(--mn-color-border-strong, #b8c0b9) transparent;
      scrollbar-width: thin;
    }
    ${linkedReferenceStyles}
    .editor-mount::-webkit-scrollbar {
      width: 8px;
    }
    .editor-mount::-webkit-scrollbar-track {
      background: transparent;
    }
    .editor-mount::-webkit-scrollbar-thumb {
      border-radius: var(--mn-radius-full, 999px);
      background: var(--mn-color-border-strong, #b8c0b9);
    }
    .editor-mount::before {
      content: var(--mn-editor-ruler-labels, '');
      position: sticky;
      top: 0;
      z-index: 3;
      display: var(--mn-editor-ruler-display, none);
      width: var(--mn-editor-sheet-width, min(100%, 880px));
      height: 24px;
      margin: 0 auto;
      border: 1px solid var(--mn-editor-ruler-edge, var(--mn-color-border-subtle, transparent));
      border-top: 0;
      box-sizing: border-box;
      background:
        var(--mn-editor-ruler-margin-mask, linear-gradient(transparent, transparent)),
        repeating-linear-gradient(
          to right,
          transparent 0 11px,
          var(--mn-editor-ruler-tick, rgba(70, 65, 57, 0.28)) 11px 12px
        ),
        linear-gradient(to bottom, rgba(255, 255, 255, 0.55), transparent),
        var(--mn-editor-ruler-bg, var(--mn-color-surface-chrome, #ece9e1));
      box-shadow: var(--mn-shadow-xs, none);
      color: var(--mn-editor-ruler-label-color, transparent);
      font: 9px/21px Tahoma, Arial, sans-serif;
      letter-spacing: 0;
      overflow: hidden;
      text-align: center;
      white-space: pre;
      pointer-events: none;
    }
    .editor-mount::after {
      content: '';
      position: absolute;
      top: 60px;
      left: max(0px, calc(50% - 432px));
      z-index: 2;
      display: var(--mn-editor-vertical-ruler-display, none);
      width: 24px;
      height: 1056px;
      border: 1px solid var(--mn-editor-ruler-edge, #73777e);
      border-right: 0;
      box-sizing: border-box;
      background:
        linear-gradient(
          to bottom,
          rgba(90, 95, 104, 0.30) 0 96px,
          transparent 96px calc(100% - 96px),
          rgba(90, 95, 104, 0.30) calc(100% - 96px) 100%
        ),
        repeating-linear-gradient(
          to bottom,
          transparent 0 11px,
          var(--mn-editor-ruler-tick, rgba(47, 51, 58, 0.48)) 11px 12px
        ),
        linear-gradient(to right, rgba(255, 255, 255, 0.5), transparent),
        var(--mn-editor-ruler-bg, #d6d8dc);
      box-shadow: inset -1px 0 rgba(255, 255, 255, 0.55), var(--mn-shadow-xs, none);
      pointer-events: none;
    }
    .editor-mount[hidden],
    mn-editor-toolbar[hidden],
    mn-reader-bar[hidden],
    .original-file-view[hidden] {
      display: none !important;
    }
    .reader-text-bar-slot { display: contents; }
    /* The Contents panel of the Text view: under the bar, beside the page (the page makes room for it). */
    .reader-contents { position: absolute; left: 0; top: var(--rd-bar-h, 44px); bottom: 0; width: 248px; z-index: 3; }
    :host([data-reader-contents]) .editor-mount { margin-left: 248px; width: calc(100% - 248px); }
    .original-file-view {
      display: flex;
      width: 100%;
      min-width: 0;
      min-height: 0;
      flex: 1 1 auto;
      overflow: hidden;
      background: var(--mn-color-surface-base, #fff);
    }
    .original-file-view mn-reader,
    .original-file-view mn-original-viewer {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
    }
    /* Visual wire mode — when install-wire-mode applies the wire-mode-active
       attribute on this host, every cursor in the editor surface (ProseMirror
       and its descendants) flips to crosshair. The runtime subscribes to
       contract.wireMode and toggles the attribute on enter/exit. Prod uses a
       body-class cascade; shrubbery's editor lives in shadow DOM so the body
       cascade does not reach ProseMirror's cursor:text rule — the host
       attribute + :host rule is the in-shadow analog (option C from the
       2026-06-27 design decision). */
    :host([wire-mode-active]) .editor-mount,
    :host([wire-mode-active]) .editor-mount * {
      cursor: crosshair !important;
    }
    .editor-mount .ProseMirror {
      width: var(--mn-editor-sheet-width, min(100%, 880px));
      min-height: var(--mn-editor-sheet-min-height, 100%);
      margin: var(--mn-editor-sheet-margin, 0 auto);
      box-sizing: border-box;
      padding: var(--mn-editor-sheet-padding, var(--mn-space-12, 3rem) var(--mn-space-12, 3rem) var(--mn-space-16, 4rem));
      border: var(--mn-editor-sheet-border, 1px solid var(--mn-color-border-subtle, transparent));
      border-radius: var(--mn-editor-sheet-radius, 0);
      background: var(--mn-editor-sheet-surface, var(--mn-color-surface-editor, #fffdf8));
      box-shadow: var(--mn-editor-sheet-shadow, var(--mn-shadow-xs, none));
      color: var(--mn-editor-sheet-ink, var(--mn-color-text-primary, #1f2933));
      outline: none;
      white-space: pre-wrap;
      word-break: break-word;
      counter-reset: footnote;
    }

    /* Split views have a desktop toolbar even when the page is narrower
       than a phone. Trim only the blank edges of the continuous canvas.
       The text column and the two gutter hit targets move together. */
    @media (min-width: 761px) and (pointer: fine) {
      @container editor-sheet (max-width: 900px) {
        :host(:not([editor-material])) .editor-mount .ProseMirror {
          padding-inline: clamp(12px, 8cqi - 24px, var(--mn-space-12, 3rem));
          padding-top: clamp(20px, 8cqi - 24px, var(--mn-space-12, 3rem));
        }
      }
      /* Side-by-side panes can leave only 200px for the heading text.
         Keep the first line aligned with the gutter, and apply the
         user's text scale after adjusting to the available width. */
      @container editor-sheet (max-width: 520px) {
        :host(:not([editor-material])) .editor-mount .ProseMirror > :is(h1, h2, h3):not(.outliner-zoom-root) {
          padding-bottom: var(--mn-space-1, 0.25rem);
          padding-right: var(--mn-space-1, 0.25rem);
        }
        :host(:not([editor-material])) .editor-mount .ProseMirror > h1:not(.outliner-zoom-root) {
          font-size: calc(min(var(--mn-text-3xl, 1.875rem), max(1.25rem, 0.5rem + 4.5cqi)) * var(--mn-editor-text-scale, 1));
        }
        :host(:not([editor-material])) .editor-mount .ProseMirror > h2:not(.outliner-zoom-root) {
          font-size: calc(min(var(--mn-text-2xl, 1.5rem), max(1.125rem, 0.625rem + 2.75cqi)) * var(--mn-editor-text-scale, 1));
        }
        :host(:not([editor-material])) .editor-mount .ProseMirror > h3:not(.outliner-zoom-root) {
          font-size: calc(min(var(--mn-text-xl, 1.25rem), max(1.0625rem, 0.8125rem + 1.4cqi)) * var(--mn-editor-text-scale, 1));
        }
      }
    }

    /* Zen mode (the shell's view.zen): the page alone, without the toolbar. */
    :host([zen]) mn-editor-toolbar {
      display: none;
    }
    :host([zen]) mn-reader-bar[data-reader-text-bar],
    :host([zen]) .reader-contents {
      display: none;
    }

    @media (min-width: 761px) {
      :host([editor-material='paper']) .editor-mount .ProseMirror,
      :host([editor-material='classic-word']) .editor-mount .ProseMirror {
        color-scheme: light;
        --mn-color-surface-base: var(--mn-editor-sheet-surface, #fffdf8);
        --mn-color-surface-editor: var(--mn-editor-sheet-surface, #fffdf8);
        --mn-color-surface-raised: #fffefa;
        --mn-color-surface-elevated: #fffefa;
        --mn-color-surface-overlay: #fffefa;
        --mn-color-surface-subtle: #f7f5f0;
        --mn-color-surface-warm: #faf6ec;
        --mn-color-surface-sunken: #eeeae2;
        --mn-color-surface-code: #f3f1ec; /* the sheet is light at night too; the skin's code ground may not be */
        --mn-color-surface-hover: var(--mn-editor-sheet-hover, rgba(79, 134, 107, 0.065));
        --mn-color-surface-active: rgb(var(--mn-editor-paper-accent-ch, 55 109 87) / 0.11);
        --mn-color-surface-accent: var(--mn-editor-paper-accent-soft, #eff6f2);
        --mn-color-surface-accent-subtle: rgb(var(--mn-editor-paper-accent-ch, 55 109 87) / 0.08);
        --mn-color-text-primary: var(--mn-editor-sheet-ink, #292723);
        --mn-color-text-secondary: var(--mn-editor-sheet-secondary, #5a564f);
        --mn-color-text-tertiary: var(--mn-editor-sheet-tertiary, #716c64);
        --mn-color-text-muted: var(--mn-editor-sheet-tertiary, #716c64);
        --mn-color-text-title: var(--mn-editor-sheet-title, #11110f);
        --mn-color-text-quiet: var(--mn-editor-sheet-tertiary, #716c64);
        --mn-color-text-accent: var(--mn-editor-paper-accent, #376d57);
        --mn-color-text-accent-strong: var(--mn-editor-paper-accent-hover, #2b5846);
        --mn-color-text-on-accent: #fbfaf6;
        --mn-color-border-subtle: rgba(79, 72, 62, 0.12);
        --mn-color-border-default: #dfdad0;
        --mn-color-border-strong: #9d978d;
        --mn-color-border-accent: var(--mn-editor-paper-accent, #376d57);
        --mn-color-border-focus: var(--mn-editor-paper-accent, #376d57);
        --mn-color-accent: var(--mn-editor-paper-accent, #376d57);
        --mn-color-accent-hover: var(--mn-editor-paper-accent-hover, #2b5846);
        --mn-color-accent-active: var(--mn-editor-paper-accent-hover, #2b5846);
        --mn-color-accent-ch: var(--mn-editor-paper-accent-ch, 55 109 87);
        --mn-focus-ring-color: var(--mn-editor-paper-accent, #376d57);
      }
      /* Chromium's automatic dark-color adjustment can repaint the literal
         #fff Classic Word page black while computed styles continue to report
         white. This optional physical-page mode owns an exact light sheet, so
         opt that sheet (and only that sheet) out of the UA repaint. */
      :host([editor-material='classic-word']) .editor-mount .ProseMirror {
        forced-color-adjust: none;
      }
      :host([editor-material='classic-word']) mn-editor-toolbar {
        --mn-color-surface-base: var(--mn-editor-word-toolbar-surface, #dddfe3);
        --mn-color-surface-subtle: var(--mn-editor-word-toolbar-subtle, #cfd2d8);
        --mn-color-surface-hover: var(--mn-editor-word-toolbar-hover, #f8f8f7);
        --mn-color-text-primary: var(--mn-editor-word-toolbar-ink, #252932);
        --mn-color-text-secondary: #343944;
        --mn-color-text-tertiary: #515762;
        --mn-color-text-muted: #515762;
        --mn-color-border-subtle: var(--mn-editor-word-toolbar-border, #8b9098);
        --mn-color-border-default: var(--mn-editor-word-toolbar-border, #8b9098);
        --mn-radius-control: 2px;
        --mn-toolbar-group-rule: 1px solid #a6aab1;
        color-scheme: light;
        forced-color-adjust: none;
        font-family: Tahoma, Arial, sans-serif;
        box-shadow:
          inset 0 3px 0 var(--mn-editor-paper-accent, #376d57),
          inset 0 -1px rgba(255, 255, 255, 0.62);
      }
    }
    /* Hotdog Stand's page is a Window — Window Text on Window — not a silver panel with a paper
       on it. The page's descendants read the SHARED roles (title, link, muted, code, hover, rules),
       so without a re-scope a black heading sits over white paragraphs on a red page. The skin names
       the page's colours as --mn-editor-sheet-* roles; this block — keyed the way the physical-page
       materials are, by a host attribute (editor-skin, beside editor-material) and not :host-context —
       makes every shared role inside the
       page answer from them. Continuous material only: paper and classic-word keep their own block
       above, and never see this one. */
    :host([editor-skin='hotdog-stand']:not([editor-material])) .editor-mount .ProseMirror {
      --mn-color-surface-base: var(--mn-editor-sheet-surface);
      --mn-color-surface-editor: var(--mn-editor-sheet-surface);
      --mn-color-surface-raised: var(--mn-editor-sheet-raised);
      --mn-color-surface-elevated: var(--mn-editor-sheet-raised);
      --mn-color-surface-overlay: var(--mn-editor-sheet-raised);
      --mn-color-surface-subtle: var(--mn-editor-sheet-sunken);
      --mn-color-surface-warm: var(--mn-editor-sheet-sunken);
      --mn-color-surface-sunken: var(--mn-editor-sheet-sunken);
      --mn-color-surface-code: var(--mn-editor-sheet-sunken);
      --mn-color-surface-hover: var(--mn-editor-sheet-hover);
      --mn-color-surface-active: var(--mn-editor-sheet-wash);
      --mn-color-surface-accent: var(--mn-editor-sheet-wash);
      --mn-color-surface-accent-subtle: var(--mn-editor-sheet-wash);
      --mn-color-surface-accent-strong: var(--mn-editor-sheet-wash);
      --mn-color-text-primary: var(--mn-editor-sheet-ink);
      --mn-color-text-secondary: var(--mn-editor-sheet-secondary);
      --mn-color-text-tertiary: var(--mn-editor-sheet-tertiary);
      --mn-color-text-muted: var(--mn-editor-sheet-tertiary);
      --mn-color-text-quiet: var(--mn-editor-sheet-tertiary);
      --mn-color-text-title: var(--mn-editor-sheet-title);
      --mn-color-text-link: var(--mn-editor-sheet-link);
      --mn-color-text-link-hover: var(--mn-editor-sheet-link-hover);
      --mn-color-text-accent: var(--mn-editor-sheet-accent);
      --mn-color-text-accent-strong: var(--mn-editor-sheet-accent);
      --mn-color-text-on-accent: var(--mn-editor-sheet-on-accent);
      --mn-color-text-success: var(--mn-editor-sheet-accent);
      --mn-color-success-strong: var(--mn-editor-sheet-accent);
      --mn-color-danger-strong: var(--mn-editor-sheet-accent);
      --mn-color-warning-strong: var(--mn-editor-sheet-accent);
      --mn-color-warning-border: var(--mn-editor-sheet-accent);
      --mn-color-warning-surface: var(--mn-editor-sheet-wash);
      --mn-color-warning-surface-strong: var(--mn-editor-sheet-wash);
      --mn-color-search-match: var(--mn-editor-sheet-raised);
      --mn-color-search-current: var(--mn-editor-sheet-sunken);
      --editor-search-ink: var(--mn-editor-sheet-ink);
      --mn-color-border-subtle: var(--mn-editor-sheet-rule);
      --mn-color-border-default: var(--mn-editor-sheet-rule);
      --mn-color-border-strong: var(--mn-editor-sheet-rule);
      --mn-color-border-accent: var(--mn-editor-sheet-accent);
      --mn-color-border-focus: var(--mn-editor-sheet-accent);
      --mn-color-accent: var(--mn-editor-sheet-accent);
      --mn-color-accent-hover: var(--mn-editor-sheet-accent);
      --mn-color-accent-active: var(--mn-editor-sheet-accent);
      --mn-focus-ring-color: var(--mn-editor-sheet-accent);
    }
    :host([editor-skin='hotdog-stand']:not([editor-material])) .editor-mount .ProseMirror a { color: var(--mn-editor-sheet-link); text-decoration: underline; }
    :host([editor-skin='hotdog-stand']:not([editor-material])) .editor-mount .ProseMirror a:hover { color: var(--mn-editor-sheet-link-hover); }
    /* The shared phone rule (further down) runs every page edge to edge with no frame. Hotdog Stand's page is a
       Window on the yellow desk, and Vera asked for the desk to show around it at every width: below 760px it keeps a
       gutter (8px at the sides and the top, 16px at the foot for the frame's offset shadow) and its frame. Keyed to the
       skin's own host attribute, so no other skin's phone layout moves. */
    @media (max-width: 760px) {
      :host([editor-skin='hotdog-stand']:not([editor-material])) .editor-mount .ProseMirror {
        width: calc(100% - 16px);
        min-height: calc(100% - 24px);
        margin: 8px auto 16px;
        border: var(--mn-editor-sheet-border);
        box-shadow: var(--mn-editor-sheet-shadow);
      }
    }
    .editor-mount .ProseMirror > p,
    .editor-mount .ProseMirror > h1,
    .editor-mount .ProseMirror > h2,
    .editor-mount .ProseMirror > h3,
    .editor-mount .ProseMirror > blockquote,
    .editor-mount .ProseMirror > li,
    .editor-mount .ProseMirror > .tableWrapper {
      position: relative;
    }
    /* Only while the whole document is empty: never on a blank line within one. */
    .editor-mount .ProseMirror p.is-editor-empty:first-child::before {
      content: attr(data-placeholder);
      float: left;
      height: 0;
      pointer-events: none;
      color: var(--mn-color-text-muted);
    }
    .editor-mount .ProseMirror > p,
    .editor-mount .ProseMirror > h1,
    .editor-mount .ProseMirror > h2,
    .editor-mount .ProseMirror > h3 {
      /* A transparent border, not a margin, for the space below: WebKit paints
         a multi-block selection into the margins between blocks (see the list
         item rule). !important keeps the background clipped against the
         background shorthand in the hover and selected rules. */
      margin: 0;
      border-bottom: var(--mn-space-1, 0.25rem) solid transparent;
      background-clip: padding-box !important;
      padding: var(--mn-space-1-5, 0.375rem) var(--mn-space-2, 0.5rem)
        var(--mn-space-1-5, 0.375rem) var(--mn-space-8, 2rem);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 6px));
      transition:
        background var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease);
    }
    /* Semantic quote material. StarterKit supplies the blockquote node, but
       its presentation must live inside this Shadow DOM beside the editor. */
    .editor-mount .ProseMirror > blockquote {
      position: relative;
      margin: 0 0 var(--mn-space-1, 0.25rem);
      padding: var(--mn-space-1-5, 0.375rem) var(--mn-space-2, 0.5rem)
        var(--mn-space-1-5, 0.375rem) var(--mn-space-6, 1.5rem);
      border-left: 3px solid var(--mn-color-border-accent, var(--mn-color-accent, #3d7f5f));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 6px));
      color: var(--mn-color-text-secondary, #4b5563);
      font-family: var(--mn-editor-font, var(--mn-font-prose, Georgia, 'Times New Roman', serif));
      font-style: italic;
      line-height: var(--mn-editor-line-height, 1.65);
      transition:
        background var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease);
    }
    .editor-mount .ProseMirror > blockquote:hover {
      background: var(--mn-color-surface-hover, rgba(61, 127, 95, 0.06));
    }
    /* ── Tables ─────────────────────────────────────────────────────────────
       THE WRAPPER IS THE BLOCK, and that is the whole reason this section
       exists. TipTap's Table extension mounts every table inside its own
       <div class="tableWrapper">, so a <table> is NEVER a direct child of
       .ProseMirror. Measured, not assumed — table-dom.test.ts in
       editor-kernel asserts the wrapper and asserts the table is not a child.

       UNCONDITIONAL, and worth stating because the obvious guess is wrong: the
       wrapper is NOT a consequence of resizable: true (base.ts:140). Built
       both ways and compared — wrapper and <colgroup> appear identically with
       resizable on and off. Anyone turning resizing off later must not expect
       these selectors to stop applying.

       Two things followed from nobody knowing that:
         · The one table rule this file had — .ProseMirror > table
           { position: relative } — matched NOTHING. cloud-1's own table CSS
           carries the identical dead selector (document-editor.ts:1922), so
           copying it across would have shipped a second rule that does not
           run. Fixed above by naming the wrapper.
         · A table received none of the left gutter every other block carries
           (> p/> h* pad 2rem for the drag handle and the dot), so it sat
           flush against the edge while the prose sat an inch in.

       Everything here hangs off .tableWrapper; the table selector is a
       DESCENDANT, never a child.

       NO border-radius on the table, deliberately. border-collapse: collapse
       and rounded corners fight each other — the cells are not clipped by the
       table's radius, so the corners square themselves off again and the
       border doubles at the join. cloud-1 papers over this with
       overflow: hidden on the <table>, which is unreliable across browsers.
       A flat 1px frame is the honest version; doing it properly needs
       border-collapse: separate plus per-edge cell borders, which is a
       deliberate pass, not a side effect of this one. */
    .editor-mount .ProseMirror > .tableWrapper {
      margin: 0 0 var(--mn-space-1, 0.25rem);
      padding: var(--mn-space-1-5, 0.375rem) var(--mn-space-2, 0.5rem)
        var(--mn-space-1-5, 0.375rem) var(--mn-space-8, 2rem);
      /* A table wider than the text column scrolls ITSELF. Without this the
         document grows a horizontal scrollbar and every other block starts
         sliding under it. */
      overflow-x: auto;
    }
    .editor-mount .ProseMirror .tableWrapper table {
      width: 100%;
      border: 1px solid var(--mn-color-border-default, #d1d5db);
      border-collapse: collapse;
      font-size: calc(var(--mn-text-sm, 13px) * var(--mn-editor-text-scale, 1));
      table-layout: fixed;
    }
    /* position: relative anchors the resize handle; box-sizing: border-box
       keeps the padding inside the width prosemirror-tables writes onto the
       <col>, so a dragged column lands where the pointer left it.

       No min-width here on purpose. Under table-layout: fixed a cell's own
       min-width is ignored — the <colgroup> carries the minimum instead
       (<col style="min-width: 25px">, present in the rendered DOM either
       way). A min-width on the cell would read like a guard and enforce
       nothing. */
    .editor-mount .ProseMirror .tableWrapper th,
    .editor-mount .ProseMirror .tableWrapper td {
      position: relative;
      box-sizing: border-box;
      padding: var(--mn-space-2, 0.5rem) var(--mn-space-3, 0.75rem);
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      text-align: left;
      vertical-align: top;
    }
    .editor-mount .ProseMirror .tableWrapper th {
      background: var(--mn-color-surface-subtle, #f7f5f0);
      border-bottom: 2px solid var(--mn-color-border-default, #d1d5db);
      color: var(--mn-color-text-primary, #111827);
      font-weight: var(--mn-font-weight-semibold, 600);
    }
    /* Every cell holds a real paragraph node. It is not a direct child of
       .ProseMirror, so it escapes the block padding above — but not the UA's
       default margin, which is what opens a gap over each cell's first line. */
    .editor-mount .ProseMirror .tableWrapper th > p,
    .editor-mount .ProseMirror .tableWrapper td > p {
      margin: 0;
      padding: 0;
    }
    /* prosemirror-tables' OWN class names, applied at INTERACTION time — a
       cell selection and a hovered column edge. Nothing in this tree styled
       either one, so with resizable: true on (base.ts:140) the column drag
       target was invisible and a multi-cell selection gave no feedback at all.

       These two are the one part of this section not confirmed against a
       rendered DOM: both classes appear only mid-gesture, which happy-dom does
       not produce, so they rest on prosemirror-tables' documented names rather
       than on a measurement. Worth a real browser pass before trusting the
       exact geometry below. */
    .editor-mount .ProseMirror .tableWrapper .selectedCell::after {
      content: '';
      position: absolute;
      z-index: 2;
      inset: 0;
      background: var(--mn-color-surface-accent-subtle, rgba(61, 127, 95, 0.12));
      pointer-events: none;
    }
    .editor-mount .ProseMirror .tableWrapper .column-resize-handle {
      position: absolute;
      z-index: 3;
      top: 0;
      right: -2px;
      bottom: 0;
      width: 3px;
      background: var(--mn-color-border-accent, var(--mn-color-accent, #3d7f5f));
      pointer-events: none;
    }
    /* The plugin puts this class on the editable root, not on a cell. */
    .editor-mount .ProseMirror.resize-cursor {
      cursor: col-resize;
    }
    /* THE TABLE'S DRAG HANDLE, which is a genuine mess and is only half fixed
       here. 'table' is in OUTLINER_NODE_TYPES (outliner-tree.ts:27), so
       BlockDnd mints a handle widget for a top-level table like any other
       block — at block.pos + 1, which for a table is inside the table node but
       before its first row. The browser therefore renders that span as a child
       of <tbody>, a sibling of the <tr>s. Invalid table structure, and visible
       in the rendered DOM.

       It is survivable only because the handle is position: absolute, which
       takes it out of the table box model entirely — no anonymous row boxes,
       no phantom cell. Move it back into flow and it WILL misrender.

       Two real defects follow, one fixed here and one not:
         · The reveal list below (> p:hover, > h1:hover, …) never named a
           table, so the handle sat at opacity 0 permanently: a table could be
           dragged, but the grip could not be found. Drag itself works —
           applyDrop moves a table cleanly and the doc stays valid, asserted in
           table-drag.test.ts, which is also the first coverage tables have had
           in block-dnd at all.
         · Where the handle is BORN is still wrong, and belongs to BlockDnd
           rather than to a stylesheet. Fixing it properly means not emitting a
           widget inside the table node.

       The left offset is overridden because this wrapper is both the handle's
       containing block (position: relative, above) AND an overflow-x: auto
       scroller. The shared -1.15rem would put the handle outside the padding
       box, where the scroller clips it and may open a spurious scrollbar. So
       it moves into the wrapper's own left gutter instead, at the offset the
       outliner dots already use. Exact geometry wants a real browser: happy-dom
       computes no layout, so nothing here is screenshot-verified. */
    .editor-mount .ProseMirror > .tableWrapper .block-drag-handle {
      left: var(--mn-space-2, 0.5rem);
      top: calc(var(--mn-space-1-5, 0.375rem) + 0.75rem);
    }
    .editor-mount .ProseMirror > .tableWrapper:hover .block-drag-handle {
      opacity: 0.6;
    }

    /* HOVER IS A POINTER AFFORDANCE, so it goes quiet while you type.
       ProseMirror replaces the block you are editing on every keystroke. The
       replacement is a NEW element: it is born un-hovered, the browser hands
       it :hover on the next hit-test, and the 120ms transition on background
       and box-shadow (see the block rule above) animates the wash back in --
       once per character. Measured with a stationary pointer: 151 visual
       transitions across 241 frames, the background ramping 0 -> 0.02 -> 0.03
       -> 0.043 and collapsing again, over and over. That is the blink.
       Suppressing the TRANSITION alone would only shorten it; the wash would
       still drop out for a frame each time. So the wash itself stands down
       while typing, which is also what it means: you are not pointing at this
       block, you are writing in it. data-typing is cleared by the first
       pointer movement over the editor, so the affordance returns exactly when
       it starts being true again -- no timer, nothing to poll. */
    .editor-mount:not([data-typing]) .ProseMirror > p:hover,
    .editor-mount:not([data-typing]) .ProseMirror > h1:hover,
    .editor-mount:not([data-typing]) .ProseMirror > h2:hover,
    .editor-mount:not([data-typing]) .ProseMirror > h3:hover,
    .editor-mount:not([data-typing]) .ProseMirror > li:hover {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.05));
    }
    .editor-mount .ProseMirror .tts-reading-highlight {
      background: var(--mn-color-surface-accent-subtle, rgba(61, 127, 95, 0.14));
      box-shadow: inset 3px 0 0 var(--mn-color-border-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror h1,
    .editor-mount .ProseMirror h2,
    .editor-mount .ProseMirror h3 {
      color: var(--mn-color-text-title, var(--mn-color-text-primary, #1f2933));
      font-family: var(--mn-editor-font, var(--mn-font-display, var(--mn-font-prose, Georgia, serif)));
      line-height: var(--mn-leading-tight, 1.2);
      letter-spacing: -0.025em;
    }
    .editor-mount .ProseMirror h1 {
      font-size: calc(var(--mn-text-3xl, 1.875rem) * var(--mn-editor-text-scale, 1));
      font-weight: 650;
    }
    .editor-mount .ProseMirror h2 {
      font-size: calc(var(--mn-text-2xl, 1.5rem) * var(--mn-editor-text-scale, 1));
      font-weight: 620;
    }
    .editor-mount .ProseMirror h3 {
      font-size: calc(var(--mn-text-xl, 1.25rem) * var(--mn-editor-text-scale, 1));
      font-weight: 620;
    }
    .editor-mount .ProseMirror .footnote-ref {
      position: relative;
      top: -0.4em;
      display: inline;
      margin: 0 0.1em;
      color: var(--mn-color-text-accent, #3d7f5f);
      font: 500 0.75em/0 var(--mn-font-sans, system-ui, sans-serif);
      vertical-align: baseline;
      cursor: help;
      transition: color 120ms ease;
    }
    .editor-mount .ProseMirror .footnote-ref::before {
      counter-increment: footnote;
      content: '[' counter(footnote) ']';
      position: relative;
      z-index: 1;
    }
    .editor-mount .ProseMirror .footnote-ref:hover,
    .editor-mount .ProseMirror .footnote-ref:focus {
      color: var(--mn-color-text-accent-strong, var(--mn-color-text-accent, #2f6f4f));
      outline: none;
    }
    .editor-mount .ProseMirror .footnote-ref::after {
      content: attr(data-footnote-content);
      position: absolute;
      top: calc(100% + 12px);
      left: 50%;
      z-index: var(--mn-z-popover, 1100);
      box-sizing: border-box;
      width: max-content;
      min-width: 12rem;
      max-width: 20rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--mn-color-border-default, #d0d7de);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 8px));
      background: var(--mn-color-surface-warm, var(--mn-color-surface-base, #fffdf8));
      color: var(--mn-color-text-primary, #1f2933);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-raised, 0 8px 24px rgba(15, 23, 42, 0.16)));
      font: 400 0.875rem/1.5 var(--mn-font-serif, Georgia, serif);
      text-align: left;
      white-space: normal;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transform: translateX(-50%) scale(0.96);
      transform-origin: top center;
      transition: opacity 160ms ease, visibility 160ms ease, transform 160ms ease;
    }
    .editor-mount .ProseMirror .footnote-ref:hover::after,
    .editor-mount .ProseMirror .footnote-ref:focus::after {
      opacity: 1;
      visibility: visible;
      transform: translateX(-50%) scale(1);
    }
    .editor-mount .ProseMirror .mn-citation-chip {
      display: inline;
      margin: 0 0.1em;
      padding: 0.05rem 0.375rem;
      border: 1px solid var(--mn-color-border-accent, #3d7f5f);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: var(--mn-color-surface-accent-subtle, rgba(61, 127, 95, 0.1));
      color: var(--mn-color-text-accent, #2f6f4f);
      font: 500 0.9em/1.35 var(--mn-font-sans, system-ui, sans-serif);
      white-space: nowrap;
      cursor: pointer;
    }
    .editor-mount .ProseMirror .mn-citation-chip:hover,
    .editor-mount .ProseMirror .mn-citation-chip.ProseMirror-selectednode,
    .editor-mount .ProseMirror .mn-citation-chip:focus-visible {
      background: var(--mn-color-surface-accent, rgba(61, 127, 95, 0.16));
      outline: 2px solid color-mix(in srgb, var(--mn-color-border-accent, #3d7f5f) 28%, transparent);
      outline-offset: 1px;
    }
    .editor-mount .ProseMirror mn-calendar-event[data-calendar-event] {
      display: grid;
      grid-template-columns: minmax(5.5rem, auto) 1fr;
      gap: 0.125rem 0.75rem;
      align-items: baseline;
      margin: 0.75rem 0;
      padding: 0.5rem 0.75rem;
      border-left: 3px solid var(--mn-color-border-accent, #3d7f5f);
      background: var(--mn-color-surface-subtle, rgba(15, 23, 42, 0.03));
      font-family: var(--mn-font-serif, Georgia, serif);
    }
    .editor-mount .ProseMirror mn-calendar-event[data-calendar-event].ProseMirror-selectednode {
      outline: 2px solid var(--mn-color-border-accent, #3d7f5f);
      outline-offset: 2px;
    }
    .editor-mount .ProseMirror .calendar-event-time {
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-xs, 0.75rem);
      color: var(--mn-color-text-tertiary, #697386);
      white-space: nowrap;
    }
    .editor-mount .ProseMirror .calendar-event-title {
      min-width: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #1f2933);
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .editor-mount .ProseMirror .calendar-event-details {
      grid-column: 2;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 0.875rem);
      font-style: italic;
    }
    .editor-mount .ProseMirror .comment-mark {
      padding: 0 1px;
      border-bottom: 2px solid var(--editor-comment-line, var(--mn-color-warning-border, #f59e0b));
      border-radius: var(--mn-flat-region-radius, 2px);
      background: var(--editor-comment-ground, var(--mn-color-warning-surface, #fff7ed));
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .editor-mount .ProseMirror .comment-mark:hover {
      border-bottom-color: var(--editor-comment-line-strong, var(--mn-color-warning-strong, #b45309));
      background: var(--editor-comment-ground-strong, var(--mn-color-warning-surface-strong, #ffedd5));
    }
    .editor-mount .ProseMirror .comment-mark[data-active='true'] {
      border-bottom-color: var(--editor-comment-line-strong, var(--mn-color-warning-strong, #b45309));
      background: var(--editor-comment-ground-strong, var(--mn-color-warning-surface-strong, #ffedd5));
      box-shadow: var(--mn-flat-region-shadow, 0 0 0 2px color-mix(in srgb, var(--mn-color-warning-border, #f59e0b) 28%, transparent));
    }
    /* The space under each list item is a transparent BORDER, not a margin.
       WebKit paints a selection across blocks into the margins between them,
       from the list's left edge: Select All drew a band under every bullet.
       A border is part of the block, so nothing is painted there. The
       background stays clipped to the padding box, so the hover and selected
       washes keep their size; !important holds that against the background
       shorthand in those rules, which would reset the clip. */
    .editor-mount .ProseMirror > li {
      margin: 0;
      border-bottom: var(--mn-space-2, 0.5rem) solid transparent;
      background-clip: padding-box !important;
      padding: var(--mn-space-1-5, 0.375rem) var(--mn-space-2, 0.5rem)
        var(--mn-space-1-5, 0.375rem) var(--mn-space-8, 2rem);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 6px));
      line-height: var(--mn-editor-line-height, 1.65);
      list-style: none;
    }
    .editor-mount .ProseMirror > li p {
      margin: 0;
      padding: 0;
    }
    .editor-mount .ProseMirror > li[data-list-type='bullet']::before,
    .editor-mount .ProseMirror > li[data-list-type='ordered']::before,
    .editor-mount .ProseMirror > li[data-list-type='task']::before {
      content: '';
      position: absolute;
      left: var(--mn-space-2, 0.5rem);
      top: calc(var(--mn-space-1-5, 0.375rem) + 0.5lh);
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--mn-color-border-strong, #7a869a);
      cursor: pointer;
    }
    .editor-mount .ProseMirror > li[data-list-type='bullet']::before {
      background: transparent;
      border: 1.5px solid var(--mn-color-border-strong, #7a869a);
    }
    .editor-mount .ProseMirror > li[data-list-type='bullet']:hover::before,
    .editor-mount .ProseMirror > li[data-list-type='ordered']:hover::before,
    .editor-mount .ProseMirror > li[data-list-type='task']:hover::before {
      background: var(--mn-color-accent, #3d7f5f);
      border-color: var(--mn-color-border-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror > li[data-list-type='ordered'],
    .editor-mount .ProseMirror > li[data-list-type='task'] {
      display: flex;
      align-items: flex-start;
      gap: var(--mn-space-2, 0.5rem);
    }
    .editor-mount .ProseMirror > li[data-list-type='ordered'] {
      counter-increment: list-counter-0;
    }
    .editor-mount .ProseMirror > li[data-list-type='ordered'] .list-item-number {
      flex-shrink: 0;
      min-width: 1.5em;
      color: var(--mn-color-text-tertiary, #697386);
      font-variant-numeric: tabular-nums;
      font-size: 0.85em;
      font-weight: 500;
      text-align: right;
      user-select: none;
    }
    .editor-mount .ProseMirror > li[data-list-type='ordered'] .list-item-number::before {
      content: counter(list-counter-0) '.';
    }
    .editor-mount .ProseMirror > li[data-list-type='task'] > label {
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.25em;
      height: 1lh;
      user-select: none;
    }
    .editor-mount .ProseMirror > li[data-list-type='task'] input[type='checkbox'] {
      width: 1rem;
      height: 1rem;
      margin: 0;
      accent-color: var(--mn-color-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror > li[data-list-type='task'] > label:has(input:enabled),
    .editor-mount .ProseMirror > li[data-list-type='task'] input:enabled { cursor: pointer; }
    .editor-mount .ProseMirror > li[data-list-type='ordered'] > .list-item-content,
    .editor-mount .ProseMirror > li[data-list-type='task'] > .list-item-content {
      min-width: 0;
      flex: 1;
    }
    .editor-mount .ProseMirror > li[data-list-type='task'][data-checked='true'] {
      color: var(--mn-color-text-tertiary, #697386);
    }
    .editor-mount .ProseMirror > li[data-list-type='task'][data-checked='true'] > .list-item-content > p {
      text-decoration: line-through;
    }
    .editor-mount .ProseMirror [data-indent='1'] { margin-left: 1.5rem; }
    .editor-mount .ProseMirror [data-indent='2'] { margin-left: 3rem; }
    .editor-mount .ProseMirror [data-indent='3'] { margin-left: 4.5rem; }
    .editor-mount .ProseMirror [data-indent='4'] { margin-left: 6rem; }
    .editor-mount .ProseMirror [data-indent='5'] { margin-left: 7.5rem; }
    .editor-mount .ProseMirror [data-indent='6'] {
      margin-left: 9rem;
      border-right: 2px solid var(--mn-color-border-default, #d0d7de);
    }
    .editor-mount .ProseMirror .code-block-wrapper {
      position: relative;
      margin: 0 0 var(--mn-space-2, 0.5rem);
      padding-left: var(--mn-space-8, 2rem);
    }
    .editor-mount .ProseMirror .code-block-wrapper > pre {
      margin: 0;
      padding: var(--mn-space-3, 0.75rem) var(--mn-space-4, 1rem);
      overflow-x: auto;
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-surface-code, #f3f1ec);
    }
    .editor-mount .ProseMirror .code-block-wrapper code {
      padding: 0;
      background: none;
      color: inherit;
      font: var(--mn-text-sm, 0.875rem)/1.55 var(--mn-font-mono, ui-monospace, monospace);
      white-space: pre;
    }
    .editor-mount .ProseMirror .code-copy-btn {
      position: absolute;
      top: 6px;
      right: 6px;
      padding: 3px 8px;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: transparent;
      color: var(--mn-color-text-tertiary, #697386);
      font: 600 var(--mn-text-xs, 0.75rem)/1.35 var(--mn-font-sans, system-ui, sans-serif);
      cursor: pointer;
      opacity: 0;
      transition: color 120ms ease, background 120ms ease, opacity 120ms ease;
    }
    .editor-mount .ProseMirror .code-block-wrapper:hover > .code-copy-btn,
    .editor-mount .ProseMirror .code-copy-btn:focus-visible,
    .editor-mount .ProseMirror .code-copy-btn.copied {
      opacity: 1;
    }
    .editor-mount .ProseMirror .code-copy-btn:hover {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.06));
      color: var(--mn-color-text-primary, #1f2933);
    }
    .editor-mount .ProseMirror .code-copy-btn:focus-visible {
      outline: 2px solid var(--mn-color-border-focus, #3d7f5f);
      outline-offset: 1px;
    }
    .editor-mount .ProseMirror .code-copy-btn.copied {
      color: var(--mn-color-success-strong, #287a4b);
    }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(15rem, 42%);
      padding-left: 0;
      overflow: hidden;
      border: 1px solid var(--mn-color-border-default, #d0d7de);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-lg, 8px));
      background: var(--mn-color-surface-raised, #fff);
    }
    .editor-mount .ProseMirror .mermaid-code-block-header {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-3, 0.75rem);
      min-height: 2.25rem;
      padding: var(--mn-space-1, 0.25rem) var(--mn-space-2, 0.5rem)
        var(--mn-space-1, 0.25rem) var(--mn-space-3, 0.75rem);
      border-bottom: 1px solid var(--mn-color-border-subtle, #d8dee4);
      background: var(--mn-color-surface-subtle, rgba(15, 23, 42, 0.025));
      font-family: var(--mn-font-sans, system-ui, sans-serif);
    }
    .editor-mount .ProseMirror .mermaid-code-block-title {
      color: var(--mn-color-text-secondary, #475467);
      font-size: var(--mn-text-xs, 0.75rem);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }
    .editor-mount .ProseMirror .mermaid-code-block-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .editor-mount .ProseMirror .mermaid-code-block-actions .code-copy-btn {
      position: static;
      opacity: 1;
    }
    .editor-mount .ProseMirror .mermaid-render-btn.is-dirty {
      color: var(--mn-color-warning-strong, #b45309);
      background: var(--mn-color-warning-surface, #fff7ed);
    }
    .editor-mount .ProseMirror .mermaid-source-toggle.is-open {
      color: var(--mn-color-text-accent, #2f6f4f);
      background: var(--mn-color-surface-accent-subtle, rgba(61, 127, 95, 0.1));
    }
    .editor-mount .ProseMirror .mermaid-preview {
      grid-column: 1;
      display: grid;
      place-items: center;
      min-width: 0;
      min-height: 10rem;
      padding: var(--mn-space-4, 1rem);
      overflow: auto;
      background: var(--mn-color-surface-elevated, var(--mn-color-surface-raised, #fff));
    }
    .editor-mount .ProseMirror .mermaid-preview svg {
      display: block;
      max-width: 100%;
      height: auto;
    }
    .editor-mount .ProseMirror .mermaid-preview[aria-busy='true'] {
      cursor: progress;
    }
    .editor-mount .ProseMirror .mermaid-empty,
    .editor-mount .ProseMirror .mermaid-loading,
    .editor-mount .ProseMirror .mermaid-error {
      max-width: 36rem;
      color: var(--mn-color-text-tertiary, #697386);
      font: var(--mn-text-sm, 0.875rem)/1.5 var(--mn-font-sans, system-ui, sans-serif);
      text-align: center;
    }
    .editor-mount .ProseMirror .mermaid-error {
      color: var(--mn-color-danger-strong, #b42318);
    }
    .editor-mount .ProseMirror .mermaid-source {
      grid-column: 2;
      min-width: 0;
      min-height: 10rem;
      border-left: 1px solid var(--mn-color-border-subtle, #d8dee4);
      border-radius: 0;
    }
    .editor-mount .ProseMirror .mermaid-source-collapsed {
      grid-template-columns: minmax(0, 1fr);
    }
    .editor-mount .ProseMirror .mermaid-source-collapsed .mermaid-preview {
      grid-column: 1 / -1;
    }
    .editor-mount .ProseMirror .mermaid-source-collapsed .mermaid-source {
      display: none;
    }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper-editing {
      border-color: var(--mn-color-border-accent, #3d7f5f);
      box-shadow: var(--mn-flat-region-shadow, 0 0 0 1px color-mix(in srgb, var(--mn-color-border-accent, #3d7f5f) 24%, transparent));
    }
    @media (max-width: 760px) {
      .editor-mount::before,
      .editor-mount::after {
        display: none;
      }
      .editor-mount .ProseMirror {
        width: 100%;
        min-height: 100%;
        margin: 0;
        padding: var(--mn-space-6, 1.5rem) var(--mn-space-3, 0.75rem) var(--mn-space-10, 2.5rem);
        border: 0;
        border-radius: 0;
        background: var(--mn-color-surface-editor, #fffdf8);
        box-shadow: none;
        color: var(--mn-color-text-primary, #1f2933);
      }
      .editor-mount .ProseMirror .mermaid-code-block-wrapper {
        grid-template-columns: minmax(0, 1fr);
      }
      .editor-mount .ProseMirror .mermaid-preview,
      .editor-mount .ProseMirror .mermaid-source {
        grid-column: 1;
      }
      .editor-mount .ProseMirror .mermaid-source {
        border-top: 1px solid var(--mn-color-border-subtle, #d8dee4);
        border-left: 0;
      }
    }
    @media (min-width: 761px) and (max-width: 960px) {
      .editor-mount::after {
        display: none;
      }
    }
    .editor-mount .ProseMirror .outliner-fold-button {
      position: absolute;
      left: 0;
      top: calc(var(--mn-space-1-5, 0.375rem) + 0.5lh);
      transform: translateY(-50%);
      width: 1rem;
      height: 1.1rem;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      cursor: pointer;
      display: inline-block;
      vertical-align: top;
    }
    .editor-mount .ProseMirror .outliner-fold-button::before {
      content: '';
      position: absolute;
      left: 0.15rem;
      top: 50%;
      width: 0;
      height: 0;
      border-left: 4px solid var(--mn-color-text-tertiary, #697386);
      border-top: 3.5px solid transparent;
      border-bottom: 3.5px solid transparent;
      transform: translateY(-50%) rotate(90deg);
      transform-origin: 2px 50%;
      opacity: 0;
      transition: opacity 0.15s ease, transform 0.15s ease, border-left-color 0.15s ease;
    }
    .editor-mount .ProseMirror .outliner-has-children:hover .outliner-fold-button::before,
    .editor-mount .ProseMirror .outliner-fold-button:hover::before,
    .editor-mount .ProseMirror .outliner-fold-button:focus-visible::before {
      opacity: 0.5;
    }
    .editor-mount .ProseMirror .outliner-fold-button[aria-expanded='false']::before {
      transform: translateY(-50%) rotate(0deg);
      border-left-color: var(--mn-color-text-accent, #3d7f5f);
      opacity: 0.85;
    }
    .editor-mount .ProseMirror .outliner-fold-button[aria-expanded='false']:hover::before {
      opacity: 1;
    }
    .editor-mount .ProseMirror .outliner-fold-button:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #3d7f5f);
      outline-offset: 2px;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
    }
    /* When a reader cannot alter saved folds, show their contents in this
       view. Temporary interaction locks retain the current writing layout. */
    :host(:not([data-reveal-folds])) .editor-mount .ProseMirror .outliner-hidden,
    :host([data-reveal-folds]) .editor-mount .ProseMirror .outliner-collapsed-count,
    .editor-mount .ProseMirror .outliner-zoom-hidden {
      display: none !important;
    }
    .editor-mount .ProseMirror .outliner-zoom-root {
      font-size: calc(var(--mn-text-lg, 1.125rem) * var(--mn-editor-text-scale, 1));
      font-weight: 650;
      padding-bottom: var(--mn-space-2, 0.5rem);
      margin-bottom: var(--mn-space-2, 0.5rem);
      border-bottom: 1px solid var(--mn-color-border-subtle, #d8dee4);
    }
    .editor-mount .ProseMirror .outliner-zoom-root::before {
      display: none !important;
    }
    .zoom-breadcrumb {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: var(--mn-space-1, 0.25rem);
      padding: var(--mn-space-1, 0.25rem) var(--mn-space-4, 1rem)
        var(--mn-space-2, 0.5rem);
      font: 0.75rem/1.4 var(--mn-font-sans, system-ui, sans-serif);
      color: var(--mn-color-text-tertiary, #697386);
      background: var(--mn-color-surface-editor, var(--mn-color-surface-base, #fffdf8));
      border-bottom: 1px solid var(--mn-color-border-subtle, #d8dee4);
    }
    .zoom-breadcrumb[hidden] {
      display: none;
    }
    .zoom-breadcrumb-sep {
      color: var(--mn-color-text-tertiary, #697386);
      opacity: 0.65;
      user-select: none;
    }
    .zoom-breadcrumb-crumb {
      max-width: 16ch;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 2px 4px;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: transparent;
      color: var(--mn-color-text-secondary, #475467);
      font: inherit;
      cursor: pointer;
    }
    .zoom-breadcrumb-crumb:hover {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.05));
      color: var(--mn-color-text-primary, #1f2933);
    }
    .zoom-breadcrumb-crumb:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #3d7f5f);
      outline-offset: 2px;
    }
    .wire-radial-layer {
      display: contents;
    }
    .salience-gutter-layer {
      display: contents;
    }
    /* The block whose value controls are open wears a bar on its right edge,
       so it is plain which block is being valued ("make
       the block react"). The block being typed in wears the focus bar on its
       left; both are box-shadows, so they are listed together or one silently
       replaces the other. */
    .editor-mount .ProseMirror > [data-value-open] {
      box-shadow: inset -3px 0 0 color-mix(in srgb, var(--mn-color-accent, #16a34a) 55%, transparent);
    }
    .editor-mount .ProseMirror:focus > :is(p, h1, h2, h3)[data-block-focused][data-value-open] {
      box-shadow:
        inset 2px 0 0 var(--mn-color-border-accent, #3d7f5f),
        inset -3px 0 0 color-mix(in srgb, var(--mn-color-accent, #16a34a) 55%, transparent);
    }
    /* The value gutter at rest (value-marks.ts):
       a faint row right of each block's first line,
       pinned the way the wire bubble is on the left. The signal bars show while
       the block is hovered; the reader's own flag and valence always show. */
    .value-marks {
      position: absolute;
      left: calc(100% + 4px);
      /* Centered on the first line. Not 0.5lh: this row's own line-height
         is 0, so lh would measure the row, not the block's line. */
      top: calc(var(--mn-space-1-5, 0.375rem) + var(--mn-editor-line-height, 1.72) * 0.5em);
      z-index: 1;
      display: inline-flex;
      align-items: center;
      gap: 1px;
      transform: translateY(-50%);
      color: var(--mn-color-text-tertiary, #7a8580);
      line-height: 0;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
      transition: opacity var(--mn-transition-fast, 120ms ease);
    }
    .value-marks .salience-icon {
      width: 12px;
      height: 12px;
    }
    /* An atom (image, math, query, rule) cannot hold the
       row, so it hangs from this zero-height block just before the atom. It
       takes no space; an atom with a top margin (math) has
       its row a little above its first line. */
    .value-marks-anchor {
      position: relative;
      height: 0;
    }
    /* A table cell holds its row in the top-right corner, inside its padding:
       to the right of the cell is the next cell. */
    .value-marks--cell {
      left: auto;
      right: 2px;
      top: 2px;
      transform: none;
    }
    .value-marks--cell .salience-icon {
      width: 10px;
      height: 10px;
    }
    .value-marks-signal {
      display: inline-flex;
      visibility: hidden;
      opacity: 0.55;
    }
    /* The reader's own marks carry their decisions: fainter than the text, but not as
       faint as the machine's signal. */
    .value-marks-flag,
    .value-marks-valence {
      display: inline-flex;
      opacity: 0.8;
    }
    .value-marks-flag--2 .salience-icon + .salience-icon {
      margin-left: -6px;
    }
    @media (hover: hover) and (pointer: fine) {
      /* Same reasoning as the background wash above: this is the other half of
         the blink, and the greener half — it is the bar the report named. */
      .editor-mount:not([data-typing]) .ProseMirror > :is(p, h1, h2, h3, li, blockquote, .code-block-wrapper):hover {
        box-shadow: inset -3px 0 0 color-mix(in srgb, var(--mn-color-accent, #16a34a) 55%, transparent);
      }
      /* A table's rows belong to its cells: hovering one cell shows that
         cell's signal, not the whole table's. */
      .editor-mount .ProseMirror > :not(.tableWrapper):hover > .value-marks .value-marks-signal,
      .editor-mount .ProseMirror > :not(.tableWrapper):hover .value-marks .value-marks-signal,
      .editor-mount .ProseMirror > [data-value-open] .value-marks-signal,
      .editor-mount .ProseMirror :is(td, th):hover > .value-marks .value-marks-signal,
      .editor-mount .ProseMirror :is(td, th)[data-value-open] > .value-marks .value-marks-signal {
        visibility: visible;
      }
      /* Its own rule: an engine without :has() drops only this one. */
      .editor-mount .ProseMirror > .value-marks-anchor:has(+ :hover) .value-marks-signal,
      .editor-mount .ProseMirror > .value-marks-anchor:has(+ [data-value-open]) .value-marks-signal {
        visibility: visible;
      }
      .value-marks:hover > * {
        opacity: 1;
      }
    }
    /* A zen mode that mirrors data-zen onto the host hides the row. */
    :host([zen]) .value-marks {
      display: none;
    }
    .salience-gutter {
      position: fixed;
      z-index: var(--mn-z-popover, 1100);
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 3px;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 8px));
      background: var(--mn-color-surface-raised, #fff);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-popover, 0 4px 16px rgba(15, 23, 42, 0.18)));
      animation: salience-gutter-in 100ms ease;
    }
    @keyframes salience-gutter-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    .salience-gutter-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 1px;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-sm, 4px));
      background: transparent;
      color: var(--mn-color-text-tertiary, #7a8580);
      cursor: pointer;
    }
    .salience-gutter-icon:hover {
      background: var(--mn-color-surface-hover, rgba(65, 91, 75, 0.08));
      color: var(--mn-color-text-secondary, #536159);
    }
    .salience-gutter-icon:disabled {
      cursor: not-allowed;
      opacity: 0.45;
    }
    .salience-gutter-icon:disabled:hover {
      background: transparent;
      color: var(--mn-color-text-tertiary, #7a8580);
    }
    .salience-gutter-icon--scored {
      color: var(--mn-color-text-success, #16a34a);
    }
    .salience-gutter-icon--active {
      color: var(--mn-color-text-accent, #2563eb);
    }
    .salience-icon {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
    }
    .salience-gutter-numbers {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-top: 2px;
      padding: 4px 6px;
      border-top: 1px solid var(--mn-color-border-subtle, #ddd8ce);
      font-size: 10px;
      line-height: 1.4;
      color: var(--mn-color-text-secondary, #536159);
      white-space: nowrap;
    }
    .zoom-breadcrumb-current {
      max-width: 24ch;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding: 2px 4px;
      color: var(--mn-color-text-primary, #1f2933);
      font-weight: 650;
    }
    .editor-mount .ProseMirror .outliner-collapsed-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 1.1rem;
      height: 1.1rem;
      margin-left: var(--mn-space-2, 0.5rem);
      padding: 0 0.35rem;
      font-size: 0.7rem;
      font-weight: 650;
      line-height: 1;
      color: var(--mn-color-text-tertiary, #697386);
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.06));
      border-radius: var(--mn-flat-control-radius, 999px);
      vertical-align: middle;
      user-select: none;
    }
    .editor-mount .ProseMirror .outliner-collapsed:hover .outliner-collapsed-count {
      color: var(--mn-color-text-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror .block-selected {
      background: var(--mn-color-surface-accent, rgba(61, 127, 95, 0.12));
      box-shadow: inset 2px 0 0 var(--mn-color-border-accent, #3d7f5f);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 6px));
    }
    .editor-mount .ProseMirror .block-selected ::selection,
    .editor-mount .ProseMirror .block-selected::selection {
      background: transparent;
    }
    /* One structural control owns the gutter. The first-line anchor and both
       targets stay still while the node's context changes. */
    .editor-mount .ProseMirror > :is(p, h1, h2, h3, blockquote, li) {
      padding-left: 56px;
    }
    .editor-mount .ProseMirror .tableWrapper {
      position: relative;
      padding-left: 56px;
    }
    /* Embeds (query blocks, figures, kept-as-stored placeholders) sit in the
       text column beside the outline, not across its gutter; the gutter's
       guide line stops at them (outliner-gutter.ts). */
    .editor-mount .ProseMirror > [data-block-embed] {
      margin-left: 56px;
    }
    .editor-mount .ProseMirror .tableWrapper :is(td, th) > p:first-child { margin-top: 0; }
    .editor-mount .ProseMirror > blockquote > p:first-of-type { margin-top: 0; }
    .editor-mount .ProseMirror > :is(p, h1, h2, h3, blockquote, li)::before,
    .editor-mount .ProseMirror [data-block-wired]:has(.outliner-control)::after {
      content: none !important;
      animation: none !important;
    }
    .editor-mount .ProseMirror .outliner-control {
      position: absolute;
      left: 0;
      top: calc(var(--mn-space-1-5, 0.375rem) + 0.5lh);
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      width: 48px;
      height: 26px;
      border-radius: var(--mn-flat-control-radius, 7px);
      background: transparent;
      color: var(--mn-color-text-tertiary, #697386);
      z-index: 2;
      font: inherit;
      user-select: none;
    }
    .editor-mount .ProseMirror .outliner-control:not(:has(.outliner-fold-button)) { width: 24px; left: 24px; }
    .editor-mount .ProseMirror .outliner-control > button {
      position: relative;
      inset: auto;
      transform: none;
      flex: 0 0 24px;
      width: 24px;
      height: 26px;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: var(--mn-flat-control-radius, 6px);
      background: transparent;
      color: inherit;
      opacity: 1;
      cursor: pointer;
    }
    .editor-mount .ProseMirror .outliner-control > .outliner-node-button {
      cursor: grab;
    }
    .editor-mount .ProseMirror .outliner-node-button::before {
      content: '';
      display: block;
      width: 6px;
      height: 6px;
      margin: auto;
      box-sizing: border-box;
      border: 1px solid currentColor;
      border-radius: 50%;
      background: var(--mn-color-surface-editor, #fffdf8);
    }
    .editor-mount .ProseMirror .outliner-control > .outliner-fold-button::before {
      left: 9px;
      opacity: 0.6;
      border-left-color: currentColor;
    }
    .editor-mount .ProseMirror .outliner-control > button:hover {
      background: var(--mn-color-surface-hover, #e9ece7);
      color: var(--mn-color-text-primary, #1f2933);
    }
    .editor-mount .ProseMirror .outliner-control > button:focus-visible {
      outline: 2px solid var(--mn-color-border-accent, #3d7f5f);
      outline-offset: 1px;
    }
    .editor-mount .ProseMirror .block-selected .outliner-control,
    .editor-mount .ProseMirror .outliner-control[data-block-focused],
    .editor-mount .ProseMirror .outliner-control:focus-within {
      color: var(--mn-color-text-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror .block-selected .outliner-node-button::before,
    .editor-mount .ProseMirror .outliner-control[data-block-focused] .outliner-node-button::before,
    .editor-mount .ProseMirror .outliner-control:focus-within .outliner-node-button::before {
      background: currentColor;
      transform: scale(1.5);
      box-shadow: var(--mn-flat-region-shadow, 0 0 0 3px color-mix(in srgb, currentColor 16%, transparent));
    }
    .editor-mount .ProseMirror .outliner-control:is(:hover, :focus-within, [data-block-focused]) > .outliner-fold-button::before {
      opacity: 1;
    }
    /* ── Reading faces (senderos polish, 2026-09-25) ────────────────────
       A figure or formula that scrolls sideways fades out on the side with
       more to see: the kernel's scroll-edge sheet (editor-styles.ts), a mask
       keyed on data-scroll-edges, adopted into this shadow root. (The
       background-attachment shadow it replaces was painted under a diagram's
       opaque boxes and did not show in dark mode.) */
    /* Display math stays in the text column: it scales down a little or
       scrolls inside its block (katex-math-renderer.ts fitDisplayMath); a
       centred formula never overflows to the left, out of reach. */
    .editor-mount .ProseMirror > .math-block {
      box-sizing: border-box;
      max-width: 100%;
      padding-left: 56px;
    }
    .editor-mount .ProseMirror .math-block .math-rendered {
      display: flex;
      justify-content: safe center;
      max-width: 100%;
      overflow-x: auto;
      overflow-y: hidden;
      padding-block: 2px;
      scrollbar-width: thin;
    }
    .editor-mount .ProseMirror .math-block .math-rendered > math { flex: none; margin: 0; }
    .editor-mount .ProseMirror .math-inline { max-width: 100%; }
    .editor-mount .ProseMirror .math-inline .math-rendered {
      display: inline-block;
      max-width: 100%;
      overflow-x: auto;
      overflow-y: hidden;
      vertical-align: bottom;
      scrollbar-width: none;
    }
    /* Mermaid by stance. read: the figure alone; draft: the header chrome on
       hover, focus, the ⋯ affordance, or whenever the source is open. */
    .editor-mount .ProseMirror .mermaid-code-block-wrapper { position: relative; }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read'] {
      border-color: transparent;
      background: transparent;
    }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read'] .mermaid-preview {
      padding: var(--mn-space-2, 0.5rem) 0;
      background-color: transparent;
    }
    .editor-mount .ProseMirror .mermaid-preview { place-items: safe center; overflow-x: auto; }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read'] .mermaid-code-block-header {
      position: absolute;
      top: 4px;
      right: 4px;
      z-index: 3;
      min-height: 0;
      padding: 2px 4px 2px 10px;
      border: 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.12));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 8px));
      background: var(--mn-color-surface-raised, #fffdf8);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-card, 0 8px 24px -16px rgba(0, 0, 0, 0.35)));
      opacity: 0;
      visibility: hidden;
      transition: opacity 120ms ease, visibility 0s linear 120ms;
    }
    .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read']:is(:hover, :focus-within, [data-chrome-open]) .mermaid-code-block-header {
      opacity: 1;
      visibility: visible;
      transition: opacity 120ms ease;
    }
    /* Phones and touch screens: the ⋯ lives in the slim bar ABOVE the
       figure (kernel sheet, copyable-code-block.ts MERMAID_FIGURE_CSS); the
       chrome it opens drops into the flow under that bar, never over the
       diagram. Keep this media query in step with FIGURE_TOUCH_MEDIA. */
    @media (max-width: 760px), (hover: none), (pointer: coarse) {
      .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read']:is(:hover, :focus-within):not([data-chrome-open]) .mermaid-code-block-header {
        opacity: 0;
        visibility: hidden;
      }
      .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read']:not([data-chrome-open]) .mermaid-code-block-header {
        display: none;
      }
      .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read'][data-chrome-open] .mermaid-code-block-header {
        position: static;
        margin: 0 0 var(--mn-space-2, 0.5rem);
        box-shadow: none;
      }
      .editor-mount .ProseMirror .mermaid-code-block-wrapper[data-face-stance='read'] .mermaid-preview { cursor: zoom-in; }
    }
    /* List items read as a list, not as paragraphs: a solid bullet (the
       outline handle, filled) and tight spacing between neighbouring items.
       Ordered and task items keep their number / checkbox. */
    .editor-mount .ProseMirror > li[data-list-type] {
      margin-bottom: 0;
      padding-top: 2px;
      padding-bottom: 2px;
    }
    .editor-mount .ProseMirror > li[data-list-type] .outliner-control {
      top: calc(2px + 0.5lh);
    }
    .editor-mount .ProseMirror > li[data-list-type] + :not(li[data-list-type]) {
      margin-top: var(--mn-space-3, 0.75rem);
    }
    .editor-mount .ProseMirror > li[data-list-type='bullet'] .outliner-node-button::before {
      width: 6px;
      height: 6px;
      border-color: var(--mn-color-text-secondary, #475467);
      background: var(--mn-color-text-secondary, #475467);
    }
    /* Phones: the outline gutter gives the text its width back. The bullet
       handle keeps a 32px tap target, overlapping the page margin. Keyed on
       a coarse pointer as well as width: a phone in landscape is 844px wide
       and still wants the touch-sized handle and the narrow gutter. */
    /* (The 09-13 touch gutter further down — 72px text inset, 44px-tall
       paragraphs — is for tablet-sized touch screens only; on a phone it
       used to override this block, putting portrait text at 92px.) */
    @media (max-width: 760px), (pointer: coarse) and (max-width: 1023px) {
      .editor-mount .ProseMirror { padding-left: 20px; }
      .editor-mount .ProseMirror > :is(p, h1, h2, h3, blockquote, li),
      .editor-mount .ProseMirror .tableWrapper,
      .editor-mount .ProseMirror > .math-block {
        padding-left: 28px;
      }
      .editor-mount .ProseMirror > [data-block-embed] { margin-left: 0; }
      .editor-mount .ProseMirror .outliner-control {
        left: -20px;
        width: 48px;
        height: 32px;
      }
      .editor-mount .ProseMirror .outliner-control:not(:has(.outliner-fold-button)) { left: -4px; width: 32px; }
      .editor-mount .ProseMirror .outliner-control > button { flex: 0 0 16px; width: 16px; height: 32px; }
      .editor-mount .ProseMirror .outliner-control > .outliner-node-button { flex-basis: 32px; width: 32px; }
    }
    @container editor-sheet (max-width: 760px) {
      .editor-mount .ProseMirror [data-indent='1'] { margin-left: 1rem; }
      .editor-mount .ProseMirror [data-indent='2'] { margin-left: 2rem; }
      .editor-mount .ProseMirror [data-indent='3'] { margin-left: 3rem; }
      .editor-mount .ProseMirror [data-indent='4'] { margin-left: 4rem; }
      .editor-mount .ProseMirror [data-indent='5'] { margin-left: 5rem; }
      .editor-mount .ProseMirror [data-indent='6'] { margin-left: 6rem; }
    }
    .outliner-gutter {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      overflow: visible;
      pointer-events: none;
      z-index: 1;
      fill: none;
      stroke: currentColor;
      stroke-width: 1;
      opacity: 0.3;
    }
    .editor-mount .ProseMirror [data-block-wired] > .outliner-control .outliner-node-button::after {
      content: '';
      position: absolute;
      right: 3px;
      top: 3px;
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: currentColor;
    }
    .editor-mount .ProseMirror [data-block-id][data-block-wired]:not(:has(.outliner-control))::after {
      content: '';
      position: absolute;
      left: 1.25rem;
      top: calc(var(--mn-space-1-5, 0.375rem) + 0.5lh);
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--mn-color-text-accent, #3d7f5f);
      pointer-events: none;
    }
    .outliner-menu {
      position: fixed;
      margin: 0;
      padding: 6px;
      box-sizing: border-box;
      width: 276px;
      max-width: calc(100vw - 16px);
      max-height: calc(100dvh - 16px);
      overflow: auto;
      border: 1px solid var(--mn-color-border-subtle, #d8ded8);
      border-radius: var(--mn-flat-control-radius, 10px);
      background: var(--mn-color-surface-base, #fffdf8);
      color: var(--mn-color-text-primary, #1f2933);
      box-shadow: var(--mn-flat-float-shadow, 0 8px 24px #0002);
      font: 13px/1.4 var(--mn-font-chrome, system-ui);
    }
    .outliner-menu-title {
      color: var(--mn-color-text-secondary, #536159);
      padding: 5px 8px 7px;
      font-size: 12px;
      font-weight: 500;
    }
    .outliner-menu [role="separator"] {
      border-top: 1px solid var(--mn-color-border-subtle, #d8ded8);
      margin: 4px 6px;
    }
    .outliner-menu button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 2px 12px;
      box-sizing: border-box;
      width: 100%; border: 0; border-radius: var(--mn-flat-control-radius, 5px);
      background: transparent; color: inherit; text-align: left;
      min-height: 30px;
      padding: 5px 8px; font: inherit; cursor: pointer;
    }
    .outliner-menu kbd {
      color: var(--mn-color-text-secondary, #536159);
      font: inherit;
      font-size: 12px;
      margin-inline-start: auto;
    }
    .outliner-menu button:enabled:hover, .outliner-menu button:focus-visible {
      background: var(--mn-color-surface-hover, #e9ece7);
    }
    .outliner-menu button:focus-visible {
      outline: 2px solid var(--mn-color-border-focus, currentColor);
      outline-offset: -2px;
    }
    .outliner-menu button:disabled { opacity: 0.45; cursor: default; }
    /* Touch screens wider than a phone (tablets). Phones — portrait, or a
       coarse pointer under 1024px, i.e. landscape — take the phone gutter
       above; this block used to win there too, being later in the sheet. */
    @media (pointer: coarse) and (min-width: 1024px) {
      .editor-mount .ProseMirror > :is(p, h1, h2, h3, blockquote, li) { min-height: 44px; padding-left: 72px; }
      .editor-mount .ProseMirror .tableWrapper { padding-left: 72px; }
      .editor-mount .ProseMirror .outliner-control { width: 64px; height: 36px; }
      .editor-mount .ProseMirror .outliner-control:not(:has(.outliner-fold-button)) { width: 32px; left: 32px; }
      .editor-mount .ProseMirror .outliner-control > button { flex-basis: 32px; width: 32px; height: 36px; }
      .editor-mount .ProseMirror .outliner-control > .outliner-fold-button::before { left: 13px; }
      .outliner-menu button { min-height: 44px; }
    }
    /* ── Wire highlight ─────────────────────────────────────────────────────
       TWO TREATMENTS, because hovering and arriving are different events.
       Ported from cloud-1, which drew them apart and felt right for it; this
       frontend had collapsed both onto one hard on/off outline.

         hover   — steady and quiet, eased in under the pointer. You are
                   browsing a list; the document answers without shouting.
         arrival — a one-shot pulse. You were carried here from somewhere else
                   and the block says which one it is.

       Cloud-1 got its pulse by animating opacity and transform: scale() on a
       position: fixed overlay div appended to document.body and kept aligned
       by a scroll listener. NOT ported, on purpose: that overlay needs
       re-measuring on every scroll, resize and reflow, and being a body-level
       singleton it cannot represent two panes at once — which is a fair
       suspect for why this kept breaking there. Same reason the pulse below
       animates box-shadow rather than transform: scaling a real block would
       shove the text around it. The expanding ring reads as the swell without
       touching layout.

       The value selector is deliberate and load-bearing — see the note on
       _syncWireHighlight, and the guard in wire-highlight-contract.test.ts
       that couples this string to the writer. */
    .editor-mount .ProseMirror [data-wire-highlighted='true'] {
      border-radius: var(--mn-flat-region-radius, 6px);
      outline: 1px solid var(--mn-color-border-accent, #3d7f5f);
      background: var(--mn-color-surface-accent, #eef8f2);
      box-shadow: var(--mn-flat-region-shadow, 0 0 0 3px rgba(61, 127, 95, 0.16));
      /* Kept for the case where the element PERSISTS and only its attributes
         change — moving the highlight between blocks can mutate rather than
         replace. It does nothing on the common path; see the note on the
         hover animation below. */
      transition:
        background var(--mn-transition-fast, 110ms ease),
        outline-color var(--mn-transition-fast, 110ms ease),
        box-shadow var(--mn-transition-fast, 110ms ease);
    }
    /* HOVER FADES IN WITH AN ANIMATION, NOT A TRANSITION, and the difference is
       forced by decorations rather than chosen.

       Applying a decoration makes ProseMirror REPLACE the block element —
       measured: elementReplacedByDecoration: true. The replacement is born
       already carrying the highlight, so there is no earlier value for a
       transition to run from, and the fade never fires. The declaration above
       was valid the whole time (0.11s, correct easing) and simply had nothing
       to animate; on screen it read as instant.

       An animation runs when the element is rendered, which is exactly what a
       decoration produces. The arrival pulse below was already an animation,
       which is why it worked while this did not — the same file, the same
       state, one mechanism compatible with decorations and one not.

       The keyframes carry only a from: the implicit to is the element's own
       computed style, so the fade lands on whatever the rule above says without
       restating those values here and letting them drift. */
    @keyframes mn-wire-hover-in {
      from {
        outline-color: transparent;
        background: transparent;
        box-shadow: 0 0 0 0 rgb(var(--editor-pulse-ch, 61 127 95) / 0);
      }
    }
    .editor-mount .ProseMirror [data-wire-highlight-mode='hover'] {
      animation: mn-wire-hover-in 190ms ease-out 1;
    }
    @media (prefers-reduced-motion: reduce) {
      .editor-mount .ProseMirror [data-wire-highlight-mode='hover'] {
        animation: none;
      }
    }
    @keyframes mn-wire-arrival-pulse {
      0% {
        box-shadow: 0 0 0 0 rgb(var(--editor-pulse-ch, 61 127 95) / 0.45);
      }
      40% {
        box-shadow: 0 0 0 6px rgb(var(--editor-pulse-ch, 61 127 95) / 0.26);
      }
      100% {
        box-shadow: 0 0 0 12px rgb(var(--editor-pulse-ch, 61 127 95) / 0);
      }
    }
    .editor-mount .ProseMirror [data-wire-highlight-mode='arrival'] {
      animation: mn-wire-arrival-pulse 950ms ease-out 1;
    }
    /* The tint still fades in and out; only the ring's flourish is dropped. */
    @media (prefers-reduced-motion: reduce) {
      .editor-mount .ProseMirror [data-wire-highlight-mode='arrival'] {
        animation: none;
      }
    }
    .mg-widget {
      position: absolute;
      left: 100%;
      top: var(--mn-space-1-5, 0.375rem);
      display: none;
      box-sizing: border-box;
      width: var(--mn-margin-col, 248px);
      margin-left: var(--mn-space-6, 1.5rem);
      padding-left: var(--mn-space-3, 0.75rem);
      border-left: var(--mn-rule-hair, 1px solid var(--mn-color-border-subtle, rgba(15, 23, 42, 0.12)));
      flex-direction: column;
      gap: var(--mn-space-1, 0.25rem);
      user-select: none;
      z-index: 1;
    }
    /* A wide window can hold two narrow editors. Reserve space for linked
       notes only when this pane can show them and this document has them.
       Full-width text must still leave room for the notes. */
    @container editor-sheet (min-width: 1180px) {
      :host([editor-skin='emporium']) .editor-mount .ProseMirror:has(.mg-widget) {
        --editor-margin-space: calc(var(--mn-margin-col, 248px) + var(--mn-space-8, 2rem));
        max-width: calc(100% - var(--editor-margin-space));
        margin-right: var(--editor-margin-space);
        margin-left: auto;
      }
      :host([editor-skin='emporium']) .mg-widget {
        display: flex;
      }
    }
    .mg-note {
      display: flex;
      flex-direction: column;
      gap: 1px;
      cursor: pointer;
    }
    .mg-note:hover .mg-target {
      color: var(--mn-color-text-primary, #1f2933);
    }
    .mg-predicate {
      color: var(--mn-color-marginalia-ink, var(--mn-color-text-accent, #3d7f5f));
      font: 500 var(--mn-text-marginalia, 11px)/1.25 var(--mn-font-chrome, system-ui, sans-serif);
      font-variant-numeric: tabular-nums;
      letter-spacing: var(--mn-flat-label-tracking, var(--sophia-tracking-label, 0.04em));
      white-space: nowrap;
    }
    .mg-target {
      color: var(--mn-color-text-secondary, #475467);
      font: 500 var(--mn-text-2xs, 0.72rem)/1.25 var(--mn-font-chrome, system-ui, sans-serif);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .mg-snippet {
      display: -webkit-box;
      max-height: 2.6em;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      color: var(--mn-color-text-tertiary, #697386);
      font: 400 var(--mn-text-2xs, 0.72rem)/1.25 var(--mn-font-prose, serif);
    }
    .editor-mount .ProseMirror .search-match {
      border-radius: var(--mn-flat-region-radius, 2px);
      background: var(--mn-color-search-match, #fff1a8);
      color: var(--editor-search-ink, #1f2933); /* the yellows are light at night too, so the words on them stay dark */
    }
    .editor-mount .ProseMirror .search-match-current {
      background: var(--mn-color-search-current, #ffd166);
      box-shadow: 0 0 0 1px var(--mn-color-border-accent, #3d7f5f);
    }
    .editor-mount .ProseMirror[contenteditable='false'] .block-drag-handle:not(.outliner-node-button) {
      display: none;
    }
    .editor-mount .ProseMirror[contenteditable='false'] .outliner-node-button { cursor: pointer; }
    .editor-mount .ProseMirror .outliner-fold-button:disabled { visibility: hidden; }
    .editor-mount .ProseMirror .block-dragging {
      opacity: 0.4;
    }
    .editor-mount .ProseMirror .block-drop-indicator {
      content: '';
      position: absolute;
      left: 0;
      right: var(--mn-space-2, 0.5rem);
      height: 2px;
      background: var(--mn-color-border-accent, #3d7f5f);
      border-radius: var(--mn-flat-region-radius, 1px);
      box-shadow: var(--mn-flat-region-shadow, 0 0 4px rgba(61, 127, 95, 0.45));
      pointer-events: none;
      z-index: 1;
    }
    .editor-mount .ProseMirror .block-drop-indicator[data-mode='before'] {
      top: -1px;
    }
    .editor-mount .ProseMirror .block-drop-indicator[data-mode='after'] {
      bottom: -1px;
    }
    .editor-mount .ProseMirror .block-drop-indicator[data-mode='child'] {
      bottom: -1px;
      left: 2rem;
    }
    .editor-mount .ProseMirror > .image-block {
      position: relative;
      padding: var(--mn-space-3, 0.75rem) 0 var(--mn-space-3, 0.75rem) var(--mn-space-6, 1.5rem);
    }
    .editor-mount .ProseMirror > .image-block img {
      display: block;
      max-width: 100%;
      height: auto;
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-sm, 4px));
      cursor: pointer;
    }
    .editor-mount .ProseMirror > .image-block.ProseMirror-selectednode {
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-sm, 4px));
      outline: 2px solid var(--mn-color-border-focus, #3d7f5f);
      outline-offset: 2px;
    }
    .editor-mount .ProseMirror > .image-block[data-size='small'] img {
      width: 33%;
    }
    .editor-mount .ProseMirror > .image-block[data-size='medium'] img {
      width: 66%;
    }
    .editor-mount .ProseMirror > .image-block[data-size='large'] img {
      width: 100%;
    }
    .image-resize-button {
      position: fixed;
      z-index: 200;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 7px;
      border: 1px solid var(--mn-color-border-default, rgba(15, 23, 42, 0.16));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 6px));
      background: var(--mn-color-surface-raised, #fff);
      color: var(--mn-color-text-secondary, #475467);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-raised, 0 2px 8px rgba(15, 23, 42, 0.12)));
      font: 600 var(--mn-type-ui-xs-size, 0.75rem)/1.2 var(--mn-font-sans, system-ui, sans-serif);
      cursor: pointer;
      pointer-events: auto;
      white-space: nowrap;
    }
    .image-resize-button:hover {
      background: var(--mn-color-surface-hover, rgba(15, 23, 42, 0.05));
      color: var(--mn-color-text-primary, #1f2933);
    }
    .image-resize-button:focus-visible {
      outline: 2px solid var(--mn-color-border-focus, #3d7f5f);
      outline-offset: 2px;
    }
    .image-resize-glyph {
      width: 0.7rem;
      height: 0.7rem;
      border: 1.5px solid currentColor;
      border-radius: 2px;
      box-sizing: border-box;
    }
    /* ── Sophia ────────────────────────────────────────────────────────────
       What the flat roles cannot say. The marks on a block keep their width and
       are ink; each reads a role the page materials re-scope, so a white sheet at
       night gets dark marks. Nothing here changes the size of a block: the caret
       and the value gutter measure it. */
    :host([editor-skin='emporium']) .editor-mount .ProseMirror > blockquote {
      /* The border keeps its 3px, so no line moves; only its first pixel is painted. */
      border-image: linear-gradient(to right, var(--mn-color-border-accent) 1px, transparent 1px) 0 0 0 3;
    }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .tag-chip { background: transparent; }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror > [data-value-open] {
      box-shadow: inset -3px 0 0 var(--mn-color-accent);
    }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror:focus > :is(p, h1, h2, h3)[data-block-focused][data-value-open] {
      box-shadow: inset 2px 0 0 var(--mn-color-border-accent), inset -3px 0 0 var(--mn-color-accent);
    }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .block-selected {
      background: var(--mn-color-surface-active);
      box-shadow: inset 2px 0 0 var(--mn-color-border-accent);
    }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror [data-wire-highlighted='true'] {
      --editor-pulse-ch: var(--mn-color-accent-ch);
    }
    /* The ink outline is the mark: a wash would stop short of it at the foot. A selected block keeps its own. */
    :host([editor-skin='emporium']) .editor-mount .ProseMirror [data-wire-highlighted='true']:not(.block-selected) {
      background: transparent;
    }
    /* A comment is an ink underline and, under the pointer or when open, a wash. Given as values and not
       as declarations, so a highlight a reader made keeps the colour the reader chose (paintComments). */
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .comment-mark {
      --editor-comment-line: var(--mn-color-text-tertiary);
      --editor-comment-line-strong: var(--mn-color-border-accent);
      --editor-comment-ground: transparent;
      --editor-comment-ground-strong: var(--mn-color-surface-active);
    }
    /* The open one has a frame: a reader's own colour keeps its ground and underline, and a found word has those too. */
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .comment-mark[data-active='true'] {
      box-shadow: 0 0 0 1px var(--mn-color-border-accent);
    }
    /* Found words: a wash and an underline; the one you are at is ink with the words in paper. */
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .search-match {
      background: var(--mn-color-surface-active);
      box-shadow: inset 0 -1px 0 var(--mn-color-border-accent);
      color: inherit;
    }
    :host([editor-skin='emporium']) .editor-mount .ProseMirror .search-match-current {
      background: var(--mn-color-accent);
      box-shadow: none;
      color: var(--mn-color-text-on-accent);
    }
    /* No shadow at night, so what floats has an edge; an outline takes no room. */
    :host([editor-skin='emporium']) .salience-gutter { outline: 1px solid var(--mn-color-border-default); }
    /* Classic Word's bar is light at night too: what is pressed and what is ringed are in the page's ink. */
    @media (min-width: 761px) {
      :host([editor-skin='emporium'][editor-material='classic-word']) mn-editor-toolbar {
        --mn-color-text-accent: var(--mn-editor-paper-accent);
        --mn-color-border-accent: var(--mn-editor-paper-accent);
      }
    }
    /* The formatting bar is in the faint ink until the pointer or the focus is in this pane. Nothing in it hides
       or moves, and what is on keeps the full ink. A touch screen has no pointer to wake it, and Classic Word's
       bar has its own inks on its own grey, so neither changes; nor does it for a reader who asks for more contrast.
       :focus-within alone is not enough: in Chromium it stops at an open popover, so with the focus in the find box
       or in a menu of the bar the pane does not match it. data-focus-inside is kept by focus events, which do cross. */
    @media (hover: hover) and (not (prefers-contrast: more)) {
      :host([editor-skin='emporium']:not([editor-material='classic-word']):not(:hover):not(:focus-within):not([data-focus-inside])) mn-editor-toolbar:not([search-open]) {
        --mn-color-text-primary: var(--mn-flat-quiet);
        --mn-color-text-secondary: var(--mn-flat-quiet);
      }
    }
    ${outlinerAppearance}
  `

  /** The injected reactive seam (D4). The host READS only — get()/subscribe(). */
  @property({ attribute: false })
  binding: EditorHostBinding | null = null

  /**
   * `floating` follows the historical measured workspace anchor. `contained`
   * fills a position:relative pane stage, allowing several independent Class-B
   * hosts without a document-global anchor id.
   */
  @property({ reflect: true, attribute: 'layout-mode' })
  layoutMode: 'floating' | 'contained' = 'floating'

  /** Only the active pane consumes document-level editor shortcuts. */
  @property({ type: Boolean, reflect: true, attribute: 'pane-active' })
  paneActive = true

  /**
   * OPAQUE kernel-options forwarded into the live editor's kernel slot — the two
   * wikilink callbacks the shell assembled (buildKernelOptions(services, scope)),
   * typed via the sibling collab module's EditorKernelOptions alias so the
   * island-scanned host carries them as plain function values WITHOUT importing
   * @shrubbery/editor-kernel (which the island guard forbids). The concrete
   * EditorServices/RestClient assembly stays in the shell + editor-services/ subdir;
   * the host never sees the contract — only these opaque callbacks.
   *
   * LOAD-BEARING: this is NOT part of the provider-identity compare (_reconcileEditor
   * keys teardown SOLELY on the ProviderHandle). A kernelOptions VALUE change does
   * not rebuild the live editor (which would drop the undo history) — it is read once
   * when a provider is first claimed (_mountClaimed). The shell builds it ONCE per
   * provider claim and re-emits the SAME object across re-renders.
   */
  @property({ attribute: false })
  kernelOptions: EditorKernelOptions | null = null

  /** Stable block id restored by the shell from URL state (`?b=` in Garden). */
  @property({ attribute: false })
  initialZoomBlockId: string | null = null

  /** Read-side wire bundle for the open document. Plain data; no backend services. */
  @property({ attribute: false })
  wireBundle: WireBundle | null = null

  /** The name of this pane's document, never part of its collaborative text. */
  @property({ attribute: false })
  outlineTitle = ''

  @property({ attribute: false })
  mentionSource: MentionSource | null = null
  private readonly _mentions = new UnlinkedReferences(() => this.requestUpdate())

  /** Read-side per-block salience scores for the open document, for the value gutter. */
  @property({ attribute: false })
  salienceBundle: SalienceBundle | null = null

  /** Shell-owned context previews for the Garden-style radial wire overlay. */
  @property({ attribute: false })
  wireRadialContexts: WireRadialContextMap | null = null

  /** Transient Garden-style request to center/highlight a block after navigation. */
  @property({ attribute: false })
  focusRequest: EditorBlockFocusRequest | null = null

  /**
   * Runtime-owned acquisition seam for Garden's Insert Image toolbar action.
   *
   * Garden opens a file picker, uploads to `/artifacts/:graph/images/upload`, and
   * inserts the stable artifact URL. Shrubbery does not yet have that upload
   * service in the contract, so shells can provide the real uploader here; the
   * host's fallback asks for a URL and still inserts a real image node.
   */
  @property({ attribute: false })
  imageInserter: EditorImageInserter | null = null

  /** False where the shell knows that no source can be cited: the toolbar then has no button for it. */
  @property({ attribute: false })
  citationAvailable = true

  /**
   * Another address for an image of the document that did not load, or null. gardend signs an image's address for one
   * day and the document keeps that address, so the shell fetches an older image with its own credentials.
   */
  @property({ attribute: false })
  imageResolver: ((src: string) => Promise<string | null>) | null = null

  /**
   * Runtime-owned acquisition seam for Garden's Footnote toolbar action. Garden
   * opens a rich dialog; Shrubbery keeps that UI host-side and passes only the
   * resulting content into the pure kernel command.
   */
  @property({ attribute: false })
  footnoteInserter: EditorFootnoteInserter | null = null

  /**
   * Runtime-owned acquisition seam for Garden's Add Comment toolbar action.
   *
   * The kernel mark stores only a comment id; comment body/author/resolution live
   * in a host store. Shells can return a stable id here and listen for
   * `mn-editor-comment-inserted` to persist metadata keyed by that id.
   */
  @property({ attribute: false })
  commentInserter: EditorCommentInserter | null = null

  /** Controlled browser TTS state; playback itself remains shell-owned. */
  @property({ attribute: false })
  ttsStatus: 'idle' | 'loading' | 'playing' | 'paused' = 'idle'

  @property({ attribute: false })
  ttsAvailable = false

  /** Controlled shell projection for the alternate original-file presentation. */
  @property({ attribute: false })
  originalFileView: EditorOriginalFileView | null = null

  /** Authoritative workspace projection for read-only imported documents. */
  @property({ attribute: false })
  documentAccess: EditorDocumentAccess | null = null

  /**
   * How some of the document's comments look in the text: a highlight made over the original, in its colour; a note
   * made there, with its colour. Keyed by comment id (the comment mark's `data-comment-id`).
   */
  @property({ attribute: false })
  commentPaint: ReadonlyMap<string, { readonly kind: 'comment' | 'highlight'; readonly color: string }> | null = null

  private commentPaintSheet: CSSStyleSheet | null = null

  /** The last state read from the binding (drives the placeholder render). */
  @state()
  private hostState: EditorHostState | null = null

  @state()
  private searchOpen = false

  /** The Contents panel of a read-only document's Text view (the bar's sidebar button), and the headings it lists. */
  @state()
  private _readerContentsOpen = false

  @state()
  private _readerHeadings: readonly LiveHeadingOutlineEntry[] = []

  @state()
  private searchQuery = ''

  @state()
  private replaceQuery = ''

  @state()
  private searchResultCount = 0

  @state()
  private searchCurrentIndex = 0

  @state()
  private formatState: EditorFormatState = defaultFormatState()

  @state()
  private wireOverlayOpen = false

  @state()
  private wireOverlayBlockId: string | null = null

  @state()
  private wireOverlayAnchor: { readonly x: number; readonly y: number } = { x: 0, y: 0 }

  @state()
  private salienceOverlayOpen = false

  @state()
  private salienceOverlayBlockId: string | null = null

  @state()
  private salienceOverlayAnchor: { readonly x: number; readonly y: number } = { x: 0, y: 0 }

  /** Click on the signal icon toggles this — the composite-score numbers panel. */
  @state()
  private salienceOverlayExpanded = false

  private hoveredImageBlockId: string | null = null

  private hoveredImageRect: DOMRect | null = null

  private inputDialogResolve: ((value: string | null) => void) | null = null

  private zoomSnapshot: LiveZoomSnapshot = { blockId: null, breadcrumb: [] }

  /** The binding subscription teardown, if subscribed. */
  private _unsub: (() => void) | null = null

  /** Live status testimony for the provider currently claimed by this host. */
  private _providerLifecycleUnsub: (() => void) | null = null
  private _providerActivationUnsub: (() => void) | null = null
  private _readinessProvider: NonNullable<EditorHostState['provider']> | null = null

  @state()
  private _activationSynced = true

  @state()
  private _activationEditable = true

  @state()
  private _activationPhase: 'loading' | 'offline-clean' | 'offline-dirty' | 'live' | 'conflict' = 'live'

  @state()
  private _activationDurability: 'none' | 'pending' | 'durable' | 'failed' = 'durable'

  @state()
  private _activationConflict: 'deleted' | 'replaced' | 'unfenced' | null = null

  @state()
  private _activationRenderSource: 'pending' | 'memory' | 'indexeddb' | 'snapshot' | 'live' = 'pending'

  /** Separate interaction lock used by wire mode's public setEditable handle. */
  private _requestedEditable = true

  /** Re-measure on container resize. */
  private _ro: ResizeObserver | null = null

  /** Rebind the measured center anchor when a collapse/mode render replaces it. */
  private _layoutObserver: MutationObserver | null = null
  private _layoutMain: HTMLElement | null = null
  private _observedAnchor: Element | null = null
  private readonly _onSplitReposition = (): void => this._position()

  /**
   * The live collaborative editor (the REAL TipTap Editor), or null when the body is a
   * placeholder. Held as the raw editor so the existing `(host as { _editor }).commands`
   * test probes keep reaching the real command surface; the narrow public
   * LiveEditorHandle is projected from it by the `liveEditor` getter.
   */
  private _editor: RawLiveEditor | null = null

  /** Last editability value actually applied to the current EditorView. */
  private _editorEditable: boolean | null = null

  /**
   * The narrow public LiveEditorHandle projected over `_editor`, built ONCE per live
   * editor and held by STABLE reference. Identity tracks the underlying EditorView: the
   * same handle is returned across re-renders while the same editor survives (the
   * mount-once / undo-survival contract is asserted via `liveEditor` identity), and it is
   * cleared on teardown so a rebuilt editor yields a fresh handle.
   */
  private _editorHandle: LiveEditorHandle | null = null

  /**
   * Live content-change subscriptions (W14.1(b)). HOST-level, not handle-level,
   * and deliberately NOT cleared on disconnect — see
   * `onDocumentContentChanged`'s doc comment for both reasons.
   */
  private readonly _contentSubscriptions = new Set<EditorContentSubscription>()

  /**
   * The frozen-ghost crossfade overlay (CONTINUITY PART ONE): a pure-pixel
   * `cloneNode(true)` snapshot of the outgoing editor's rendered DOM, appended
   * as an absolutely-positioned child of `.editor-mount` the instant a
   * DIFFERENT-provider switch begins (see `_reconcileEditor`), so the mount
   * region is never visually empty during the `whenSynced`-gated async remount
   * gap. It carries NO editor, NO provider, NO listeners — inert/aria-hidden/
   * pointer-events:none pixels only, so it cannot affect collab or undo.
   * Removed the instant the new editor has mounted and painted
   * (`_scheduleGhostRemoval`, called from `_mountClaimed`), replaced before a
   * fresher one is created (`_freezeEditorGhost`), and unconditionally cleared
   * on `disconnectedCallback` and whenever `_wantsLiveBody` flips false — every
   * exit path is guarded so no permanent orphan overlay can survive.
   */
  private _editorGhost: HTMLElement | null = null
  // Belt-and-suspenders for the ghost: if the new editor never mounts within a
  // generous window (e.g. neither cache nor room establishes renderability, so
  // `_scheduleGhostRemoval` never fires), drop the stale overlay
  // anyway. Showing the PREVIOUS document's frozen pixels forever is worse than
  // the honest loading/blank state; the backend decouple keeps sync prompt, but
  // continuity must degrade gracefully on its own if it ever hangs again.
  private static readonly GHOST_MAX_LIFETIME_MS = 8000
  private _ghostTimeout: ReturnType<typeof setTimeout> | null = null
  private _zoomUnsub: (() => void) | null = null
  private _wireClickUnsub: (() => void) | null = null
  private _outlinerGutterUnsub: (() => void) | null = null
  private _headingObserver: IntersectionObserver | null = null
  private _headingObservedIds: string[] = []
  private _headingsSignature = ''
  private _headingIntersecting = new Map<string, boolean>()
  private _currentHeadingId: string | null = null
  private _highlightedWireBlockId: string | null = null
  /**
   * WHY the highlight has a mode: hovering a wire card and ARRIVING on a block
   * are different events and cloud-1 drew them differently — a steady, quiet
   * outline that eases in under the pointer, versus a one-shot pulse that
   * announces where you just landed. Shrubbery had collapsed both onto one
   * hard on/off treatment, which reads as blunt even once it is visible.
   */
  private _wireHighlightMode: 'hover' | 'arrival' = 'hover'
  private _activeCommentId: string | null = null
  private _lastFocusRequestToken: number | null = null
  private _blockFocusRetryToken = 0
  private _blockFocusHighlightTimer: ReturnType<typeof setTimeout> | null = null
  private _imageHoverLeaveTimer: ReturnType<typeof setTimeout> | null = null
  private _wireOverlayHoverTimer: ReturnType<typeof setTimeout> | null = null
  private _wireOverlayCloseTimer: ReturnType<typeof setTimeout> | null = null
  private _salienceOverlayHoverTimer: ReturnType<typeof setTimeout> | null = null
  private _salienceOverlayCloseTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * ACTIVE PANE ONLY. The event is dispatched on `ownerDocument`, so every
   * mounted host hears it — with the same document open in two panes (a real
   * thing to do on something long: top in one, bottom in the other), an
   * ungated handler lights the block up in both.
   *
   * The arrival path already had this right: `main.ts` hands `focusRequest` to
   * the active pane and null to the rest, so only one pane ever scrolls. Hover
   * had no equivalent gate. Eschaton's rule, and it generalizes: the highlight
   * does not merely light up, it MOVES you — and only the pane you are working
   * in should move.
   */
  private _onWireHighlightEvent = (event: Event): void => {
    const detail = (event as CustomEvent<WireHighlightBlockDetail>).detail
    const blockId = detail?.blockId ?? null
    // A CLEAR ALWAYS LANDS, whatever pane this is. The gate below is right for
    // a highlight — the event goes to ownerDocument so every mounted host hears
    // it, and only the pane being worked in should light up — but gating the
    // CLEAR too was a bug I shipped in d5fce23 and Beta caught in review.
    //
    // `blockId: null` is the wires panel's mouse-leave (wires-panel.ts's
    // `clearHighlight`), carried on the same event. Dropping it stranded the
    // highlight: hover a card while pane A is active, click into pane B, then
    // leave the card — the clear arrives at an inactive pane A, is discarded,
    // and A keeps a highlight nothing will remove until its next hover.
    //
    // A clear can only ever REMOVE, so honouring it in an inactive pane costs
    // nothing and is strictly safer than the alternative. Only the positive
    // case needs the gate.
    if (blockId === null) {
      this._setWireHighlight(null, 'hover')
      return
    }
    if (!this.paneActive) return
    this._setWireHighlight(blockId, 'hover')
  }

  private _onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (!this.paneActive || event.defaultPrevented || !this._editor || this.originalFileView?.active) return
    const key = event.key.toLowerCase()
    const readOnly = this._effectiveReadOnly()
    if (!readOnly && (event.metaKey || event.ctrlKey) && event.shiftKey && key === 'f') {
      event.preventDefault()
      event.stopPropagation()
      void this._insertFootnoteFromToolbar()
      return
    }
    if (!readOnly && (event.metaKey || event.ctrlKey) && event.shiftKey && event.key === '.') {
      event.preventDefault()
      event.stopPropagation()
      void this._insertCommentFromToolbar()
      return
    }
    if ((event.metaKey || event.ctrlKey) && key === 'f') {
      event.preventDefault()
      event.stopPropagation()
      this._openSearch()
      return
    }
    if (event.key === 'Escape' && this.searchOpen) {
      event.preventDefault()
      event.stopPropagation()
      this._closeSearch()
    }
  }

  /**
   * The provider the current `_editor` was built for — identity-compared to
   * decide rebuild-vs-keep on each update. When the binding hands over a DIFFERENT
   * ProviderHandle (a new room opened), the old editor is destroyed and a fresh
   * one is mounted on the new doc. Same provider ⇒ keep the live editor.
   */
  private _editorProvider: unknown = null

  /**
   * Root-level editor material is reflected onto this shadow host instead of
   * relying on :host-context(). The explicit attribute works in the WebKit
   * desktop target as well as Chromium and lets the page remain a light,
   * physical sheet when the surrounding workspace uses dark chrome.
   */
  private _editorMaterialObserver: MutationObserver | null = null

  private _syncEditorMaterial(): void {
    const root = this.ownerDocument.documentElement
    const material = root?.dataset.editorMaterial
    if (material === 'paper' || material === 'classic-word') {
      this.setAttribute('editor-material', material)
    } else {
      this.removeAttribute('editor-material')
    }
    // Zen mode (the shell's view.zen) hides this host's toolbar.
    this.toggleAttribute('zen', root?.hasAttribute('data-zen') === true)
    // Appearance > Value markers beside the text (off by default): the revised value gutter.
    // Off, the gutter is the right-edge strip it has always been.
    const revised = root?.hasAttribute('data-value-gutter') === true
    if (revised !== this.hasAttribute('value-gutter')) {
      this.toggleAttribute('value-gutter', revised)
      this._closeSalienceOverlay()
      this._syncValueMarks()
      this.requestUpdate()
    }
    // The ambient skin rides the same observer: a skin whose page is a coloured surface
    // (Hotdog Stand) re-scopes the page's roles by `:host([editor-skin=…])`, without :host-context.
    // It is deliberately NOT named data-skin: a host carrying data-skin would itself match the
    // skin's own [data-skin=…] blocks and re-declare the palette at the host (the light one, if
    // data-theme were not mirrored too), shadowing what it inherits from the root.
    const skin = root?.dataset.skin
    if (skin) this.setAttribute('editor-skin', skin)
    else this.removeAttribute('editor-skin')
  }

  private _observeEditorMaterial(): void {
    this._editorMaterialObserver?.disconnect()
    this._editorMaterialObserver = null
    const root = this.ownerDocument.documentElement
    const Observer = this.ownerDocument.defaultView?.MutationObserver
    this._syncEditorMaterial()
    if (!root || !Observer) return
    this._editorMaterialObserver = new Observer(() => this._syncEditorMaterial())
    this._editorMaterialObserver.observe(root, {
      attributes: true,
      attributeFilter: ['data-editor-material', 'data-skin', 'data-zen', 'data-value-gutter'],
    })
  }

  /**
   * Whether a live body SHOULD exist for the current state: an open provider on a
   * document center that is past the loading/error gates. Drives render() choosing
   * the stable mount-target <div> over a placeholder.
   */
  private get _wantsLiveBody(): boolean {
    const s = this.hostState
    return !!(
      s &&
      s.provider &&
      s.centerMode === 'document' &&
      s.status !== 'error' &&
      s.status !== 'loading'
    )
  }

  private _observeLayoutAnchor(): void {
    if (this.layoutMode === 'contained') return
    const anchor = this.ownerDocument.getElementById(ANCHOR_ID)
    if (anchor === this._observedAnchor) return
    if (this._observedAnchor) this._ro?.unobserve(this._observedAnchor)
    this._observedAnchor = anchor
    if (anchor) this._ro?.observe(anchor)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this._observeEditorMaterial()
    this.ownerDocument.addEventListener(
      WIRE_HIGHLIGHT_BLOCK_EVENT,
      this._onWireHighlightEvent as EventListener,
    )
    this.ownerDocument.addEventListener('keydown', this._onDocumentKeyDown, { capture: true })
    this.ownerDocument.addEventListener('focusin', this._onDocumentFocus, { capture: true })
    this.ownerDocument.addEventListener('focusout', this._onDocumentFocus, { capture: true })
    this._subscribe()
    // Reconnect after a real DOM reparent (e.g. the layout-as-data interpreter
    // relocating this host's wrapper under a new split ancestor — LAY-007/
    // design §4.2's "a move must not destroy the EditorView") tears the live
    // editor down via disconnectedCallback -> _teardownEditor, but `hostState`
    // is a plain field (not a Lit reactive property) reseeded to the SAME
    // object reference by `_subscribe()` above, so nothing here otherwise
    // requests an update — `updated()` (and therefore `_reconcileEditor()`)
    // would never run again and the mount target would stay permanently
    // empty. Mirror disconnectedCallback's symmetric `_teardownEditor()` call
    // with an explicit reconcile here; `_reconcileEditor()`/`_mountClaimed`
    // are already idempotent (a no-op once an editor exists, and safely
    // re-triggerable before the mount target is even stamped), so this is
    // safe on every ordinary connect, not just a reparent.
    this._reconcileEditor()
    this._layoutMain = this.closest('.main')
    this._layoutMain?.addEventListener('sl-reposition', this._onSplitReposition)
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._position())
      if (this._layoutMain) this._ro.observe(this._layoutMain)
      this._observeLayoutAnchor()
    }
    if (this._layoutMain && typeof MutationObserver !== 'undefined') {
      this._layoutObserver = new MutationObserver(() => {
        this._observeLayoutAnchor()
        this._position()
      })
      this._layoutObserver.observe(this._layoutMain, { childList: true, subtree: true })
    }
  }

  override disconnectedCallback(): void {
    this.ownerDocument.removeEventListener(
      WIRE_HIGHLIGHT_BLOCK_EVENT,
      this._onWireHighlightEvent as EventListener,
    )
    this.ownerDocument.removeEventListener('keydown', this._onDocumentKeyDown, { capture: true })
    this.ownerDocument.removeEventListener('focusin', this._onDocumentFocus, { capture: true })
    this.ownerDocument.removeEventListener('focusout', this._onDocumentFocus, { capture: true })
    this.removeAttribute('data-focus-inside')
    this._unsub?.()
    this._unsub = null
    this._providerLifecycleUnsub?.()
    this._providerLifecycleUnsub = null
    this._providerActivationUnsub?.()
    this._providerActivationUnsub = null
    this._readinessProvider = null
    this._layoutMain?.removeEventListener('sl-reposition', this._onSplitReposition)
    this._layoutObserver?.disconnect()
    this._layoutObserver = null
    this._layoutMain = null
    this._observedAnchor = null
    this._ro?.disconnect()
    this._ro = null
    this._editorMaterialObserver?.disconnect()
    this._editorMaterialObserver = null
    // Drop any frozen-ghost overlay — an unmount must never leave one orphaned.
    this._removeEditorGhost()
    // Tear down the live EditorView so its ProseMirror/CRDT bindings are released.
    this._teardownEditor()
    // Nothing may fire at a content subscriber while the host is detached — a
    // DOM relocation is not a content change. The subscriptions themselves
    // survive (see `onDocumentContentChanged`); only the armed windows drop.
    this._cancelPendingContentNotify()
    super.disconnectedCallback()
  }

  /** Whether the focus is in this pane, its popovers included (see the quiet bar at the end of the styles). */
  private readonly _onDocumentFocus = (event: FocusEvent): void => {
    const inside = event.composedPath().includes(this)
    // Focus that leaves for another element is settled by that element's focusin.
    if (event.type === 'focusin') this.toggleAttribute('data-focus-inside', inside)
    else if (inside && !event.relatedTarget) this.removeAttribute('data-focus-inside')
  }

  /** Paint the comments named in `commentPaint` in their colours (a constructed sheet: no runtime <style>, CSP-safe). */
  private paintComments(): void {
    const root = this.shadowRoot
    if (!root || typeof CSSStyleSheet !== 'function') return
    if (!this.commentPaintSheet) {
      this.commentPaintSheet = new CSSStyleSheet()
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, this.commentPaintSheet]
    }
    const washes: Readonly<Record<string, readonly [string, string]>> = {
      yellow: ['rgba(250, 204, 21, 0.40)', 'rgb(202, 138, 4)'],
      green: ['rgba(74, 200, 120, 0.32)', 'rgb(22, 128, 61)'],
      blue: ['rgba(86, 156, 245, 0.30)', 'rgb(37, 99, 235)'],
      pink: ['rgba(240, 110, 170, 0.28)', 'rgb(190, 24, 93)'],
    }
    const rules: string[] = []
    for (const [id, paint] of this.commentPaint ?? []) {
      const [wash, line] = washes[paint.color] ?? washes.yellow!
      const selector = `.editor-mount .ProseMirror .comment-mark[data-comment-id="${id.replace(/["\\]/g, '\\$&')}"]`
      rules.push(paint.kind === 'highlight'
        ? `${selector} { background: ${wash}; border-bottom-color: transparent; }`
        : `${selector} { background: ${wash}; border-bottom-color: ${line}; }`)
    }
    try { this.commentPaintSheet.replaceSync(rules.join('\n')) } catch { /* an id the sheet could not take is left unpainted */ }
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has('commentPaint')) this.paintComments()
    // The page makes room for the Text view's Contents panel (see `.reader-contents`).
    this.toggleAttribute('data-reader-contents', this._readerContentsOpen && this._readerTextBarShown())
    if (changed.has('binding')) this._subscribe()
    // Reconcile the live body AFTER render() has stamped/removed the mount target.
    this._reconcileEditor()
    if (changed.has('documentAccess')) this._syncDocumentAccess()
    if (changed.has('initialZoomBlockId') && this._editor) this._applyInitialZoom()
    if (changed.has('focusRequest') && this._editor) this._applyFocusRequest()
    if (changed.has('salienceBundle')) {
      // The shell updates the bundle optimistically and rolls it back on a
      // failed write, so a new bundle is the truth either way: a rating
      // pending here only bridges the moment before it arrives. Keeping one
      // past that would show a rating that failed, or hide one an agent or
      // another window just changed.
      this._pendingRatings.clear()
      this._syncValueMarks()
    }
    if (changed.has('wireBundle')) {
      this._syncWireIndicators()
      this._syncValueMarks()
      this._syncMarginGloss()
      this._closeWireOverlay()
    }
    // NO analogous `changed.has('salienceBundle') → close` here — unlike
    // wireBundle (which only changes on document-switch/create/delete, rare
    // events unrelated to the open overlay), a click on the gutter's own
    // importance/valence icon is exactly what updates salienceBundle next.
    // Auto-closing on that change would close the popover the instant a
    // rating landed — the real document-switch case is already covered by
    // `_teardownEditor()`'s own `_closeSalienceOverlay()` call.
    this._syncWireHighlight()
    this._position()
    this._paintZoomBreadcrumb()
    this._paintImageResizeButton()
  }

  private _syncDocumentAccess(): void {
    const readOnly = this._effectiveReadOnly()
    this.toggleAttribute('data-document-read-only', readOnly)
    const revealFolds = this._toolbarReadOnly()
    if (this.hasAttribute('data-reveal-folds') !== revealFolds) {
      this.toggleAttribute('data-reveal-folds', revealFolds)
      if (!revealFolds && this._editor) {
        // A reader can select text inside a saved fold. When editing resumes
        // its next keystroke must land on a visible block.
        const active = this._activeBlockId()
        const shown = active && liveRevealTarget(this._editor as never, new Set(this._blockIdCandidates(active)))
        if (shown && !shown.itself) {
          const position = this._blockPosForId(shown.blockId)
          if (position !== null) placeCaretInBlock(this._editor, position)
        }
      }
      if (this._editorHandle) this._syncHeadingObserver()
    }
    if (this._editorProvider) {
      this.setAttribute(
        'data-document-activation',
        this._activationPhase,
      )
      this.setAttribute('data-document-render-source', this._activationRenderSource)
      this.setAttribute('data-document-durability', this._activationDurability)
      if (this._activationConflict) {
        this.setAttribute('data-document-conflict', this._activationConflict)
      } else {
        this.removeAttribute('data-document-conflict')
      }
    } else {
      this.removeAttribute('data-document-activation')
      this.removeAttribute('data-document-render-source')
      this.removeAttribute('data-document-durability')
      this.removeAttribute('data-document-conflict')
    }
    // Provider/readiness promises can settle in the same turn that a Surface
    // is being detached. During that narrow DOM-removal phase happy-dom (and
    // potentially a custom-element reparent) can still report the host itself
    // as connected after its shadow host/editor DOM has ceased to be usable.
    // Require the concrete EditorView mount testimony before driving it.
    const editorDom = this.renderRoot?.querySelector('.editor-mount > .ProseMirror')
    const shadowStillOwned = this.shadowRoot?.host === this
    const editable = !readOnly
    if (
      this.isConnected
      && shadowStillOwned
      && editorDom?.isConnected
      && this._editor
      && this._editorEditable !== editable
    ) {
      this._editor.setEditable(editable)
      this._editorEditable = editable
    }
  }

  private _effectiveReadOnly(): boolean {
    return (
      (this.documentAccess?.readOnly ?? false)
      || !this._activationEditable
      || this._activationPhase === 'conflict'
      || (
        this._activationDurability === 'failed'
        && this._activationPhase !== 'live'
      )
      || !this._requestedEditable
    )
  }

  /**
   * Toolbar read-only presentation describes document authority, not a
   * temporary interaction lock such as wire targeting.
   */
  private _toolbarReadOnly(): boolean {
    return (
      (this.documentAccess?.readOnly ?? false)
      || !this._activationEditable
      || this._activationPhase === 'conflict'
      || (
        this._activationDurability === 'failed'
        && this._activationPhase !== 'live'
      )
    )
  }

  private _observeProviderReadiness(
    provider: NonNullable<EditorHostState['provider']> | null,
  ): void {
    if (this._readinessProvider === provider) return
    this._providerLifecycleUnsub?.()
    this._providerLifecycleUnsub = null
    this._providerActivationUnsub?.()
    this._providerActivationUnsub = null
    this._readinessProvider = provider
    if (!provider) {
      this._activationSynced = true
      this._activationEditable = true
      this._activationPhase = 'live'
      this._activationDurability = 'durable'
      this._activationConflict = null
      this._activationRenderSource = 'pending'
      this._requestedEditable = true
      this._syncDocumentAccess()
      return
    }
    this._activationSynced = provider.lifecycle.get().synchronized
    this._activationEditable = this._activationSynced
    this._activationPhase = provider.activation?.get().phase
      ?? (this._activationSynced ? 'live' : 'loading')
    this._activationDurability = provider.activation?.get().durability
      ?? (this._activationSynced ? 'durable' : 'none')
    this._activationConflict = provider.activation?.get().conflict ?? null
    this._activationRenderSource = 'pending'
    this._requestedEditable = true
    this._providerLifecycleUnsub = provider.lifecycle.subscribe(lifecycle => {
      // Initial sync unlocks this provider permanently. A later reconnect is a
      // live continuity event, not a return to cached-activation semantics.
      if (lifecycle.synchronized && !this._activationSynced) {
        this._activationSynced = true
        if (!provider.activation) this._activationPhase = 'live'
        this._syncDocumentAccess()
      }
    })
    this._providerActivationUnsub = provider.activation?.subscribe(activation => {
      if (this._readinessProvider !== provider) return
      this._activationPhase = activation.phase
      this._activationDurability = activation.durability
      this._activationConflict = activation.conflict
      if (activation.phase === 'conflict') this._activationEditable = false
      this._syncDocumentAccess()
      this.requestUpdate()
    }) ?? null
    void provider.whenEditable.then(() => {
      if (
        this._readinessProvider !== provider
        || this._activationPhase === 'conflict'
      ) return
      this._activationEditable = true
      this._syncDocumentAccess()
      this.requestUpdate()
    })
    void provider.whenSynced.then(() => {
      if (this._readinessProvider !== provider || this._activationSynced) return
      this._activationSynced = true
      if (!provider.activation) this._activationPhase = 'live'
      this._syncDocumentAccess()
      this.requestUpdate()
    })
    void provider.renderSource.then(source => {
      if (this._readinessProvider !== provider) return
      this._activationRenderSource = source
      this._syncDocumentAccess()
    })
    this._syncDocumentAccess()
  }

  /** (Re)subscribe to the current binding; seed hostState from get(). */
  private _subscribe(): void {
    this._unsub?.()
    this._unsub = null
    const b = this.binding
    if (!b) {
      this._observeProviderReadiness(null)
      this.hostState = null
      return
    }
    const seed = b.get()
    this._observeProviderReadiness(seed.provider)
    this.hostState = seed
    this._unsub = b.subscribe((v) => {
      this._observeProviderReadiness(v.provider)
      this.hostState = v
    })
  }

  /**
   * Measure the anchor + `.main` and write the four float vars onto :host.
   * R-FIXED-CB: writes ONLY --editor-x/y/w/h. happy-dom returns zero rects, so
   * this is a no-op there (pixel positioning is browser-mode territory).
   */
  private _position(): void {
    if (this.layoutMode === 'contained') return
    const main = this.closest('.main') as HTMLElement | null
    const doc = this.ownerDocument
    const anchor = doc ? doc.getElementById(ANCHOR_ID) : null
    if (!main || !anchor) return
    const vars = computeHostVars(anchor.getBoundingClientRect(), main.getBoundingClientRect())
    this.style.setProperty('--editor-x', vars['--editor-x'])
    this.style.setProperty('--editor-y', vars['--editor-y'])
    this.style.setProperty('--editor-w', vars['--editor-w'])
    this.style.setProperty('--editor-h', vars['--editor-h'])
  }

  /**
   * Reconcile the imperative live editor against the current binding state, run
   * AFTER render() has stamped (or removed) the mount target.
   *
   *   - want a live body, none yet              → mount on the provider's doc;
   *   - want a live body, provider CHANGED      → destroy old, mount on new doc;
   *   - want a live body, same provider         → keep (the whole point: the live
   *                                               EditorView survives re-renders);
   *   - do NOT want a live body but one exists  → destroy (back to placeholder).
   *
   * The history-ownership handoff is sealed inside createLiveCollabEditor: the
   * kernel roster is collaborative (undoRedo dropped), while one room authority
   * records undo across every EditorView attachment.
   *
   * REQUIRED SHELL INVARIANT (the undo-survival contract — load-bearing, tested by
   * sh-editor-host-collab-body.test.ts's second-order mount-once + negative guard):
   * the live EditorView (and therefore its lease on room history)
   * survives a branch/app switch ONLY while the shell keeps BOTH conjuncts true
   * across the re-render: (1) it re-emits the SAME ProviderHandle object (identity,
   * not an equal-but-fresh copy — provider identity IS the survival anchor; an
   * accidentally re-created handle forces a rebuild and DROPS history), AND (2) it
   * holds centerMode==='document' with provider non-null. Flip either and
   * _wantsLiveBody goes false → _teardownEditor() → editor.destroy() → undo history
   * is lost. The host trusts this contract (identity compare, no defensive
   * cache-by-room-key) — exactly where garden put the keying responsibility, minus
   * the store coupling. The shell OWNS provider.destroy(); the host destroys only
   * its Editor.
   */
  private _reconcileEditor(): void {
    const s = this.hostState
    if (!this._wantsLiveBody) {
      // The render is about to swap `.editor-mount` out for the placeholder tree
      // entirely (render() branches on _wantsLiveBody) — no future mount will
      // ever paint over a ghost here, so drop it now rather than leave an
      // orphaned reference to a node Lit is about to detach anyway.
      this._removeEditorGhost()
      this._teardownEditor()
      return
    }
    const provider = s!.provider!
    // A DIFFERENT (or first) provider → drop any old editor and CLAIM this one
    // synchronously, then kick the sync-gated mount. Claiming up front means a
    // re-entrant update for the SAME provider falls through to the retry path
    // below instead of double-mounting across the async sync gate.
    if (this._editorProvider !== provider) {
      // FROZEN-GHOST CROSSFADE: snapshot the outgoing editor's rendered pixels
      // BEFORE teardown destroys its DOM, so `.editor-mount` is never visually
      // empty during the whenRenderable-gated gap below. Pure pixels — no editor,
      // no provider, no listeners; see `_editorGhost`'s doc comment.
      this._freezeEditorGhost()
      this._teardownEditor()
      this._editorProvider = provider
      // A proven cached update can paint before the room handshake. Editing is
      // independently gated by initial whenSynced testimony above.
      void provider.whenRenderable.then(() => this._mountClaimed(provider))
      return
    }
    // SAME provider already claimed. If the mount target appeared only on this
    // render (e.g. status idle→ready stamped .editor-mount after the claim) and
    // sync had already resolved, mount now. Idempotent: _mountClaimed no-ops if an
    // editor already exists or the target is still absent.
    if (!this._editor) void provider.whenRenderable.then(() => this._mountClaimed(provider))
  }

  /**
   * Mount the live editor for an already-CLAIMED provider, if the claim still
   * holds and the mount target is present. Idempotent + provider-guarded so the
   * sync-gate microtask cannot mount onto a stale/closed room.
   */
  private _mountClaimed(provider: NonNullable<EditorHostState['provider']>): void {
    if (this._editorProvider !== provider) return // claim revoked (swapped/closed/disconnected)
    if (this._editor) return // already mounted
    const el = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!el) return // target not stamped yet; a later update retries
    // Forward the opaque kernel-options (the assembled wikilink callbacks) into the
    // kernel slot. `collaborative` is forced ON inside createLiveCollabEditor — it is
    // structurally absent from EditorKernelOptions, so room history stays the sole
    // recording authority. null kernelOptions ⇒ undefined slot (a bare collab editor,
    // the rung-3 shape).
    // The real Editor IS structurally a RawLiveEditor (getText/destroy + commands.
    // insertWikiLink). Holding it raw keeps the existing `(host as { _editor }).commands`
    // probes valid; the public narrow handle is projected by the `liveEditor` getter.
    let editor: RawLiveEditor
    const editable = !this._effectiveReadOnly()
    try {
      editor = createLiveCollabEditor({
        element: el,
        doc: provider.doc,
        awareness: provider.awareness,
        kernel: this.kernelOptions ?? undefined,
        editable,
      }) as unknown as RawLiveEditor
    } catch (error) {
      // A failed mount must never leave a frozen ghost stranded over a dead
      // mount target — no future success will arrive to clear it.
      this._removeEditorGhost()
      throw error
    }
    this._editor = editor
    // On a room change the outgoing editor's frozen copy still precedes
    // this one. It disappears after a frame, taking any observers with it.
    const editorRoot = el.querySelector<HTMLElement>(':scope > .ProseMirror')
    if (editorRoot) this._outlinerGutterUnsub = installOutlinerGutter(el, editorRoot)
    this._editorEditable = editable
    this._syncDocumentAccess()
    const onGutterMouseDown = (event: MouseEvent): void => this._onEditorGutterMouseDown(event)
    const onWireClick = (event: MouseEvent): void => this._onEditorWireClick(event)
    const onTextClick = (event: MouseEvent): void => this._onEditorTextClick(event)
    const onLineKeyUp = (event: KeyboardEvent): void => this._syncLineCaret(event)
    const onTypingRelease = (): void => this._markTyping(false)
    const onWireMouseMove = (event: MouseEvent): void => this._onEditorWireMouseMove(event)
    const onWireMouseOver = (event: MouseEvent): void => this._onEditorWireMouseMove(event)
    const onSalienceMouseMove = (event: MouseEvent): void => this._onEditorSalienceMouseMove(event)
    const onSalienceMouseOver = (event: MouseEvent): void => this._onEditorSalienceMouseMove(event)
    const onEditorMouseLeave = (): void => this._onEditorMouseLeave()
    const onImageMouseOver = (event: MouseEvent): void => this._onImageMouseOver(event)
    const onImageMouseOut = (event: MouseEvent): void => this._onImageMouseOut(event)
    el.addEventListener('mousedown', onGutterMouseDown)
    el.addEventListener('click', onWireClick)
    el.addEventListener('click', onTextClick)
    el.addEventListener('keyup', onLineKeyUp)
    el.addEventListener('mousemove', onTypingRelease)
    el.addEventListener('mousemove', onWireMouseMove)
    el.addEventListener('mouseover', onWireMouseOver)
    el.addEventListener('mousemove', onSalienceMouseMove)
    el.addEventListener('mouseover', onSalienceMouseOver)
    el.addEventListener('mouseleave', onEditorMouseLeave)
    el.addEventListener('mouseover', onImageMouseOver)
    el.addEventListener('mouseout', onImageMouseOut)
    const onImageError = (event: Event): void => { void this._recoverImage(event) }
    const onImagePaste = (event: ClipboardEvent): void => this._onImagePaste(event)
    const onImageDragOver = (event: DragEvent): void => this._onImageDragOver(event)
    const onImageDrop = (event: DragEvent): void => this._onImageDrop(event)
    // Capture: an image's error does not bubble, and the editor would take a paste or a drop first.
    el.addEventListener('error', onImageError, true)
    el.addEventListener('paste', onImagePaste, true)
    el.addEventListener('dragover', onImageDragOver, true)
    el.addEventListener('drop', onImageDrop, true)
    // Images that failed before this listener was there.
    for (const image of el.querySelectorAll('img')) if (image.complete && !image.naturalWidth) void this._recoverImage({ target: image })
    this._wireClickUnsub = () => {
      el.removeEventListener('mousedown', onGutterMouseDown)
      el.removeEventListener('click', onWireClick)
      el.removeEventListener('click', onTextClick)
      el.removeEventListener('keyup', onLineKeyUp)
      el.removeEventListener('mousemove', onTypingRelease)
      el.removeEventListener('mousemove', onWireMouseMove)
      el.removeEventListener('mouseover', onWireMouseOver)
      el.removeEventListener('mousemove', onSalienceMouseMove)
      el.removeEventListener('mouseover', onSalienceMouseOver)
      el.removeEventListener('mouseleave', onEditorMouseLeave)
      el.removeEventListener('mouseover', onImageMouseOver)
      el.removeEventListener('mouseout', onImageMouseOut)
      el.removeEventListener('error', onImageError, true)
      el.removeEventListener('paste', onImagePaste, true)
      el.removeEventListener('dragover', onImageDragOver, true)
      el.removeEventListener('drop', onImageDrop, true)
    }
    const onTransaction = (event?: { transaction?: { docChanged?: boolean } }): void => {
      // Tables have no persisted block ID: a document edit invalidates an open
      // positional menu rather than silently retargeting it.
      if (this._outlinerMenuId === '' && event?.transaction?.docChanged) this._closeOutlinerMenu(false)
      // A transaction that changed the document is typing; a bare selection
      // move is not, which is why this is here and not in onSelectionUpdate.
      this._markTyping(true)
      this._syncZoomSnapshot()
      this._syncSearchState()
      this._syncFormatState()
      this._syncFocusedBlock()
      this._syncWireIndicators()
      this._syncWireHighlight()
      this._syncActiveComment()
      this._syncHeadingObserver()
      this._emitStructureChange('transaction')
    }
    const onSelectionUpdate = (): void => {
      this._syncFocusedBlock()
      this._emitStructureChange('selection')
    }
    const onEditorFocus = (): void => {
      this._discardToolbarSelection()
      onSelectionUpdate()
    }
    editor.on('transaction', onTransaction)
    editor.on('selectionUpdate', onSelectionUpdate)
    editor.on('focus', onEditorFocus)
    this._zoomUnsub = () => {
      editor.off('transaction', onTransaction)
      editor.off('selectionUpdate', onSelectionUpdate)
      editor.off('focus', onEditorFocus)
    }
    // Build the public handle ONCE, held by stable reference (identity = the EditorView's
    // lifetime). getText()/destroy() pass straight through; insertWikiLink delegates to
    // the kernel's REAL commands.insertWikiLink (the public insert path the glue uses).
    this._editorHandle = {
      getText: () => editor.getText(),
      getJSON: (): LiveDocumentJSON => editor.getJSON(),
      getActiveBlockId: (): string | null => this._activeBlockId(),
      getOverlayAnchorRect: (): EditorOverlayAnchorRect | null => this._overlayAnchorRect(),
      restoreHtml: (html, { focus = true } = {}): boolean => {
        if (focus) editor.commands.focus()
        return editor.commands.setContent(html)
      },
      insertWikiLink: (attrs: LiveWikiLinkAttrs): boolean =>
        editor.commands.insertWikiLink(attrs),
      insertCitation: (attrs: LiveCitationAttrs): boolean =>
        editor.commands.insertCitation(attrs),
      insertWikiLinkAt: (
        range: { from: number; to: number },
        attrs: LiveWikiLinkAttrs,
      ): boolean => this._insertWikiLinkAt(range, attrs),
      insertZoteroPromotion: (promotion: LiveZoteroPromotion): LiveZoteroPromotionResult =>
        this._insertZoteroPromotion(promotion),
      insertTagChipAt: (
        range: { from: number; to: number },
        attrs: LiveTagChipAttrs,
      ): boolean => this._insertTagChipAt(range, attrs),
      insertTagTextAt: (range: { from: number; to: number }, name: string): boolean =>
        this._insertTagTextAt(range, name),
      runSlashCommandAt: (
        range: { from: number; to: number },
        commandId: LiveSlashCommandId,
      ): Promise<boolean> => this._runSlashCommandAt(range, commandId),
      setActiveComment: (commentId: string | null, options?: { readonly scroll?: boolean }): boolean =>
        this._setActiveComment(commentId, options),
      removeComment: (commentId: string): boolean => this._removeComment(commentId),
      getZoomSnapshot: () => liveZoomSnapshot(editor as never),
      zoomIntoBlock: (blockId: string): boolean => editor.commands.zoomIntoBlock(blockId),
      zoomToAncestor: (blockId: string): boolean => editor.commands.zoomToAncestor(blockId),
      zoomOut: (): boolean => editor.commands.zoomOut(),
      setEditable: (editable: boolean): void => {
        this._requestedEditable = editable
        this._syncDocumentAccess()
      },
      getBlockElement: (blockId: string): HTMLElement | null => this._blockElement(blockId),
      getOrderedBlockElements: (): HTMLElement[] => this._orderedBlockElements(),
      focusBlock: (blockId: string): boolean => this._focusEditorBlock(blockId),
      revealBlock: (blockId: string, options?: { readonly caret?: boolean }): boolean => {
        const shown = liveRevealTarget(editor as never, new Set(this._blockIdCandidates(blockId)), this._toolbarReadOnly())
        if (!shown) return false
        if (options?.caret && shown.itself) return this._focusEditorBlock(shown.blockId)
        this._focusBlockWithRetry(shown.blockId)
        return true
      },
      getHeadings: (): LiveHeadingOutlineEntry[] => liveHeadingOutline(editor as never, this._toolbarReadOnly()),
      getCurrentHeadingId: (): string | null => this._currentHeadingId,
      runOutlinerCommand: (command: LiveOutlinerCommand): void => this._runOutlinerCommand(command),
      destroy: () => editor.destroy(),
    }
    this._applyInitialZoom()
    this._syncZoomSnapshot()
    this._syncFormatState()
    this._syncFocusedBlock()
    this._syncWireIndicators()
    this._syncValueMarks()
    this._syncMarginGloss()
    this._syncWireHighlight()
    this._syncActiveComment()
    this._applyFocusRequest()
    this._syncHeadingObserver()
    queueMicrotask(() => this._emitStructureChange('mounted'))
    // The new editor is stamped into the DOM; drop the frozen ghost once it has
    // actually painted (see _scheduleGhostRemoval) rather than the instant it
    // mounts, so the crossfade never reveals an unpainted frame underneath.
    this._scheduleGhostRemoval()
  }

  /**
   * FROZEN-GHOST CROSSFADE (CONTINUITY PART ONE) — snapshot the currently-live
   * editor's rendered DOM as an inert overlay covering `.editor-mount`, so a
   * DIFFERENT-provider switch (see `_reconcileEditor`) never exposes an empty
   * mount region during the `whenRenderable`-gated remount gap. Pure pixels: a
   * `cloneNode(true)` of the outgoing content, NOT the live editor/provider —
   * it cannot affect collab or undo.
   *
   * A no-op when there is nothing live to snapshot (`_editor` is null — e.g. a
   * rapid A→B→C switch fires again before B ever mounted): in that case any
   * PRIOR ghost is left exactly as-is, still covering the box, rather than
   * being removed with nothing to replace it. Replacing only happens when
   * there is genuinely fresher content to freeze, which is also the one moment
   * a stale prior ghost is dropped (the rapid-switch no-stacking guarantee).
   */
  private _freezeEditorGhost(): void {
    if (!this._editor) return
    const el = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!el) return
    const liveChildren = Array.from(el.children).filter(
      (child) => !child.hasAttribute('data-sh-editor-ghost'),
    )
    if (liveChildren.length === 0) return // nothing rendered yet to freeze
    const overlay = this.ownerDocument.createElement('div')
    overlay.setAttribute('data-sh-editor-ghost', '')
    overlay.setAttribute('aria-hidden', 'true')
    overlay.toggleAttribute('inert', true)
    overlay.style.position = 'absolute'
    overlay.style.inset = '0'
    overlay.style.overflow = 'auto'
    overlay.style.zIndex = '1'
    overlay.style.pointerEvents = 'none'
    overlay.style.userSelect = 'none'
    for (const child of liveChildren) overlay.appendChild(child.cloneNode(true))
    overlay.scrollTop = el.scrollTop
    overlay.scrollLeft = el.scrollLeft
    // Only now drop any earlier ghost — the fresh one is ready to take its
    // place immediately, so the box is never uncovered even for a frame.
    this._removeEditorGhost()
    el.appendChild(overlay)
    this._editorGhost = overlay
    // Self-expire if no mount ever removes it (see the field's doc comment).
    // Captured `overlay` is compared by identity so a fresher ghost is untouched.
    this._ghostTimeout = setTimeout(() => {
      if (this._editorGhost === overlay) this._removeEditorGhost()
    }, ShEditorHost.GHOST_MAX_LIFETIME_MS)
  }

  /**
   * Remove the ghost overlay, if any. Safe and idempotent on every exit path —
   * this is the guarantee that no permanent frozen overlay can survive: called
   * from `_reconcileEditor`'s `!_wantsLiveBody` branch, `disconnectedCallback`,
   * a failed mount in `_mountClaimed`, and (via `_scheduleGhostRemoval`) a
   * successful one.
   */
  private _removeEditorGhost(): void {
    if (this._ghostTimeout !== null) {
      clearTimeout(this._ghostTimeout)
      this._ghostTimeout = null
    }
    this._editorGhost?.remove()
    this._editorGhost = null
  }

  /**
   * Drop the frozen ghost one paint after the new editor has mounted, so the
   * crossfade never reveals an unpainted frame underneath it. Captures the
   * exact overlay reference at schedule time and only removes THAT node —
   * if a newer switch has since replaced or cleared `_editorGhost`, this is a
   * no-op (never clobbers a fresher ghost or an already-clean state).
   */
  private _scheduleGhostRemoval(): void {
    const ghost = this._editorGhost
    if (!ghost) return
    const raf: (cb: FrameRequestCallback) => void =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb) => setTimeout(() => cb(Date.now()), 0)
    raf(() => {
      if (this._editorGhost === ghost) this._removeEditorGhost()
    })
  }

  private _emitStructureChange(reason: EditorStructureChangeDetail['reason']): void {
    this.dispatchEvent(new CustomEvent<EditorStructureChangeDetail>(EDITOR_STRUCTURE_CHANGE_EVENT, {
      bubbles: true,
      composed: true,
      detail: {
        reason,
        activeBlockId: this._activeBlockId(),
        headingsSignature: this._structureHeadingsSignature(reason),
      },
    }))
    // Same triggers, different channel: this event carries NO content by design
    // (`{reason, activeBlockId}`), so W14.1's subscribers are armed here and
    // read the document themselves when their window fires.
    this._scheduleContentNotify(reason)
  }

  private _structureHeadingsSignature(reason: EditorStructureChangeDetail['reason']): string {
    // 'transaction' just ran _syncHeadingObserver, so the cached value is fresh;
    // 'selection' cannot change headings; only 'mounted' needs a first read.
    if (reason === 'mounted') {
      const editor = this._editor
      this._headingsSignature = editor ? headingsSignature(liveHeadingOutline(editor as never, this._toolbarReadOnly())) : ''
    }
    return this._headingsSignature
  }

  private _emitHeadingInViewChange(): void {
    this.dispatchEvent(new CustomEvent<EditorHeadingInViewDetail>(EDITOR_HEADING_IN_VIEW_EVENT, {
      bubbles: true,
      composed: true,
      detail: { blockId: this._currentHeadingId },
    }))
  }

  /**
   * (Re)builds the IntersectionObserver tracking which heading owns the
   * current scroll position, rooted at `.editor-mount` (the actual scroll
   * container — see its CSS `overflow: auto`). Cheap no-op when the observed
   * heading id set hasn't changed since last call (typing inside a heading
   * fires a transaction but doesn't add/remove headings).
   */
  private _syncHeadingObserver(): void {
    const editor = this._editor
    const mount = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!editor || !mount) {
      this._headingsSignature = ''
      this._teardownHeadingObserver()
      return
    }
    const outline = liveHeadingOutline(editor as never, this._toolbarReadOnly())
    this._headingsSignature = headingsSignature(outline)
    if (this._readerContentsOpen) this._readerHeadings = outline
    const ids = outline.map((h) => h.id)
    const unchanged = ids.length === this._headingObservedIds.length
      && ids.every((id, i) => id === this._headingObservedIds[i])
    if (unchanged) return

    this._headingObserver?.disconnect()
    this._headingIntersecting.clear()
    this._headingObservedIds = ids
    if (ids.length === 0) {
      this._headingObserver = null
      this._setCurrentHeadingId(null)
      return
    }
    // Shrink the root's effective bottom edge so a heading only counts as
    // "in view" once it's within the top band — standard scroll-spy behavior,
    // matching how a table of contents is expected to track reading position.
    const observer = new IntersectionObserver(
      (entries) => this._onHeadingIntersection(entries),
      { root: mount, rootMargin: '0px 0px -70% 0px', threshold: 0 },
    )
    for (const id of ids) {
      const el = this._blockElement(id)
      if (el) observer.observe(el)
    }
    this._headingObserver = observer
    this._recomputeCurrentHeadingId()
  }

  private _onHeadingIntersection(entries: IntersectionObserverEntry[]): void {
    for (const entry of entries) {
      const id = (entry.target as HTMLElement).getAttribute('data-block-id')
      if (id) this._headingIntersecting.set(id, entry.isIntersecting)
    }
    this._recomputeCurrentHeadingId()
  }

  /**
   * The last (lowest, most-recently-scrolled-past) intersecting heading in
   * document order. Starts from the current id rather than null so scrolling
   * past the last heading (nothing left intersecting the tracking band)
   * keeps that heading highlighted instead of dropping the highlight.
   */
  private _recomputeCurrentHeadingId(): void {
    let candidate: string | null = this._currentHeadingId
    for (const id of this._headingObservedIds) {
      if (this._headingIntersecting.get(id)) candidate = id
    }
    if (candidate !== null && !this._headingObservedIds.includes(candidate)) candidate = null
    this._setCurrentHeadingId(candidate)
  }

  private _setCurrentHeadingId(blockId: string | null): void {
    if (blockId === this._currentHeadingId) return
    this._currentHeadingId = blockId
    if (this._readerContentsOpen) this.requestUpdate()
    this._emitHeadingInViewChange()
  }

  private _teardownHeadingObserver(): void {
    this._headingObserver?.disconnect()
    this._headingObserver = null
    this._headingObservedIds = []
    this._headingIntersecting.clear()
    this._setCurrentHeadingId(null)
  }

  private _orderedBlockElements(): HTMLElement[] {
    const mount = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!mount) return []
    return Array.from(mount.querySelectorAll<HTMLElement>('.ProseMirror [data-block-id]'))
  }

  private _blockElement(blockId: string): HTMLElement | null {
    const normalized = blockId.trim()
    if (!normalized) return null
    const candidates = new Set<string>([normalized])
    if (normalized.startsWith('block-')) {
      const short = normalized.slice('block-'.length)
      if (short) candidates.add(short)
    } else {
      candidates.add(`block-${normalized}`)
    }
    return this._orderedBlockElements().find((block) => {
      const candidate = block.getAttribute('data-block-id')
      return candidate !== null && candidates.has(candidate)
    }) ?? null
  }

  private _focusEditorBlock(blockId: string): boolean {
    const editor = this._editor
    const candidates = new Set(this._blockIdCandidates(blockId))
    const doc = editor?.state.doc
    if (!editor || !doc || candidates.size === 0) return false
    let selectionPosition: number | null = null
    doc.descendants((node, pos) => {
      const id = node.attrs?.['data-block-id']
      if (typeof id !== 'string' || !candidates.has(id)) return true
      selectionPosition = pos + 1
      return false
    })
    if (selectionPosition === null) return false
    editor.commands.setTextSelection(selectionPosition)
    editor.commands.focus()
    this._blockElement(blockId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    // An arrival: the caller navigated us here, so it gets the pulse.
    this._pulseBlock(blockId)
    return true
  }

  private _activeBlockId(): string | null {
    const editor = this._editor
    if (!editor) return null
    const sel = editor.state.selection
    const { $from } = sel
    // A task's inner paragraph has an editor id, but gardend projects the
    // enclosing list item as the block. Link to the same id its index exposes.
    if ($from.depth > 1) {
      const item = $from.node(1)
      const id = item.attrs?.['data-block-id']
      if (item.type?.name === 'listItem' && typeof id === 'string' && id) return id
    }
    for (let depth = $from.depth; depth >= 0; depth--) {
      const node = $from.node(depth)
      const id = node.attrs?.['data-block-id']
      if (typeof id === 'string' && id.length > 0) return id
    }
    if ('node' in sel) {
      const node = (sel as { node?: { attrs?: Record<string, unknown> } }).node
      const id = node?.attrs?.['data-block-id']
      if (typeof id === 'string' && id.length > 0) return id
    }
    return null
  }

  /** Prefer the selected visible source block, then the first visible source block. */
  getPdfSourceLocation(): EditorPdfSourceLocation | null {
    const editor = this._editor
    if (!editor) return null
    const candidates = new Map<string, EditorPdfSourceLocation>()
    const visit = (value: unknown): void => {
      if (!value || typeof value !== 'object') return
      const node = value as { attrs?: Record<string, unknown>; content?: unknown[] }
      const attrs = node.attrs
      const id = attrs?.['data-block-id']
      const rawAnchor = attrs?.[PDF_SOURCE_ANCHOR_ATTRIBUTE]
      const rawPage = attrs?.['data-source-page'] ?? attrs?.['data-pdf-page']
      if (typeof id === 'string' && id && (rawAnchor != null || rawPage != null)) {
        const page = Number(rawPage)
        candidates.set(id, {
          blockId: id, rawAnchor, text: pdfSourceText(node),
          pageNumber: Number.isSafeInteger(page) && page > 0 ? page : null,
        })
      }
      for (const child of node.content ?? []) visit(child)
    }
    visit(editor.getJSON())
    const mount = this.renderRoot.querySelector<HTMLElement>('.editor-mount')
    const bounds = mount?.getBoundingClientRect()
    const visible = (id: string): boolean => {
      const rect = this._blockElement(id)?.getBoundingClientRect()
      // Synthetic DOMs have no layout. The browser path always uses the actual viewport.
      return !bounds?.height || Boolean(rect?.height && rect.bottom > bounds.top && rect.top < bounds.bottom)
    }
    const { $from } = editor.state.selection
    for (let depth = $from.depth; depth >= 0; depth--) {
      const id = $from.node(depth).attrs?.['data-block-id']
      if (typeof id === 'string' && candidates.has(id) && visible(id)) return candidates.get(id)!
    }
    for (const [id, candidate] of candidates) if (visible(id)) return candidate
    return null
  }

  /**
   * Project ProseMirror's private selection geometry into one stable shell
   * contract. `coordsAtPos` is authoritative; the rendered active block and
   * editor root are deliberate fallbacks for node selections and synthetic DOMs.
   */
  private _overlayAnchorRect(): EditorOverlayAnchorRect | null {
    const editor = this._editor
    const view = editor?.view
    if (!editor || !view) return null

    const usable = (
      rect: EditorOverlayAnchorRect | null | undefined,
    ): EditorOverlayAnchorRect | null => {
      if (!rect) return null
      const values = [rect.left, rect.right, rect.top, rect.bottom]
      if (!values.every(Number.isFinite) || values.every(value => value === 0)) return null
      return {
        left: Math.min(rect.left, rect.right),
        right: Math.max(rect.left, rect.right),
        top: Math.min(rect.top, rect.bottom),
        bottom: Math.max(rect.top, rect.bottom),
      }
    }

    const position = editor.state.selection.from
    if (typeof position === 'number' && view.coordsAtPos) {
      try {
        const caret = usable(view.coordsAtPos(position))
        if (caret) return caret
      } catch {
        // A transient unmapped position during CRDT reconciliation falls
        // through to the stable rendered-block geometry below.
      }
    }

    const activeBlockId = this._activeBlockId()
    const block = activeBlockId ? this._blockElement(activeBlockId) : null
    const blockRect = usable(block?.getBoundingClientRect())
    if (blockRect) {
      const inset = Math.min(24, Math.max(8, (blockRect.right - blockRect.left) * 0.08))
      const x = Math.min(blockRect.right, blockRect.left + inset)
      return { left: x, right: x, top: blockRect.top, bottom: blockRect.bottom }
    }

    const editorRect = usable(view.dom.getBoundingClientRect())
    if (!editorRect) return null
    const x = Math.min(editorRect.right, editorRect.left + 24)
    const y = Math.min(editorRect.bottom, editorRect.top + 24)
    return { left: x, right: x, top: y, bottom: y }
  }

  /**
   * Mark the editor as being typed in, so pointer-only affordances stand down.
   *
   * Set from `transaction` (a real document change) and cleared by the first
   * mouse movement over the editor. Deliberately NOT a timer: "am I typing"
   * has an exact answer in the events themselves, and a timer here would be a
   * repeating wake-up in the editor's hot path — the shell has already paid
   * for one of those once.
   */
  private _markTyping(typing: boolean): void {
    const mount = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!mount) return
    if (mount.hasAttribute('data-typing') === typing) return
    mount.toggleAttribute('data-typing', typing)
  }

  /** Keep the active block's context visible while a menu borrows focus.
   * The widget owns this presentation; the document node remains untouched. */
  private _syncFocusedBlock(): void {
    const root = this._editor?.view?.dom
    if (!root) return
    // Most selection changes stay in the same block. Check the matching
    // controls and previous marker instead of rewriting the whole outline.
    const activeId = this._activeBlockId()
    const next = new Set<Element>()
    if (activeId) {
      for (const id of this._blockIdCandidates(activeId)) {
        const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/[^a-zA-Z0-9_-]/g, '\\$&')
        const block = root.querySelector(`[data-block-id="${escaped}"]`)
        if (block) next.add(block.querySelector('.outliner-control') ?? block)
      }
    }
    for (const prior of root.querySelectorAll('[data-block-focused]')) {
      if (!next.delete(prior)) prior.removeAttribute('data-block-focused')
    }
    for (const current of next) current.setAttribute('data-block-focused', '')
  }

  private _insertZoteroPromotion(promotion: LiveZoteroPromotion): LiveZoteroPromotionResult {
    const editor = this._editor
    const artifactId = promotion.artifactId.trim()
    const zoteroKey = promotion.zoteroKey.trim()
    if (!editor || !artifactId || !zoteroKey) return { applied: false, blockId: null }

    const text = promotion.text.trim()
    const comment = promotion.comment?.trim() ?? ''
    const quote = [text, comment].filter(Boolean).join(' \u2014 ')
    const content = quote ? [{ type: 'text', text: quote }] : []

    const applied = editor
      .chain()
      .focus('end')
      .insertContent({ type: 'paragraph', content })
      .insertCitation({
        artifactId,
        zoteroKey,
        citation: promotion.citation.trim(),
      })
      .run()

    return { applied, blockId: applied ? this._activeBlockId() : null }
  }

  private _normalizeTagName(value: unknown): string {
    return typeof value === 'string' ? value.trim().replace(/^#/, '').toLowerCase() : ''
  }

  private _insertWikiLinkAt(range: { from: number; to: number }, attrs: LiveWikiLinkAttrs): boolean {
    const editor = this._editor
    if (!editor || !attrs.targetDocId || !attrs.label) return false
    editor.commands.focus()
    return editor.commands.insertContentAt(range, {
      type: 'wikilink',
      attrs: {
        targetDocId: attrs.targetDocId,
        targetBlockId: attrs.targetBlockId ?? null,
        targetGraphId: attrs.targetGraphId ?? null,
        label: attrs.label,
        blockPreview: attrs.blockPreview ?? null,
        wireId: attrs.wireId ?? null,
      },
    })
  }

  private _blockContextAt(pos: number): { readonly sourceBlockId: string; readonly sourceContent: string } | null {
    const doc = this._editor?.state.doc
    if (!doc) return null
    let context: { sourceBlockId: string; sourceContent: string } | null = null
    doc.descendants((node, nodePos) => {
      if (context) return false
      const nodeSize = typeof node.nodeSize === 'number' ? node.nodeSize : 0
      if (nodeSize <= 0 || pos < nodePos || pos > nodePos + nodeSize) return
      const id = node.attrs?.['data-block-id']
      if (typeof id !== 'string' || id.length === 0) return
      context = {
        sourceBlockId: id,
        sourceContent: (node.textContent ?? '').trim(),
      }
      return false
    })
    return context
  }

  private _notifyScheduledTagCommit(
    range: { from: number; to: number },
    attrs: LiveTagChipAttrs,
  ): void {
    const tag = this._normalizeTagName(attrs.name)
    const absoluteDate = typeof attrs.date === 'string' && attrs.date.trim() ? attrs.date.trim() : null
    if (!tag || !absoluteDate || !SCHEDULED_TAG_NAMES.has(tag)) return
    const context = this._blockContextAt(range.from)
    this.kernelOptions?.onScheduledTag?.({
      tag,
      absoluteDate,
      sourceBlockId: context?.sourceBlockId ?? '',
      sourceContent: context?.sourceContent ?? '',
    })
  }

  private _insertTagChipAt(range: { from: number; to: number }, attrs: LiveTagChipAttrs): boolean {
    const editor = this._editor
    if (!editor) return false
    const name = this._normalizeTagName(attrs.name)
    if (!name) return false
    const date = typeof attrs.date === 'string' && attrs.date.trim() ? attrs.date.trim() : null
    editor.commands.focus()
    const applied = editor.commands.insertContentAt(range, [
      { type: 'tagChip', attrs: { name, date } },
      { type: 'text', text: ' ' },
    ])
    if (applied) this._notifyScheduledTagCommit(range, { name, date })
    return applied
  }

  private _insertTagTextAt(range: { from: number; to: number }, name: string): boolean {
    const editor = this._editor
    const normalized = this._normalizeTagName(name)
    if (!editor || !normalized) return false
    editor.commands.focus()
    return editor.commands.insertContentAt(range, `#${normalized}`)
  }

  private async _runSlashCommandAt(
    range: { from: number; to: number },
    commandId: LiveSlashCommandId,
  ): Promise<boolean> {
    const editor = this._editor
    if (!editor) return false
    editor.commands.focus()
    if (!editor.commands.deleteRange(range)) return false

    let applied = false
    if (commandId === 'heading1') applied = editor.commands.toggleHeading({ level: 1 })
    else if (commandId === 'heading2') applied = editor.commands.toggleHeading({ level: 2 })
    else if (commandId === 'heading3') applied = editor.commands.toggleHeading({ level: 3 })
    else if (commandId === 'bulletList') applied = editor.commands.toggleBulletItem()
    else if (commandId === 'orderedList') applied = editor.commands.toggleOrderedItem()
    else if (commandId === 'taskList') applied = editor.commands.toggleTaskItem()
    else if (commandId === 'blockquote') applied = editor.commands.toggleBlockquote()
    else if (commandId === 'codeBlock') applied = editor.commands.toggleCodeBlock()
    else if (commandId === 'table') applied = editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
    else if (commandId === 'horizontalRule') applied = editor.commands.setHorizontalRule()
    else if (commandId === 'image') applied = await this._insertImageFromToolbar()
    else if (commandId === 'queryBlock') applied = editor.commands.insertQueryBlock()
    else if (commandId === 'object') applied = await this._insertObjectFromPicker()
    else if (commandId === 'math') applied = editor.commands.insertBlockMath('')
    else if (commandId === 'citation') {
      this._openCitationPicker()
      applied = true
    }

    if (applied) {
      this._syncFormatState()
      this._syncWireIndicators()
      this._syncValueMarks()
    }
    return applied
  }

  private _applyInitialZoom(): void {
    const editor = this._editor
    if (!editor) return
    const blockId = this.initialZoomBlockId
    if (blockId) {
      editor.commands.zoomIntoBlock(blockId)
    } else if (this.zoomSnapshot.blockId) {
      editor.commands.zoomOut()
    }
    this._syncZoomSnapshot()
  }

  private _syncZoomSnapshot(): void {
    const editor = this._editor
    const next = editor ? liveZoomSnapshot(editor as never) : { blockId: null, breadcrumb: [] }
    const current = this.zoomSnapshot
    const same =
      next.blockId === current.blockId &&
      next.breadcrumb.length === current.breadcrumb.length &&
      next.breadcrumb.every(
        (crumb, index) =>
          crumb.blockId === current.breadcrumb[index]?.blockId &&
          crumb.text === current.breadcrumb[index]?.text,
      )
    if (same) return
    const changed = next.blockId !== current.blockId
    this.zoomSnapshot = next
    this._paintZoomBreadcrumb()
    if (changed) {
      this.dispatchEvent(
        new CustomEvent<ZoomChangeDetail>('mn-zoom-change', {
          bubbles: true,
          composed: true,
          detail: next,
        }),
      )
    }
  }

  private _wiresForBlock(blockId: string): WireSummary[] {
    const bundle = this.wireBundle
    if (!bundle) return []
    const candidates = new Set(this._blockIdCandidates(blockId))
    return [...bundle.outgoingWires, ...bundle.incomingWires].filter(
      (wire) => !!wire.localBlockId && candidates.has(wire.localBlockId),
    )
  }

  /**
   * DRIVES THE PLUGIN; DOES NOT TOUCH THE DOM — same move, and the same
   * reason, as _syncWireHighlight below.
   *
   * This used to walk the mount and `toggleAttribute('data-block-wired', …)`
   * on each block. Those elements belong to ProseMirror, which replaces them on
   * redraw, so the bubbles went dark and stayed dark: measured in the running
   * app, a document whose bundle named a wired block still reported
   * `blocksMarkedWired: []`. The indicator and the highlight were never two
   * bugs; they were one mechanism failing twice.
   *
   * Hover is still handled by the container-level mousemove/mouseover/
   * mouseleave bindings set up once at mount, NOT per block — moving the
   * pointer from wired block A straight to wired block B fires mouseleave on A
   * alone (it does not bubble), and a per-block close timer for A had no way to
   * know B had since opened its own overlay, so it fired ~450ms later and shut
   * the overlay B was still under. That reasoning is unchanged by this port;
   * only the attribute writing moved.
   */
  private _syncWireIndicators(): void {
    if (!this._editor) return
    const bundle = this.wireBundle
    // Count each wire once. The projection may use either spelling of a block
    // id, or list a wired block even when its details have yet to arrive.
    const ids = new Set(bundle?.wiredBlockIds ?? [])
    const counts = new Map<string, number>()
    for (const wires of [bundle?.outgoingWires ?? [], bundle?.incomingWires ?? []]) {
      for (const { localBlockId } of wires) {
        if (!localBlockId) continue
        ids.add(localBlockId)
        for (const id of this._blockIdCandidates(localBlockId)) counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }
    ids.delete('')
    for (const id of ids) {
      if (!counts.has(id)) {
        for (const alias of this._blockIdCandidates(id)) if (!counts.has(alias)) counts.set(alias, 1)
      }
    }
    this._syncOutlinerControlLabels(counts)
    setLiveWiredBlocks(this._editor, [...ids].map(blockId => ({ blockId, count: counts.get(blockId) ?? 1 })))
  }

  private readonly _labeledControls = new WeakMap<Element, { node: RawDocNode; count: number; locale: string }>()

  /**
   * Accessible names for the outliner controls. The controls are ignored
   * widgets (outliner.ts), so writing attributes onto them does not make
   * ProseMirror reparse the block. The wired / count presentation that used to
   * be written here too now comes from the wire-decorations plugin, as node
   * attributes on the block itself (see _syncWireIndicators).
   */
  private _syncOutlinerControlLabels(counts: ReadonlyMap<string, number>): void {
    const root = this._editor?.view?.dom
    if (!root) return
    // ProseMirror preserves node identity on unchanged blocks. A newly drawn
    // button still needs its name, even when its model node did not change.
    const nodes = new Map<string, RawDocNode>()
    this._editor?.state.doc?.descendants(node => {
      const id = node.attrs?.['data-block-id']
      if (typeof id === 'string') nodes.set(id, node)
      return false
    })
    const locale = localeSource.get()
    for (const control of root.querySelectorAll('.outliner-node-button')) {
      const block = control.closest('[data-block-id]')
      if (!block) continue
      const id = block.getAttribute('data-block-id')!
      const count = counts.get(id) ?? 0
      const node = nodes.get(id)
      const previous = this._labeledControls.get(control)
      if (node && previous?.node === node && previous.count === count && previous.locale === locale) continue
      const excerpt = node ? editorBlockLabel(node) : ''
      const label = t('editor.blockActions', { text: excerpt || t('Empty block') })
      const level = Number(block.getAttribute('data-indent') || 0) + 1
      const description = t('editor.blockLevel', { level }) + (count ? '; ' + t('editor.blockConnections', { count }) : '') + '.'
      if (control.getAttribute('aria-label') !== label) control.setAttribute('aria-label', label)
      if (control.getAttribute('aria-description') !== description) control.setAttribute('aria-description', description)
      if (node) this._labeledControls.set(control, { node, count, locale })
    }
  }

  /**
   * DRIVES THE PLUGIN (value-marks.ts): each scored block's signal bars, plus
   * the reader's own flag and valence where set. Blocks without a score get the
   * empty signal, so they can still be valued.
   */
  private _syncValueMarks(): void {
    if (!this._editor) return
    if (!this.hasAttribute('value-gutter')) {
      // The classic gutter draws no resting row.
      setLiveValueMarks(this._editor, new Map(), '')
      return
    }
    const marks = new Map<string, LiveValueMark>()
    for (const [blockId, score] of this.salienceBundle?.scores ?? []) {
      const level = signalIcon(score)
      const imp = score.userImportance ?? null
      const val = score.userValence ?? null
      marks.set(blockId, {
        signalSvg: salienceIconSvg(level),
        ...(hasUserImportance(score)
          ? { flagCount: imp === 5 ? 2 as const : 1 as const, flagSvg: salienceIconSvg(importanceIcon(score)) }
          : {}),
        ...(val === 4 || val === -4 ? { valenceSvg: salienceIconSvg(valenceIcon(score)) } : {}),
        label: `${importanceLabel(score)} · ${valenceLabel(score)}`,
      })
    }
    setLiveValueMarks(this._editor, marks, salienceIconSvg('signal-zero'))
  }

  /** Ratings sent but not yet in the salience bundle, by block id. */
  private _pendingRatings = new Map<string, { importance: number | null, valence: number | null }>()

  private _syncMarginGloss(): void {
    const editor = this._editor
    if (!editor) return
    const bundle = this.wireBundle
    editor.commands.updateMarginGloss(
      bundle?.outgoingWires ?? [],
      bundle?.incomingWires ?? [],
    )
  }

  private _clearWireOverlayHoverTimer(): void {
    if (!this._wireOverlayHoverTimer) return
    clearTimeout(this._wireOverlayHoverTimer)
    this._wireOverlayHoverTimer = null
  }

  private _clearWireOverlayCloseTimer(): void {
    if (!this._wireOverlayCloseTimer) return
    clearTimeout(this._wireOverlayCloseTimer)
    this._wireOverlayCloseTimer = null
  }

  private _clearWireOverlayTimers(): void {
    this._clearWireOverlayHoverTimer()
    this._clearWireOverlayCloseTimer()
  }

  private _startWireOverlayCloseTimer(delayMs = 450): void {
    if (!this.wireOverlayOpen || this._wireOverlayCloseTimer) return
    this._wireOverlayCloseTimer = setTimeout(() => {
      this._wireOverlayCloseTimer = null
      this._closeWireOverlay()
    }, delayMs)
  }

  private _openWireOverlay(blockId: string, x: number, y: number): void {
    this.wireOverlayBlockId = blockId
    this.wireOverlayAnchor = { x, y }
    this.wireOverlayOpen = true
  }

  private _closeWireOverlay(): void {
    this._clearWireOverlayTimers()
    this.wireOverlayOpen = false
    this.wireOverlayBlockId = null
  }

  private _handleWireOverlayMouseEnter(): void {
    this._clearWireOverlayCloseTimer()
  }

  private _handleWireOverlayMouseLeave(): void {
    this._startWireOverlayCloseTimer(450)
  }

  private _onEditorWireMouseMove(event: MouseEvent): void {
    if (this._outlinerMenuId !== null) return
    const hit = this._gutterHitForEvent(event)
    if (!hit || hit.zone !== 'wire') {
      this._clearWireOverlayHoverTimer()
      this._startWireOverlayCloseTimer()
      return
    }
    const blockId = hit.block.getAttribute('data-block-id')
    if (!blockId || this._wiresForBlock(blockId).length === 0) {
      this._clearWireOverlayHoverTimer()
      this._startWireOverlayCloseTimer()
      return
    }
    if (this.wireOverlayOpen && this.wireOverlayBlockId === blockId) {
      this._clearWireOverlayCloseTimer()
      return
    }
    if (this._wireOverlayHoverTimer) return
    const { clientX, clientY } = event
    this._wireOverlayHoverTimer = setTimeout(() => {
      this._wireOverlayHoverTimer = null
      this._openWireOverlay(blockId, clientX, clientY)
    }, 160)
  }

  private _clearSalienceOverlayHoverTimer(): void {
    if (!this._salienceOverlayHoverTimer) return
    clearTimeout(this._salienceOverlayHoverTimer)
    this._salienceOverlayHoverTimer = null
  }

  private _clearSalienceOverlayCloseTimer(): void {
    if (!this._salienceOverlayCloseTimer) return
    clearTimeout(this._salienceOverlayCloseTimer)
    this._salienceOverlayCloseTimer = null
  }

  private _clearSalienceOverlayTimers(): void {
    this._clearSalienceOverlayHoverTimer()
    this._clearSalienceOverlayCloseTimer()
  }

  private _startSalienceOverlayCloseTimer(delayMs = 600): void {
    if (!this.salienceOverlayOpen || this._salienceOverlayCloseTimer) return
    this._salienceOverlayCloseTimer = setTimeout(() => {
      this._salienceOverlayCloseTimer = null
      this._closeSalienceOverlay()
    }, delayMs)
  }

  private _openSalienceOverlay(blockId: string, x: number, y: number): void {
    this.salienceOverlayBlockId = blockId
    this.salienceOverlayAnchor = clampSalienceOverlayAnchor(x, y)
    this.salienceOverlayOpen = true
    if (this.hasAttribute('value-gutter')) setLiveValueMarksOpen(this._editor, blockId)
  }

  private _closeSalienceOverlay(): void {
    this._clearSalienceOverlayTimers()
    setLiveValueMarksOpen(this._editor, null)
    this.salienceOverlayOpen = false
    this.salienceOverlayBlockId = null
    this.salienceOverlayExpanded = false
  }

  private _handleSalienceOverlayMouseEnter(): void {
    this._clearSalienceOverlayCloseTimer()
  }

  private _handleSalienceOverlayMouseLeave(): void {
    this._startSalienceOverlayCloseTimer(600)
  }

  /**
   * Right-edge hover-open, mirroring `_onEditorWireMouseMove`'s debounce shape
   * — 120ms open-debounce (vs wires' 160ms) and re-querying the block's rect
   * at TIMER-FIRE time (not mousemove time, via `clientX`/`clientY` captured
   * at fire — the block itself is re-resolved fresh on the next mousemove, so
   * a mid-hover scroll never anchors the gutter to a stale position). Shows
   * for EVERY block, not just already-scored ones — an unscored block must
   * still be ratable (a real bug the OG's ValuationController history fixed:
   * gating the gutter behind a prior score meant unscored blocks could never
   * receive their first rating).
   */
  private _onEditorSalienceMouseMove(event: MouseEvent): void {
    if (!this.hasAttribute('value-gutter')) {
      this._onClassicSalienceMouseMove(event)
      return
    }
    const row = event.target instanceof Element
      ? event.target.closest<HTMLElement>('.value-marks')
      : null
    const blockId = row?.dataset.valueMarksFor ?? null
    if (!row || !blockId) {
      this._clearSalienceOverlayHoverTimer()
      this._startSalienceOverlayCloseTimer()
      return
    }
    if (this.salienceOverlayOpen && this.salienceOverlayBlockId === blockId) {
      this._clearSalienceOverlayCloseTimer()
      return
    }
    if (this._salienceOverlayHoverTimer) return
    // Anchor beside the row, centered on the block's first line, so the
    // controls open where the glyphs are rather than where the pointer was.
    this._salienceOverlayHoverTimer = setTimeout(() => {
      this._salienceOverlayHoverTimer = null
      if (!row.isConnected) return
      const rect = row.getBoundingClientRect()
      this._openSalienceOverlay(blockId, rect.right + 4, rect.top + rect.height / 2)
    }, 120)
  }

  /** The classic gutter: a 24px strip at the block's right edge opens the controls at the pointer. */
  private _onClassicSalienceMouseMove(event: MouseEvent): void {
    const block = this._salienceHitForEvent(event)
    if (!block) {
      this._clearSalienceOverlayHoverTimer()
      this._startSalienceOverlayCloseTimer()
      return
    }
    const blockId = block.getAttribute('data-block-id')
    if (!blockId) {
      this._clearSalienceOverlayHoverTimer()
      this._startSalienceOverlayCloseTimer()
      return
    }
    if (this.salienceOverlayOpen && this.salienceOverlayBlockId === blockId) {
      this._clearSalienceOverlayCloseTimer()
      return
    }
    if (this._salienceOverlayHoverTimer) return
    const { clientX, clientY } = event
    this._salienceOverlayHoverTimer = setTimeout(() => {
      this._salienceOverlayHoverTimer = null
      this._openSalienceOverlay(blockId, clientX, clientY)
    }, 120)
  }

  private _salienceHitForEvent(event: MouseEvent): HTMLElement | null {
    const block = this._topLevelGutterBlockForEvent(event)
    if (!block) return null
    const rect = block.getBoundingClientRect()
    const fromRight = rect.right - event.clientX
    if (fromRight < 0 || fromRight >= 24) return null
    return block
  }

  private _onEditorMouseLeave(): void {
    this._clearWireOverlayHoverTimer()
    this._startWireOverlayCloseTimer(250)
    this._clearSalienceOverlayHoverTimer()
    this._startSalienceOverlayCloseTimer(250)
  }

  private _openDocumentAt(detail: OpenDocumentDetail | undefined, split = false): void {
    if (!detail?.graphId || !detail.documentId) return
    this._closeWireOverlay()
    this.dispatchEvent(
      new CustomEvent<OpenDocumentDetail>(OPEN_DOCUMENT_EVENT, {
        bubbles: true,
        composed: true,
        detail: {
          graphId: detail.graphId,
          documentId: detail.documentId,
          ...(detail.blockId ? { blockId: detail.blockId } : {}),
          ...(split ? { placement: 'split' as const } : {}),
        },
      }),
    )
  }

  private _handleWireRadialSuggestion(detail: WireRadialSuggestionDetail | undefined): void {
    this._closeWireOverlay()
    if (!detail?.docId) return
    this.dispatchEvent(
      new CustomEvent('open-wire-picker-seeded', {
        bubbles: true,
        composed: true,
        detail,
      }),
    )
  }

  private _handleWireRadialPin(detail: WirePinWireRequestDetail | undefined): void {
    if (!detail?.wireId || !detail.graphId) return
    this.dispatchEvent(
      new CustomEvent<WirePinWireRequestDetail>(WIRE_PIN_WIRE_REQUEST_EVENT, {
        bubbles: true,
        composed: true,
        detail,
      }),
    )
  }

  private _setWireHighlight(blockId: string | null, mode: 'hover' | 'arrival' = 'hover'): void {
    this._highlightedWireBlockId = blockId
    this._wireHighlightMode = mode
    this._syncWireHighlight()
  }

  /**
   * DRIVES THE PLUGIN; DOES NOT TOUCH THE DOM. This method used to walk the
   * mount and setAttribute onto each block element, and that is precisely why
   * wire highlighting never worked: those elements belong to ProseMirror, and
   * it replaces them on redraw. Measured in the running app — the attribute
   * went 1 -> 0 across a 1.5s window while block-dnd's decoration-based drag
   * handles went 3 -> 3 through the same replacement.
   *
   * The decoration in editor-kernel/extensions/wire-decorations.ts emits the
   * SAME two attributes, so the stylesheet and its contract guard are unchanged
   * — ProseMirror is simply the one applying them now, on every render, which
   * is the only way they survive.
   *
   * Historical note worth keeping, because it is a second bug the first one was
   * hiding: the DOM writer previously used `toggleAttribute`, which cannot
   * write a value and produced `data-wire-highlighted=""` against a stylesheet
   * asking for `'true'`. So even before the redraw ate it, it painted nothing.
   * Four surfaces route through here — wires-panel hover, travelling a wire,
   * a block result from global search, and the graph panel's node focus — and
   * all four were dark for that one reason.
   */
  private _syncWireHighlight(): void {
    if (!this._editor) return
    setLiveWireHighlight(this._editor, this._highlightedWireBlockId, this._wireHighlightMode)
  }

  private _commentMarkMatches(mark: RawMark, commentId: string): boolean {
    return mark.type?.name === 'commentMark' && mark.attrs?.commentId === commentId
  }

  private _syncActiveComment(options: { readonly scroll?: boolean } = {}): boolean {
    const mount = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!mount) return false
    const activeId = this._activeCommentId
    let firstActive: HTMLElement | null = null
    for (const node of Array.from(mount.querySelectorAll('.comment-mark[data-comment-id]'))) {
      const el = node as HTMLElement
      const active = !!activeId && el.getAttribute('data-comment-id') === activeId
      if (active) {
        el.setAttribute('data-active', 'true')
        firstActive ??= el
      } else {
        el.removeAttribute('data-active')
      }
    }
    if (firstActive && options.scroll) {
      firstActive.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
    }
    return activeId ? firstActive != null : true
  }

  private _setActiveComment(
    commentId: string | null,
    options: { readonly scroll?: boolean } = {},
  ): boolean {
    const normalized = commentId?.trim() || null
    this._activeCommentId = normalized
    return this._syncActiveComment(options)
  }

  private _removeComment(commentId: string): boolean {
    const normalized = commentId.trim()
    const editor = this._editor
    const doc = editor?.state.doc
    const stateTr = editor?.state.tr
    if (!normalized || !editor || !doc || !stateTr || !editor.view) return false

    let removed = false
    let tr = stateTr
    doc.descendants((node, pos) => {
      const nodeSize = typeof node.nodeSize === 'number' ? node.nodeSize : 0
      if (nodeSize <= 0) return
      for (const mark of node.marks ?? []) {
        if (!this._commentMarkMatches(mark, normalized)) continue
        tr = tr.removeMark(pos, pos + nodeSize, mark)
        removed = true
      }
    })

    if (!removed) return false
    editor.view.dispatch(tr)
    if (this._activeCommentId === normalized) this._activeCommentId = null
    this._syncActiveComment()
    editor.commands.focus()
    return true
  }

  private _blockIdCandidates(blockId: string): string[] {
    const normalized = blockId.trim()
    if (!normalized) return []
    const candidates = new Set<string>([normalized])
    if (normalized.startsWith('block-')) {
      const short = normalized.slice('block-'.length)
      if (short) candidates.add(short)
    } else {
      candidates.add(`block-${normalized}`)
    }
    return Array.from(candidates)
  }

  private _findBlockElement(blockId: string): HTMLElement | null {
    const mount = this.renderRoot?.querySelector('.editor-mount') as HTMLElement | null
    if (!mount) return null
    const candidates = new Set(this._blockIdCandidates(blockId))
    for (const block of Array.from(mount.querySelectorAll('[data-block-id]'))) {
      const el = block as HTMLElement
      const id = el.getAttribute('data-block-id')
      if (id && candidates.has(id)) return el
    }
    return null
  }

  private _applyFocusRequest(): void {
    if (!this._editor) return
    const request = this.focusRequest
    const blockId = request?.blockId?.trim()
    if (!request || !blockId || this._lastFocusRequestToken === request.token) return
    this._lastFocusRequestToken = request.token
    this._focusBlockWithRetry(blockId, request.durationMs)
  }

  /** Highlight a block as an arrival, for a moment. */
  private _pulseBlock(blockId: string, durationMs = ARRIVAL_PULSE_MS): void {
    this._setWireHighlight(blockId, 'arrival')
    if (this._blockFocusHighlightTimer) clearTimeout(this._blockFocusHighlightTimer)
    this._blockFocusHighlightTimer = setTimeout(() => {
      if (this._highlightedWireBlockId === blockId) this._setWireHighlight(null)
      this._blockFocusHighlightTimer = null
    }, Math.max(200, durationMs))
  }

  private _focusBlockWithRetry(blockId: string, durationMs = ARRIVAL_PULSE_MS): void {
    const token = ++this._blockFocusRetryToken
    const maxAttempts = 14
    const retryDelayMs = 120
    const tryFocus = (attempt: number): void => {
      if (token !== this._blockFocusRetryToken) return
      const blockEl = this._findBlockElement(blockId)
      if (blockEl) {
        blockEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
        this._pulseBlock(blockEl.getAttribute('data-block-id') ?? blockId, durationMs)
        return
      }
      if (attempt < maxAttempts) {
        setTimeout(() => tryFocus(attempt + 1), retryDelayMs)
      }
    }
    tryFocus(0)
  }

  /** Destroy the live editor (if any) and clear its provider marker. */
  private _teardownEditor(): void {
    this._discardToolbarSelection()
    this._closeOutlinerMenu(false)
    this._pendingRatings.clear()
    this._blockFocusRetryToken += 1
    if (this._blockFocusHighlightTimer) {
      clearTimeout(this._blockFocusHighlightTimer)
      this._blockFocusHighlightTimer = null
    }
    this._clearImageHover()
    this._closeWireOverlay()
    this._closeSalienceOverlay()
    this._wireClickUnsub?.()
    this._wireClickUnsub = null
    this._outlinerGutterUnsub?.()
    this._outlinerGutterUnsub = null
    this._zoomUnsub?.()
    this._zoomUnsub = null
    this._teardownHeadingObserver()
    // Revoke the claim before destroy: editor/plugin teardown can synchronously
    // settle provider testimony. Any re-entrant access sync must observe that
    // there is no longer a live Surface editor to mutate.
    const editor = this._editor
    this._editor = null
    this._editorEditable = null
    this._editorHandle = null
    this._editorProvider = null
    editor?.destroy()
    this._syncDocumentAccess()
    this._highlightedWireBlockId = null
    this._activeCommentId = null
    this._resetSearchState()
    this._resetFormatState()
    this._syncZoomSnapshot()
    // A body that goes away IS a content change (`json: null`) for anyone
    // watching. On a document/provider SWAP the remount's own trigger lands
    // inside the same debounce window and supersedes this one, so a swap
    // delivers one notification carrying the new document rather than a
    // null-then-content pair; on a real disconnect `disconnectedCallback`
    // cancels it outright.
    this._scheduleContentNotify('teardown')
  }

  /**
   * The SHIPPED public live-editor handle, or null when the body is a placeholder.
   * Returns the stable handle projected over the held raw Editor (built once in
   * _mountClaimed):
   *   - getText()/destroy() pass straight through;
   *   - insertWikiLink(attrs) delegates to the kernel's REAL `commands.insertWikiLink`
   *     (boolean = whether the command applied) — the public insert path the picker
   *     glue uses (L1: insert flows through this surface, not a private cast).
   * Identity tracks the EditorView's lifetime (same handle across same-editor
   * re-renders → the mount-once/undo-survival contract reads through `liveEditor`).
   */
  get liveEditor(): LiveEditorHandle | null {
    return this._editorHandle
  }

  /** The live editor, when it is of this provider's document. While another is opening, the last one may still be here. */
  liveEditorOf(provider: NonNullable<EditorHostState['provider']>): LiveEditorHandle | null {
    return this._editorProvider === provider ? this._editorHandle : null
  }

  /** Someone can type in this editor now. */
  get canEdit(): boolean {
    return this._editor !== null && this._editorEditable === true
  }

  /** Focus the pane's live ProseMirror view without exposing the raw editor. */
  focusEditor(): boolean {
    if (!this._editor) return false
    this._editor.commands.focus()
    return true
  }

  // ── W14.1 — LOSSLESS CONTENT EXPOSURE ON THE HOSTED PATH ────────────────────
  //
  // Before this pair, the only public read of a hosted document's content was
  // `liveEditor.getText()` — a flattening projection. Anything needing the
  // document ITSELF (the SEELe workbench's source projection is the first such
  // consumer, but "read the doc" is not workbench-specific) had to reach past
  // the public surface: either a private `_editor` cast, or re-deriving
  // ProseMirror JSON from the provider's shared CRDT document.
  //
  // WHY THE PAIR LIVES ON THE HOST, NOT ONLY ON `LiveEditorHandle`:
  // `LiveEditorHandle`'s identity tracks ONE EditorView. The view is destroyed
  // and rebuilt on every provider swap, every document switch, and every DOM
  // relocation (`persistent-relocatable` faces are re-parented, which runs
  // disconnectedCallback → `_teardownEditor` → connectedCallback → remount). A
  // controller that subscribed to a handle would silently go deaf at the first
  // reparent. The HOST element outlives all of that, so a consumer subscribes
  // once, at face-mount time, and keeps hearing.
  //
  // BOUNDARY DOCTRINE: both are reads. They dispatch nothing, mutate nothing,
  // touch no network, and hold no authority — the HOST (or whatever owns the
  // controller above it) keeps every side effect. Nothing in `packages/hoja`
  // changes; this is the hosted `<sh-editor-host>` path only.

  /**
   * The live document as TipTap JSON, or `null` when this pane has no live
   * editor body (placeholder / pre-mount / torn down). Lossless: fences, marks,
   * node attributes and wikilink targets all survive, which `getText()` does
   * not preserve.
   *
   * Pull-style. Pair it with `onDocumentContentChanged` when you need to know
   * WHEN to pull, or read the `json` the notification already carries.
   */
  getDocumentJSON(): LiveDocumentJSON | null {
    return this._editor ? this._editor.getJSON() : null
  }

  /**
   * Subscribe to document-content changes. Returns an unsubscribe function.
   *
   * Semantics, precisely:
   *   - the BASELINE is the content at subscribe time, so subscribing to a
   *     quiet editor and doing nothing yields zero callbacks;
   *   - a notification fires only when the document JSON actually DIFFERS from
   *     the last one delivered to THAT listener. Selection-only and focus-only
   *     transactions therefore produce nothing, and an edit that restores the
   *     previous bytes produces nothing (idempotent-edit coalescing);
   *   - delivery is trailing-debounced per listener (`debounceMs`, default 250),
   *     so a burst of keystrokes yields one callback carrying the settled
   *     document, not one per transaction;
   *   - remote (collaborative) updates count: they arrive as ProseMirror
   *     transactions like local ones, so a second client's edit notifies here;
   *   - subscriptions SURVIVE disconnect/reconnect (DOM relocation), because
   *     the whole point of the host-level seam is that a relocation is not a
   *     content change. Only the pending timer is cancelled on disconnect, so
   *     nothing fires at a subscriber while the host is detached; the next real
   *     change after reconnect delivers normally.
   *
   * The listener is called with the JSON as of the moment the notification was
   * computed. It runs inside a try/catch — a throwing subscriber cannot break
   * the editor or the other subscribers.
   */
  onDocumentContentChanged(
    listener: (change: EditorContentChange) => void,
    options?: EditorContentSubscribeOptions,
  ): () => void {
    const subscription: EditorContentSubscription = {
      listener,
      debounceMs: Math.max(0, options?.debounceMs ?? 250),
      timer: null,
      signature: this._contentSignature(),
      pendingReason: 'mounted',
    }
    this._contentSubscriptions.add(subscription)
    return () => {
      if (subscription.timer !== null) clearTimeout(subscription.timer)
      subscription.timer = null
      this._contentSubscriptions.delete(subscription)
    }
  }

  /**
   * Stable, cheap-to-compare stringification of the current document. `null`
   * (no live body) is a distinct signature from any real document, so a body
   * appearing or disappearing is itself a change.
   */
  private _contentSignature(): string {
    const json = this.getDocumentJSON()
    return json === null ? '\u0000none' : JSON.stringify(json)
  }

  /**
   * Arm each subscriber's trailing window. Called from `_emitStructureChange`
   * (mount / transaction / selection) — i.e. exactly the moments the editor
   * already tells the shell something structural happened — and from
   * `_teardownEditor`. Whether anything is actually DELIVERED is decided when
   * the window fires, by content comparison, not here.
   */
  private _scheduleContentNotify(reason: EditorContentChangeReason): void {
    for (const subscription of this._contentSubscriptions) {
      subscription.pendingReason = reason
      if (subscription.timer !== null) clearTimeout(subscription.timer)
      subscription.timer = setTimeout(() => {
        subscription.timer = null
        this._deliverContentChange(subscription)
      }, subscription.debounceMs)
    }
  }

  private _deliverContentChange(subscription: EditorContentSubscription): void {
    if (!this._contentSubscriptions.has(subscription)) return
    const signature = this._contentSignature()
    if (signature === subscription.signature) return
    subscription.signature = signature
    const change: EditorContentChange = {
      json: this.getDocumentJSON(),
      reason: subscription.pendingReason,
    }
    try {
      subscription.listener(change)
    } catch (error) {
      console.error('sh-editor-host: content-change subscriber threw', error)
    }
  }

  /** Cancel pending notifications without dropping the subscriptions themselves. */
  private _cancelPendingContentNotify(): void {
    for (const subscription of this._contentSubscriptions) {
      if (subscription.timer !== null) clearTimeout(subscription.timer)
      subscription.timer = null
    }
  }

  private _resetFormatState(): void {
    const next = defaultFormatState()
    if (!sameFormatState(this.formatState, next)) this.formatState = next
  }

  private _syncFormatState(): void {
    const editor = this._editor
    if (!editor) {
      this._resetFormatState()
      return
    }

    const headingLevel = (
      editor.isActive('heading', { level: 1 }) ? 1 :
      editor.isActive('heading', { level: 2 }) ? 2 :
      editor.isActive('heading', { level: 3 }) ? 3 :
      0
    ) as HeadingLevel

    const paragraphAlign = editor.getAttributes('paragraph').textAlign
    const headingAlign = editor.getAttributes('heading').textAlign
    const rawAlign = typeof paragraphAlign === 'string' ? paragraphAlign : headingAlign
    const textAlign: TextAlignment =
      rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left'
    const textStyle = editor.getAttributes('textStyle')
    const fontFamily = typeof textStyle.fontFamily === 'string' ? textStyle.fontFamily : ''
    const fontSize = typeof textStyle.fontSize === 'string' ? textStyle.fontSize : ''

    let blockType: BlockToolbarValue = 'paragraph'
    if (editor.isActive('listItem', { listType: 'bullet' })) blockType = 'bulletList'
    else if (editor.isActive('listItem', { listType: 'ordered' })) blockType = 'orderedList'
    else if (editor.isActive('listItem', { listType: 'task' })) blockType = 'taskList'
    else if (headingLevel > 0) blockType = `heading${headingLevel}` as BlockToolbarValue
    else if (editor.isActive('blockquote')) blockType = 'blockquote'
    else if (editor.isActive('codeBlock')) blockType = 'codeBlock'

    const next: EditorFormatState = {
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      highlight: editor.isActive('highlight'),
      fontFamily,
      fontSize,
      textAlign,
      headingLevel,
      blockType,
      inTable: editor.isActive('table'),
    }

    if (!sameFormatState(this.formatState, next)) this.formatState = next
  }

  private _onToolbarFormat(event: CustomEvent<EditorToolbarFormatDetail>): void {
    if (!this._restoreToolbarSelection()) return
    this._toggleInlineFormat(event.detail.command)
  }

  private _toggleInlineFormat(format: 'bold' | 'italic' | 'strike' | 'code' | 'highlight'): void {
    const editor = this._editor
    if (!editor) return
    if (format === 'bold') editor.commands.toggleBold()
    else if (format === 'italic') editor.commands.toggleItalic()
    else if (format === 'strike') editor.commands.toggleStrike()
    else if (format === 'code') editor.commands.toggleCode()
    else editor.commands.toggleHighlight()
    editor.view?.focus()
    this._syncFormatState()
  }

  private _onFontFamilyChange(event: CustomEvent<EditorToolbarTextStyleDetail>): void {
    if (!this._restoreToolbarSelection()) return
    this._setFontFamily(event.detail.value)
  }

  private _setFontFamily(value: string): void {
    const editor = this._editor
    if (!editor) return
    if (value) editor.commands.setFontFamily(value)
    else editor.commands.unsetFontFamily()
    editor.view?.focus()
    this._syncFormatState()
  }

  private _onFontSizeChange(event: CustomEvent<EditorToolbarTextStyleDetail>): void {
    if (!this._restoreToolbarSelection()) return
    this._setFontSize(event.detail.value)
  }

  private _setFontSize(value: string): void {
    const editor = this._editor
    if (!editor) return
    if (value) editor.commands.setFontSize(value)
    else editor.commands.unsetFontSize()
    editor.view?.focus()
    this._syncFormatState()
  }

  private _onBlockTypeChange(event: CustomEvent<EditorToolbarBlockTypeDetail>): void {
    if (!this._restoreToolbarSelection()) return
    this._setBlockType(event.detail.blockType)
  }

  private _toolbarSelection: ReturnType<typeof captureEditorSelection> | null = null

  private _discardToolbarSelection(): void {
    this._toolbarSelection?.destroy()
    this._toolbarSelection = null
  }

  private _captureToolbarSelection(): void {
    if (!this._toolbarSelection && this._editor) {
      this._toolbarSelection = captureEditorSelection(this._editor)
    }
  }

  private _restoreToolbarSelection(): boolean {
    const lease = this._toolbarSelection
    this._toolbarSelection = null
    return lease ? lease.restore() : true
  }

  private _setBlockType(type: BlockToolbarValue): void {
    const editor = this._editor
    if (!editor) return
    if (type === 'paragraph') {
      editor.commands.setParagraph()
      editor.commands.unsetAllMarks()
    } else if (type === 'heading1') {
      editor.commands.toggleHeading({ level: 1 })
    } else if (type === 'heading2') {
      editor.commands.toggleHeading({ level: 2 })
    } else if (type === 'heading3') {
      editor.commands.toggleHeading({ level: 3 })
    } else if (type === 'bulletList') {
      editor.commands.toggleBulletItem()
    } else if (type === 'orderedList') {
      editor.commands.toggleOrderedItem()
    } else if (type === 'taskList') {
      editor.commands.toggleTaskItem()
    } else if (type === 'blockquote') {
      editor.commands.toggleBlockquote()
    } else if (type === 'codeBlock') {
      editor.commands.toggleCodeBlock()
    }
    // Flush the transformed selection to the DOM now. Deferring focus through
    // TipTap's animation frame leaves the old DOM range on a replaced node and
    // lets the browser move it into the following block before focus returns.
    editor.view?.focus()
    this._syncFormatState()
  }

  private _clearFormatting(): void {
    if (!this._restoreToolbarSelection()) return
    this._setBlockType('paragraph')
  }

  private _setTextAlign(alignment: TextAlignment): void {
    const editor = this._editor
    if (!editor) return
    editor.commands.setTextAlign(alignment)
    editor.view?.focus()
    this._syncFormatState()
  }

  private _onToolbarAlign(event: CustomEvent<EditorToolbarAlignDetail>): void {
    if (!this._restoreToolbarSelection()) return
    this._setTextAlign(event.detail.alignment)
  }

  private _toggleTable(): void {
    const editor = this._editor
    if (!editor) return
    editor.commands.focus()
    if (editor.isActive('table')) {
      editor.commands.deleteTable()
    } else {
      editor.commands.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
    }
    this._syncFormatState()
  }

  private _runOutlinerCommand(command: LiveOutlinerCommand): void {
    const editor = this._editor
    if (!editor) return
    if (this._effectiveReadOnly() && !['selectParent', 'selectAll', 'zoomIn', 'zoomOut'].includes(command)) return
    editor.commands.focus()

    let applied = false
    if (command === 'toggleCollapse') applied = editor.commands.toggleCollapse()
    else if (command === 'collapseAll') applied = editor.commands.collapseAll()
    else if (command === 'expandAll') applied = editor.commands.expandAll()
    else if (command === 'moveUp') applied = editor.commands.moveBlockUp()
    else if (command === 'moveDown') applied = editor.commands.moveBlockDown()
    else if (command === 'selectParent') applied = editor.commands.selectParentBlock()
    else if (command === 'selectAll') applied = editor.commands.selectAllBlocks()
    else if (command === 'zoomIn') applied = editor.commands.zoomIntoCurrent()
    else applied = editor.commands.zoomOut()

    if (!applied) return
    this._syncZoomSnapshot()
    this._syncFormatState()
    this._syncWireIndicators()
    this._syncValueMarks()
  }

  private _openWikiLinkPicker(): void {
    const editor = this._editor
    if (!editor) return
    editor.commands.focus()
    this.ownerDocument.dispatchEvent(new CustomEvent('open-wikilink-picker'))
  }

  private _openCitationPicker(): void {
    const editor = this._editor
    if (!editor) return
    editor.commands.focus()
    this.ownerDocument.dispatchEvent(new CustomEvent('open-citation-picker'))
  }

  private _requestDocumentWire(event: CustomEvent<EditorToolbarModifierDetail>): void {
    const editor = this._editor
    if (!editor) return
    editor.commands.focus()
    this.ownerDocument.dispatchEvent(
      new CustomEvent<DocumentWireRequestDetail>(WIRE_DOCUMENT_REQUEST_EVENT, {
        detail: event.detail,
      }),
    )
  }

  private _onToolbarHistory(event: CustomEvent<EditorToolbarHistoryDetail>): void {
    const editor = this._editor
    if (!editor) return
    if (event.detail.command === 'undo') editor.commands.undo()
    else editor.commands.redo()
    this._syncFormatState()
    this._syncSearchState()
  }

  private _openDocumentHistory(event?: Event): void {
    event?.stopPropagation()
    const state = this.hostState
    if (!this._editor || !state?.graphId || !state.documentId) return
    this.ownerDocument.dispatchEvent(
      new CustomEvent('mn-editor-history-open', {
        detail: { graphId: state.graphId, documentId: state.documentId },
      }),
    )
  }

  private _inputDialogElement():
    | (HTMLElement & {
        title: string
        message: string
        value: string
        placeholder: string
        confirmText: string
        cancelText: string
        loading: boolean
        open: boolean
        show?: () => void
        hide?: () => void
      })
    | null {
    return this.renderRoot.querySelector('[data-editor-input-dialog]') as
      | (HTMLElement & {
          title: string
          message: string
          value: string
          placeholder: string
          confirmText: string
          cancelText: string
          loading: boolean
          open: boolean
          show?: () => void
          hide?: () => void
        })
      | null
  }

  private async _promptTextDialog(opts: EditorInputDialogOptions): Promise<string | null> {
    const previous = this.inputDialogResolve
    if (previous) previous(null)
    await this.updateComplete
    const dialog = this._inputDialogElement()
    if (!dialog) return null
    dialog.title = opts.title
    dialog.message = opts.message ?? ''
    dialog.value = opts.value ?? ''
    dialog.placeholder = opts.placeholder ?? ''
    dialog.confirmText = opts.confirmText ?? 'OK'
    dialog.cancelText = 'Cancel'
    dialog.loading = false
    return new Promise((resolve) => {
      this.inputDialogResolve = resolve
      if (dialog.show) dialog.show()
      else dialog.open = true
    })
  }

  private _closeInputDialog(value: string | null): void {
    const resolve = this.inputDialogResolve
    this.inputDialogResolve = null
    const dialog = this._inputDialogElement()
    if (dialog?.hide) dialog.hide()
    else if (dialog) dialog.open = false
    resolve?.(value)
    this._editor?.commands.focus()
  }

  private _onInputDialogConfirm(event: CustomEvent<EditorInputDialogConfirmDetail>): void {
    event.stopPropagation()
    this._closeInputDialog(event.detail.value.trim())
  }

  private _onInputDialogCancel(event: Event): void {
    event.stopPropagation()
    this._closeInputDialog(null)
  }

  private async _promptImageInsert(): Promise<EditorImageInsert | null> {
    const src = (await this._promptTextDialog({
      get title() { return t('Insert Image') },
      get message() { return t('Paste an image URL to insert it into the document.') },
      placeholder: 'https://example.com/image.png',
      get confirmText() { return t('Continue') },
    }))?.trim()
    if (!src) return null
    const alt = (await this._promptTextDialog({
      get title() { return t('Image Alt Text') },
      get message() { return t('Describe the image for readers and agents.') },
      get placeholder() { return t('Alt text') },
      get confirmText() { return t('Insert') },
    })) ?? ''
    return { src, alt }
  }

  /**
   * `/object` (typed objects D8.3): the shell's chooser (the kernel option `pickObjectEmbed`) names a typed object of
   * this graph, and an `objectEmbed` block holding a reference to it goes where the command was typed.
   */
  private async _insertObjectFromPicker(): Promise<boolean> {
    const editor = this._editor
    const pick = this.kernelOptions?.pickObjectEmbed
    if (!editor || !pick) return false
    const chosen = await pick()
    if (!chosen?.iri || this._editor !== editor) return false
    editor.commands.focus()
    return editor.commands.insertObjectEmbed({ ...chosen, iri: chosen.iri })
  }

  private async _insertImageFromToolbar(): Promise<boolean> {
    const editor = this._editor
    if (!editor) return false
    const attrs = await (this.imageInserter ? this.imageInserter() : this._promptImageInsert())
    if (!attrs || this._editor !== editor) return false
    return this._insertImage(attrs)
  }

  private _insertImage(attrs: EditorImageInsert): boolean {
    const editor = this._editor
    if (!editor || !attrs.src.trim()) return false
    editor.commands.focus()
    const applied = editor.commands.insertImage({
      src: attrs.src.trim(),
      alt: attrs.alt ?? '',
      title: attrs.title,
      size: attrs.size ?? 'large',
    })
    this._syncFormatState()
    this._syncWireIndicators()
    this._syncValueMarks()
    return applied
  }

  private async _recoverImage(event: { readonly target: EventTarget | null }): Promise<void> {
    const image = event.target
    if (!(image instanceof HTMLImageElement) || !this.imageResolver) return
    const src = image.getAttribute('src')
    // One try for each address: a recovered image that fails too stays as it is.
    if (!src || src.startsWith('blob:') || image.dataset.recovering === src) return
    image.dataset.recovering = src
    const recovered = await this.imageResolver(src).catch(() => null)
    if (recovered && image.getAttribute('src') === src) image.src = recovered
  }

  private _onImagePaste(event: ClipboardEvent): void {
    // Copied text and tables often carry a picture of themselves: words win.
    if (event.clipboardData?.getData('text/plain').trim()) return
    const files = imageFiles(event.clipboardData)
    if (!files.length || !this._editorEditable || !this.imageInserter) return
    event.preventDefault()
    event.stopPropagation()
    void this._insertImageFiles(files, null)
  }

  private _onImageDragOver(event: DragEvent): void {
    if (!this._editorEditable || !this.imageInserter || !event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  private _onImageDrop(event: DragEvent): void {
    const files = imageFiles(event.dataTransfer)
    if (!files.length || !this._editorEditable || !this.imageInserter) return
    event.preventDefault()
    event.stopPropagation()
    const at = this._editor?.view?.posAtCoords?.({ left: event.clientX, top: event.clientY })
    void this._insertImageFiles(files, at?.pos ?? null)
  }

  private async _insertImageFiles(files: readonly File[], at: number | null): Promise<void> {
    const editor = this._editor
    if (!editor || !this.imageInserter) return
    if (at !== null) editor.commands.setTextSelection(at)
    for (const file of files) {
      const attrs = await this.imageInserter(file)
      if (this._editor !== editor) return
      if (attrs) this._insertImage(attrs)
    }
  }

  private async _promptFootnoteContent(): Promise<string | null> {
    const value = await this._promptTextDialog({
      get title() { return t('Insert Footnote') },
      get message() { return t('Enter the footnote content.') },
      get placeholder() { return t('Footnote content') },
      get confirmText() { return t('Insert') },
    })
    return value?.trim() || null
  }

  private async _insertFootnoteFromToolbar(): Promise<void> {
    const editor = this._editor
    if (!editor) return
    const content = await (this.footnoteInserter ? this.footnoteInserter() : this._promptFootnoteContent())
    const normalized = content?.trim()
    if (!normalized) return
    editor.commands.focus()
    editor.commands.insertFootnote({ content: normalized })
    this._syncFormatState()
  }

  private _selectedTextRange(): EditorCommentInsertRequest | null {
    const state = this._editor?.state as
      | {
          selection?: { empty?: boolean; from?: number; to?: number }
          doc?: { textBetween?: (from: number, to: number, blockSeparator?: string, leafText?: string) => string }
        }
      | undefined
    const selection = state?.selection
    const from = typeof selection?.from === 'number' ? selection.from : null
    const to = typeof selection?.to === 'number' ? selection.to : null
    if (selection?.empty || from === null || to === null || from === to) return null
    const selectedText = state?.doc?.textBetween?.(from, to, ' ', ' ')?.trim() ?? ''
    return { selectedText, from, to }
  }

  private _fallbackCommentId(): string {
    return `comment-${randomUUID()}`
  }

  private async _insertCommentFromToolbar(): Promise<void> {
    const editor = this._editor
    if (!editor) return
    const request = this._selectedTextRange()
    if (!request) return
    const result = await (this.commentInserter ? this.commentInserter(request) : null)
    const commentId = (typeof result === 'string' ? result : result?.commentId) ?? this._fallbackCommentId()
    const normalized = commentId.trim()
    if (!normalized) return
    editor.commands.focus()
    editor.commands.setComment({ commentId: normalized })
    this.dispatchEvent(
      new CustomEvent<EditorCommentInsertedDetail>('mn-editor-comment-inserted', {
        bubbles: true,
        composed: true,
        detail: { ...request, commentId: normalized },
      }),
    )
    this._syncFormatState()
  }

  private _resetSearchState(): void {
    this.searchOpen = false
    this.searchQuery = ''
    this.replaceQuery = ''
    this.searchResultCount = 0
    this.searchCurrentIndex = 0
  }

  private _syncSearchState(): void {
    const search = this._editor?.storage.search
    const results = Array.isArray(search?.results) ? search.results : []
    const index = typeof search?.currentIndex === 'number' ? search.currentIndex : -1
    this.searchResultCount = results.length
    this.searchCurrentIndex = results.length > 0 ? Math.max(0, index) : 0
  }

  private _openSearch(): void {
    if (!this._editor) return
    if (!this.searchOpen) {
      this.searchOpen = true
      this.searchQuery = ''
      this.replaceQuery = ''
      this._editor.commands.clearSearch()
      this._syncSearchState()
    }
    void this.updateComplete.then(() => {
      const toolbar = this.renderRoot.querySelector('mn-reader-bar[data-reader-text-bar], mn-editor-toolbar:not([hidden])') as
        | (HTMLElement & { focusSearchInput?: () => void })
        | null
      toolbar?.focusSearchInput?.()
    })
  }

  private _closeSearch(): void {
    if (this._editor) this._editor.commands.clearSearch()
    this._resetSearchState()
    this._editor?.commands.focus()
  }

  private _runSearch(): void {
    const editor = this._editor
    if (!editor) return
    if (this.searchQuery.length === 0) {
      editor.commands.clearSearch()
    } else {
      editor.commands.setSearchTerm(this.searchQuery, false)
    }
    this._syncSearchState()
  }

  private _onSearchInput(event: CustomEvent<EditorToolbarTextChangeDetail>): void {
    this.searchQuery = event.detail.value
    this._runSearch()
  }

  private _onReplaceInput(event: CustomEvent<EditorToolbarTextChangeDetail>): void {
    this.replaceQuery = event.detail.value
  }

  private _onToolbarSearchKeyDown(event: CustomEvent<EditorToolbarKeyboardDetail>): void {
    this._onSearchKeyDown(event.detail.keyboardEvent)
  }

  private _onToolbarReplaceKeyDown(event: CustomEvent<EditorToolbarKeyboardDetail>): void {
    this._onReplaceKeyDown(event.detail.keyboardEvent)
  }

  private _openShortcuts = (): void => {
    this.dispatchEvent(new CustomEvent('mn-open-shortcuts', { bubbles: true, composed: true }))
  }

  private _onSearchKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) {
        this._previousSearchResult()
      } else {
        this._nextSearchResult()
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this._closeSearch()
    }
  }

  private _onReplaceKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.metaKey || event.ctrlKey) {
        this._replaceAllSearchResults()
      } else {
        this._replaceCurrentSearchResult()
      }
    } else if (event.key === 'Escape') {
      event.preventDefault()
      this._closeSearch()
    }
  }

  private _nextSearchResult(): void {
    if (!this._editor || this.searchResultCount === 0) return
    this._editor.commands.nextSearchResult()
    this._syncSearchState()
  }

  private _previousSearchResult(): void {
    if (!this._editor || this.searchResultCount === 0) return
    this._editor.commands.prevSearchResult()
    this._syncSearchState()
  }

  private _replaceCurrentSearchResult(): void {
    if (!this._editor || this.searchQuery.length === 0 || this.searchResultCount === 0) return
    this._editor.commands.replaceCurrentSearchResult(this.replaceQuery)
    this._syncSearchState()
  }

  private _replaceAllSearchResults(): void {
    if (!this._editor || this.searchQuery.length === 0 || this.searchResultCount === 0) return
    this._editor.commands.replaceAllSearchResults(this.replaceQuery)
    this._syncSearchState()
  }

  private _paintImageResizeButton(): void {
    const layer = this.renderRoot?.querySelector('.image-resize-layer') as HTMLElement | null
    if (!layer) return
    layer.replaceChildren()

    const blockId = this.hoveredImageBlockId
    const rect = this.hoveredImageRect
    if (!blockId || !rect) return

    const imageBlock = this._findBlockElement(blockId)
    if (!imageBlock?.classList.contains('image-block')) return
    const currentSize = imageBlock.getAttribute('data-size') ?? 'large'
    const labels: Record<string, string> = { large: '100%', medium: '66%', small: '33%' }
    const label = labels[currentSize] ?? '100%'
    const right = Math.max(0, window.innerWidth - (rect.right - 4))
    const bottom = Math.max(0, window.innerHeight - (rect.bottom - 4))

    const doc = this.ownerDocument
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'image-resize-button'
    button.style.right = `${right}px`
    button.style.bottom = `${bottom}px`
    button.title = 'Cycle image size'
    button.setAttribute('aria-label', t('editor.imageSize', { size: label }))
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    button.addEventListener('mouseenter', () => this._clearImageHoverTimer())
    button.addEventListener('mouseleave', () => {
      this._clearImageHoverTimer()
      this._imageHoverLeaveTimer = setTimeout(() => this._clearImageHover(), 150)
    })
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this._cycleImageSize(blockId)
    })

    const glyph = doc.createElement('span')
    glyph.className = 'image-resize-glyph'
    glyph.setAttribute('aria-hidden', 'true')
    const text = doc.createElement('span')
    text.textContent = label
    button.append(glyph, text)
    layer.appendChild(button)
  }

  /**
   * The LIVE body's mount target — a STABLE empty <div> the imperative TipTap
   * Editor is mounted INTO (in _reconcileEditor, after this render stamps it).
   * It must stay the SAME element across re-renders so the live EditorView is not
   * clobbered; because it is a single fixed branch (no keyed needed), Lit reuses
   * the same node as long as render() keeps returning this branch.
   *
   * data-mode='live' is the probe attribute (mirrors the placeholder's data-mode).
   */
  private renderLiveBody(): TemplateResult {
    const fs = this.formatState
    const original = this.originalFileView
    const showOriginal = Boolean(original?.active)
    const title = this.outlineTitle.trim()
    const showTitle = title && title !== t('Untitled document') && title !== 'Untitled'
      && !this.zoomSnapshot.blockId && !showOriginal && !this.documentAccess?.readOnly
    // The Reader has its own bar (Original / Text, find, notes); the editor's toolbar steps aside while it shows.
    const inReader = showOriginal && original?.reader != null && Boolean(customElements.get('mn-reader'))
    // The text of a read-only document that has an original wears the same bar as the original does.
    const textBar = !showOriginal && original?.available === true && original.readerBar === true && this._toolbarReadOnly()
      && Boolean(customElements.get('mn-reader-bar'))
    return html`<mn-editor-toolbar
        ?hidden=${inReader || textBar}
        @pointerdown=${this._captureToolbarSelection}
        @focusin=${this._captureToolbarSelection}
        .formatState=${fs}
        .fontFamily=${fs.fontFamily}
        .fontSize=${fs.fontSize}
        .blockType=${fs.blockType}
        .textAlign=${fs.textAlign}
        .inTable=${fs.inTable}
        .searchOpen=${this.searchOpen}
        .searchQuery=${this.searchQuery}
        .replaceQuery=${this.replaceQuery}
        .searchResultCount=${this.searchResultCount}
        .searchCurrentIndex=${this.searchCurrentIndex}
        .ttsStatus=${this.ttsStatus}
        .ttsAvailable=${this.ttsAvailable}
        .citationAvailable=${this.citationAvailable}
        .readOnly=${this._toolbarReadOnly()}
        .activationPending=${!this._activationSynced}
        .activationState=${this._activationPhase}
        .activationDurability=${this._activationDurability}
        .activationConflict=${this._activationConflict ?? ''}
        .makeEditableStatus=${this.documentAccess?.makeEditableStatus ?? 'idle'}
        .makeEditableAllowed=${this.documentAccess?.makeEditable ?? true}
        .readOnlyLabel=${this.documentAccess?.readOnlyLabel ?? ''}
        .makeEditableError=${this.documentAccess?.makeEditableError ?? ''}
        .originalViewAvailable=${original?.available ?? false}
        .originalViewActive=${showOriginal}
        .originalAnnotationsShown=${original?.annotationSupport === 'display'}
        @mn-editor-font-family=${this._onFontFamilyChange}
        @mn-editor-font-size=${this._onFontSizeChange}
        @mn-editor-format=${this._onToolbarFormat}
        @mn-editor-block-type=${this._onBlockTypeChange}
        @mn-editor-clear-formatting=${this._clearFormatting}
        @mn-editor-align=${this._onToolbarAlign}
        @mn-editor-table-toggle=${this._toggleTable}
        @mn-editor-wikilink-open=${this._openWikiLinkPicker}
        @mn-editor-document-wire-request=${this._requestDocumentWire}
        @mn-editor-history=${this._onToolbarHistory}
        @mn-editor-history-open=${this._openDocumentHistory}
        @mn-editor-footnote-insert=${this._insertFootnoteFromToolbar}
        @mn-editor-citation-open=${this._openCitationPicker}
        @mn-editor-comment-insert=${this._insertCommentFromToolbar}
        @mn-editor-image-insert=${this._insertImageFromToolbar}
        @mn-editor-search-open=${this._openSearch}
        @mn-editor-search-close=${this._closeSearch}
        @mn-editor-search-input=${this._onSearchInput}
        @mn-editor-search-keydown=${this._onToolbarSearchKeyDown}
        @mn-editor-search-prev=${this._previousSearchResult}
        @mn-editor-search-next=${this._nextSearchResult}
        @mn-editor-replace-input=${this._onReplaceInput}
        @mn-editor-replace-keydown=${this._onToolbarReplaceKeyDown}
        @mn-editor-replace-current=${this._replaceCurrentSearchResult}
        @mn-editor-replace-all=${this._replaceAllSearchResults}
        @mn-editor-shortcuts-open=${this._openShortcuts}
      ></mn-editor-toolbar>
      <div class="reader-text-bar-slot">${textBar && original ? this._renderReaderTextBar(original) : nothing}${textBar ? this._renderReaderContents() : nothing}</div>
      <div
        class="original-file-view"
        ?hidden=${!showOriginal}
        role="region"
        aria-label=${t('Original document view')}
      >
        ${inReader && original
          ? html`<mn-reader
              .source=${original.reader}
              .title=${original.title}
              .status=${original.status}
              .error=${original.error}
              .annotations=${original.readerAnnotations ?? []}
              ?can-annotate=${original.readerCanAnnotate ?? false}
              ?notes-open=${original.readerNotesOpen ?? false}
              annotate-note=${original.readerCanAnnotate ? '' : t('Highlights and notes need the document to be open and connected.')}
              ?text-view=${true}
              ?downloadable=${original.downloadable}
              .scan=${original.readerScan ?? null}
            ></mn-reader>`
          : showOriginal && original
          ? html`<mn-original-viewer
              .graphId=${original.graphId}
              .documentId=${original.documentId}
              .status=${original.status}
              .kind=${'auto'}
              .title=${original.title}
              .filename=${original.filename}
              .fileType=${original.fileType}
              .mimeType=${original.mimeType}
              .src=${original.src}
              .srcdoc=${original.srcdoc}
              .text=${original.text}
              .error=${original.error}
              .selectedChapterId=${original.selectedChapterId}
              .downloadable=${original.downloadable}
              .externalOpenable=${original.externalOpenable}
              .chapters=${original.chapters}
              .annotations=${original.annotations}
              .pages=${original.pdfPages ?? []}
              .pageCount=${original.pdfPageCount ?? 0}
              .selectedPageNumber=${original.pdfPageNumber ?? 1}
              .sourceMapping=${original.pdfSourceMapping ?? null}
            ></mn-original-viewer>`
          : nothing}
      </div>
      <nav
        class="zoom-breadcrumb"
        aria-label=${t('Zoom trail')}
        ?hidden=${showOriginal || this.zoomSnapshot.breadcrumb.length === 0}
      ></nav>
      <div
        class="editor-mount"
        data-mode="live"
        @contextmenu=${this._onReaderTextContextMenu}
        ?hidden=${showOriginal}
        ?inert=${showOriginal}
        aria-hidden=${showOriginal ? 'true' : 'false'}
      >
        <!-- Contain Lit updates. The editor appends unmanaged siblings to the mount. -->
        <h1 class="outline-title" dir="auto">${showTitle ? title : nothing}</h1>
        <div class="reference-slot">${!showOriginal && !this.zoomSnapshot.blockId && !this.hasAttribute('zen') && this.wireBundle?.incomingWires.length
        ? renderLinkedReferences(this.wireBundle.incomingWires, (wire, split) => this._openDocumentAt({
            graphId: wire.otherGraphId, documentId: wire.otherDocumentId, blockId: wire.otherBlockId,
          }, split))
        : nothing}
        ${this._mentions.render(!showOriginal && !this.zoomSnapshot.blockId && !this.hasAttribute('zen')
            ? this.mentionSource : null,
          (row, split) => {
            const source = this.mentionSource
            if (!source || source.graphId !== this.hostState?.graphId || source.documentId !== this.hostState?.documentId) return
            this._openDocumentAt({
              graphId: source.graphId, documentId: row.documentId, blockId: row.blockId,
            }, split)
          })}
        </div>
      </div>
      <div class="image-resize-layer" ?hidden=${showOriginal}></div>
      <mn-input-dialog
        data-editor-input-dialog
        @mn-confirm=${this._onInputDialogConfirm}
        @mn-cancel=${this._onInputDialogCancel}
      ></mn-input-dialog>
      <div class="wire-radial-layer">${this.renderWireRadialOverlay()}</div>
      <div class="salience-gutter-layer">${this.renderSalienceGutter()}</div>`
  }

  /**
   * The one bar for a read-only document's Text (see `EditorOriginalFileView.readerBar`): find opens the editor's search,
   * and the ⋯ menu holds Make Editable, Download original and Read aloud.
   */
  private _renderReaderTextBar(original: EditorOriginalFileView): TemplateResult {
    const access = this.documentAccess
    const conflict = this._activationPhase === 'conflict'
    const saving = access?.makeEditableStatus === 'saving'
    const status = this._activationDurability === 'failed'
      ? 'Local save failed · Reconnect before closing'
      : conflict
        ? this._activationConflict === 'deleted'
          ? 'Deleted remotely · Local recovery saved'
          : this._activationConflict === 'replaced'
            ? 'Document replaced · Local recovery saved'
            : 'Offline cache cannot be safely fenced'
        : !this._activationSynced ? 'Waiting for document authority…' : access?.readOnlyLabel || 'View only'
    const canMakeEditable = (this._activationSynced && !conflict) && (access?.makeEditable ?? true)
    const menu = [
      ...(canMakeEditable ? [{ id: 'make-editable', label: saving ? 'Making editable…' : 'Make Editable', icon: 'unlock', disabled: saving }] : []),
      { id: 'download', get label() { return t('Download original') }, icon: 'download', disabled: !original.downloadable },
      { type: 'divider' as const },
      {
        id: 'read-aloud',
        label: !this.ttsAvailable ? 'Read aloud (unavailable in this browser)' : this.ttsStatus === 'idle' ? 'Read aloud' : 'Stop reading',
        icon: 'volume-2',
        disabled: !this.ttsAvailable,
      },
    ]
    const find = { open: this.searchOpen, query: this.searchQuery, count: this.searchResultCount, index: this.searchCurrentIndex }
    return html`<mn-reader-bar
      view="text"
      data-reader-text-bar
      title=${original.readerMeta?.title || original.title}
      author=${original.readerMeta?.author || ''}
      view-toggle
      ?sidebar-pressed=${this._readerContentsOpen}
      ?find-pressed=${this.searchOpen}
      .status=${status}
      .error=${access?.makeEditableStatus === 'error' ? access.makeEditableError ?? '' : ''}
      .find=${find}
      .menu=${menu}
      @rd-bar-sidebar=${this._toggleReaderContents}
      @rd-bar-context=${this._onReaderTextContextSelect}
      @rd-bar-find=${(event: CustomEvent<{ open: boolean }>) => { if (event.detail.open) this._openSearch(); else this._closeSearch() }}
      @rd-bar-menu=${this._onReaderTextBarMenu}
      @mn-editor-search-input=${this._onSearchInput}
      @mn-editor-search-keydown=${this._onToolbarSearchKeyDown}
      @mn-editor-search-prev=${this._previousSearchResult}
      @mn-editor-search-next=${this._nextSearchResult}
      @mn-editor-search-close=${this._closeSearch}
    ></mn-reader-bar>`
  }

  /** The text of a read-only document that has an original wears the Reader's bar: it has the Reader's right-click menu too. */
  private _readerTextBarShown(): boolean {
    const original = this.originalFileView
    return !original?.active && original?.available === true && original.readerBar === true && this._toolbarReadOnly()
      && Boolean(customElements.get('mn-reader-bar'))
  }

  /** What is selected in the text, and the heading it is under (the words that say where it is from). */
  private _readerTextSelection(): { quote: string; where: string } | null {
    const editor = this._editor
    const root = this.renderRoot as ShadowRoot & { getSelection?: () => Selection | null }
    const selection = root.getSelection?.() ?? document.getSelection()
    if (!editor || !selection || selection.rangeCount === 0) return null
    let range: Range | null = null
    // WebKit calls a selection inside a shadow tree collapsed: its composed range is the real one.
    const composed = (selection as Selection & { getComposedRanges?: (...args: unknown[]) => StaticRange[] }).getComposedRanges
    if (typeof composed === 'function') {
      // Every shadow root up the tree: the composed range needs them all to see through the page's nested hosts.
      const roots: ShadowRoot[] = []
      for (let node: Node | null = root; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) if (node instanceof ShadowRoot) roots.push(node)
      let ranges: StaticRange[] = []
      try { ranges = composed.call(selection, { shadowRoots: roots }) } catch { ranges = composed.call(selection, ...roots) }
      const first = ranges[0]
      if (first && !first.collapsed && root.contains(first.startContainer)) {
        range = document.createRange()
        range.setStart(first.startContainer, first.startOffset)
        range.setEnd(first.endContainer, first.endOffset)
      }
    }
    if (!range && !selection.isCollapsed) {
      const own = selection.getRangeAt(0)
      if (root.contains(own.startContainer)) range = own
    }
    const quote = range?.toString().replace(/\s+/g, ' ').trim()
    if (!range || !quote) return null
    let where = ''
    for (const heading of liveHeadingOutline(editor as never, this._toolbarReadOnly())) {
      const element = this._blockElement(heading.id)
      if (element && heading.text.trim() && (element.contains(range.startContainer) || element.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)) where = heading.text.trim()
    }
    return { quote, where: where || 'the text' }
  }

  private _readerContextSelection: { quote: string; where: string } | null = null

  private _onReaderTextContextMenu = (event: MouseEvent): void => {
    if (!this._readerTextBarShown()) return
    const bar = this.renderRoot.querySelector<HTMLElement & { showContextMenu?: (items: unknown[], point: { x: number; y: number }) => void }>('mn-reader-bar[data-reader-text-bar]')
    if (!bar?.showContextMenu) return
    event.preventDefault()
    const sel = this._readerTextSelection()
    // The menu's own click may move the selection (WebKit): what the menu was asked about is kept.
    this._readerContextSelection = sel
    bar.showContextMenu([
      { id: 'copy', get label() { return t('Copy') }, icon: 'copy', disabled: !sel },
      { type: 'divider' },
      { id: 'ask', get label() { return t('Ask Sophia about this passage') }, icon: 'bot', disabled: !sel },
      { id: 'find', get label() { return t('Find in this document') }, icon: 'search' },
    ], { x: event.clientX, y: event.clientY })
  }

  private _onReaderTextContextSelect = (event: Event): void => {
    const id = (event as CustomEvent<{ id: string }>).detail.id
    const sel = this._readerContextSelection
    this._readerContextSelection = null
    if (id === 'copy' && sel) void navigator.clipboard?.writeText(sel.quote)
    else if (id === 'ask' && sel) {
      const original = this.originalFileView
      this.dispatchEvent(new CustomEvent('reader-ask-sophia', {
        bubbles: true,
        composed: true,
        detail: { quote: sel.quote, scope: 'passage', where: sel.where, title: original?.readerMeta?.title || original?.title || '' },
      }))
    } else if (id === 'find') {
      this._openSearch()
      if (sel) {
        this.searchQuery = sel.quote.slice(0, 120)
        this._runSearch()
      }
    }
  }

  private _toggleReaderContents = (): void => {
    this._readerContentsOpen = !this._readerContentsOpen
    if (this._readerContentsOpen && this._editor) this._readerHeadings = liveHeadingOutline(this._editor as never, this._toolbarReadOnly())
  }

  /** The Contents panel beside the text: the headings, the one in view marked; a click scrolls the editor there. */
  private _renderReaderContents(): TemplateResult | typeof nothing {
    if (!this._readerContentsOpen || !customElements.get('mn-reader-contents')) return nothing
    return html`<mn-reader-contents
      class="reader-contents"
      .headings=${this._readerHeadings}
      active-id=${this._currentHeadingId ?? ''}
      @rd-contents-navigate=${(event: CustomEvent<{ id: string }>) => { this._blockElement(event.detail.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
    ></mn-reader-contents>`
  }

  private _onReaderTextBarMenu = (event: Event): void => {
    const { id, modifiers } = (event as CustomEvent<{ id: string; modifiers: { shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean } }>).detail
    const emit = (type: string, detail?: unknown): void => {
      this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }))
    }
    if (id === 'make-editable') emit('mn-editor-make-editable')
    else if (id === 'download') emit('mn-original-viewer-download', {})
    else if (id === 'read-aloud') emit('mn-editor-tts-toggle', { shiftKey: modifiers.shiftKey, altKey: modifiers.altKey, metaKey: modifiers.metaKey, ctrlKey: modifiers.ctrlKey })
  }

  private renderSalienceGutter(): TemplateResult | typeof nothing {
    if (this.originalFileView?.active || !this.salienceOverlayOpen || !this.salienceOverlayBlockId) return nothing
    const blockId = this.salienceOverlayBlockId
    // A rating the reader just made counts at once: the bundle catches up later, and
    // a second click computed from the old bundle would undo the first (flag,
    // then valence, used to drop the flag).
    const bundled = this.salienceBundle?.scores.get(blockId)
    const pending = this._pendingRatings.get(blockId)
    const score: BlockScore | undefined = pending
      ? { ...(bundled ?? emptyBlockScore(blockId)), userImportance: pending.importance, userValence: pending.valence }
      : bundled
    const canRate = this.documentAccess?.salienceWritable ?? !(this.documentAccess?.readOnly ?? false)
    const writeReason = this.documentAccess?.salienceWriteReason?.trim()
      || 'Rating requires writable graph access and an online cell.'
    const rate = (importance: number | null, valence: number | null): void => {
      if (!canRate) return
      this._pendingRatings.set(blockId, { importance, valence })
      this.requestUpdate()
      this.dispatchEvent(
        new CustomEvent<SalienceRateRequestDetail>(SALIENCE_RATE_REQUEST_EVENT, {
          bubbles: true,
          composed: true,
          detail: { blockId, importance, valence },
        }),
      )
    }
    const revisedGutter = this.hasAttribute('value-gutter')
    const renew = (): void => {
      if (!revisedGutter || !canRate || !canRenewFreshness(score)) return
      this.dispatchEvent(
        new CustomEvent<SalienceRenewRequestDetail>(SALIENCE_RENEW_REQUEST_EVENT, {
          bubbles: true,
          composed: true,
          detail: { blockId },
        }),
      )
    }
    return html`<div
      class="salience-gutter"
      style="left: ${this.salienceOverlayAnchor.x}px; top: ${this.salienceOverlayAnchor.y}px"
      @mouseenter=${this._handleSalienceOverlayMouseEnter}
      @mouseleave=${this._handleSalienceOverlayMouseLeave}
    >
      <button
        type="button"
        class=${classMap({ 'salience-gutter-icon': true, 'salience-gutter-icon--scored': !!score })}
        title=${t('Composite score')}
        aria-label=${t('Composite score')}
        aria-expanded=${this.salienceOverlayExpanded ? 'true' : 'false'}
        @click=${() => { this.salienceOverlayExpanded = !this.salienceOverlayExpanded }}
      >${salienceIcon(signalIcon(score))}</button>
      <button
        type="button"
        class=${classMap({ 'salience-gutter-icon': true, 'salience-gutter-icon--active': hasUserImportance(score) })}
        title=${canRate ? `${importanceLabel(score)} — shared graph rating (online only)` : writeReason}
        aria-label=${canRate ? `${importanceLabel(score)} shared graph rating` : writeReason}
        ?disabled=${!canRate}
        @click=${() => rate(nextImportance(score), score?.userValence ?? null)}
      >${salienceIcon(importanceIcon(score))}${isVeryImportant(score) ? salienceIcon(importanceIcon(score)) : nothing}</button>
      <button
        type="button"
        class=${classMap({ 'salience-gutter-icon': true, 'salience-gutter-icon--active': (score?.userValence ?? null) !== null })}
        title=${canRate ? `${valenceLabel(score)} — shared graph rating (online only)` : writeReason}
        aria-label=${canRate ? `${valenceLabel(score)} shared graph rating` : writeReason}
        ?disabled=${!canRate}
        @click=${() => rate(score?.userImportance ?? null, nextValence(score))}
      >${salienceIcon(valenceIcon(score))}</button>
      ${revisedGutter
        ? html`<button
        type="button"
        class="salience-gutter-icon salience-gutter-renew"
        data-salience-renew
        title=${canRate ? renewLabel(score) : writeReason}
        aria-label=${canRate ? renewLabel(score) : writeReason}
        ?disabled=${!canRate || !canRenewFreshness(score)}
        @click=${renew}
      >${salienceIcon('refresh-cw')}</button>`
        : nothing}
      ${this.salienceOverlayExpanded
        ? html`<div class="salience-gutter-numbers">
            <div>composite ${(score?.compositeScore ?? 0).toFixed(2)}</div>
            <div>importance ${combinedImportance(score) === 0 ? '–' : combinedImportance(score).toFixed(2)}</div>
            <div>valence ${combinedValence(score) === 0 ? '–' : combinedValence(score).toFixed(2)}</div>
            ${revisedGutter ? html`<div>valued ${lastValuedLabel(score) ?? '–'}</div>` : nothing}
          </div>`
        : nothing}
    </div>`
  }

  private renderWireRadialOverlay(): TemplateResult | typeof nothing {
    if (this.originalFileView?.active || !this.wireOverlayOpen || !this.wireOverlayBlockId) return nothing
    const graphId = this.hostState?.graphId ?? ''
    const documentId = this.hostState?.documentId ?? ''
    const wires = this._wiresForBlock(this.wireOverlayBlockId)
    if (wires.length === 0) return nothing
    return html`<mn-wire-radial-overlay
      .anchorX=${this.wireOverlayAnchor.x}
      .anchorY=${this.wireOverlayAnchor.y}
      .wires=${wires}
      .outgoingWireIds=${new Set((this.wireBundle?.outgoingWires ?? []).map((wire) => wire.id))}
      .suggestions=${[]}
      .contexts=${this.wireRadialContexts}
      .graphId=${graphId}
      .localGraphId=${graphId}
      .localDocumentId=${documentId}
      .localTitle=${documentId || 'Untitled'}
      @overlay-mouse-enter=${this._handleWireOverlayMouseEnter}
      @overlay-mouse-leave=${this._handleWireOverlayMouseLeave}
      @overlay-navigate=${() => this._closeWireOverlay()}
      @mn-wire-radial-navigate=${(event: CustomEvent<WireRadialNavigateDetail>) => this._openDocumentAt(event.detail)}
      @mn-wire-radial-suggestion=${(event: CustomEvent<WireRadialSuggestionDetail>) => this._handleWireRadialSuggestion(event.detail)}
      @mn-wire-radial-pin=${(event: CustomEvent<WirePinWireRequestDetail>) => this._handleWireRadialPin(event.detail)}
    ></mn-wire-radial-overlay>`
  }

  /**
   * The honest labelled placeholder body — reflects the REAL binding state
   * verbatim, never faked editor content. Strings ARE the no-mock contract made
   * literal; the live ProseMirror/CRDT body is a deferred real-infra iteration.
   */
  private renderPlaceholder(): TemplateResult {
    const s = this.hostState
    if (!s) {
      return html`<div class="placeholder" data-inert data-mode="no-binding">
        editor host mounted — no binding (ProseMirror body not yet lifted)
      </div>`
    }
    if (s.status === 'error') {
      return html`<div class="placeholder" data-inert data-mode="error">
        editor host — error: ${s.error ?? ''}
      </div>`
    }
    if (s.status === 'loading') {
      return html`<div class="placeholder" data-inert data-mode="loading">
        editor host — loading ${s.documentId ?? ''}…
      </div>`
    }
    // idle or ready
    const ref =
      s.centerMode === 'document' && (s.graphId || s.documentId)
        ? html`<span class="doc-ref" data-graph=${s.graphId ?? ''} data-document=${s.documentId ?? ''}
            >${s.graphId ?? ''} / ${s.documentId ?? ''}</span
          >`
        : nothing
    return html`<div class="placeholder" data-inert data-mode=${s.status} data-center=${s.centerMode}>
      editor host ready — ProseMirror body not yet lifted${ref}
    </div>`
  }

  private _onZoomCrumbClick(blockId: string | null, index: number): void {
    if (!this._editorHandle) return
    if (index === 0) {
      this._editorHandle.zoomOut()
    } else if (blockId) {
      this._editorHandle.zoomToAncestor(blockId)
    } else {
      return
    }
    this._editor?.commands.focus()
  }

  private _paintZoomBreadcrumb(): void {
    const nav = this.renderRoot?.querySelector('.zoom-breadcrumb') as HTMLElement | null
    if (!nav) return
    if (this.originalFileView?.active) {
      nav.hidden = true
      nav.replaceChildren()
      return
    }
    const crumbs = this.zoomSnapshot.breadcrumb
    nav.replaceChildren()
    nav.hidden = crumbs.length === 0
    if (crumbs.length === 0) return

    const doc = this.ownerDocument
    crumbs.forEach((crumb, index) => {
      if (index > 0) {
        const sep = doc.createElement('span')
        sep.className = 'zoom-breadcrumb-sep'
        sep.setAttribute('aria-hidden', 'true')
        sep.textContent = '>'
        nav.appendChild(sep)
      }

      const isLast = index === crumbs.length - 1
      if (isLast) {
        const current = doc.createElement('span')
        current.className = 'zoom-breadcrumb-current'
        current.setAttribute('aria-current', 'page')
        current.textContent = crumb.text
        nav.appendChild(current)
      } else {
        const button = doc.createElement('button')
        button.type = 'button'
        button.className = 'zoom-breadcrumb-crumb'
        button.title = t('editor.zoomTo', { name: crumb.text })
        button.textContent = crumb.text
        button.addEventListener('click', () => this._onZoomCrumbClick(crumb.blockId, index))
        nav.appendChild(button)
      }
    })
  }

  private _topLevelGutterBlockForEvent(event: MouseEvent): HTMLElement | null {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target instanceof Node
          ? event.target.parentElement
          : null
    const editorRoot = this.renderRoot?.querySelector('.editor-mount > .ProseMirror') as HTMLElement | null
    if (!target || !editorRoot || !this.renderRoot.contains(target)) return null

    let block = target.closest('[data-block-id]') as HTMLElement | null
    while (block && block.parentElement !== editorRoot) {
      const parentBlock = block.parentElement?.closest('[data-block-id]') as HTMLElement | null
      if (!parentBlock || !editorRoot.contains(parentBlock)) break
      block = parentBlock
    }

    if (!block || block.parentElement !== editorRoot) return null
    if (!block.matches('p, h1, h2, h3, li, .image-block, mn-calendar-event, blockquote, .code-block-wrapper')) return null
    return block
  }

  private _gutterHitForEvent(event: MouseEvent): { readonly block: HTMLElement; readonly zone: 'fold' | 'wire' } | null {
    const block = this._topLevelGutterBlockForEvent(event)
    if (!block) return null

    if (block.querySelector('.outliner-control')) {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.outliner-fold-button')) return { block, zone: 'fold' }
      if (target?.closest('.outliner-node-button')) return { block, zone: 'wire' }
      return null
    }

    const rect = block.getBoundingClientRect()
    const clickX = event.clientX - rect.left
    const hotspotWidth = block.matches('li[data-list-type="ordered"]') ? 40 : 28
    if (clickX < 0 || clickX >= hotspotWidth) return null

    const isParent =
      block.classList.contains('outliner-has-children') ||
      block.classList.contains('outliner-collapsed') ||
      block.getAttribute('data-collapsed') === 'true'
    const foldWidth = 18
    if (isParent && clickX < foldWidth) return { block, zone: 'fold' }

    return { block, zone: 'wire' }
  }

  /**
   * The value gutter's own hit-test — the RIGHT edge, independent of
   * `_gutterHitForEvent`'s left-edge fold/wire zones (per the Valuation UI
   * design doc: "wires are on the left"). Same 24px hotspot width and same
   * top-level-block resolution the OG's ValuationController used.
   */

  private _blockPosForId(blockId: string): number | null {
    const doc = this._editor?.state.doc
    if (!doc) return null
    let found: number | null = null
    doc.descendants((node, pos) => {
      if (found !== null) return false
      const id = node.attrs?.['data-block-id']
      if (id === blockId) {
        found = pos
        return false
      }
      return undefined
    })
    return found
  }

  private _imageBlockFromEvent(event: MouseEvent): HTMLElement | null {
    const target =
      event.target instanceof HTMLElement
        ? event.target
        : event.target instanceof Node
          ? event.target.parentElement
          : null
    if (!target || !this.renderRoot.contains(target)) return null
    return target.closest('.image-block[data-block-id]') as HTMLElement | null
  }

  private _clearImageHoverTimer(): void {
    if (!this._imageHoverLeaveTimer) return
    clearTimeout(this._imageHoverLeaveTimer)
    this._imageHoverLeaveTimer = null
  }

  private _clearImageHover(): void {
    this._clearImageHoverTimer()
    this.hoveredImageBlockId = null
    this.hoveredImageRect = null
    this._paintImageResizeButton()
  }

  private _onImageMouseOver(event: MouseEvent): void {
    const imageBlock = this._imageBlockFromEvent(event)
    if (!imageBlock) return
    this._clearImageHoverTimer()
    const blockId = imageBlock.getAttribute('data-block-id')
    if (!blockId) return
    this.hoveredImageBlockId = blockId
    this.hoveredImageRect = imageBlock.getBoundingClientRect()
    this._paintImageResizeButton()
  }

  private _onImageMouseOut(event: MouseEvent): void {
    const imageBlock = this._imageBlockFromEvent(event)
    if (!imageBlock) return
    const related = event.relatedTarget
    if (related instanceof Node && imageBlock.contains(related)) return
    this._clearImageHoverTimer()
    this._imageHoverLeaveTimer = setTimeout(() => this._clearImageHover(), 300)
  }

  private _cycleImageSize(blockId: string): void {
    const editor = this._editor
    const doc = editor?.state.doc
    const tr = editor?.state.tr
    if (!editor || !doc || !tr || !editor.view) return

    const matches: Array<{ readonly pos: number; readonly node: RawDocNode }> = []
    doc.descendants((node, pos) => {
      if (node.attrs?.['data-block-id'] === blockId) {
        matches.push({ pos, node })
        return false
      }
      return undefined
    })
    const match = matches[0]
    if (!match) return

    const sizes: readonly EditorImageSize[] = ['large', 'small', 'medium']
    const current = typeof match.node.attrs?.size === 'string' ? match.node.attrs.size : 'large'
    const idx = sizes.indexOf(current as EditorImageSize)
    const next = sizes[(idx + 1) % sizes.length]
    editor.view.dispatch(tr.setNodeMarkup(match.pos, null, { ...(match.node.attrs ?? {}), size: next }))
    editor.commands.focus()

    requestAnimationFrame(() => {
      if (this.hoveredImageBlockId !== blockId) return
      const imageBlock = this._findBlockElement(blockId)
      if (imageBlock?.classList.contains('image-block')) {
        this.hoveredImageRect = imageBlock.getBoundingClientRect()
        this._paintImageResizeButton()
      }
    })
  }

  private _toggleFoldFromGutter(block: HTMLElement, event: MouseEvent): void {
    event.preventDefault()
    event.stopPropagation()
    if (this._effectiveReadOnly()) return
    const blockId = block.getAttribute('data-block-id')
    if (!blockId) return
    const pos = this._blockPosForId(blockId)
    if (pos === null) return
    if (this._editor?.commands.toggleCollapseAt(pos)) {
      this._editor.commands.focus()
    }
  }

  private _zoomFromGutter(block: HTMLElement, event: MouseEvent): void {
    const blockId = block.getAttribute('data-block-id')
    if (!blockId) return
    event.preventDefault()
    event.stopPropagation()
    this._editorHandle?.zoomIntoBlock(blockId)
    this._editor?.commands.focus()
  }

  private _onEditorGutterMouseDown(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('.outliner-control')) return
    if (!event.shiftKey) return
    const hit = this._gutterHitForEvent(event)
    if (!hit || hit.zone !== 'wire') return
    this._zoomFromGutter(hit.block, event)
  }

  /** Chromium can delay selectionchange until the next frame. After
   * native Home or End, the next Enter must split at the visible caret.
   * Only reconcile an ordinary text caret inside this focused editor. */
  private _syncLineCaret(event: KeyboardEvent): void {
    if ((event.key !== 'Home' && event.key !== 'End') || event.isComposing || event.defaultPrevented ||
        event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || this._effectiveReadOnly()) return
    const editor = this._editor
    const view = editor?.view
    const root = this.renderRoot as ShadowRoot & { getSelection?(): Selection | null }
    if (!editor || !view || event.target !== view.dom || root.activeElement !== view.dom) return
    const caret = root.getSelection?.()
    const node = caret?.focusNode
    if (!caret?.isCollapsed || !node || !view.dom.contains(node)) return
    // At a fold count Chromium puts the line end just after the widget
    // in its containing paragraph. ProseMirror maps it back to text.
    if (node instanceof Element ? !node.matches('p, h1, h2, h3') : node.nodeType !== Node.TEXT_NODE) return
    if (node.parentElement?.closest('[contenteditable="false"]')) return
    let position: number
    try {
      position = view.posAtDOM(node, caret.focusOffset)
    } catch {
      // A concurrent node replacement can detach the browser's text node.
      return
    }
    if (position >= 0 && (!editor.state.selection.empty || position !== editor.state.selection.from)) {
      editor.commands.setTextSelection(position)
    }
  }

  /**
   * ProseMirror resolves pointer carets through `document.caret*FromPoint`.
   * In Chromium that lookup stops at this shadow host unless the shadow root is
   * passed explicitly, so a click in a later paragraph can leave the selection
   * in the heading. The mature Platform editor avoided the issue by rendering
   * in light DOM; Shrubbery keeps encapsulation and repairs the browser boundary
   * after ProseMirror's own click handler has run.
   *
   * Only an unmodified, primary, single click with a collapsed selection is
   * corrected. Drag selection, double-click word selection, gutter controls and
   * node-view controls remain owned by ProseMirror/their dedicated handlers.
   */
  private _onEditorTextClick(event: MouseEvent): void {
    if (
      event.button !== 0 ||
      event.detail !== 1 ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      this.originalFileView?.active ||
      this._effectiveReadOnly()
    ) return

    const editor = this._editor
    const view = editor?.view
    const editorRoot = view?.dom
    const shadowRoot = this.shadowRoot
    if (!editor || !view || !editorRoot || !shadowRoot || editor.state.selection.empty === false) return
    if (editorRoot.getAttribute('contenteditable') === 'false') return
    if (this._gutterHitForEvent(event)) return

    if (event.composedPath().some(
      node => node instanceof Element && node.matches(EDITOR_CARET_BLOCKED_SELECTOR),
    )) return

    // A short line-width preference can leave most of a new, empty canvas
    // outside the centered ProseMirror sheet. A click there has no text node
    // to map, but the blank paragraph has exactly one possible caret.
    if (event.composedPath()[0] === editorRoot.parentElement && editor.isEmpty &&
        !this.hasAttribute('editor-material') && editorRoot.childElementCount === 1 &&
        editorRoot.firstElementChild?.matches('p')) {
      // Synchronous so the first key after a click reaches the blank page.
      view.focus()
      return
    }

    if (this._caretToBlockEndForClick(event, editorRoot)) {
      editor.commands.focus()
      return
    }

    const caret = this._shadowCaretFromPoint(event.clientX, event.clientY, shadowRoot, editorRoot)
    if (!caret || !editorRoot.contains(caret.offsetNode)) return

    try {
      const position = view.posAtDOM(caret.offsetNode, caret.offset, -1)
      if (!Number.isFinite(position)) return
      if (editor.commands.setTextSelection(position)) editor.commands.focus()
    } catch {
      // A transient node-view rerender can detach the caret node between lookup
      // and mapping. ProseMirror's original click result remains the safe fallback.
    }
  }

  /**
   * A click in the empty space to the right of a text block's last line puts
   * the caret at the block's end (2026-10-14). The caret lookup
   * below cannot be trusted for it: on a wrapped block in WebKit, a point in
   * the line gap or the block's bottom padding resolves to another line, or to
   * nothing. "Right of the last line" means: right of where the block's text
   * ends, at or below that line's top, and inside the block.
   *
   * Returns true when it placed the caret.
   */
  private _caretToBlockEndForClick(event: MouseEvent, editorRoot: HTMLElement): boolean {
    const editor = this._editor
    const view = editor?.view
    if (!editor || !view?.coordsAtPos) return false
    const target = event.composedPath()[0]
    if (!(target instanceof Element) || !editorRoot.contains(target)) return false
    // The click lands on the text block itself, or on a list item's padding
    // around its paragraph.
    const block = target.closest(TEXT_BLOCK_SELECTOR)
      ?? (target.matches('li') ? target.querySelector(':scope > p') : null)
    if (!(block instanceof HTMLElement) || !editorRoot.contains(block)) return false
    const rect = block.getBoundingClientRect()
    const { clientX: x, clientY: y } = event
    const container = target.matches('li') ? target.getBoundingClientRect() : rect
    if (x < rect.left || x > container.right || y < container.top || y > container.bottom) return false
    let end: number
    try {
      end = view.posAtDOM(block, block.childNodes.length)
    } catch {
      return false
    }
    const lastLine = view.coordsAtPos(end)
    if (y < lastLine.top - 1 || x <= lastLine.right) return false
    return editor.commands.setTextSelection(end)
  }

  private _shadowCaretFromPoint(
    x: number,
    y: number,
    shadowRoot: ShadowRoot,
    editorRoot: HTMLElement,
  ): ShadowCaretPoint | null {
    const caretDocument = this.ownerDocument as unknown as ShadowCaretDocument

    if (typeof caretDocument.caretPositionFromPoint === 'function') {
      try {
        const caret = caretDocument.caretPositionFromPoint(x, y, { shadowRoots: [shadowRoot] })
        if (caret && editorRoot.contains(caret.offsetNode)) return caret
      } catch {
        // Older engines expose the two-argument signature only.
      }
      try {
        const caret = caretDocument.caretPositionFromPoint(x, y)
        if (caret && editorRoot.contains(caret.offsetNode)) return caret
      } catch {
        // Continue to WebKit and geometry fallbacks.
      }
    }

    if (typeof caretDocument.caretRangeFromPoint === 'function') {
      try {
        const range = caretDocument.caretRangeFromPoint(x, y)
        if (range && editorRoot.contains(range.startContainer)) {
          return { offsetNode: range.startContainer, offset: range.startOffset }
        }
      } catch {
        // Continue to the engine-independent text geometry fallback.
      }
    }

    const pointElement = shadowRoot.elementFromPoint?.(x, y)
    if (!pointElement || !editorRoot.contains(pointElement)) return null
    const textContainer = pointElement.closest(
      'p, h1, h2, h3, blockquote, li, pre, td, th, [data-block-id]',
    ) ?? pointElement
    if (!editorRoot.contains(textContainer) || textContainer.matches(EDITOR_CARET_BLOCKED_SELECTOR)) return null
    return this._caretFromTextGeometry(textContainer, x, y)
  }

  private _caretFromTextGeometry(container: Element, x: number, y: number): ShadowCaretPoint | null {
    const win = this.ownerDocument.defaultView
    if (!win) return null
    const walker = this.ownerDocument.createTreeWalker(container, win.NodeFilter.SHOW_TEXT)
    let best: { readonly point: ShadowCaretPoint; readonly distance: number } | null = null
    let node = walker.nextNode()
    while (node) {
      const text = node.textContent ?? ''
      const parent = node.parentElement
      if (text && parent && !parent.closest('[contenteditable="false"]')) {
        const rtl = win.getComputedStyle(parent).direction === 'rtl'
        for (let offset = 0; offset < text.length; offset += 1) {
          const range = this.ownerDocument.createRange()
          range.setStart(node, offset)
          range.setEnd(node, offset + 1)
          for (const rect of Array.from(range.getClientRects())) {
            if (rect.width === 0 && rect.height === 0) continue
            const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
            const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
            const distance = (dy * dy * 4) + (dx * dx)
            const midpoint = rect.left + (rect.width / 2)
            const caretOffset = rtl
              ? (x > midpoint ? offset : offset + 1)
              : (x < midpoint ? offset : offset + 1)
            if (!best || distance < best.distance) {
              best = { point: { offsetNode: node, offset: caretOffset }, distance }
            }
          }
        }
      }
      node = walker.nextNode()
    }
    return best?.point ?? null
  }

  private _onEditorWireClick(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('.outliner-node-button')) return
    const hit = this._gutterHitForEvent(event)
    if (!hit) return

    if (hit.zone === 'fold') {
      this._toggleFoldFromGutter(hit.block, event)
      return
    }

    const { block } = hit
    const blockId = block.getAttribute('data-block-id')
    if (!blockId) return

    if (event.shiftKey) {
      this._zoomFromGutter(block, event)
      return
    }

    event.preventDefault()
    event.stopPropagation()
    this._requestBlockConnections(block, event)
  }

  private _requestBlockConnections(block: HTMLElement, event: Pick<MouseEvent, 'clientX' | 'clientY' | 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>): void {
    const blockId = block.getAttribute('data-block-id')
    if (!blockId) return
    const baseDetail = {
      graphId: this.hostState?.graphId ?? null,
      documentId: this.hostState?.documentId ?? null,
      blockId,
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
    }
    const wires = this._wiresForBlock(blockId)
    if (wires.length > 0) {
      this.dispatchEvent(
        new CustomEvent<BlockWireMenuRequestDetail>('mn-block-wire-menu-request', {
          bubbles: true,
          composed: true,
          detail: { ...baseDetail, wires },
        }),
      )
      return
    }
    this.dispatchEvent(
      new CustomEvent<BlockWireRequestDetail>('mn-block-wire-request', {
        bubbles: true,
        composed: true,
        detail: baseDetail,
      }),
    )
  }

  @state() private _outlinerMenuId: string | null = null
  private _outlinerMenuPos: number | null = null
  private _outlinerMenuInvoker: HTMLElement | null = null
  private readonly _outlinerOutside = (event: Event): void => {
    if (this._outlinerMenuInvoker && event.composedPath().includes(this._outlinerMenuInvoker)) return
    if (event.composedPath().some(node => node instanceof Element && node.matches('.outliner-menu'))) return
    this._closeOutlinerMenu(false)
  }

  private _outlinerMenuBlock(): HTMLElement | null {
    if (this._outlinerMenuId) return this._findBlockElement(this._outlinerMenuId)
    const node = this._outlinerMenuPos === null ? null : this._editor?.view?.nodeDOM(this._outlinerMenuPos)
    return node instanceof HTMLElement ? node : null
  }

  private async _openOutlinerMenu(event: CustomEvent<{ blockId: string | null; blockPos: number }>): Promise<void> {
    event.stopPropagation()
    if (this._outlinerMenuId === (event.detail.blockId ?? '') && this._outlinerMenuPos === event.detail.blockPos) {
      this._closeOutlinerMenu()
      return
    }
    this._closeWireOverlay()
    this._outlinerMenuId = event.detail.blockId ?? ''
    this._outlinerMenuPos = event.detail.blockPos
    const block = this._outlinerMenuBlock()
    const invoker = block?.querySelector<HTMLElement>('.outliner-node-button')
    if (!invoker) { this._closeOutlinerMenu(false); return }
    this._outlinerMenuInvoker = invoker
    invoker.setAttribute('aria-expanded', 'true')
    invoker.setAttribute('aria-controls', 'outliner-block-menu')
    await this.updateComplete
    if (this._outlinerMenuInvoker !== invoker || !this.isConnected) return
    const menu = this.renderRoot.querySelector<HTMLElement>('.outliner-menu')
    if (!menu) { this._closeOutlinerMenu(false); return }
    menu.showPopover?.()
    // Translations, shortcuts and touch targets all affect the real size.
    // Place beside the bullet when possible and keep every edge on screen.
    const rect = invoker.getBoundingClientRect()
    const { width, height } = menu.getBoundingClientRect()
    const right = window.innerWidth - width - 8
    const x = rect.right + 4 <= right ? rect.right + 4 : rect.left - width - 4
    menu.style.left = Math.max(8, Math.min(x, right)) + 'px'
    menu.style.top = Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)) + 'px'
    menu.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    this.ownerDocument.addEventListener('pointerdown', this._outlinerOutside, true)
    this.ownerDocument.defaultView?.addEventListener('blur', this._outlinerOutside)
    this.ownerDocument.defaultView?.addEventListener('resize', this._outlinerOutside)
  }

  private _closeOutlinerMenu(restore = true): void {
    const invoker = this._outlinerMenuBlock()?.querySelector<HTMLElement>('.outliner-node-button') ?? this._outlinerMenuInvoker
    invoker?.setAttribute('aria-expanded', 'false')
    invoker?.removeAttribute('aria-controls')
    this.renderRoot.querySelector<HTMLElement>('.outliner-menu')?.hidePopover?.()
    this._outlinerMenuId = null
    this._outlinerMenuPos = null
    this.ownerDocument.removeEventListener('pointerdown', this._outlinerOutside, true)
    this.ownerDocument.defaultView?.removeEventListener('blur', this._outlinerOutside)
    this.ownerDocument.defaultView?.removeEventListener('resize', this._outlinerOutside)
    if (restore) invoker?.focus({ preventScroll: true })
    this._outlinerMenuInvoker = null
  }

  private _outlinerMenuKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); this._closeOutlinerMenu(); return
    }
    if (event.key === 'Tab') { this._closeOutlinerMenu(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(this.renderRoot.querySelectorAll<HTMLButtonElement>('.outliner-menu button:not(:disabled)'))
    const index = items.indexOf(event.target as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  private _runOutlinerMenuAction(action: string): void {
    const id = this._outlinerMenuId
    const editor = this._editor
    const block = this._outlinerMenuBlock()
    const pos = id ? this._blockPosForId(id) : this._outlinerMenuPos
    const invoker = this._outlinerMenuInvoker
    this._closeOutlinerMenu(false)
    if (id === null || !editor || !block || pos === null) return
    if (action === 'connections') {
      const rect = invoker?.getBoundingClientRect() ?? block.getBoundingClientRect()
      this._requestBlockConnections(block, { clientX: rect.left, clientY: rect.bottom, shiftKey: false, altKey: false, metaKey: false, ctrlKey: false })
      return
    }
    if (action === 'split' && id && this.hostState?.graphId && this.hostState.documentId) {
      this._openDocumentAt({ graphId: this.hostState.graphId, documentId: this.hostState.documentId, blockId: id }, true)
      return
    }
    if (action === 'zoom' && id) { this._editorHandle?.zoomIntoBlock(id); editor.commands.focus(); return }
    if (action === 'select') {
      invoker?.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
      editor.commands.focus(); return
    }
    if (this._effectiveReadOnly()) return
    placeCaretInBlock(editor, pos)
    if (action === 'fold') {
      this._runOutlinerCommand('toggleCollapse')
      return
    }
    if (action === 'collapse-all') {
      this._runOutlinerCommand('collapseAll')
      return
    }
    if (action === 'expand-all') {
      this._runOutlinerCommand('expandAll')
      return
    }
    if (action === 'up') editor.commands.moveBlockUp()
    if (action === 'down') editor.commands.moveBlockDown()
    if (action === 'indent') editor.commands.increaseIndent()
    if (action === 'outdent') editor.commands.decreaseIndent()
    editor.commands.focus()
  }

  private _renderOutlinerMenu(): TemplateResult | typeof nothing {
    if (this._outlinerMenuId === null) return nothing
    const context = this._editor ? editorBlockContext(this._editor, this._outlinerMenuId, this._outlinerMenuPos) : null
    const connections = this._wiresForBlock(this._outlinerMenuId).length
    const actions = [
      ...(this._outlinerMenuId ? [['connections', t('Connections') + (connections ? ` (${connections})` : '')], ['zoom', t('Zoom into block')]] : []),
      ...(this._outlinerMenuId && this.hostState?.graphId && this.hostState.documentId ? [['split', 'Open in split view']] : []),
      ['select', t('editor.selectBlock')], ['up', t('Move block up')], ['down', t('Move block down')],
      ['indent', t('editor.indent')], ['outdent', t('editor.outdent')],
      ...(context?.children ? [['fold', context.collapsed ? t('editor.expandBlock') : t('editor.collapseBlock')]] : []),
      ['collapse-all', 'Collapse all'], ['expand-all', 'Expand all'],
    ]
    const enabled: Record<string, boolean | undefined> = {
      up: context?.up, down: context?.down, indent: context?.indent, outdent: context?.outdent,
      fold: !!context?.children, 'collapse-all': context?.canCollapseAll, 'expand-all': context?.canExpandAll,
    }
    const shortcuts: Record<string, string> = {
      zoom: 'zoom-in', up: 'move-up', down: 'move-down', indent: 'indent', outdent: 'outdent',
      fold: context?.collapsed ? 'expand' : 'collapse',
    }
    return html`<div id="outliner-block-menu" class="outliner-menu" role="menu" aria-label=${t('Block actions')} popover="manual"
      @keydown=${this._outlinerMenuKey}>
      <div class="outliner-menu-title">${localizeLabel(context?.type ?? 'Block')} · ${t('editor.blockLevel', { level: context?.level ?? 1 })}${context?.children ? ' · ' + t('editor.blockNested', { count: context.children }) : ''}</div>
      ${actions.map(([id, label]) => {
        const chord = EDITOR_SHORTCUTS.find(item => item.id === 'editor.' + shortcuts[id])?.shortcut
        const divider = id === 'up' || id === (context?.children ? 'fold' : 'collapse-all')
        return [
          divider ? html`<div role="separator"></div>` : nothing,
          html`<button type="button" role="menuitem" data-outliner-action=${id}
            ?disabled=${id in enabled && (this._effectiveReadOnly() || !enabled[id])}
            aria-keyshortcuts=${chord ? ariaKeyShortcuts(chord) : nothing}
            @click=${() => this._runOutlinerMenuAction(id)}>
            ${localizeLabel(label)}
            ${chord ? html`<kbd aria-hidden="true">${formatShortcutLabel(chord)}</kbd>` : nothing}
          </button>`,
        ]
      })}
    </div>`
  }

  override render(): TemplateResult {
    // Graduate from the honest placeholder to a live body ONLY when an open
    // provider is present on a ready document center. Every other state stays the
    // honest labelled placeholder (no-binding/error/loading/idle-no-provider).
    return html`<div style="display:contents" @mn-outliner-menu-request=${this._openOutlinerMenu}>
      ${this._wantsLiveBody ? this.renderLiveBody() : this.renderPlaceholder()}
      ${this._renderOutlinerMenu()}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'sh-editor-host': ShEditorHost
  }
}
