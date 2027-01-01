/**
 * mn-sidebar-panel — Garden's left-rail document/tag shell, made controlled.
 *
 * The compact posture is a hierarchical outline. The expanded pane posture is
 * a Finder-style Miller-column browser, and a non-empty search query becomes a
 * third results topology. This preserves Garden's rich information architecture
 * while keeping data, preferences, persistence, and mutations host-owned.
 *
 * Data and behavior are host-owned. The component accepts section/node props and
 * emits composed intents; it never fetches, persists, opens files, or subscribes
 * to application state.
 */

import { formatShortcutLabel, LocaleController, localeSource, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { classMap } from 'lit/directives/class-map.js'
import { repeat } from 'lit/directives/repeat.js'
import type {
  FilePaneAction,
  FilePaneActionDetail,
  FilePaneCapabilities,
  FilePaneColumnPathChangeDetail,
  FilePaneDropPosition,
  FilePaneGroupingChangeDetail,
  FilePaneNodeDetail,
  FilePaneNodeDropDetail,
  FilePaneSelectionDetail,
  FilePaneSortChangeDetail,
  FilePaneStorage,
} from '@shrubbery/nucleus'
import { SkinAware } from './skin-aware.js'
import { BEVELLED, WINDOW_LISTED } from './bevelled-skins.js'
import { icon, iconStyles, type IconName, type IconResult } from './icons.js'
import './mn-badge.js'
import './mn-file-glyph.js'
import './mn-dropdown-button.js'
import type { MnDropdownEntry, MnDropdownSelectDetail } from './mn-dropdown-button.js'
import {
  DEFAULT_FILE_PANE_GROUPING,
  DEFAULT_FILE_PANE_SORT,
  deriveFilePaneColumns,
  filePaneLifecycle,
  filePaneNodeMatches,
  filterFilePaneNodes,
  groupFilePaneSections,
  sortFilePaneNodes,
  validFilePanePath,
  type FilePaneGrouping,
  type FilePaneNode,
  type FilePaneNodeKind,
  type FilePanePresentation,
  type FilePaneResolvedPresentation,
  type FilePaneSection,
  type FilePaneSort,
  type FilePaneSortCriterion,
  type FilePaneStatus,
} from './file-pane-model.js'

export type MnSidebarNodeKind = FilePaneNodeKind
export type MnSidebarNode = FilePaneNode
export type MnSidebarSection = FilePaneSection
export type MnSidebarPresentation = FilePanePresentation
export type MnSidebarResolvedPresentation = FilePaneResolvedPresentation
export type MnSidebarSort = FilePaneSort
export type MnSidebarSortCriterion = FilePaneSortCriterion
export type MnSidebarGrouping = FilePaneGrouping
export type MnSidebarStatus = FilePaneStatus
export type MnSidebarAction = FilePaneAction
export type MnSidebarCapabilities = FilePaneCapabilities
export type MnSidebarStorage = FilePaneStorage
export type MnSidebarNodeDetail = FilePaneNodeDetail
export type MnSidebarDropPosition = FilePaneDropPosition
export type MnSidebarNodeDropDetail = FilePaneNodeDropDetail
export type MnSidebarActionDetail = FilePaneActionDetail
export type MnSidebarSelectionDetail = FilePaneSelectionDetail
export type MnSidebarSortChangeDetail = FilePaneSortChangeDetail
export type MnSidebarGroupingChangeDetail = FilePaneGroupingChangeDetail
export type MnSidebarColumnPathChangeDetail = FilePaneColumnPathChangeDetail

interface VisibleSidebarNode {
  readonly node: MnSidebarNode
  readonly level: number
  readonly siblingIndex: number
  readonly siblingCount: number
}

const DEFAULT_SECTIONS: readonly MnSidebarSection[] = [
  { id: 'documents', get label() { return t('Documents') }, icon: 'file-text', emptyLabel: 'No documents' },
  { id: 'tags', get label() { return t('Tags') }, icon: 'hash', emptyLabel: 'No tags' },
]

function defaultIcon(kind: MnSidebarNodeKind | undefined): IconName {
  switch (kind) {
    case 'folder':
      return 'folder'
    case 'tag':
      return 'hash'
    case 'artifact':
      return 'diamond'
    default:
      return 'file-text'
  }
}

/** The icon that says each lifecycle word. A word the table does not know gets the generic `info`. */
const STATE_ICON: Readonly<Record<string, IconName>> = {
  uploading: 'loader-circle',
  processing: 'loader-circle',
  error: 'alert-circle',
  failed: 'alert-circle',
  unavailable: 'file-x',
}

/** The states that REPLACE a row's leading icon (the loader or the alert stands where the glyph would). */
const LEADING_STATES = new Set(['uploading', 'processing', 'error'])

const sentenceCase = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** The type a file glyph captions: the producer's file type, else the mime subtype, else none. */
function fileTypeOf(node: MnSidebarNode): string {
  const subtype = (node.mimeType ?? node.sourceFile?.mimeType)?.split('/')[1]?.split(/[+;]/)[0]
  return node.fileType ?? node.sourceFile?.fileType ?? (subtype && subtype !== 'octet-stream' ? subtype : '')
}

/** The other endings a type goes by. */
const TYPE_ENDINGS: Readonly<Record<string, readonly string[]>> = {
  jpeg: ['jpg'], jpg: ['jpeg'], tiff: ['tif'], tif: ['tiff'], html: ['htm'], markdown: ['md'], md: ['markdown'], plain: ['txt'],
}

/** Whether a badge is only the file's type, and then whether the file's name ends in it. */
function typeBadge(node: MnSidebarNode, badge: string): 'in-name' | 'not-in-name' | null {
  const type = fileTypeOf(node).toLowerCase()
  const word = badge.trim().toLowerCase()
  // A producer may cut a long type short, so the badge is its beginning.
  if (node.kind !== 'artifact' || node.sourceState || !type || !word || !type.startsWith(word)) return null
  const name = node.label.trim().toLowerCase()
  return [type, ...(TYPE_ENDINGS[type] ?? [])].some(ending => name.endsWith(`.${ending}`)) ? 'in-name' : 'not-in-name'
}

@customElement('mn-sidebar-panel')
export class MnSidebarPanel extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: flex;
      flex-direction: column;
      min-width: 0;
      height: 100%;
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      background: var(--mn-color-panel-bg, var(--mn-color-surface-panel, #fff));
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      /* Layout knobs this panel owns. Declared here so the names are defined
         (a consumer may still set them on the element), not read from nowhere. */
      --mn-tree-indent: 14px;
      --mn-section-gap: 16px;
    }

    /* The filter has the whole width. Its optional graph action appears while filtering. */
    .sidebar-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      min-height: var(--mn-y-slice-1-height, 44px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-rule, #e5e7eb);
      background: color-mix(in srgb, var(--mn-color-surface-chrome, #f3f4f6) 46%, transparent);
      box-sizing: border-box;
      flex: 0 0 auto;
    }

    .search-wrap {
      position: relative;
      display: flex;
      align-items: center;
      flex: 1 0 100%;
      min-width: 0;
    }

    .search-icon {
      position: absolute;
      left: 8px;
      display: inline-flex;
      color: var(--mn-color-text-tertiary, #9ca3af);
      pointer-events: none;
    }

    .search-input {
      width: 100%;
      min-width: 0;
      height: var(--mn-control-height, 28px);
      padding: 0 8px 0 30px;
      border: 1px solid var(--mn-control-edge, var(--mn-color-border-subtle, #d1d5db));
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-raised, #fff);
      color: var(--mn-color-text-primary, #111827);
      font: inherit;
      box-sizing: border-box;
      box-shadow: var(--mn-shadow-xs, none);
      transition:
        border-color var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease),
        background var(--mn-transition-fast, 120ms ease);
    }

    /* A skin may name its placeholder's ink; without one it stays the browser's own. */
    .search-input::placeholder { color: var(--mn-color-text-tertiary); }
    .search-input:focus {
      border-color: var(--mn-color-border-focus, #2563eb);
      outline: none;
      box-shadow: var(--mn-focus-ring, 0 0 0 2px var(--mn-focus-ring-color, #2563eb));
    }

    .graph-search {
      display: flex;
      flex: 1 0 100%;
      min-width: 0;
      min-height: 28px;
      box-sizing: border-box;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-1, 4px);
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      padding: 0 var(--mn-space-2, 8px);
      background: transparent;
      color: var(--mn-color-text-accent, #1d4ed8);
      font: inherit;
      cursor: pointer;
    }

    .graph-search:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .graph-search kbd {
      color: var(--mn-color-text-secondary, #374151);
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
    }

    .header-actions {
      container: file-actions / inline-size;
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-2, 8px);
      min-width: 0;
    }

    .view-menu {
      margin-left: auto;
    }

    .icon-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--mn-control-height, 28px);
      height: var(--mn-control-height, 28px);
      padding: 0;
      border: 0;
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
      transition:
        background var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease);
    }

    .open-tasks span { display: none; }
    @container file-actions (min-width: 252px) {
      .open-tasks {
        width: auto;
        padding: 0 4px;
        gap: 5px;
        font: inherit;
        color: var(--mn-color-text-primary, #111827);
      }
      .open-tasks span { display: inline; }
    }

    .icon-button:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    .operational-banner {
      display: flex;
      min-height: 30px;
      align-items: center;
      gap: 7px;
      padding: 5px var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-sunken, #f8fafc);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      box-sizing: border-box;
      flex: 0 0 auto;
    }

    .operational-banner[data-status='error'] {
      background: color-mix(in srgb, var(--mn-color-danger, #dc2626) 8%, var(--mn-color-surface-raised, #fff));
      color: var(--mn-color-danger, #b91c1c);
    }

    .operational-banner[data-status='reconnecting'],
    .operational-banner[data-status='disconnected'] {
      background: color-mix(in srgb, var(--mn-color-warning, #b45309) 8%, var(--mn-color-surface-raised, #fff));
      color: var(--mn-color-warning-text, #92400e);
    }

    .operational-copy {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .storage {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 3px 8px;
      padding: 6px var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-2xs, 10px);
      flex: 0 0 auto;
    }

    .storage-track {
      grid-column: 1 / -1;
      height: 4px;
      overflow: hidden;
      border-radius: 999px;
      background: var(--mn-meter-track, var(--mn-color-surface-sunken, #e5e7eb));
    }

    .storage-fill {
      height: 100%;
      border-radius: inherit;
      background: var(--mn-color-border-accent, #587451);
    }

    .selection-bar {
      display: flex;
      min-height: 32px;
      align-items: center;
      gap: 8px;
      padding: 3px var(--mn-space-3, 12px);
      border-bottom: 1px solid var(--mn-color-border-accent, #94a3b8);
      background: var(--mn-color-surface-accent-strong, #eef2ff);
      color: var(--mn-color-text-accent, #3730a3);
      font-size: var(--mn-text-xs, 12px);
      box-sizing: border-box;
      flex: 0 0 auto;
    }

    .selection-copy {
      flex: 1 1 auto;
      font-weight: 650;
    }

    .sidebar-content {
      position: relative;
      display: flex;
      min-height: 0;
      flex: 1 1 auto;
      flex-direction: column;
      overflow: hidden;
    }

    .file-drop-overlay {
      position: absolute;
      inset: 0;
      z-index: 5;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--mn-space-2, 6px);
      background: var(--mn-color-surface-accent, rgba(61, 127, 95, 0.08));
      border: 2px dashed var(--mn-color-border-accent, #3d7f5f);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-md, 6px));
      color: var(--mn-color-text-accent, #3d7f5f);
      pointer-events: none;
    }

    .file-drop-icon {
      display: inline-flex;
    }

    .file-drop-label {
      font-size: var(--mn-text-sm, 13px);
      font-weight: 600;
    }

    .sections {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-3, 12px) 0 var(--mn-space-5, 20px);
    }

    .state-surface {
      display: grid;
      min-height: 150px;
      flex: 1 1 auto;
      place-items: center;
      padding: 24px;
      color: var(--mn-color-text-tertiary, #6b7280);
      text-align: center;
      box-sizing: border-box;
    }

    .state-card {
      display: grid;
      max-width: 30ch;
      gap: 7px;
      justify-items: center;
    }

    .state-title {
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-prose, Georgia, serif);
      font-weight: 650;
    }

    .columns-sections {
      display: flex;
      min-height: 0;
      flex: 1 1 auto;
      flex-direction: column;
      overflow: auto;
      padding: 8px 0 12px;
    }

    .columns-section {
      display: flex;
      min-height: 152px;
      flex: 1 1 0;
      flex-direction: column;
      margin-bottom: 8px;
    }

    .columns-section-heading {
      display: flex;
      min-height: 28px;
      align-items: center;
      gap: 7px;
      padding: 0 12px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.055em);
      text-transform: var(--mn-flat-label-case, uppercase);
      flex: 0 0 auto;
    }

    .columns {
      display: flex;
      min-height: 0;
      flex: 1 1 auto;
      overflow-x: auto;
      overflow-y: hidden;
      border-block: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-raised, #fff);
      scroll-snap-type: x proximity;
    }

    .column {
      width: clamp(190px, 28vw, 280px);
      min-width: 190px;
      min-height: 0;
      overflow: auto;
      border-right: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      scroll-snap-align: end;
    }

    .column:last-child {
      flex: 1 0 190px;
    }

    .column-header {
      position: sticky;
      z-index: 1;
      top: 0;
      display: flex;
      min-height: 26px;
      align-items: center;
      padding: 0 10px;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: color-mix(in srgb, var(--mn-color-surface-chrome, #f3f4f6) 88%, transparent);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-2xs, 10px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.04em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .column-list {
      padding: 4px;
    }

    .column-row {
      display: flex;
      width: 100%;
      min-height: 30px;
      align-items: center;
      gap: 7px;
      padding: 0 7px;
      border: 0;
      border-radius: var(--mn-radius-control, 5px);
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      cursor: pointer;
      font: inherit;
      text-align: left;
      box-sizing: border-box;
    }

    .column-row:hover,
    .column-row.path-selected {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .column-row.selected,
    .column-row.active {
      background: var(--mn-color-surface-accent-strong, #eef2ff);
      color: var(--mn-color-text-accent, #3730a3);
      box-shadow: var(--mn-selected-edge, none);
    }

    .column-row:focus-visible {
      outline: none;
      box-shadow: var(--mn-focus-ring, 0 0 0 2px var(--mn-focus-ring-color, #2563eb));
    }

    .column-label {
      min-width: 0;
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: var(--mn-font-prose, Georgia, serif);
    }

    .column-chevron {
      display: inline-flex;
      color: var(--mn-color-text-tertiary, #9ca3af);
      flex: 0 0 auto;
    }

    .section {
      margin-bottom: var(--mn-section-gap, 16px);
    }

    .section-header {
      display: flex;
      align-items: center;
      width: calc(100% - var(--mn-space-2, 8px));
      min-height: var(--mn-row-height, 28px);
      margin: 0 var(--mn-space-1, 4px) var(--mn-space-1, 4px);
      padding: 0 var(--mn-space-2, 8px);
      border: 0;
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
      font: inherit;
      box-sizing: border-box;
      text-align: left;
      transition:
        background var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease);
    }

    .section-head {
      display: flex;
      align-items: center;
      gap: 2px;
      margin: 0 var(--mn-space-1, 4px) var(--mn-space-1, 4px);
    }

    .section-head > .section-header {
      flex: 1 1 auto;
      min-width: 0;
      width: auto;
      margin: 0;
    }

    .section-head > .section-action {
      flex: 0 0 auto;
      width: var(--mn-row-height, 28px);
      height: var(--mn-row-height, 28px);
    }

    .section-header:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    .section-heading {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      flex: 1 1 auto;
      min-width: 0;
      font-size: var(--mn-text-xs, 12px);
      font-weight: var(--mn-font-weight-semibold, 600);
      letter-spacing: 0.065em;
      text-transform: uppercase;
    }

    .section-count,
    .node-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 18px;
      height: 18px;
      padding: 0 5px;
      border-radius: var(--mn-radius-sm, 4px);
      background: var(--mn-color-surface-sunken, #f3f4f6);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-2xs, 10px);
      box-sizing: border-box;
    }

    .section-body[hidden] {
      display: none;
    }

    .tree {
      display: flex;
      flex-direction: column;
    }

    .tree-row {
      display: flex;
      align-items: center;
      width: calc(100% - var(--mn-space-2, 8px));
      min-height: var(--mn-row-height, 28px);
      margin: 0 var(--mn-space-1, 4px);
      padding: 0 var(--mn-space-2, 8px) 0 var(--mn-space-3, 12px);
      border: 0;
      border-left: 2px solid transparent;
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-color-text-primary, #111827);
      cursor: pointer;
      font: inherit;
      text-align: left;
      box-sizing: border-box;
      transition:
        background var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease),
        border-color var(--mn-transition-fast, 120ms ease);
    }

    .tree-row:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }

    .tree:focus-within .tree-row.focused:not(.selected):not(.active) {
      background: color-mix(in srgb, var(--mn-color-surface-hover, #f3f4f6) 72%, transparent);
      box-shadow: inset 0 0 0 1px var(--mn-color-border-focus, #2563eb);
    }

    .tree-row.selected,
    .tree-row.active {
      background: var(--mn-color-surface-accent-strong, #eef2ff);
      border-left-color: var(--mn-color-border-accent, #2563eb);
      font-weight: var(--mn-font-weight-medium, 500);
    }

    /* The open row; a row that is only selected keeps the accent. */
    .tree-row.active {
      border-left-color: var(--mn-row-mark, var(--mn-color-border-accent, #2563eb));
    }

    .pinned-row { padding-left: var(--mn-space-2, 8px); }
    .pinned-open {
      display: flex;
      gap: 8px;
      align-items: center;
      flex: 1;
      min-width: 0;
      padding: 5px 0;
      background: transparent;
      border: none;
      color: inherit;
      text-align: left;
      font: inherit;
      font-family: var(--mn-font-prose, Georgia, serif);
      cursor: pointer;
    }
    .pinned-open > span {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .pinned-open > svg { flex-shrink: 0; }
    .pinned-remove { opacity: 0; }
    .pinned-row:is(:focus-within, :hover) .pinned-remove { opacity: 1; }
    @media (hover: none) { .pinned-remove { opacity: 1; } }

    .tree-row.disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .tree-row[draggable='true'] {
      cursor: grab;
    }

    .tree-row[draggable='true']:active {
      cursor: grabbing;
    }

    .tree-row.dragging {
      opacity: 0.45;
    }

    .tree-row.drop-inside {
      background: var(--mn-color-surface-accent-strong, #eef2ff);
      box-shadow: inset 0 0 0 2px var(--mn-color-border-accent, #2563eb);
    }

    .tree-row.drop-before::before,
    .tree-row.drop-after::after {
      position: absolute;
      right: var(--mn-space-2, 8px);
      left: calc(var(--mn-space-3, 12px) + (var(--mn-tree-indent, 14px) * var(--level)));
      height: 2px;
      border-radius: 999px;
      background: var(--mn-color-border-accent, #2563eb);
      content: '';
      pointer-events: none;
    }

    .tree-row.drop-before::before {
      top: -1px;
    }

    .tree-row.drop-after::after {
      bottom: -1px;
    }

    .tree-row.drop-before,
    .tree-row.drop-after {
      position: relative;
    }

    .indent {
      flex: 0 0 auto;
      width: calc(var(--mn-tree-indent, 14px) * var(--level));
      min-width: 0;
    }

    .expand {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      margin-right: 2px;
      color: var(--mn-color-text-tertiary, #9ca3af);
      border: 0;
      border-radius: var(--mn-radius-control, 4px);
      background: transparent;
      cursor: pointer;
      transition: transform var(--mn-transition-fast, 120ms ease);
    }

    .expand.expanded {
      transform: rotate(90deg);
    }

    .expand.empty {
      visibility: hidden;
      pointer-events: none;
    }

    .node-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      margin-right: var(--mn-space-2, 8px);
      color: var(--mn-color-text-secondary, #4b5563);
      flex: 0 0 auto;
    }

    .tree-row[data-kind='folder'] .node-icon {
      color: var(--mn-color-text-warning, #b45309);
    }

    .tree-row[data-kind='artifact'] .node-icon {
      color: var(--mn-color-info, #2563eb);
    }

    /* A spinner in progress is information, whatever kind of row it is on (the
       kind rules above colour a folder amber and a file blue; those were for the
       glyphs they replaced). Error is danger, below. */
    .tree-row[data-status='uploading'] .node-icon,
    .tree-row[data-status='processing'] .node-icon {
      color: var(--mn-color-info, #2563eb);
      animation: sidebarNodePulse 1.2s ease-in-out infinite;
    }

    .tree-row[data-status='error'] .node-icon {
      color: var(--mn-color-danger, #dc2626);
    }

    @keyframes sidebarNodePulse {
      50% { opacity: 0.45; }
    }

    /* P0.2: the tree guarantees the name. The label never drops below twelve
       characters (the width the review promised at the default 236px panel),
       and what follows it, not the name, is what gives way. A ready file draws
       nothing after its name (see _renderTrail).

       The trail is the name and what follows it, and it is the container a
       state is judged against: its width is what the row leaves them, whatever
       the indent, so it asks the right question at every depth. It carries the
       label's font so its twelve characters are the label's twelve characters. */
    .trail {
      display: flex;
      align-items: center;
      flex: 1 1 0;
      min-width: 12ch;
      container-type: inline-size;
      container-name: tree-trail;
      font-family: var(--mn-font-prose, Georgia, serif);
      letter-spacing: -0.005em;
    }

    .label {
      flex: 1 1 0;
      min-width: 12ch;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: var(--mn-font-prose, Georgia, serif);
      letter-spacing: -0.005em;
    }

    /* mn-badge (master §3 Slice 4) owns its own look (pill, tone colors,
       sizing) via its shadow DOM; this host-level rule is spacing only. */
    .badge {
      margin-left: var(--mn-space-2, 8px);
      flex: 0 1 auto;
      min-width: 0;
      max-width: 45%;
      overflow: hidden;
    }

    /* mn-badge's pill is an inline-flex box, which cannot ellipsize its text;
       as a block it can. The line height is the pill's inner height. */
    .badge::part(badge) {
      display: block;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 14px;
    }

    /* Sophia: a file's type is drawn unless the name beside it is seen to end in it ("tide-tables.pdf"); then it is
       only heard. Drawn, it is whole, and the tail of the name gives way. A 1px box with a 1px pull takes no width.
       The other skins draw the badge they always drew. */
    :host([data-skin='emporium']) .trail:has(> .type-badge) {
      /* The trail's floor less the indent: at any depth a drawn type then ends inside the narrowest row. */
      min-width: max(0px, calc(12ch - var(--mn-tree-indent, 14px) * var(--level)));
    }
    :host([data-skin='emporium']) .label:has(+ .type-badge) {
      min-width: 0;
    }
    :host([data-skin='emporium']) .badge.type-badge {
      flex: none;
      max-width: none;
    }
    :host([data-skin='emporium']) .trail:not([data-name-cut]) > .badge.type-badge.in-name {
      width: 1px;
      height: 1px;
      margin-left: -1px;
      clip-path: inset(50%);
    }

    /* A lifecycle state is two things, and exactly one SHOWS. Wide: the word,
       whole (it is only shown where it fits beside the name's floor, so it never
       truncates). Narrow: an icon that names the state in its aria-label and its
       tooltip. The icon is always in the accessibility tree: where the word
       shows it is only visually hidden (clipped, not display: none), because the
       word itself is aria-hidden and the state must be heard in either layout.

       The threshold is the name's floor (twelve characters of the prose face,
       90 to 98px by skin) plus the gap plus the longest state word as a small
       badge (up to 91px, 85 to 91 in the widest skins), measured at 191px in
       Mithras and rounded up with margin. Container queries cannot read custom
       properties, so it is a literal; the witness measures both sides of it. */
    .state {
      display: contents;
    }

    .badge.state-text {
      max-width: none;
      overflow: visible;
    }

    .state-icon {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      color: var(--mn-color-text-secondary, #4b5563);
      line-height: 0;
    }

    @container tree-trail (max-width: 204px) {
      .badge.state-text {
        display: none;
      }

      .state-icon {
        position: static;
        display: inline-flex;
        flex: 0 1 auto;
        width: auto;
        height: auto;
        min-width: 0;
        margin: 0 0 0 var(--mn-space-2, 8px);
        clip-path: none;
      }
    }

    .node-menu {
      margin-left: 2px;
      color: var(--mn-flat-quiet, var(--mn-color-text-secondary, #4b5563));
      opacity: 0;
      transition: opacity var(--mn-transition-fast, 120ms ease);
    }

    .tree-row:hover .node-menu,
    .tree-row:focus-within .node-menu {
      opacity: 1;
    }

    .empty {
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      overflow-wrap: anywhere;
      color: var(--mn-color-text-tertiary, #9ca3af);
      font-size: var(--mn-text-xs, 12px);
      font-style: italic;
    }

    /* The divider beside the panel draws this edge at rest; more contrast does not leave it to a neighbour. */
    @media (prefers-contrast: more) {
      :host([data-skin='emporium']) { border-right: 1px solid var(--mn-color-border-default, #d1d5db); }
    }

    :host([data-skin='emporium']) .node-menu:is(:hover, :focus-visible) { color: var(--mn-color-text-primary, #111827); }

    /* The focused row is ringed like every other control, not with the 1px line of the row last focused. */
    :host([data-skin='emporium']) .tree:focus-within .tree-row.focused:not(.selected):not(.active):focus-visible {
      box-shadow: inset 0 0 0 2px var(--mn-color-border-focus, #2563eb);
    }

    :host([data-skin='emporium']) .type-badge::part(badge) { text-transform: uppercase; } /* an initialism: PDF */
    @media not (prefers-contrast: more) {
      :host([data-skin='emporium']) .type-badge::part(badge) {
        padding: 0;
        border-color: transparent;
        background: transparent;
        color: var(--mn-flat-quiet, var(--mn-color-text-tertiary, #6b7280));
      }
    }

    :host([data-skin='emporium']) .search-input,
    :host([data-skin='emporium']) .icon-button,
    :host([data-skin='emporium']) .section-header,
    :host([data-skin='emporium']) .column-row {
      border-radius: var(--mn-radius-control, 0);
    }

    :host(${BEVELLED}) {
      border-right: 2px groove var(--mn-98-face);
      background: var(--mn-98-face);
    }
    :host(${BEVELLED}) .search-input {
      border: 0;
      border-radius: 0;
      background: var(--mn-color-surface-sunken);
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) :is(.icon-button, .section-header, .node-menu, .column-row) {
      border-radius: 0;
      background: var(--mn-98-face);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) :is(.tree-row, .column-row):is(:hover, [data-selected='true'], [aria-pressed='true']) {
      border-radius: 0;
      background: var(--mn-98-selection);
      color: var(--mn-98-selection-text, #fff);
    }
    /* Windows 3.1 drew lists as list boxes — Window on Window Text — on silver chrome. A listed skin
       paints its lists from --mn-list-* and the ink inside them follows (folder, artifact and error
       glyphs, counts, empty text), selection is Highlight on Highlighted Text. */
    :host(${WINDOW_LISTED}) :is(.section-body, .column-list) {
      background: var(--mn-list-surface);
      color: var(--mn-list-ink);
      --mn-color-text-primary: var(--mn-list-ink);
      --mn-color-text-secondary: var(--mn-list-ink);
      --mn-color-text-tertiary: var(--mn-list-ink);
      --mn-color-text-warning: var(--mn-list-ink);
      --mn-color-info: var(--mn-list-ink);
      --mn-color-danger: var(--mn-list-ink);
      --mn-color-surface-hover: var(--mn-list-hover);
      --mn-color-surface-sunken: var(--mn-list-hover);
      --mn-color-surface-accent-strong: var(--mn-list-selected-surface);
      --mn-color-text-accent: var(--mn-list-selected-ink);
      --mn-color-border-accent: var(--mn-list-selected-ink);
      --mn-color-border-focus: var(--mn-list-ink);
      --mn-98-selection: var(--mn-list-selected-surface);
      --mn-98-selection-text: var(--mn-list-selected-ink);
    }
    /* The highlight would swallow a state icon drawn in its colour: on a highlighted row they take its ink. */
    :host(${BEVELLED}) :is(.tree-row, .column-row):is(:hover, [data-selected='true'], [aria-pressed='true']) :is(.node-icon, .state-icon) {
      color: inherit;
    }
    :host([data-skin='glass']) {
      border-right: 1px solid var(--mn-color-border-default);
      background: var(--mn-color-surface-panel);
      box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.4);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .search-input {
      border: var(--mn-control-border);
      background: var(--mn-color-surface-sunken);
      box-shadow: var(--mn-control-shadow-active);
    }
    :host([data-skin='glass']) :is(.icon-button, .section-header, .node-menu, .column-row) {
      border: var(--mn-control-border);
      background: var(--mn-control-background);
      box-shadow: var(--mn-control-shadow);
    }
    :host([data-skin='glass']) :is(.tree-row, .column-row):is(:hover, [data-selected='true'], [aria-pressed='true']) {
      background: var(--mn-color-interactive-selected);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.42);
    }

    .icon-button:focus-visible,
    .graph-search:focus-visible,
    .section-header:focus-visible,
    .tree-row:focus-visible,
    .column-row:focus-visible,
    .node-menu:focus-visible {
      outline: none;
      box-shadow: var(--mn-focus-ring, 0 0 0 2px currentColor);
    }

    @media (prefers-reduced-motion: reduce) {
      .tree-row[data-status='uploading'] .node-icon,
      .tree-row[data-status='processing'] .node-icon {
        animation: none;
      }
    }
  `

  @property({ attribute: false }) sections: readonly MnSidebarSection[] = DEFAULT_SECTIONS
  @property({ attribute: false }) pinnedDocuments: readonly {
    readonly graphId: string
    readonly documentId: string
    readonly title: string
  }[] = []
  @property({ attribute: false }) onOpenTasks?: () => void
  @state() private pinsCollapsed = false
  @property({ type: String }) searchQuery = ''
  @property({ type: String }) selectedId: string | null = null
  @property({ type: String }) activeId: string | null = null
  @property({ type: Boolean }) showHeaderActions = true
  @property({ type: String }) searchPlaceholder = 'Search'
  @property({ type: Boolean, attribute: false }) canSearchGraph = false
  @property({ type: String, reflect: true }) presentation: MnSidebarPresentation = 'tree'
  @property({ attribute: false }) sort: MnSidebarSort = DEFAULT_FILE_PANE_SORT
  @property({ attribute: false }) grouping: MnSidebarGrouping = DEFAULT_FILE_PANE_GROUPING
  @property({ attribute: false }) selectedIds: readonly string[] | null = null
  @property({ attribute: false }) columnPaths: Readonly<Record<string, readonly string[]>> | null = null
  @property({ type: String }) status: MnSidebarStatus = 'ready'
  @property({ type: String }) error = ''
  @property({ attribute: false }) storage: MnSidebarStorage | null = null
  @property({ attribute: false }) capabilities: MnSidebarCapabilities | null = null

  @state() private locallyCollapsed = new Set<string>()
  @state() private searchCollapsed = new Set<string>()
  @state() private searchCollapsedFolders = new Set<string>()
  private pendingFilterKey: { field: HTMLInputElement; query: string; key: string } | null = null
  @state() private focusedNodeId: string | null = null
  @state() private draggedNodeId: string | null = null
  @state() private fileDropActive = false
  @state() private dropTargetId: string | null = null
  @state() private dropPosition: MnSidebarDropPosition | null = null
  @state() private localSelectedIds = new Set<string>()
  @state() private localColumnPaths = new Map<string, readonly string[]>()
  private pendingColumn: {
    sectionId: string
    folderIds: readonly string[]
    focusFrom: EventTarget | null
  } | null = null
  private selectionAnchorId: string | null = null

  private widthObserver: ResizeObserver | null = null
  private measuring = 0
  private readonly onFontsLoaded = (): void => this._measureSoon()

  override connectedCallback(): void {
    super.connectedCallback()
    if (typeof ResizeObserver !== 'undefined') {
      this.widthObserver = new ResizeObserver(() => this._measureNames())
      this.widthObserver.observe(this)
    }
    this.ownerDocument.fonts?.addEventListener?.('loadingdone', this.onFontsLoaded)
  }

  override disconnectedCallback(): void {
    this.pendingColumn = null
    this.pendingFilterKey = null
    this.widthObserver?.disconnect()
    this.widthObserver = null
    if (this.measuring) cancelAnimationFrame(this.measuring)
    this.measuring = 0
    this.ownerDocument.fonts?.removeEventListener?.('loadingdone', this.onFontsLoaded)
    super.disconnectedCallback()
  }

  private pendingReveal: string | null = null

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed)
    // Ctrl+O, graph links and history can all open a note far outside the
    // visible tree. Keep the caret in the editor and never chase later scrolls.
    if (changed.has('activeId')) this.pendingReveal = this.activeId
    if (this.searchQuery.trim() || this.presentation !== 'tree') this.pendingReveal = null
    if (this.pendingReveal && this.status === 'ready') {
      const row = this.shadowRoot?.querySelector<HTMLElement>('[data-node-id].active')
      if (row?.dataset.nodeId === this.pendingReveal) {
        this.pendingReveal = null
        row.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
    }
    if (this.pendingColumn) this._revealColumn(changed.has('columnPaths'))
    if (this.pendingFilterKey && changed.has('searchQuery')) {
      const { field, query, key } = this.pendingFilterKey
      this.pendingFilterKey = null
      queueMicrotask(() => {
        if (this.shadowRoot?.activeElement === field && field.value === query && this.searchQuery === query) {
          this._activateSearchResult(key)
        }
      })
    }
    this._measureSoon()
  }

  /** Once, before the next paint, however many updates asked. */
  private _measureSoon(): void {
    if (this.measuring || typeof requestAnimationFrame === 'undefined') return
    this.measuring = requestAnimationFrame(() => { this.measuring = 0; this._measureNames() })
  }

  /**
   * Mark the names that are cut short: their file's type is then drawn. The question is whether the whole name fits
   * the whole trail, so the answer does not change when the badge itself takes some of the width. All reads come
   * before all writes.
   */
  private _measureNames(): void {
    const trails = Array.from(this.renderRoot.querySelectorAll<HTMLElement>('.type-badge.in-name'), badge => badge.parentElement!)
    const text = this.ownerDocument.createRange()
    // Not scrollWidth against clientWidth: both are rounded, and a name cut by half a pixel lost its ending unseen.
    const cut = trails.map(trail => {
      text.selectNodeContents(trail.firstElementChild!)
      return text.getBoundingClientRect().width > trail.getBoundingClientRect().width + 0.01
    })
    trails.forEach((trail, index) => { trail.toggleAttribute('data-name-cut', cut[index]) })
  }

  private _hasCapability(capability: keyof MnSidebarCapabilities): boolean {
    // Null preserves the legacy fully-interactive component contract. Once a
    // host supplies a capability object it is strict: omitted permissions are
    // unavailable, never optimistically exposed.
    return this.capabilities === null ? true : this.capabilities[capability] === true
  }

  private _resolvedPresentation(): MnSidebarResolvedPresentation {
    return this.searchQuery.trim() ? 'search-results' : this.presentation
  }

  private _displayMemo: {
    readonly sections: readonly MnSidebarSection[]
    readonly sort: MnSidebarSort
    readonly grouping: MnSidebarGrouping
    readonly locale: string
    readonly result: MnSidebarSection[]
  } | null = null

  /**
   * Grouped and sorted sections. This regroups and sorts the whole tree (1,000+ nodes), and used to run once per
   * `willUpdate`, once per `render` and again in every keyboard and selection handler. Memoised on the inputs it
   * reads (the sections array, sort, grouping) plus the locale, because group labels are read through `t()`.
   * Hosts hand the panel immutable values, so identity is the right key.
   */
  private _displaySections(): MnSidebarSection[] {
    const sections = this.sections.length > 0 ? this.sections : DEFAULT_SECTIONS
    const locale = localeSource.get()
    const memo = this._displayMemo
    if (memo && memo.sections === sections && memo.sort === this.sort && memo.grouping === this.grouping && memo.locale === locale) {
      return memo.result
    }
    const result = groupFilePaneSections(sections, this.grouping).map(section => ({
      ...section,
      nodes: sortFilePaneNodes(section.nodes ?? [], this.sort),
    }))
    this._displayMemo = { sections, sort: this.sort, grouping: this.grouping, locale, result }
    return result
  }

  private _selectedIdSet(): ReadonlySet<string> {
    if (this.selectedIds !== null) return new Set(this.selectedIds)
    if (this.localSelectedIds.size > 0) return this.localSelectedIds
    return new Set([this.selectedId, this.activeId].filter((id): id is string => Boolean(id)))
  }

  private _columnPath(sectionId: string): readonly string[] {
    return validFilePanePath(
      this._displaySections().find(section => section.id === sectionId)
        ?? { id: sectionId, label: sectionId, nodes: [] },
      this.columnPaths?.[sectionId] ?? this.localColumnPaths.get(sectionId) ?? [],
    )
  }

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  private _onSearchInput(event: Event): void {
    this.pendingFilterKey = null
    const query = (event.target as HTMLInputElement).value
    this._emit('mn-sidebar-search-change', { query })
  }

  private _clearSearch(event: KeyboardEvent): void {
    this.pendingFilterKey = null
    const field = this.renderRoot.querySelector<HTMLInputElement>('.search-input')
    if (!field?.value) return
    event.preventDefault()
    event.stopPropagation()
    field.value = ''
    field.focus()
    this._emit('mn-sidebar-search-change', { query: '' })
  }

  private _onSearchKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Escape') {
      this._clearSearch(event)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return
    // The host batches renders. A key pressed just after typing must wait for
    // that query, and is discarded if the user types again or leaves.
    const field = event.currentTarget as HTMLInputElement
    if (field.value !== this.searchQuery) {
      this.pendingFilterKey = { field, query: field.value, key: event.key }
      event.preventDefault()
      return
    }
    if (this._activateSearchResult(event.key)) event.preventDefault()
  }

  private _activateSearchResult(key: string): boolean {
    const query = this.searchQuery.trim().toLocaleLowerCase()
    if (key === 'Enter' && !query) return false
    const direct = ({ node }: VisibleSidebarNode) => !node.disabled && (!query || filePaneNodeMatches(node, query))
    const visible = this._visibleNodes()
    if (key === 'ArrowUp') visible.reverse()
    const hit = visible.find(direct)
    if (!hit) return false
    if (key === 'Enter') this._openNode(hit.node)
    else this._setFocus(hit.node.id)
    return true
  }

  // A section with an action forms a two-button toolbar. Preserve its last
  // focused button for the next Tab or Shift+Tab into the group.
  private _sectionToolbarFocus(event: FocusEvent): void {
    const toolbar = event.currentTarget as HTMLElement
    for (const button of toolbar.querySelectorAll('button')) {
      button.tabIndex = button === event.target ? 0 : -1
    }
  }

  private _sectionToolbarKey(event: KeyboardEvent): void {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    const toolbar = event.currentTarget as HTMLElement
    const [header, action] = toolbar.querySelectorAll('button')
    if (!header || !action) return
    const next = event.key === 'Home' ? header : event.key === 'End' ? action
      : event.key === 'ArrowLeft' || event.key === 'ArrowRight'
        ? (event.target === header ? action : header) : null
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    next.focus()
  }

  private _toggleSection(section: MnSidebarSection): void {
    const collapsed = this._sectionCollapsed(section)
    const nextCollapsed = !collapsed
    if (section.collapsed === undefined) {
      const filtering = this.searchQuery.trim().length > 0
      const next = new Set(filtering ? this.searchCollapsed : this.locallyCollapsed)
      if (nextCollapsed) next.add(section.id)
      else next.delete(section.id)
      if (filtering) this.searchCollapsed = next
      else this.locallyCollapsed = next
    }
    this._emit('mn-sidebar-section-toggle', { id: section.id, collapsed: nextCollapsed, section })
  }

  private _sectionCollapsed(section: MnSidebarSection): boolean {
    const collapsed = this.searchQuery.trim() ? this.searchCollapsed : this.locallyCollapsed
    return section.collapsed ?? collapsed.has(section.id)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    const changedKeys = changed as ReadonlyMap<PropertyKey, unknown>
    if (changedKeys.has('searchQuery')) {
      if (this.searchCollapsed.size) this.searchCollapsed = new Set()
      if (this.searchCollapsedFolders.size) this.searchCollapsedFolders = new Set()
    }
    if (
      changedKeys.has('sections')
      || changedKeys.has('searchQuery')
      || changedKeys.has('selectedId')
      || changedKeys.has('selectedIds')
      || changedKeys.has('activeId')
      || changedKeys.has('locallyCollapsed')
      || changedKeys.has('searchCollapsed')
      || changedKeys.has('searchCollapsedFolders')
      || changedKeys.has('presentation')
      || changedKeys.has('sort')
      || changedKeys.has('grouping')
      || changedKeys.has('columnPaths')
      || changedKeys.has('localColumnPaths')
    ) {
      const visible = this._visibleNodes()
      if (!visible.some(({ node }) => node.id === this.focusedNodeId && !node.disabled)) {
        const preferred = visible.find(({ node }) =>
          !node.disabled && (node.id === this.selectedId || node.id === this.activeId),
        ) ?? visible.find(({ node }) => !node.disabled)
        this.focusedNodeId = preferred?.node.id ?? null
      }
    }
    if (
      changedKeys.has('capabilities')
      && this.fileDropActive
      && !this._hasCapability('upload')
    ) {
      this.fileDropActive = false
    }
  }

  // The render and keyboard passes share the filtered tree and direct-hit count.
  private _filterMemo = new WeakMap<MnSidebarSection, {
    query: string
    nodes: readonly MnSidebarNode[]
    count: number
  }>()

  private _sectionRows(section: MnSidebarSection, query: string) {
    const source = section.nodes ?? []
    if (!query) return { nodes: source, count: this._sectionCount(section, source) }
    const memo = this._filterMemo.get(section)
    if (memo?.query === query) return memo
    let count = 0
    const nodes = filterFilePaneNodes(source, query, () => { count++ })
    const result = { query, nodes, count }
    this._filterMemo.set(section, result)
    return result
  }

  private _visibleNodes(): VisibleSidebarNode[] {
    const query = this.searchQuery.trim().toLocaleLowerCase()
    const visible: VisibleSidebarNode[] = []
    const sections = this._displaySections()
    if (this._resolvedPresentation() === 'columns') {
      for (const section of sections.filter(candidate => candidate.id === 'documents' || candidate.id === 'artifacts' || candidate.id === 'tree')) {
        for (const [level, column] of deriveFilePaneColumns(section, this._columnPath(section.id), this.sort).entries()) {
          column.nodes.forEach((node, siblingIndex) => {
            visible.push({ node, level, siblingIndex, siblingCount: column.nodes.length })
          })
        }
      }
      return visible
    }
    const visit = (nodes: readonly MnSidebarNode[], level: number): void => {
      nodes.forEach((node, siblingIndex) => {
        visible.push({ node, level, siblingIndex, siblingCount: nodes.length })
        if (this._expanded(node) && node.children?.length) visit(node.children, level + 1)
      })
    }
    for (const section of sections) {
      if (this._sectionCollapsed(section)) continue
      visit(this._sectionRows(section, query).nodes, 0)
    }
    return visible
  }

  // Resolving a range selection should walk a given tree once, even when the
  // selection spans hundreds of files. Hosts replace immutable section arrays.
  private _nodeIndex = new WeakMap<readonly MnSidebarSection[], Map<string, {
    node: MnSidebarNode
    parent: MnSidebarNode | null
  }>>()

  private _lookupNode(id: string) {
    const cached = this._nodeIndex.get(this.sections)
    if (cached) return cached.get(id)
    const index = new Map<string, { node: MnSidebarNode; parent: MnSidebarNode | null }>()
    const visit = (nodes: readonly MnSidebarNode[], parent: MnSidebarNode | null) => {
      for (const node of nodes) {
        if (!index.has(node.id)) index.set(node.id, { node, parent })
        if (node.children?.length) visit(node.children, node)
      }
    }
    for (const section of this.sections) visit(section.nodes ?? [], null)
    this._nodeIndex.set(this.sections, index)
    return index.get(id)
  }

  private _nodeById(id: string | null): MnSidebarNode | null {
    return id ? this._lookupNode(id)?.node ?? null : null
  }

  private _parentOf(id: string): MnSidebarNode | null {
    return this._lookupNode(id)?.parent ?? null
  }

  private _containsNode(ancestor: MnSidebarNode, candidateId: string): boolean {
    return (ancestor.children ?? []).some((child) =>
      child.id === candidateId || this._containsNode(child, candidateId),
    )
  }

  private _setFocus(id: string): void {
    const node = this._nodeById(id)
    if (!node || node.disabled) return
    this.focusedNodeId = id
    void this.updateComplete.then(() => {
      const row = Array.from(this.shadowRoot?.querySelectorAll<HTMLElement>('[data-node-id]') ?? [])
        .find(candidate => candidate.dataset.nodeId === id)
      row?.focus()
      row?.scrollIntoView?.({ block: 'nearest' })
    })
  }

  private _moveFocus(delta: -1 | 1): void {
    const visible = this._visibleNodes().filter(({ node }) => !node.disabled)
    if (visible.length === 0) return
    const current = visible.findIndex(({ node }) => node.id === this.focusedNodeId)
    const next = current < 0
      ? 0
      : Math.max(0, Math.min(visible.length - 1, current + delta))
    this._setFocus(visible[next].node.id)
  }

  private _openNode(node: MnSidebarNode): void {
    if (node.disabled) return
    this.focusedNodeId = node.id
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-open', { id: node.id, node })
  }

  private _intentNode(node: MnSidebarNode): void {
    // master §3 Slice 8 (WS3 §5.3 REPAIR, C-D26): hover/focus prefetch of a
    // read-only row (e.g. a parked-work row naming a document that no
    // longer exists) is a guaranteed failed fetch. The general rule for
    // every read-only row, not a parked-work special case.
    if (node.disabled || node.readOnly || (node.kind ?? 'document') !== 'document') return
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-intent', { id: node.id, node })
  }

  private _endIntentNode(node: MnSidebarNode): void {
    if (node.disabled || node.readOnly || (node.kind ?? 'document') !== 'document') return
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-intent-end', { id: node.id, node })
  }

  private _selectionNodes(ids: ReadonlySet<string>): MnSidebarNode[] {
    return [...ids]
      .map(id => this._nodeById(id))
      .filter((node): node is MnSidebarNode => node !== null && !node.disabled)
  }

  private _commitSelection(ids: ReadonlySet<string>, anchorId: string | null): void {
    const nodes = this._selectionNodes(ids)
    const normalized = new Set(nodes.map(node => node.id))
    if (this.selectedIds === null) this.localSelectedIds = normalized
    this.selectionAnchorId = anchorId
    this._emit<MnSidebarSelectionDetail>('mn-sidebar-selection-change', {
      ids: [...normalized],
      nodes,
      anchorId,
    })
  }

  private _selectNode(event: MouseEvent | KeyboardEvent, node: MnSidebarNode): boolean {
    const multi = this._hasCapability('multiSelect')
    const additive = multi && (event.metaKey || event.ctrlKey)
    const ranged = multi && event.shiftKey
    const current = new Set(this._selectedIdSet())
    if (ranged) {
      const visible = this._visibleNodes().map(candidate => candidate.node).filter(candidate => !candidate.disabled)
      const anchor = this.selectionAnchorId ?? [...current].at(-1) ?? node.id
      const anchorIndex = visible.findIndex(candidate => candidate.id === anchor)
      const targetIndex = visible.findIndex(candidate => candidate.id === node.id)
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const [start, end] = anchorIndex <= targetIndex
          ? [anchorIndex, targetIndex]
          : [targetIndex, anchorIndex]
        const next = additive ? current : new Set<string>()
        for (const candidate of visible.slice(start, end + 1)) next.add(candidate.id)
        this._commitSelection(next, anchor)
        return true
      }
    }
    if (additive) {
      if (current.has(node.id)) current.delete(node.id)
      else current.add(node.id)
      this._commitSelection(current, node.id)
      return true
    }
    this._commitSelection(new Set([node.id]), node.id)
    return false
  }

  private _onNodeKeyDown(event: KeyboardEvent, node: MnSidebarNode): void {
    if (event.target !== event.currentTarget || event.defaultPrevented || event.isComposing) return
    if (this._onNodeMenuKeyDown(event, node)) return
    switch (event.key) {
      case 'Escape':
        if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) this._clearSearch(event)
        return
      case 'ArrowDown':
        event.preventDefault()
        this._moveFocus(1)
        return
      case 'ArrowUp':
        event.preventDefault()
        this._moveFocus(-1)
        return
      case 'Home': {
        event.preventDefault()
        const first = this._visibleNodes().find(({ node: candidate }) => !candidate.disabled)
        if (first) this._setFocus(first.node.id)
        return
      }
      case 'End': {
        event.preventDefault()
        const enabled = this._visibleNodes().filter(({ node: candidate }) => !candidate.disabled)
        const last = enabled.at(-1)
        if (last) this._setFocus(last.node.id)
        return
      }
      case 'ArrowRight':
        if (node.kind !== 'folder' || !node.children?.length) return
        event.preventDefault()
        if (!this._expanded(node)) {
          this._toggleNode(node)
        } else {
          const child = node.children?.find(candidate => !candidate.disabled)
          if (child) this._setFocus(child.id)
        }
        return
      case 'ArrowLeft':
        event.preventDefault()
        if (node.kind === 'folder' && this._expanded(node)) {
          this._toggleNode(node)
          return
        }
        {
          const parent = this._parentOf(node.id)
          if (parent) this._setFocus(parent.id)
        }
        return
      case 'Enter':
        event.preventDefault()
        this._openNode(node)
        return
      case ' ':
        event.preventDefault()
        if (node.kind === 'folder') {
          this._toggleNode(node)
        } else {
          this._openNode(node)
        }
        return
      case 'F2': {
        event.preventDefault()
        // A tree key acts on the focused row, never on whichever document is open.
        if (node.kind !== 'tag') this._nodeAction('rename', node)
        return
      }
      case 'Delete':
        event.preventDefault()
        if (node.kind !== 'tag') this._nodeAction('delete', node)
        return
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return
        const query = event.key.toLocaleLowerCase()
        const visible = this._visibleNodes().filter(({ node: candidate }) => !candidate.disabled)
        const current = visible.findIndex(({ node: candidate }) => candidate.id === node.id)
        for (let offset = 1; offset <= visible.length; offset += 1) {
          const candidate = visible[(Math.max(current, 0) + offset) % visible.length]?.node
          if (candidate?.label.toLocaleLowerCase().startsWith(query)) {
            event.preventDefault()
            this._setFocus(candidate.id)
            return
          }
        }
      }
    }
  }

  private _onNodeClick(event: MouseEvent, node: MnSidebarNode): void {
    if (node.disabled) return
    this.focusedNodeId = node.id
    const selectionOnly = this._selectNode(event, node)
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-select', { id: node.id, node })
    if (!selectionOnly) this._openNode(node)
    ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
  }

  private _expanded(node: MnSidebarNode): boolean {
    return node.expanded === true && !this.searchCollapsedFolders.has(node.id)
  }

  private _toggleNode(node: MnSidebarNode): void {
    if (this.searchQuery.trim()) {
      const next = new Set(this.searchCollapsedFolders)
      if (this._expanded(node)) next.add(node.id)
      else next.delete(node.id)
      this.searchCollapsedFolders = next
      return
    }
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-toggle', { id: node.id, node })
  }

  private _nodeMenu(event: MouseEvent | KeyboardEvent, node: MnSidebarNode): void {
    event.stopPropagation()
    // A context-menu pointer names a viewport point; a button or keyboard
    // activation names an element. Do not turn an Enter click's (0,0) into
    // an invented cursor, or center the menu on the ellipsis button.
    const pointer = event instanceof MouseEvent && event.type === 'contextmenu'
      && (event.button === 2 || event.clientX !== 0 || event.clientY !== 0)
    const rect = event.currentTarget instanceof HTMLElement
      ? event.currentTarget.getBoundingClientRect() : null
    const selected = this._selectedIdSet()
    const nodes = selected.has(node.id) && selected.size > 1
      ? this._selectionNodes(selected)
      : [node]
    this._emit<MnSidebarActionDetail>('mn-sidebar-action', {
      action: 'node-menu',
      nodeId: node.id,
      node,
      nodeIds: nodes.map(candidate => candidate.id),
      nodes,
      clientX: pointer ? event.clientX : rect?.left,
      clientY: pointer ? event.clientY : rect?.bottom,
    })
  }

  private _onNodeMenuKeyDown(event: KeyboardEvent, node: MnSidebarNode): boolean {
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return false
    if (node.disabled || !this._hasCapability('contextMenu')) return false
    event.preventDefault()
    this.focusedNodeId = node.id
    if (!this._selectedIdSet().has(node.id)) this._commitSelection(new Set([node.id]), node.id)
    this._nodeMenu(event, node)
    return true
  }

  private _nodeAction(action: 'rename' | 'delete', node: MnSidebarNode): void {
    const selected = this._selectedIdSet()
    const nodes = action === 'delete' && selected.has(node.id) && selected.size > 1
      ? this._selectionNodes(selected)
      : [node]
    this._emit<MnSidebarActionDetail>('mn-sidebar-action', {
      action,
      nodeId: node.id,
      node,
      nodeIds: nodes.map(candidate => candidate.id),
      nodes,
    })
  }

  private _onNodeContextMenu(event: MouseEvent, node: MnSidebarNode): void {
    if (node.disabled) return
    event.preventDefault()
    this.focusedNodeId = node.id
    if (!this._selectedIdSet().has(node.id)) this._commitSelection(new Set([node.id]), node.id)
    this._nodeMenu(event, node)
  }

  /**
   * OS-file drops (real Files, not our own internal node-reorder drag —
   * see _onDragStart's setData calls, which never use the 'Files' type) land
   * here regardless of which specific tree node the pointer happens to be
   * over, matching Garden's "drop anywhere in the sidebar" upload zone.
   */
  private _isFileDrag(event: DragEvent): boolean {
    return Array.from(event.dataTransfer?.types ?? []).includes('Files')
  }

  private _onSidebarDragOver(event: DragEvent): void {
    if (!this._isFileDrag(event)) return
    // preventDefault unconditionally so the browser never navigates away to
    // open the dropped file — capability only gates whether we advertise/
    // accept the drop as an upload, not whether we swallow the OS default.
    event.preventDefault()
    if (!this._hasCapability('upload')) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
      return
    }
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    if (!this.fileDropActive) this.fileDropActive = true
  }

  private _onSidebarDragLeave(event: DragEvent): void {
    // dragleave fires for every child boundary crossing too — only clear
    // the active state once the pointer has actually left the container.
    const next = event.relatedTarget as Node | null
    if (next && (event.currentTarget as HTMLElement).contains(next)) return
    this.fileDropActive = false
  }

  private _onSidebarDrop(event: DragEvent): void {
    if (!this._isFileDrag(event)) return
    event.preventDefault()
    this.fileDropActive = false
    if (!this._hasCapability('upload')) return
    const files = event.dataTransfer?.files
    if (!files || files.length === 0) return
    this.dispatchEvent(new CustomEvent<FileList>('mn-sidebar-file-drop', {
      detail: files,
      bubbles: true,
      composed: true,
    }))
  }

  private _canDrag(node: MnSidebarNode): boolean {
    // master §3 Slice 8 (WS3 §5.3 REPAIR, C-D26): a read-only row is not a
    // movable one — this is the honest general rule, not a parked-work
    // special case. Without it a parked row (a record about a previous
    // life) could be dropped into a folder and issue a real move.
    return this._hasCapability('dragDrop')
      && !node.disabled
      && !node.readOnly
      && (node.kind === 'document' || node.kind === 'folder' || (node.kind === 'artifact' && !node.id.startsWith('zot-')))
  }

  private _onDragStart(event: DragEvent, node: MnSidebarNode): void {
    if (!this._canDrag(node) || !event.dataTransfer) {
      event.preventDefault()
      return
    }
    this.draggedNodeId = node.id
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', node.id)
    event.dataTransfer.setData('application/x-shrubbery-sidebar-node', JSON.stringify({
      id: node.id,
      kind: node.kind,
      parentId: node.parentId ?? null,
      section: node.section ?? null,
    }))
  }

  private _dropAllowed(source: MnSidebarNode, target: MnSidebarNode): boolean {
    if (source.id === target.id || target.disabled || target.kind === 'tag') return false
    if (source.section && target.section && source.section !== target.section) return false
    if (source.kind === 'folder' && this._containsNode(source, target.id)) return false
    return true
  }

  private _onDragOver(event: DragEvent, target: MnSidebarNode): void {
    const source = this._nodeById(this.draggedNodeId)
    if (!source || !event.dataTransfer || !this._dropAllowed(source, target)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const height = rect.height || 28
    const offset = Math.max(0, Math.min(height, event.clientY - rect.top))
    let position: MnSidebarDropPosition
    if (target.kind === 'folder') {
      position = offset < height * 0.25 ? 'before' : offset > height * 0.75 ? 'after' : 'inside'
    } else {
      position = offset < height * 0.5 ? 'before' : 'after'
    }
    this.dropTargetId = target.id
    this.dropPosition = position
  }

  private _onDragLeave(event: DragEvent, target: MnSidebarNode): void {
    if (target.id !== this.dropTargetId) return
    const related = event.relatedTarget
    if (related instanceof Node && (event.currentTarget as HTMLElement).contains(related)) return
    this.dropTargetId = null
    this.dropPosition = null
  }

  private _onDrop(event: DragEvent, target: MnSidebarNode): void {
    // OS file drops must bubble past row targets to the container-level
    // _onSidebarDrop handler — only intercept our own internal reorder drags.
    if (this._isFileDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    const source = this._nodeById(this.draggedNodeId)
    const position = this.dropTargetId === target.id ? this.dropPosition : null
    this._clearDragState()
    if (!source || !position || !this._dropAllowed(source, target)) return
    this._emit<MnSidebarNodeDropDetail>('mn-sidebar-node-drop', {
      sourceId: source.id,
      source,
      targetId: target.id,
      target,
      position,
    })
  }

  private _clearDragState(): void {
    this.draggedNodeId = null
    this.dropTargetId = null
    this.dropPosition = null
  }

  private _action(action: MnSidebarAction): void {
    this._emit<MnSidebarActionDetail>('mn-sidebar-action', { action })
  }

  private _changeSort(criterion: MnSidebarSortCriterion): void {
    const direction = criterion === this.sort.criterion
      ? this.sort.direction
      : criterion === 'alphabetical' || criterion === 'manual' ? 'asc' : 'desc'
    this._emit<MnSidebarSortChangeDetail>('mn-sidebar-sort-change', {
      sort: { ...this.sort, criterion, direction },
    })
  }

  private _reverseSort(): void {
    this._emit<MnSidebarSortChangeDetail>('mn-sidebar-sort-change', {
      sort: { ...this.sort, direction: this.sort.direction === 'asc' ? 'desc' : 'asc' },
    })
  }

  private _setKindFilter(kind: 'all' | 'documents' | 'files'): void {
    this._emit<MnSidebarGroupingChangeDetail>('mn-sidebar-grouping-change', { grouping: { ...this.grouping, kind } })
  }

  private _toggleGrouping(key: 'separateArtifacts' | 'showFolders'): void {
    this._emit<MnSidebarGroupingChangeDetail>('mn-sidebar-grouping-change', {
      grouping: { ...this.grouping, [key]: !this.grouping[key] },
    })
  }

  private _commitColumnPath(sectionId: string, folderIds: readonly string[], focusFrom: EventTarget | null = null): void {
    this.pendingColumn = { sectionId, folderIds, focusFrom }
    if (this.columnPaths === null) {
      const next = new Map(this.localColumnPaths)
      next.set(sectionId, [...folderIds])
      this.localColumnPaths = next
    }
    this._emit<MnSidebarColumnPathChangeDetail>('mn-sidebar-column-path-change', {
      sectionId,
      folderIds: [...folderIds],
    })
    this.requestUpdate()
  }

  /** A controlled host may not send the new path until its next frame. */
  private _revealColumn(hostPathChanged: boolean): void {
    const pending = this.pendingColumn
    if (!pending) return
    if (pending.focusFrom && this.shadowRoot?.activeElement !== pending.focusFrom) {
      this.pendingColumn = null
      return
    }
    const path = this._columnPath(pending.sectionId)
    if (path.length !== pending.folderIds.length || path.some((id, index) => id !== pending.folderIds[index])) {
      if (hostPathChanged || this._resolvedPresentation() !== 'columns') this.pendingColumn = null
      return
    }
    this.pendingColumn = null
    const section = Array.from(this.renderRoot.querySelectorAll<HTMLElement>('[data-columns-section]'))
      .find(candidate => candidate.dataset.columnsSection === pending.sectionId)
    const columns = section?.querySelector<HTMLElement>('.columns')
    if (!columns) return
    columns.scrollLeft = columns.scrollWidth
    if (!pending.focusFrom) return
    const child = columns.querySelector<HTMLElement>('.column:last-child [data-column-node]:not([disabled])')
    // Focusing updates the roving Tab stop. Let the current render finish first.
    queueMicrotask(() => {
      if (!child?.isConnected || this.shadowRoot?.activeElement !== pending.focusFrom) return
      child.focus({ preventScroll: true })
      child.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    })
  }

  private _onColumnNodeClick(
    event: MouseEvent | KeyboardEvent,
    section: MnSidebarSection,
    node: MnSidebarNode,
    columnIndex: number,
  ): void {
    if (node.disabled) return
    this.focusedNodeId = node.id
    const selectionOnly = this._selectNode(event, node)
    this._emit<MnSidebarNodeDetail>('mn-sidebar-node-select', { id: node.id, node })
    if (!selectionOnly && node.kind === 'folder') {
      const next = [...this._columnPath(section.id).slice(0, columnIndex), node.id]
      this._commitColumnPath(section.id, next, event instanceof KeyboardEvent ? event.currentTarget : null)
    } else if (!selectionOnly) {
      this._openNode(node)
    }
    if (event instanceof MouseEvent && event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus({ preventScroll: true })
    }
  }

  private _onColumnNodeKeyDown(
    event: KeyboardEvent,
    section: MnSidebarSection,
    node: MnSidebarNode,
    columnIndex: number,
    siblings: readonly MnSidebarNode[],
  ): void {
    if (event.target !== event.currentTarget || event.defaultPrevented || event.isComposing) return
    if (this._onNodeMenuKeyDown(event, node)) return
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      const enabled = siblings.filter(candidate => !candidate.disabled)
      const current = enabled.indexOf(node)
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1
        : current + (event.key === 'ArrowDown' ? 1 : -1)
      if (enabled[target]) this._setFocus(enabled[target].id)
      return
    }
    if (event.key === 'F2') {
      event.preventDefault()
      if (node.kind !== 'tag') this._nodeAction('rename', node)
      return
    }
    if (event.key === 'Enter' || (event.key === 'ArrowRight' && node.kind === 'folder')) {
      event.preventDefault()
      this._onColumnNodeClick(event, section, node, columnIndex)
      return
    }
    if (event.key === 'ArrowLeft' && columnIndex > 0) {
      event.preventDefault()
      const path = this._columnPath(section.id)
      const parentId = path[columnIndex - 1]
      this._commitColumnPath(section.id, path.slice(0, columnIndex - 1))
      if (parentId) this._setFocus(parentId)
    }
  }

  /**
   * The leading icon cell of a row, and the state it stands for when it is one.
   * A state that replaces the glyph (uploading and processing draw the spinner,
   * error the alert) IS the row's state icon, so it carries the name and the
   * tooltip. Otherwise a folder or a file is the one glyph the Files tree, list
   * and canvas share, selected in accent and never decorated in it. A producer's
   * own icon choice still wins: only the generic defaults (the diamond, the
   * plain folder) give way to the glyph.
   */
  private _leadingIcon(
    node: MnSidebarNode, kind: MnSidebarNodeKind, selected: boolean, size: number,
  ): { readonly icon: TemplateResult | IconResult; readonly state: string | null } {
    const state = filePaneLifecycle(node)
    const word = state?.toLowerCase() ?? ''
    if (state && LEADING_STATES.has(word)) return { icon: icon(STATE_ICON[word]!, { size }), state: sentenceCase(state) }
    const generic = !node.icon || node.icon === defaultIcon(kind)
    if (generic && (kind === 'folder' || kind === 'artifact')) {
      return { icon: html`<mn-file-glyph kind=${kind === 'folder' ? 'folder' : 'file'} type=${fileTypeOf(node)} size="16"
        ?selected=${selected}></mn-file-glyph>`, state: null }
    }
    return { icon: icon((node.icon ?? defaultIcon(kind)) as IconName, { size }), state: null }
  }

  /**
   * What follows a row's name. A lifecycle state is drawn twice, and CSS picks
   * one (see `.trail`): the word in a badge where the trail is wide enough for
   * the whole word beside the name's twelve-character floor, otherwise an icon
   * that names the state (aria-label and tooltip), never a word cut to "UN…".
   * The badge is aria-hidden: the icon is the one thing assistive technology
   * hears, in either layout. Where the state already replaced the leading icon
   * there is no second icon; the leading one is the state.
   *
   * A badge a producer chose (a document's Pending or Parked, a type) is its own
   * text: it shrinks and ellipsizes, and its whole word rides in its title. When
   * production sends a state as both `status` and `badge` (artifactBadge does),
   * that is one state, not two things to show.
   */
  private _renderTrail(node: MnSidebarNode, leadingIsState: boolean): TemplateResult | typeof nothing {
    const state = filePaneLifecycle(node)
    const explicit = node.badge && node.badge.trim().toLowerCase() !== state?.toLowerCase() ? node.badge : null
    if (explicit) {
      const type = typeBadge(node, explicit)
      return html`<mn-badge class=${type ? `badge type-badge ${type}` : 'badge'} part="badge" size="sm" state=${node.badgeTone ?? 'neutral'} label=${explicit}
        title=${explicit} data-source-state=${node.sourceState ?? nothing}></mn-badge>`
    }
    if (!state) return nothing
    const name = sentenceCase(state)
    // One wrapping element, not two bare siblings: a template that ends in a binding is mis-parsed by
    // happy-dom (this package's test engine, and the SSR face), which drops the part. `.state` is
    // display: contents, so the pair still lays out in the trail.
    return html`<span class="state"><mn-badge class="badge state-text" part="badge" size="sm" state=${node.badgeTone ?? 'neutral'}
      label=${state} aria-hidden="true" data-source-state=${node.sourceState ?? nothing}></mn-badge>${leadingIsState ? nothing
      : html`<span class="state-icon" role="img" aria-label=${name} title=${name}>${icon(STATE_ICON[state.toLowerCase()] ?? 'info', { size: 14 })}</span>`}</span>`
  }

  private _renderColumnNode(
    section: MnSidebarSection,
    node: MnSidebarNode,
    columnIndex: number,
    column: {
      siblings: readonly MnSidebarNode[]
      selection: ReadonlySet<string>
      pathId?: string
      tabStopId?: string
    },
  ): TemplateResult {
    const selected = node.selected || column.selection.has(node.id)
    const active = node.active || node.id === this.activeId
    const kind = node.kind ?? 'document'
    const lead = this._leadingIcon(node, kind, selected || active, 15)
    return html`
      <button
        type="button"
        class=${classMap({
          'column-row': true,
          selected,
          active,
          'path-selected': column.pathId === node.id,
        })}
        data-column-node
        data-node-id=${node.id}
        tabindex=${column.tabStopId === node.id ? '0' : '-1'}
        data-kind=${kind}
        data-status=${node.status ?? nothing}
        aria-pressed=${selected ? 'true' : 'false'}
        aria-current=${active ? 'page' : nothing}
        ?disabled=${node.disabled}
        draggable=${this._canDrag(node) ? 'true' : 'false'}
        @click=${(event: MouseEvent) => this._onColumnNodeClick(event, section, node, columnIndex)}
        @keydown=${(event: KeyboardEvent) => this._onColumnNodeKeyDown(event, section, node, columnIndex, column.siblings)}
        @focus=${() => {
          this.focusedNodeId = node.id
          this._intentNode(node)
        }}
        @blur=${() => this._endIntentNode(node)}
        @pointerenter=${() => this._intentNode(node)}
        @pointerleave=${(event: PointerEvent) => {
          if (this.shadowRoot?.activeElement !== event.currentTarget) this._endIntentNode(node)
        }}
        @contextmenu=${(event: MouseEvent) => this._onNodeContextMenu(event, node)}
        @dragstart=${(event: DragEvent) => this._onDragStart(event, node)}
        @dragend=${() => this._clearDragState()}
        @dragover=${(event: DragEvent) => this._onDragOver(event, node)}
        @dragleave=${(event: DragEvent) => this._onDragLeave(event, node)}
        @drop=${(event: DragEvent) => this._onDrop(event, node)}
      >
        <span class="node-icon" role=${lead.state ? 'img' : nothing} aria-label=${lead.state ?? nothing}
          title=${lead.state ?? nothing} aria-hidden=${lead.state ? nothing : 'true'}>${lead.icon}</span>
        <span class="trail"><span class="column-label" title=${node.label}>${node.label}</span>${this._renderTrail(node, lead.state !== null)}</span>
        ${node.kind === 'folder'
          ? html`<span class="column-chevron" aria-hidden="true">${icon('chevron-right', { size: 14 })}</span>`
          : nothing}
      </button>
    `
  }

  private _renderColumnsSection(section: MnSidebarSection, selection: ReadonlySet<string>): TemplateResult {
    const path = this._columnPath(section.id)
    const columns = deriveFilePaneColumns(section, path, this.sort)
    const count = this._sectionCount(section, section.nodes ?? [])
    return html`
      <section class="columns-section" data-columns-section=${section.id}>
        <div class="columns-section-heading">
          ${icon((section.icon ?? 'file-text') as IconName, { size: 14 })}
          <span>${section.label}</span>
          ${count === null ? nothing : html`<span class="section-count">${count}</span>`}
        </div>
        <div class="columns" role="group" aria-label=${`${section.label} columns`}>
          ${columns.map((column, columnIndex) => {
            const pathId = path[columnIndex]
            const tabStop = column.nodes.find(node => !node.disabled && node.id === this.focusedNodeId)
              ?? column.nodes.find(node => !node.disabled && node.id === pathId)
              ?? column.nodes.find(node => !node.disabled)
            const context = { siblings: column.nodes, selection, pathId, tabStopId: tabStop?.id }
            return html`
              <div class="column" data-column-index=${columnIndex} data-parent-id=${column.parentId ?? ''}>
                <div class="column-header">${column.parentLabel}</div>
                <div class="column-list" role="group" aria-label=${column.parentLabel}>
                  ${column.nodes.length > 0
                    ? column.nodes.map(node => this._renderColumnNode(section, node, columnIndex, context))
                    : html`<div class="empty">${t('Empty folder')}</div>`}
                </div>
              </div>
            `
          })}
        </div>
      </section>
    `
  }

  /** Everything one can make here, behind one labelled control. */
  private _newEntries(): MnDropdownEntry[] {
    if (!this.showHeaderActions) return []
    const entries: MnDropdownEntry[] = []
    if (this._hasCapability('createDocument')) {
      entries.push(
        { id: 'new-document', label: t('New document'), icon: 'plus' },
        ...(this.capabilities?.createWorkflow === false ? [] : [{ id: 'new-workflow', label: t('New workflow'), icon: 'workflow' }]),
        { id: 'new-whiteboard', label: t('New whiteboard'), icon: 'pencil' },
      )
    }
    if (this._hasCapability('createFolder')) entries.push({ id: 'new-folder', label: t('New folder'), icon: 'folder' })
    if (this._hasCapability('upload')) entries.push({ id: 'upload', label: t('Upload files or folders'), icon: 'upload' })
    return entries
  }

  /** Sort and filter, behind one menu; the checks show what is in force. */
  private _viewEntries(): MnDropdownEntry[] {
    const entries: MnDropdownEntry[] = []
    if (this._hasCapability('sort')) {
      const criteria: readonly (readonly [MnSidebarSortCriterion, string])[] = [
        ['manual', t('Manual order')],
        ['alphabetical', t('Alphabetical')],
        ['created', t('Date created')],
        ['last-accessed', t('Last accessed')],
        ['connectivity', t('Most connected')],
      ]
      entries.push({ type: 'header', content: t('Sort files') })
      for (const [id, label] of criteria) entries.push({ id: `sort:${id}`, label, checked: this.sort.criterion === id })
      entries.push(
        { type: 'divider' },
        { id: 'direction:asc', label: t('Sort ascending'), checked: this.sort.direction === 'asc' },
        { id: 'direction:desc', label: t('Sort descending'), checked: this.sort.direction === 'desc' },
      )
    }
    if (this._hasCapability('group')) {
      const kind = this.grouping.kind ?? 'all'
      if (entries.length) entries.push({ type: 'divider' })
      entries.push(
        { type: 'header', content: t('Show') },
        { id: 'kind:all', label: t('All'), checked: kind === 'all' },
        { id: 'kind:documents', label: t('Documents'), checked: kind === 'documents' },
        { id: 'kind:files', label: t('Files'), checked: kind === 'files' },
        { type: 'divider' },
        { id: 'folders', label: t('Show folders'), checked: this.grouping.showFolders },
      )
    }
    return entries
  }

  private _onNewSelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    event.stopPropagation()
    this._action(event.detail.id as MnSidebarAction)
  }

  private _onViewSelect(event: CustomEvent<MnDropdownSelectDetail>): void {
    event.stopPropagation()
    const [group, value] = event.detail.id.split(':')
    if (group === 'sort') this._changeSort(value as MnSidebarSortCriterion)
    else if (group === 'direction') { if (value !== this.sort.direction) this._reverseSort() }
    else if (group === 'kind') this._setKindFilter(value as 'all' | 'documents' | 'files')
    else if (group === 'folders') this._toggleGrouping('showFolders')
  }

  private _renderMenus(): TemplateResult | typeof nothing {
    const create = this._newEntries()
    const view = this._viewEntries()
    if (!create.length && !view.length) return nothing
    const menuClosed = (event: Event): void => event.stopPropagation()
    return html`<div class="header-actions" role="group" aria-label=${t('File actions')}>
      ${create.length
        ? html`<mn-dropdown-button class="new-menu" size="sm" icon-name="plus" label=${t('New')} menu-label=${t('New')}
            .entries=${create} @mn-select=${this._onNewSelect} @mn-close=${menuClosed}></mn-dropdown-button>`
        : nothing}
      ${this.onOpenTasks ? html`<button type="button" class="icon-button open-tasks"
        @click=${this.onOpenTasks} title=${t('Tasks')} aria-label=${t('Tasks')}>
        ${icon('list-checks', { size: 16 })}<span>${t('Tasks')}</span>
      </button>` : nothing}
      ${view.length
        ? html`<mn-dropdown-button class="view-menu" size="sm" variant="ghost" placement="bottom-end" label=${t('View')}
            menu-label=${t('View')} .entries=${view} @mn-select=${this._onViewSelect} @mn-close=${menuClosed}></mn-dropdown-button>`
        : nothing}
    </div>`
  }

  private _renderOperationalBanner(): TemplateResult | typeof nothing {
    if (this.status === 'ready' || this.status === 'idle' || this.status === 'loading') return nothing
    const copy = this.status === 'error'
      ? this.error.trim() || 'Could not load files.'
      : this.status === 'reconnecting'
        ? 'Reconnecting… showing the last synchronized file tree.'
        : 'Disconnected — showing the last synchronized file tree.'
    return html`
      <div class="operational-banner" data-status=${this.status} role=${this.status === 'error' ? 'alert' : 'status'}>
        ${icon(this.status === 'error' ? 'alert-circle' : 'wifi-off', { size: 14 })}
        <span class="operational-copy">${copy}</span>
        ${this._hasCapability('refresh')
          ? html`<button type="button" class="icon-button" aria-label=${t('Refresh files')} @click=${() => this._action('refresh')}>
              ${icon('refresh', { size: 14 })}
            </button>`
          : nothing}
      </div>
    `
  }

  private _renderStorage(): TemplateResult | typeof nothing {
    const storage = this.storage
    if (!storage || !Number.isFinite(storage.limitBytes) || storage.limitBytes <= 0) return nothing
    const used = Math.max(0, Number.isFinite(storage.usedBytes) ? storage.usedBytes : 0)
    const percent = Math.max(0, Math.min(100, (used / storage.limitBytes) * 100))
    const format = (bytes: number): string => {
      if (bytes < 1024) return `${Math.round(bytes)} B`
      if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
      if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
      return `${(bytes / 1024 ** 3).toFixed(1)} GB`
    }
    return html`
      <div class="storage" data-storage-percent=${Math.round(percent)}>
        <span>${storage.label?.trim() || t('Graph storage')}</span>
        <span>${format(used)} / ${format(storage.limitBytes)}</span>
        <div class="storage-track" role="progressbar" aria-label=${t('Graph storage')} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(percent)}>
          <div class="storage-fill" style=${`width:${percent}%`}></div>
        </div>
      </div>
    `
  }

  private _renderSelectionBar(selected: ReadonlySet<string>): TemplateResult | typeof nothing {
    if (!this._hasCapability('multiSelect') || selected.size <= 1) return nothing
    const nodes = this._selectionNodes(selected)
    if (nodes.length <= 1) return nothing
    return html`
      <div class="selection-bar" role="status">
        <span class="selection-copy">${nodes.length} items selected</span>
        ${this._hasCapability('contextMenu')
          ? html`<button
              type="button"
              class="icon-button"
              aria-label=${t('Selected item actions')}
              @click=${(event: MouseEvent) => this._nodeMenu(event, nodes[0])}
            >${icon('more-horizontal', { size: 15 })}</button>`
          : nothing}
        <button
          type="button"
          class="icon-button"
          aria-label=${t('Clear selection')}
          @click=${() => this._commitSelection(new Set(), null)}
        >${icon('close', { size: 14 })}</button>
      </div>
    `
  }

  private _renderUnavailableState(): TemplateResult | typeof nothing {
    const hasItems = this._displaySections().some(section => (section.nodes?.length ?? 0) > 0)
    if (hasItems || this.status === 'ready' || this.status === 'reconnecting' || this.status === 'disconnected') return nothing
    const title = this.status === 'error'
      ? 'Could not load files'
      : this.status === 'idle'
        ? 'Files not loaded'
        : 'Loading files…'
    const copy = this.status === 'error'
      ? 'Your documents were not changed. Try again.'
      : this.status === 'idle'
        ? 'Open a workspace to browse its documents and artifacts.'
        : 'Reading your documents.'
    return html`
      <div class="state-surface" data-sidebar-state=${this.status} role=${this.status === 'error' ? 'alert' : 'status'}>
        <div class="state-card">
          ${icon(this.status === 'error' ? 'alert-circle' : this.status === 'idle' ? 'folder' : 'loader-circle', { size: 22 })}
          <div class="state-title">${title}</div>
          <div>${copy}</div>
          ${this.status === 'error' && this.error.trim()
            ? html`<pre style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text">${this.error.trim()}</pre>`
            : nothing}
          ${this.status === 'error' && this._hasCapability('refresh')
            ? html`<button type="button" class="icon-button" aria-label=${t('Retry files')} @click=${() => this._action('refresh')}>
                ${icon('refresh', { size: 15 })}
              </button>`
            : nothing}
        </div>
      </div>
    `
  }

  private _sectionCount(section: MnSidebarSection, visibleNodes: readonly MnSidebarNode[]): number | null {
    if (typeof section.count === 'number') return section.count
    return visibleNodes.length > 0 ? visibleNodes.length : null
  }

  private _renderNode(
    node: MnSidebarNode,
    level: number,
    siblingIndex: number,
    siblingCount: number,
    selection: ReadonlySet<string>,
  ): TemplateResult[] {
    const children = node.children ?? []
    const expanded = this._expanded(node)
    const hasChildren = children.length > 0
    const selected = node.selected || selection.has(node.id)
    const active = node.active || node.id === this.activeId
    const kind = node.kind ?? 'document'
    // willUpdate already picked the tab stop. Walking the tree here costs a full scan per row.
    const focused = node.id === this.focusedNodeId
    const dragging = node.id === this.draggedNodeId
    const dropBefore = node.id === this.dropTargetId && this.dropPosition === 'before'
    const dropInside = node.id === this.dropTargetId && this.dropPosition === 'inside'
    const dropAfter = node.id === this.dropTargetId && this.dropPosition === 'after'
    const lead = this._leadingIcon(node, kind, selected || active, 16)
    const row = html`
      <div
        class=${classMap({
          'tree-row': true,
          selected,
          active,
          focused,
          disabled: node.disabled === true,
          dragging,
          'drop-before': dropBefore,
          'drop-inside': dropInside,
          'drop-after': dropAfter,
        })}
        style="--level:${level}"
        data-node-id=${node.id}
        data-kind=${kind}
        data-status=${node.status ?? nothing}
        data-selected=${selected || active ? 'true' : 'false'}
        role="treeitem"
        tabindex=${node.disabled ? '-1' : focused ? '0' : '-1'}
        aria-disabled=${node.disabled ? 'true' : 'false'}
        aria-selected=${selected || active ? 'true' : 'false'}
        aria-expanded=${hasChildren ? (expanded ? 'true' : 'false') : nothing}
        aria-level=${level + 1}
        aria-posinset=${siblingIndex + 1}
        aria-setsize=${siblingCount}
        draggable=${this._canDrag(node) ? 'true' : 'false'}
        @click=${(event: MouseEvent) => this._onNodeClick(event, node)}
        @keydown=${(event: KeyboardEvent) => this._onNodeKeyDown(event, node)}
        @focus=${() => {
          this.focusedNodeId = node.id
          this._intentNode(node)
        }}
        @blur=${() => this._endIntentNode(node)}
        @pointerenter=${() => this._intentNode(node)}
        @pointerleave=${(event: PointerEvent) => {
          if (this.shadowRoot?.activeElement !== event.currentTarget) this._endIntentNode(node)
        }}
        @contextmenu=${(event: MouseEvent) => this._onNodeContextMenu(event, node)}
        @dragstart=${(event: DragEvent) => this._onDragStart(event, node)}
        @dragend=${() => this._clearDragState()}
        @dragover=${(event: DragEvent) => this._onDragOver(event, node)}
        @dragleave=${(event: DragEvent) => this._onDragLeave(event, node)}
        @drop=${(event: DragEvent) => this._onDrop(event, node)}
      >
        <span class="indent" aria-hidden="true"></span>
        <button
          type="button"
          class=${classMap({ expand: true, expanded, empty: !hasChildren })}
          tabindex="-1"
          aria-hidden=${hasChildren ? 'false' : 'true'}
          aria-label=${expanded ? 'Collapse' : t('Expand')}
          @click=${(event: MouseEvent) => {
            event.stopPropagation()
            this._toggleNode(node)
          }}
        >
          ${icon('chevron-right', { size: 14 })}
        </button>
        <span class="node-icon" role=${lead.state ? 'img' : nothing} aria-label=${lead.state ?? nothing}
          title=${lead.state ?? nothing} aria-hidden=${lead.state ? nothing : 'true'}>
          ${lead.icon}
        </span>
        <span class="trail"><span class="label" title=${node.label}>${node.label}</span>${this._renderTrail(node, lead.state !== null)}</span>
        ${typeof node.count === 'number' ? html`<span class="node-count">${node.count}</span>` : nothing}
        ${this._hasCapability('contextMenu')
          ? html`<button
              type="button"
              class="node-menu icon-button"
              tabindex="-1"
              aria-label=${t('Node actions')}
              @click=${(event: MouseEvent) => this._nodeMenu(event, node)}
            >
              ${icon('more-horizontal', { size: 15 })}
            </button>`
          : nothing}
      </div>
    `
    return [
      row,
      ...(expanded
        ? children.flatMap((child, index) => this._renderNode(child, level + 1, index, children.length, selection))
        : []),
    ]
  }

  private _noMatchText(section: MnSidebarSection): string {
    const chars = Array.from(this.searchQuery.trim())
    const query = chars.length > 48 ? `${chars.slice(0, 24).join('')}…${chars.slice(-16).join('')}` : chars.join('')
    return t(section.id === 'tags' ? 'sidebar.noTagsMatch' : 'sidebar.noMatch', { query })
  }

  // Shortcuts stay outside the tree, so a document has exactly one draggable,
  // selectable row and filtering it never produces a duplicate result.
  private _renderPins(): TemplateResult | typeof nothing {
    if (!this.pinnedDocuments.length || this.searchQuery.trim()) return nothing
    return html`
      <section class="section" aria-label=${t('Pinned')}>
        <button class="section-header" type="button" aria-expanded=${String(!this.pinsCollapsed)}
          @click=${() => { this.pinsCollapsed = !this.pinsCollapsed }}>
          <span class="section-heading">${icon('pin', { size: 14 })}${t('Pinned')}</span>
          <span class="section-count">${this.pinnedDocuments.length}</span>
        </button>
        ${this.pinsCollapsed ? nothing : this.pinnedDocuments.map(doc => html`
          <div class=${classMap({ 'tree-row': true, 'pinned-row': true, active: doc.documentId === this.activeId })}>
            <button type="button" class="pinned-open" data-pin-id=${doc.documentId}
              title=${doc.title} aria-current=${doc.documentId === this.activeId ? 'page' : nothing}
              @click=${(event: MouseEvent) => this._emit('mn-sidebar-open-pin', { ...doc, split: event.shiftKey })}
              @keydown=${(event: KeyboardEvent) => {
                if (event.key !== 'Enter' || !event.shiftKey) return
                event.preventDefault()
                this._emit('mn-sidebar-open-pin', { ...doc, split: true })
              }}>
              ${icon('file-text', { size: 15 })}<span>${doc.title}</span>
            </button>
            <button type="button" class="pinned-remove icon-button"
              aria-label=${t('Unpin Document') + ' · ' + doc.title} title=${t('Unpin Document')}
              @click=${() => this._emit('mn-sidebar-unpin', doc)}>${icon('x', { size: 14 })}</button>
          </div>
        `)}
      </section>
    `
  }

  private _renderSection(section: MnSidebarSection, selection: ReadonlySet<string>): TemplateResult {
    const query = this.searchQuery.trim().toLocaleLowerCase()
    const { nodes, count } = this._sectionRows(section, query)
    const collapsed = this._sectionCollapsed(section)
    const header = html`<button
          type="button"
          class="section-header"
          aria-expanded=${collapsed ? 'false' : 'true'}
          @click=${() => this._toggleSection(section)}
        >
          <span class="section-heading">
            ${icon((section.icon ?? 'file-text') as IconName, { size: 14 })}
            <span>${section.label}</span>
          </span>
          ${count === null ? nothing : html`<span class="section-count">${count}</span>`}
        </button>`
    // A section's one action sits beside its header, never inside it (a button may not hold a button).
    const action = section.action
    return html`
      <section class="section" data-section-id=${section.id}>
        ${action
          ? html`<div class="section-head" role="toolbar" aria-label=${section.label}
              @focusin=${this._sectionToolbarFocus} @keydown=${this._sectionToolbarKey}>${header}<button
              type="button"
              tabindex="-1"
              class="icon-button section-action"
              data-action-id=${action.id}
              aria-label=${action.label}
              title=${action.label}
              @click=${(event: Event) => {
                event.stopPropagation()
                this._emit('mn-sidebar-section-action', { sectionId: section.id, actionId: action.id, section })
              }}
            >${icon((action.icon ?? 'external-link') as IconName, { size: 14 })}</button></div>`
          : header}
        <div class="section-body" ?hidden=${collapsed}>
          ${nodes.length > 0
            ? html`<div class="tree" role="tree">
                ${repeat(
                  nodes.flatMap((node, index) => this._renderNode(node, 0, index, nodes.length, selection)),
                  (_, index) => index,
                  (part) => part,
                )}
              </div>`
            : html`<div class="empty">${query && section.nodes?.length
                // The section has entries; the filter is what emptied it.
                ? this._noMatchText(section)
                : section.emptyLabel ?? t('No items')}</div>`}
        </div>
      </section>
    `
  }

  render(): TemplateResult {
    const sections = this._displaySections()
    const resolvedPresentation = this._resolvedPresentation()
    const unavailable = this._renderUnavailableState()
    const columnSections = sections.filter(section =>
      section.id === 'documents' || section.id === 'tree' || (section.id === 'artifacts' && this.grouping.separateArtifacts),
    )
    const operationalBanner = this._renderOperationalBanner()
    const storage = this._renderStorage()
    const selection = this._selectedIdSet()
    const selectionBar = this._renderSelectionBar(selection)
    const body = unavailable !== nothing
      ? unavailable
      : resolvedPresentation === 'columns'
        ? html`<div class="columns-sections" data-file-pane-body="columns">
            ${columnSections.length > 0
              ? columnSections.map(section => this._renderColumnsSection(section, selection))
              : html`<div class="empty">${t('No file sections')}</div>`}
          </div>`
        : html`<div class="sections" data-file-pane-body=${resolvedPresentation}>
            ${this._renderPins()}
            ${sections.map((section) => this._renderSection(section, selection))}
          </div>`
    return html`
      <div class="sidebar-header" data-file-pane-presentation=${resolvedPresentation}>
        <label class="search-wrap">
          <span class="search-icon">${icon('search', { size: 15 })}</span>
          <input
            autocapitalize="off"
            autocorrect="off"
            writingsuggestions="false"
            class="search-input"
            type="search"
            autocomplete="off"
            spellcheck="false"
            placeholder=${this.searchPlaceholder}
            .value=${this.searchQuery}
            @input=${this._onSearchInput}
            @blur=${() => { this.pendingFilterKey = null }}
            @keydown=${this._onSearchKeyDown}
            aria-label=${this.searchPlaceholder}
          />
        </label>
        ${this.canSearchGraph && this.searchQuery.trim()
          ? html`<button
              type="button"
              class="graph-search"
              aria-label=${t('Search graph')}
              aria-keyshortcuts="Control+O Meta+O"
              title=${`${t('Search graph')} (${formatShortcutLabel('Mod+O')})`}
              @click=${() => this._emit('mn-sidebar-graph-search', { query: this.searchQuery })}
            >${t('Search graph')}<kbd>${formatShortcutLabel('Mod+O')}</kbd></button>`
          : nothing}
        ${this._renderMenus()}
      </div>
      <div
        class="sidebar-content ${this.fileDropActive ? 'file-drop-active' : ''}"
        @dragover=${this._onSidebarDragOver}
        @dragleave=${this._onSidebarDragLeave}
        @drop=${this._onSidebarDrop}
      >
        ${operationalBanner}
        ${storage}
        ${selectionBar}
        ${body}
        ${this.fileDropActive
          ? html`<div class="file-drop-overlay" aria-hidden="true">
              <span class="file-drop-icon">${icon('upload', { size: 22 })}</span>
              <span class="file-drop-label">${t('Drop to upload')}</span>
            </div>`
          : nothing}
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-sidebar-panel': MnSidebarPanel
  }
}
