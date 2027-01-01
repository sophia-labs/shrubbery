/**
 * mn-settings-page - controlled Garden settings / local runtime surface.
 *
 * Garden's settings page owns auth, billing, imports, native runtime jobs,
 * semantic model state, analytics, and persistence. This Shrubbery lift keeps
 * the settings workbench UI contract: callers provide section rows and receive
 * intents for navigation, setting changes, secret management, jobs, refresh, and
 * close.
 */

import { LocaleController, localizeLabel, t, type MessageKey } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { BEVELLED } from './bevelled-skins.js'
import { icon, iconStyles } from './icons.js'
import './mn-empty-state.js'
import './mn-loading.js'

export type MnSettingsSectionId =
  | 'account'
  | 'appearance'
  | 'interface'
  | 'billing'
  | 'usage'
  | 'history'
  | 'graph-ops'
  | 'imports'
  | 'api-keys'
  | 'api-mcp'
  | 'local-ai'
  | 'zotero'
  | 'experimental'
  | 'privacy'
  /** A section of a shell extension. */
  | `ext:${string}`
  | string

export type MnSettingsStatus = 'idle' | 'loading' | 'ready' | 'error'
export type MnSettingsTone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent'
export type MnSettingsJobStatus = 'idle' | 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | string

export interface MnSettingsNavItem {
  readonly id: MnSettingsSectionId
  readonly label: string
  readonly icon?: string | null
  readonly badge?: string | null
  readonly disabled?: boolean
  readonly hidden?: boolean
}

export interface MnSettingsNavGroup {
  /** What a section names to join it (`MnSettingsSection.group`). */
  readonly id?: string
  readonly label: string
  readonly items: readonly MnSettingsNavItem[]
}

export interface MnSettingsMetric {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly detail?: string | null
  readonly tone?: MnSettingsTone
}

export interface MnSettingsToggle {
  readonly id: string
  readonly label: string
  readonly description?: string | null
  readonly checked: boolean
  readonly disabled?: boolean
}

export interface MnSettingsOption {
  readonly value: string
  readonly label: string
}

export interface MnSettingsSelect {
  readonly id: string
  readonly label: string
  readonly description?: string | null
  readonly value: string
  readonly options: readonly MnSettingsOption[]
  readonly disabled?: boolean
}

export interface MnSettingsSecret {
  readonly id: string
  readonly label: string
  readonly description?: string | null
  readonly configured: boolean
  readonly provider?: string | null
  readonly disabled?: boolean
}

export interface MnSettingsJob {
  readonly id: string
  readonly label: string
  readonly status: MnSettingsJobStatus
  readonly detail?: string | null
  readonly progress?: number | null
  readonly actionLabel?: string | null
  readonly disabled?: boolean
  /** What a finished job left behind for good. Its state then does not read as a plain "Complete". */
  readonly losses?: readonly string[]
  /** What else the reader must know of the outcome. */
  readonly notes?: readonly string[]
  /** The engine's warnings: how many is said, and what they are stands under a fold. */
  readonly warnings?: readonly string[]
  /** What the engine said word for word, under the same fold; `detail` says it for the reader. */
  readonly engine?: string | null
  /** Where to go from here. */
  readonly link?: { readonly label: string; readonly href: string } | null
}

export interface MnSettingsAction {
  readonly id: string
  readonly label: string
  readonly description?: string | null
  readonly icon?: string | null
  readonly variant?: 'default' | 'danger'
  readonly disabled?: boolean
  /** A quieter way to do the same thing, offered in the same row (Graph Ops). */
  readonly secondary?: Omit<MnSettingsAction, 'secondary'>
}

export interface MnSettingsSection {
  readonly id: MnSettingsSectionId
  readonly title: string
  readonly description?: string | null
  /** For a section the page does not know: a group by its id (`integrations`), or the label of a new one. Absent: Other. */
  readonly group?: string | null
  /** For a section the page does not know: its glyph. */
  readonly icon?: string | null
  readonly wide?: boolean
  readonly metrics?: readonly MnSettingsMetric[]
  readonly toggles?: readonly MnSettingsToggle[]
  readonly selects?: readonly MnSettingsSelect[]
  readonly secrets?: readonly MnSettingsSecret[]
  readonly jobs?: readonly MnSettingsJob[]
  readonly actions?: readonly MnSettingsAction[]
  readonly notes?: readonly string[]
  /** Shell-owned content projected into the section without teaching this
   * backend-free settings workbench about a graph or transport. */
  readonly contentSlot?: string | null
}

export interface MnSettingsSectionChangeDetail {
  readonly sectionId: MnSettingsSectionId
}

export interface MnSettingsToggleChangeDetail {
  readonly sectionId: MnSettingsSectionId
  readonly settingId: string
  readonly checked: boolean
}

export interface MnSettingsSelectChangeDetail {
  readonly sectionId: MnSettingsSectionId
  readonly settingId: string
  readonly value: string
}

export interface MnSettingsActionDetail {
  readonly sectionId: MnSettingsSectionId
  readonly actionId: string
}

export interface MnSettingsSecretActionDetail {
  readonly sectionId: MnSettingsSectionId
  readonly secretId: string
  readonly action: 'configure' | 'delete'
}

export interface MnSettingsJobActionDetail {
  readonly sectionId: MnSettingsSectionId
  readonly jobId: string
}

const DEFAULT_NAV: readonly MnSettingsNavGroup[] = [
  {
    id: 'personal',
    get label() { return t('Personal') },
    items: [
      { id: 'account', get label() { return t('Account') }, icon: 'user' },
      { id: 'appearance', get label() { return t('Appearance') }, icon: 'eye' },
      { id: 'interface', get label() { return t('Interface') }, icon: 'panel-left' },
    ],
  },
  {
    id: 'plan',
    get label() { return t('Plan') },
    items: [
      { id: 'billing', get label() { return t('Billing') }, icon: 'wallet' },
      { id: 'usage', get label() { return t('Usage') }, icon: 'gauge' },
    ],
  },
  {
    id: 'workspace',
    get label() { return t('Workspace') },
    items: [
      { id: 'history', get label() { return t('Version History') }, icon: 'history' },
      { id: 'graph-ops', get label() { return t('Graph Ops') }, icon: 'graph' },
      { id: 'imports', get label() { return t('Imports') }, icon: 'upload' },
    ],
  },
  {
    id: 'integrations',
    get label() { return t('Integrations') },
    items: [
      { id: 'api-keys', get label() { return t('AI Provider Keys') }, icon: 'hash' },
      { id: 'api-mcp', get label() { return t('API & MCP') }, icon: 'link' },
      { id: 'local-ai', get label() { return t('Local AI') }, icon: 'bot' },
      { id: 'zotero', label: 'Zotero', icon: 'book-open' },
    ],
  },
  {
    id: 'agents',
    get label() { return t('Agents') },
    items: [
      { id: 'phanes', label: 'Phanes', icon: 'bot' },
    ],
  },
  {
    id: 'advanced',
    get label() { return t('Advanced') },
    items: [
      { id: 'experimental', get label() { return t('Experimental') }, icon: 'package' },
      { id: 'privacy', get label() { return t('Privacy') }, icon: 'settings' },
    ],
  },
]

const SECTION_COPY: Record<string, { readonly title: string; readonly description: string }> = {
  account: {
    get title() { return t('Account') },
    get description() { return t('Profile, authentication, and account state.') },
  },
  appearance: {
    get title() { return t('Appearance') },
    get description() { return t('Skin, theme, and reading posture preferences.') },
  },
  interface: {
    get title() { return t('Interface') },
    get description() { return t('Native window and local chrome behavior.') },
  },
  billing: {
    get title() { return t('Billing') },
    get description() { return t('Plan, subscription, and credit controls.') },
  },
  usage: {
    get title() { return t('Usage') },
    get description() { return t('Token, storage, and activity summaries.') },
  },
  history: {
    get title() { return t('History') },
    get description() { return t('Restore points, snapshots, and time travel controls.') },
  },
  'graph-ops': {
    get title() { return t('Graph Ops') },
    get description() { return t('Duplicate, export, import, and maintenance jobs.') },
  },
  imports: {
    get title() { return t('Imports') },
    get description() { return t('Obsidian, Notion, Roam, and media import workflows.') },
  },
  'api-keys': {
    get title() { return t('AI Provider Keys') },
    get description() { return t('Provider keys and hosted gateway credentials.') },
  },
  'api-mcp': {
    get title() { return t('API & MCP') },
    get description() { return t('Loopback API, MCP clients, and local access tokens.') },
  },
  'local-ai': {
    get title() { return t('Local AI') },
    get description() { return t('Semantic model, embedding index, Docling, and PDF pipeline runtime.') },
  },
  experimental: {
    get title() { return t('Experimental') },
    get description() { return t('Opt-in features and beta settings.') },
  },
  privacy: {
    get title() { return t('Privacy') },
    get description() { return t('Local data, retention, and telemetry controls.') },
  },
  phanes: {
    title: 'Phanes',
    get description() { return t('Agent presentation, top-level flows, and Discord ingestion policy.') },
  },
}

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim()
}

function clampPercent(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null
  return Math.max(0, Math.min(100, value))
}

function jobTone(status: string): MnSettingsTone {
  const normalized = status.toLowerCase()
  if (normalized === 'succeeded' || normalized === 'ready') return 'success'
  if (normalized === 'failed' || normalized === 'error') return 'danger'
  if (normalized === 'running' || normalized === 'queued') return 'accent'
  if (normalized === 'cancelled') return 'warning'
  // A Garden restart marks in-flight jobs JOB_INTERRUPTED: the worker died,
  // but the underlying operation's outcome is unknown — warn, don't alarm.
  if (normalized === 'interrupted') return 'warning'
  return 'neutral'
}

function jobStatusLabel(status: string): string {
  switch (status.trim().toLowerCase()) {
    case 'queued': return t('Queued')
    case 'running': return t('In progress')
    case 'succeeded': return t('Complete')
    case 'failed': return t('Failed')
    case 'cancelled':
    case 'canceled': return t('Cancelled')
    case 'interrupted': return t('Interrupted')
    case 'unknown': return t('Unknown')
    case 'ready': return t('Ready')
    case 'idle': return t('Idle')
    default: return status || t('Unknown')
  }
}

function noteTone(note: string): 'neutral' | 'warning' | 'danger' {
  const normalized = note.trim().toLowerCase()
  if (normalized.includes('failed') || normalized.includes('error')) return 'danger'
  if (normalized.includes('unavailable') || normalized.includes(' require')) return 'warning'
  return 'neutral'
}

@customElement('mn-settings-page')
export class MnSettingsPage extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: flex;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      color: var(--mn-color-text-primary, #25231f);
      background: var(--mn-color-surface-canvas, #f5f3ed);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    .root {
      display: flex;
      width: 100%;
      min-width: 0;
      min-height: 0;
      flex-direction: column;
      background-color: var(--mn-color-surface-canvas, #f5f3ed);
      background-image: var(--mn-atmosphere, none);
    }

    .header {
      display: flex;
      height: var(--mn-top-bar-height, 40px);
      min-height: var(--mn-top-bar-height, 40px);
      flex: 0 0 var(--mn-top-bar-height, 40px);
      align-items: center;
      justify-content: space-between;
      padding: 0 var(--mn-space-5, 20px);
      border-bottom: 1px solid var(--mn-top-bar-border, #cbd8c3);
      background: var(--mn-top-bar-bg, #eef3e9);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-chrome, none));
      box-sizing: border-box;
    }

    .brand {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      color: var(--mn-top-bar-text, #31472d);
    }

    .brand-title {
      margin: 0;
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-md, 15px);
      font-weight: 600;
    }

    .close {
      display: inline-flex;
      width: 32px;
      height: 32px;
      align-items: center;
      justify-content: center;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-top-bar-text-muted, #587451);
      cursor: pointer;
    }

    .close:hover {
      background: var(--mn-color-surface-hover, #dce7d5);
      color: var(--mn-top-bar-text, #31472d);
    }

    .layout {
      display: flex;
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
    }

    .sidebar {
      display: flex;
      width: 220px;
      flex: 0 0 220px;
      flex-direction: column;
      min-height: 0;
      border-right: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: var(--mn-color-surface-panel, #f7f5ef);
      box-sizing: border-box;
    }

    .nav {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: var(--mn-space-4, 16px) var(--mn-space-3, 12px);
      box-sizing: border-box;
    }

    .nav-group {
      margin: 0 0 var(--mn-space-4, 16px);
    }

    .nav-label {
      margin: 0 0 var(--mn-space-1, 4px);
      padding: var(--mn-space-1, 4px) var(--mn-space-3, 12px);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 0.7rem;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.05em);
      line-height: 1.2;
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .nav-item {
      display: flex;
      width: 100%;
      min-height: 33px;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 500;
      text-align: left;
      box-sizing: border-box;
      transition:
        color var(--mn-transition-fast, 120ms ease),
        background var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease);
    }

    .nav-item:hover:not(:disabled) {
      background: var(--mn-color-surface-hover, #eef3e9);
      color: var(--mn-color-text-primary, #31472d);
    }

    .nav-item[data-active='true'] {
      background: var(--mn-color-surface-accent-strong, #eef3e9);
      color: var(--mn-color-text-accent-strong, #31472d);
      font-weight: 600;
      box-shadow: inset 2px 0 0 var(--mn-color-border-accent, #587451);
    }

    .nav-item .mn-icon {
      opacity: 0.62;
    }

    .nav-item[data-active='true'] .mn-icon {
      color: var(--mn-color-text-accent, #587451);
      opacity: 1;
    }

    .nav-item:disabled {
      cursor: default;
      opacity: 0.5;
    }

    .nav-badge {
      margin-left: auto;
      padding: 1px 6px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: var(--mn-flat-control-radius, 999px);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 700;
    }

    .sidebar-footer {
      flex: 0 0 auto;
      padding: var(--mn-space-3, 12px);
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .back-button {
      display: flex;
      width: 100%;
      min-height: 34px;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-accent, #587451);
      cursor: pointer;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 500;
      text-align: left;
    }

    .back-button:hover {
      background: var(--mn-color-surface-hover, #eef3e9);
      color: var(--mn-color-text-accent-strong, #31472d);
    }

    .main {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 0;
      overflow: auto;
      padding: var(--mn-space-8, 32px) var(--mn-space-12, 48px);
      background: color-mix(in srgb, var(--mn-color-surface-canvas, #f5f3ed) 84%, transparent);
      box-sizing: border-box;
    }

    .content {
      max-width: 760px;
      margin: 0 auto;
    }

    .content[data-wide='true'] {
      max-width: 1200px;
    }

    .custom-content {
      display: block;
      min-width: 0;
    }

    .section-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-8, 32px);
      padding-bottom: var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .section-heading {
      min-width: 0;
    }

    .section-kicker {
      /* The navigation beside the page names the group. Only the strip it folds into hides those names. */
      display: none;
      margin: 0 0 var(--mn-space-2, 8px);
      color: var(--mn-color-text-accent, #587451);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 700;
      letter-spacing: var(--mn-flat-label-tracking, 0.09em);
      line-height: 1.2;
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .section-title {
      margin: 0 0 var(--mn-space-2, 8px);
      color: var(--mn-color-text-title, var(--mn-color-text-primary, #25231f));
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-3xl, 28px);
      font-weight: 650;
      letter-spacing: -0.035em;
      line-height: var(--mn-leading-tight, 1.2);
    }

    .section-description {
      max-width: 60ch;
      margin: 0;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-base, 15px);
      line-height: 1.6;
    }

    .metric-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-6, 24px);
    }

    .metric {
      min-width: 0;
      padding: var(--mn-space-5, 20px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-subtle, #e5e7eb));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-card, none));
      box-sizing: border-box;
    }

    .metric-label {
      color: var(--mn-color-text-tertiary, #6b7280);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 0.7rem;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.05em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .metric-value {
      margin-top: var(--mn-space-2, 8px);
      overflow: hidden;
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-xl, 20px);
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .metric-detail {
      margin-top: 4px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
    }

    .metric[data-tone='success'] { border-color: var(--mn-color-success, #16a34a); }
    .metric[data-tone='warning'] { border-color: var(--mn-color-warning, #d97706); }
    .metric[data-tone='danger'] { border-color: var(--mn-color-danger, #dc2626); }
    .metric[data-tone='accent'] { border-color: var(--mn-color-border-accent, #93c5fd); }

    .panel {
      margin-bottom: var(--mn-space-6, 24px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-subtle, #e5e7eb));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      overflow: hidden;
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-card, none));
    }

    .panel-heading {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--mn-space-4, 16px);
      padding: var(--mn-space-3, 12px) var(--mn-space-5, 20px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      background: color-mix(in srgb, var(--mn-color-surface-panel, #f7f5ef) 76%, transparent);
    }

    .panel-title {
      margin: 0;
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 650;
      line-height: 1.3;
    }

    .panel-caption {
      margin: 0;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
      text-align: right;
    }

    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--mn-space-4, 16px);
      align-items: center;
      min-height: 64px;
      padding: var(--mn-space-4, 16px) var(--mn-space-5, 20px);
      border-bottom: 1px solid var(--mn-color-rule, #e5e7eb);
      box-sizing: border-box;
    }

    .row:last-child {
      border-bottom: 0;
    }

    .row-main {
      min-width: 0;
    }

    .row-title {
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-base, 15px);
      font-weight: 600;
    }

    .row-description {
      margin-top: 3px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.4;
    }

    .toggle {
      position: relative;
      width: 42px;
      height: 24px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: 999px;
      background: var(--mn-color-surface-sunken, #f3f4f6);
      cursor: pointer;
      transition:
        background var(--mn-transition-fast, 120ms ease),
        border-color var(--mn-transition-fast, 120ms ease);
    }

    .toggle::after {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 18px;
      height: 18px;
      border-radius: 999px;
      background: var(--mn-color-surface-raised, #fff);
      box-shadow: var(--mn-shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.16));
      content: '';
      transition: transform var(--mn-transition-fast, 120ms ease);
    }

    .toggle[aria-pressed='true'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      background: var(--mn-color-accent, #2563eb);
    }

    .toggle[aria-pressed='true']::after {
      transform: translateX(18px);
    }

    .toggle:disabled {
      cursor: default;
      opacity: 0.45;
    }

    select {
      min-width: 180px;
      min-height: 34px;
      padding: 0 10px;
      border: 1px solid var(--mn-control-edge, var(--mn-color-border-subtle, #d1d5db));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-md, 6px));
      background: var(--mn-color-surface-raised, #fff);
      color: var(--mn-color-text-primary, #111827);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
    }

    .button {
      display: inline-flex;
      min-height: 32px;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 11px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-raised, #fff);
      color: var(--mn-color-text-secondary, #374151);
      cursor: pointer;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 600;
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-xs, none));
      transition:
        background var(--mn-transition-fast, 120ms ease),
        border-color var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease);
    }

    .button:hover:not(:disabled) {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111827);
    }

    .button[data-variant='danger'] {
      border-color: var(--mn-color-danger, #dc2626);
      color: var(--mn-color-danger, #dc2626);
    }

    .button:disabled {
      cursor: default;
      opacity: 0.48;
    }

    .secret-state,
    .job-state {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 22px;
      padding: 0 8px;
      border: 1px solid var(--mn-color-border-subtle, #d1d5db);
      border-radius: var(--mn-flat-control-radius, 999px);
      color: var(--mn-color-text-secondary, #374151);
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
    }

    .secret-state[data-tone='success'],
    .job-state[data-tone='success'] {
      border-color: var(--mn-color-success, #16a34a);
      color: var(--mn-color-success, #16a34a);
    }

    .job-state[data-tone='warning'] {
      border-color: var(--mn-color-warning, #d97706);
      color: var(--mn-color-warning, #d97706);
    }

    .job-state[data-tone='danger'] {
      border-color: var(--mn-color-danger, #dc2626);
      color: var(--mn-color-danger, #dc2626);
    }

    .job-state[data-tone='accent'] {
      border-color: var(--mn-color-border-accent, #93c5fd);
      color: var(--mn-color-text-accent, #1d4ed8);
    }

    .job-state[data-tone='accent'] .mn-icon {
      animation: settings-pulse 1.8s ease-in-out infinite;
    }

    @keyframes settings-pulse {
      0%, 100% { opacity: 0.5; }
      50% { opacity: 1; }
    }

    .row-actions {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--mn-space-2, 8px);
    }

    .progress {
      width: 150px;
      height: 6px;
      overflow: hidden;
      border-radius: var(--mn-flat-region-radius, 999px);
      background: var(--mn-color-surface-sunken, #f3f4f6);
    }

    .progress-bar {
      display: block;  /* a span: inline, it takes no width and the bar never fills */
      height: 100%;
      border-radius: inherit;
      background: var(--mn-color-accent, #2563eb);
    }

    .notes {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-2, 8px);
      margin-bottom: var(--mn-space-6, 24px);
    }

    .note {
      padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      border-left: 2px solid var(--mn-color-border-accent, #b7c9ad);
      background: var(--mn-color-surface-accent-subtle, #f8faf6);
      color: var(--mn-color-text-secondary, #4b5563);
      line-height: 1.45;
    }

    .note[data-tone='warning'] {
      border-left-color: var(--mn-color-warning, #a16207);
      background: color-mix(in srgb, var(--mn-color-warning, #a16207) 8%, var(--mn-color-surface-raised, #fffefa));
    }

    .note[data-tone='danger'] {
      border-left-color: var(--mn-color-danger, #b91c1c);
      background: color-mix(in srgb, var(--mn-color-danger, #b91c1c) 7%, var(--mn-color-surface-raised, #fffefa));
      color: var(--mn-color-danger, #991b1b);
    }

    .card-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-6, 24px);
    }

    .card-grid[data-columns='3'] {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .feature-card {
      display: flex;
      min-width: 0;
      min-height: 150px;
      flex-direction: column;
      padding: var(--mn-space-5, 20px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-default, #d7d7d2));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-card, none));
      box-sizing: border-box;
    }

    .feature-card[data-muted='true'] {
      opacity: 0.62;
    }

    .card-heading {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      margin: 0 0 var(--mn-space-2, 8px);
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-lg, 17px);
      font-weight: 600;
      line-height: 1.25;
    }

    .card-icon {
      display: inline-flex;
      color: var(--mn-color-text-accent, #587451);
    }

    .card-eyebrow,
    .field-label {
      margin-bottom: var(--mn-space-2, 8px);
      color: var(--mn-color-text-tertiary, #6b7280);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 0.7rem;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.05em);
      text-transform: var(--mn-flat-label-case, uppercase);
    }

    .card-copy {
      flex: 1 1 auto;
      margin: 0 0 var(--mn-space-4, 16px);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .card-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-2, 8px);
      margin-top: auto;
    }

    .identity-card {
      max-width: 540px;
      margin-bottom: var(--mn-space-6, 24px);
      padding: var(--mn-space-6, 24px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-default, #d7d7d2));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-card, none));
    }

    .identity-heading {
      display: flex;
      align-items: center;
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-3, 12px);
      padding-bottom: var(--mn-space-4, 16px);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .identity-mark {
      display: grid;
      width: 42px;
      height: 42px;
      flex: 0 0 42px;
      place-items: center;
      border: 1px solid var(--mn-color-border-accent, #b7c9ad);
      border-radius: 50%;
      background: var(--mn-color-surface-accent-subtle, #eef3e9);
      color: var(--mn-color-text-accent-strong, #31472d);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-lg, 17px);
      font-weight: 700;
      text-transform: uppercase;
    }

    .identity-kind {
      margin-top: 2px;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.35;
    }

    .identity-row {
      display: grid;
      grid-template-columns: 140px minmax(0, 1fr);
      gap: var(--mn-space-4, 16px);
      padding: var(--mn-space-3, 12px) 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .identity-row:last-child {
      border-bottom: 0;
    }

    .identity-value {
      min-width: 0;
      overflow-wrap: anywhere;
      color: var(--mn-color-text-primary, #25231f);
      font-size: var(--mn-text-base, 15px);
    }

    .inline-job {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--mn-space-4, 16px);
      align-items: center;
      margin-bottom: var(--mn-space-4, 16px);
      padding: var(--mn-space-4, 16px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-accent, #cbd8c3));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-accent-subtle, #f8faf6);
    }

    .inline-job .row-description {
      margin-top: var(--mn-space-1, 4px);
      /* A plain sentence, then the exact value on its own line. */
      white-space: pre-line;
      overflow-wrap: anywhere;
    }

    .job-report {
      grid-column: 1 / -1;
      min-width: 0;
      overflow-wrap: anywhere;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .job-report p {
      margin: 0;
    }

    .job-report p + p {
      margin-top: var(--mn-space-2, 8px);
    }

    /* Ink among the quiet notes: what is lost is not to be read past. */
    .job-loss {
      color: var(--mn-color-text-primary, #25231f);
      font-weight: 600;
    }

    .job-warnings-title {
      color: var(--mn-color-text-primary, #25231f);
      font-weight: 600;
    }

    .job-link {
      color: var(--mn-color-text-accent, #1d4ed8);
      text-underline-offset: 0.2em;
    }

    .job-warnings {
      display: grid;
      gap: var(--mn-space-2, 8px);
      margin: var(--mn-space-2, 8px) 0 0;
      padding: 0 0 0 var(--mn-space-4, 16px);
    }

    .job-engine {
      margin-top: var(--mn-space-2, 8px);
    }

    /* The engine's own line ends, in its words only: the markup around them has line ends too. */
    .job-engine-text,
    .job-warnings li {
      white-space: pre-line;
    }

    .job-engine summary {
      width: fit-content;
      padding: var(--mn-space-1, 4px) 0;
      cursor: pointer;
    }

    /* An operation's second way, and what it reports, under its own row. */
    .card-secondary {
      display: flex;
      flex-wrap: wrap;
      gap: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      align-items: center;
      justify-content: space-between;
      margin-top: var(--mn-space-4, 16px);
      padding-top: var(--mn-space-3, 12px);
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .card-secondary-copy {
      margin: 0;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    /* One card's report does not stretch its neighbours. */
    .card-grid:has(.graph-operation-card .inline-job) {
      align-items: start;
    }

    .graph-operation-card .inline-job {
      grid-template-columns: minmax(0, 1fr);
      margin: var(--mn-space-4, 16px) 0 0;
    }

    /* A question asked in the row it is about. */
    .confirm {
      display: grid;
      grid-column: 1 / -1;
      gap: var(--mn-space-2, 8px);
      margin-top: var(--mn-space-3, 12px);
      padding: var(--mn-space-3, 12px);
      border: 1px solid var(--mn-color-danger, #b91c1c);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-control, 6px));
      color: var(--mn-color-text-primary, #25231f);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .confirm p {
      margin: 0;
    }

    /* A name for what follows it. */
    .group-title {
      margin: 0 0 var(--mn-space-3, 12px);
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-lg, 17px);
      font-weight: 600;
    }

    .endpoint-list {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-6, 24px);
    }

    .endpoint-card {
      padding: var(--mn-space-5, 20px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-default, #d7d7d2));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-flat-region-shadow, var(--mn-shadow-card, none));
    }

    .endpoint-value {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-3, 12px);
    }

    .endpoint-value code {
      display: block;
      min-width: 0;
      flex: 1 1 auto;
      overflow-x: auto;
      padding: var(--mn-space-3, 12px);
      border: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-sunken, #f4f4f1);
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-xs, 12px);
      white-space: nowrap;
    }

    .provider-grid .feature-card,
    .runtime-grid .feature-card {
      min-height: 132px;
    }

    /* Local AI is an instrument ledger, not a dashboard of nested cards. */
    .local-ai-stack {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-8, 32px);
    }

    .local-ai-group {
      min-width: 0;
    }

    .local-ai-group-header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--mn-space-4, 16px);
      margin-bottom: var(--mn-space-3, 12px);
    }

    .local-ai-group-title {
      margin: 0;
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-lg, 17px);
      font-weight: 600;
      line-height: 1.3;
    }

    .local-ai-group-caption {
      margin: 0;
      color: var(--mn-color-text-tertiary, #6b7280);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.4;
    }

    .local-ai-ledger,
    .local-ai-list {
      border-top: 1px solid var(--mn-color-border-default, #d7d7d2);
      border-bottom: 1px solid var(--mn-color-border-default, #d7d7d2);
    }

    .local-ai-status-row,
    .local-ai-row {
      display: grid;
      grid-template-columns: 150px minmax(0, 1fr) auto;
      gap: var(--mn-space-4, 16px);
      align-items: center;
      min-height: 60px;
      padding: var(--mn-space-3, 12px) 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      box-sizing: border-box;
    }

    .local-ai-status-row:last-child,
    .local-ai-row:last-child {
      border-bottom: 0;
    }

    .local-ai-status-label {
      color: var(--mn-color-text-secondary, #4b5563);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 600;
    }

    .local-ai-status-main,
    .local-ai-row-main {
      min-width: 0;
    }

    .local-ai-status-value,
    .local-ai-row-title {
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-base, 15px);
      font-weight: 600;
      line-height: 1.35;
    }

    .local-ai-status-detail,
    .local-ai-row-copy {
      margin-top: 2px;
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.45;
      overflow-wrap: anywhere;
      white-space: pre-line;
    }

    .local-ai-status-mark {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--mn-color-text-muted, #9ca3af);
    }

    .local-ai-status-mark[data-tone='success'] { background: var(--mn-color-success, #376d57); }
    .local-ai-status-mark[data-tone='warning'] { background: var(--mn-color-warning, #a16207); }
    .local-ai-status-mark[data-tone='danger'] { background: var(--mn-color-danger, #b91c1c); }
    .local-ai-status-mark[data-tone='accent'] { background: var(--mn-color-accent, #376d57); }

    .local-ai-row-control {
      display: flex;
      min-width: 180px;
      align-items: center;
      justify-content: flex-end;
    }

    .local-ai-row-control select {
      width: min(260px, 100%);
    }

    .local-ai-row[data-muted='true'] {
      opacity: 0.58;
    }

    .local-ai-diagnostics {
      border-top: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .local-ai-diagnostics summary {
      display: flex;
      min-height: 44px;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-3, 12px);
      color: var(--mn-color-text-secondary, #4b5563);
      cursor: pointer;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 600;
      list-style: none;
    }

    .local-ai-diagnostics summary::-webkit-details-marker {
      display: none;
    }

    .local-ai-diagnostics-count {
      color: var(--mn-color-text-tertiary, #6b7280);
      font-weight: 400;
    }

    .local-ai-diagnostics-list {
      display: grid;
      gap: var(--mn-space-3, 12px);
      margin: 0;
      padding: 0 0 var(--mn-space-4, 16px) var(--mn-space-5, 20px);
      color: var(--mn-color-text-secondary, #4b5563);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .local-ai-diagnostics .note {
      padding: 0;
      border: 0;
      background: transparent;
    }

    .feature-toggle-card {
      min-height: 132px;
    }

    .feature-toggle-card .card-heading {
      justify-content: space-between;
    }

    .history-summary {
      margin-bottom: var(--mn-space-5, 20px);
    }

    .history-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--mn-space-2, 8px);
      margin-bottom: var(--mn-space-5, 20px);
    }

    .timeline {
      position: relative;
      margin: 0 0 var(--mn-space-6, 24px);
      padding-left: 25px;
    }

    .timeline::before {
      position: absolute;
      top: 10px;
      bottom: 10px;
      left: 6px;
      width: 1px;
      background: var(--mn-color-border-default, #d7d7d2);
      content: '';
    }

    .timeline-row {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--mn-space-4, 16px);
      align-items: center;
      padding: var(--mn-space-4, 16px) 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
    }

    .timeline-row::before {
      position: absolute;
      top: 23px;
      left: -23px;
      width: 9px;
      height: 9px;
      border: 2px solid var(--mn-color-primary-500, #6f8e67);
      border-radius: 999px;
      background: var(--mn-color-surface-base, #fff);
      content: '';
      box-sizing: border-box;
    }

    .timeline-row:last-child {
      border-bottom: 0;
    }

    .context-card {
      margin-bottom: var(--mn-space-5, 20px);
      padding: var(--mn-space-5, 20px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-accent, #cbd8c3));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-accent-subtle, #f8faf6);
    }

    .context-card .metric-grid,
    .context-card .notes {
      margin-bottom: 0;
    }

    .context-card .metric {
      padding: var(--mn-space-3, 12px);
      border: 0;
    }

    .state {
      display: grid;
      min-height: 260px;
      align-content: center;
    }

    .capability-state {
      display: grid;
      min-height: 128px;
      place-items: center;
      margin-bottom: var(--mn-space-6, 24px);
      padding: var(--mn-space-6, 24px);
      border: var(--mn-flat-region-border, 1px dashed var(--mn-color-border-default, #d7d7d2));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: color-mix(in srgb, var(--mn-color-surface-raised, #fffefa) 68%, transparent);
      color: var(--mn-color-text-secondary, #4b5563);
      text-align: center;
      box-sizing: border-box;
    }

    .capability-state-icon {
      display: grid;
      width: 34px;
      height: 34px;
      margin-bottom: var(--mn-space-2, 8px);
      place-items: center;
      border-radius: 50%;
      background: var(--mn-color-surface-accent-subtle, #eef3e9);
      color: var(--mn-color-text-accent, #587451);
    }

    .capability-state-title {
      margin: 0;
      color: var(--mn-color-text-primary, #25231f);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: var(--mn-text-base, 15px);
      font-weight: 650;
    }

    .capability-state-copy {
      max-width: 48ch;
      margin: var(--mn-space-1, 4px) 0 0;
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.5;
    }

    .state-action {
      margin-top: var(--mn-space-3, 12px);
    }

    .status-banner {
      display: flex;
      max-width: 760px;
      min-height: 38px;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      margin: 0 auto var(--mn-space-4, 16px);
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-accent, #b7c9ad));
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-surface-accent-subtle, #f8faf6);
      color: var(--mn-color-text-secondary, #4b5563);
      box-sizing: border-box;
    }

    .status-banner[data-tone='loading'] .mn-icon {
      animation: status-spin 1.1s linear infinite;
    }

    .status-banner[data-tone='danger'] {
      border-color: var(--mn-color-danger, #b91c1c);
      background: color-mix(in srgb, var(--mn-color-danger, #b91c1c) 7%, var(--mn-color-surface-raised, #fffefa));
      color: var(--mn-color-danger, #991b1b);
    }

    .status-banner .button {
      margin-left: auto;
    }

    @keyframes status-spin {
      to { transform: rotate(360deg); }
    }

    /* An outline and not a shadow: a skin that gives a control its own shadow would take the ring away. */
    button:focus-visible,
    a:focus-visible,
    select:focus-visible,
    summary:focus-visible,
    input:focus-visible,
    textarea:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, currentColor);
      outline-offset: 2px;
    }

    /* 98 treats Settings as a real control-panel window: the chrome and
       grouped regions are raised, form wells are sunken, and the selected
       navigation row uses the system selection color. */
    :host(${BEVELLED}) .header {
      border: 2px solid var(--mn-98-face, #c0c0c0);
      border-bottom-color: var(--mn-98-dark, #000);
      background: var(--mn-top-bar-bg);
      background-color: var(--mn-98-caption, #000080);
      color: var(--mn-top-bar-text, #fff);
      box-shadow: none;
    }
    :host(${BEVELLED}) .root,
    :host(${BEVELLED}) .main,
    :host(${BEVELLED}) .content {
      background: var(--mn-98-settings-bg, var(--mn-98-face, #c0c0c0));
    }
    :host(${BEVELLED}) .brand-title,
    :host(${BEVELLED}) .brand-subtitle {
      color: var(--mn-top-bar-text, #fff);
    }
    :host(${BEVELLED}) .close {
      border: 0;
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) .close:active {
      box-shadow: var(--mn-98-sunken);
      transform: translate(1px, 1px);
    }
    :host(${BEVELLED}) .sidebar {
      background: var(--mn-98-face, #c0c0c0);
      border-right: 2px groove var(--mn-98-face, #c0c0c0);
    }
    :host(${BEVELLED}) .nav-item,
    :host(${BEVELLED}) .back-button,
    :host(${BEVELLED}) .button,
    :host(${BEVELLED}) select {
      border: 0;
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) .nav-item[data-active='true'] {
      background: var(--mn-98-selection, #000080);
      color: var(--mn-98-selection-text, #fff);
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) .button:active:not(:disabled),
    :host(${BEVELLED}) .back-button:active {
      box-shadow: var(--mn-98-sunken);
      transform: translate(1px, 1px);
    }
    :host(${BEVELLED}) select {
      background-color: var(--mn-color-surface-sunken, #fff);
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) :is(
      .panel,
      .metric,
      .feature-card,
      .identity-card,
      .inline-job,
      .endpoint-card,
      .context-card,
      .local-ai-ledger,
      .local-ai-list,
      .local-ai-diagnostics,
      .capability-state,
      .status-banner
    ) {
      border: 0;
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) :is(.panel-heading, .note, .identity-mark, .capability-state-icon) {
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
    }
    :host(${BEVELLED}) .toggle,
    :host(${BEVELLED}) .progress {
      border-radius: 0;
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) .toggle::after {
      border-radius: 0;
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) .toggle[aria-pressed='true'] {
      background: var(--mn-98-selection, #000080);
    }
    :host(${BEVELLED}) :is(.secret-state, .job-state, .nav-badge) {
      border-radius: 0;
      background: var(--mn-98-face, #c0c0c0);
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) :is(.section-header, .row, .panel-heading, .identity-row, .timeline-row) {
      border-color: var(--mn-98-shadow, #808080);
    }
    :host(${BEVELLED}) button:focus-visible,
    :host(${BEVELLED}) select:focus-visible,
    :host(${BEVELLED}) summary:focus-visible,
    :host(${BEVELLED}) input:focus-visible,
    :host(${BEVELLED}) textarea:focus-visible {
      outline: 1px dotted currentColor;
      outline-offset: -4px;
      box-shadow: var(--mn-focus-ring), var(--mn-98-raised);
    }
    :host(${BEVELLED}) :is(input, textarea) {
      border: 0;
      border-radius: 0;
      background: var(--mn-color-surface-sunken);
      color: var(--mn-color-text-primary);
      box-shadow: var(--mn-98-sunken);
    }

    :host([data-skin='glass']) .header {
      border: 1px solid var(--mn-top-bar-border);
      border-top-color: rgba(255, 255, 255, 0.82);
      background: var(--mn-top-bar-bg);
      color: var(--mn-top-bar-text);
      box-shadow: var(--mn-shadow-chrome);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .root,
    :host([data-skin='glass']) .layout,
    :host([data-skin='glass']) .main,
    :host([data-skin='glass']) .content,
    :host([data-skin='glass']) .sidebar {
      background: var(--mn-color-surface-panel);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .brand-title,
    :host([data-skin='glass']) .brand-subtitle {
      color: var(--mn-top-bar-text);
    }
    :host([data-skin='glass']) .sidebar {
      border-right-color: var(--mn-color-border-default);
      box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.42);
    }
    :host([data-skin='glass']) .nav-item,
    :host([data-skin='glass']) .back-button,
    :host([data-skin='glass']) .button,
    :host([data-skin='glass']) select,
    :host([data-skin='glass']) .close {
      border: var(--mn-control-border);
      background: var(--mn-control-background);
      color: var(--mn-color-text-primary);
      box-shadow: var(--mn-control-shadow);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .nav-item[data-active='true'],
    :host([data-skin='glass']) .button:active:not(:disabled),
    :host([data-skin='glass']) .back-button:active {
      background: var(--mn-control-background-active);
      box-shadow: var(--mn-control-shadow-active);
    }
    :host([data-skin='glass']) :is(
      .panel,
      .metric,
      .feature-card,
      .identity-card,
      .inline-job,
      .endpoint-card,
      .context-card,
      .local-ai-ledger,
      .local-ai-list,
      .local-ai-diagnostics,
      .capability-state,
      .status-banner
    ) {
      border: var(--mn-control-border);
      background: var(--mn-color-surface-raised);
      box-shadow: var(--mn-shadow-card);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) :is(input, textarea, select, .toggle, .progress) {
      border: var(--mn-control-border);
      background: var(--mn-color-surface-sunken);
      color: var(--mn-color-text-primary);
      box-shadow: var(--mn-control-shadow-active);
    }
    :host([data-skin='glass']) :is(.panel-heading, .note, .identity-mark, .capability-state-icon) {
      background: color-mix(in srgb, var(--mn-color-surface-raised) 68%, transparent);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) :is(.secret-state, .job-state, .nav-badge) {
      border: var(--mn-control-border);
      background: color-mix(in srgb, var(--mn-color-surface-raised) 72%, transparent);
      box-shadow: var(--mn-control-shadow);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }

    /* ── GARDEN: Settings in the Sophia-button language ─────────────────────
       Garden only (the host mirrors "[data-skin] absent" or garden). Content
       sits on OPAQUE cards; the only material effects are the lit capsule
       controls and the fern orb, both on solid surfaces (never glass on
       glass, never glass under text). Every colour is a token from
       tokens/css/material-garden.css, so dark mode and the reduced-
       transparency / more-contrast fallbacks come from one place. */
    :host(:is(:not([data-skin]), [data-skin='garden'])) .header {
      padding-inline: var(--mn-space-6, 24px) var(--mn-space-4, 16px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .brand {
      gap: 10px;
    }
    .brand-orb,
    .section-mark {
      display: none;
    }
    .brand-glyph {
      display: inline-flex;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .brand-glyph {
      display: none;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) :is(.brand-orb, .section-mark) {
      display: inline-grid;
      place-items: center;
      flex: 0 0 auto;
      border-radius: 50%;
      background: var(--mn-garden-orb, var(--mn-color-accent));
      color: var(--mn-garden-orb-mark, var(--mn-color-text-on-accent));
      box-shadow: var(--mn-garden-orb-shadow, none);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .brand-orb {
      width: 26px;
      height: 26px;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-mark {
      width: 44px;
      height: 44px;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .brand-title {
      font-size: var(--mn-text-lg, 18px);
      letter-spacing: -0.01em;
    }

    /* Capsule controls: close, nav, back, buttons. Concentric with the
       20px card radius (card 20 − row inset 8 ≈ 12 for fields). */
    :host(:is(:not([data-skin]), [data-skin='garden'])) :is(.close, .button, .back-button) {
      border: 1px solid var(--mn-garden-control-edge, var(--mn-color-border-subtle));
      border-radius: var(--mn-radius-full, 999px);
      background: var(--mn-garden-control-bg, var(--mn-color-surface-raised));
      color: var(--mn-garden-control-text, var(--mn-color-text-primary));
      box-shadow: var(--mn-garden-control-shadow, none);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .close {
      width: 32px;
      height: 32px;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .button {
      min-height: 32px;
      padding: 0 14px;
      font-size: var(--mn-text-sm, 13px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) :is(.close, .button, .back-button):hover:not(:disabled) {
      background: var(--mn-garden-control-bg-hover, var(--mn-color-surface-hover));
      color: var(--mn-garden-control-text, var(--mn-color-text-primary));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) :is(.close, .button, .back-button):active:not(:disabled) {
      background: var(--mn-garden-control-bg-active, var(--mn-color-surface-active));
      box-shadow: var(--mn-garden-control-shadow-active, none);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .button[data-variant='danger'] {
      border-color: var(--mn-color-danger-border, currentColor);
      color: var(--mn-color-text-danger, var(--mn-color-danger));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .button[data-variant='danger']:hover:not(:disabled) {
      background: var(--mn-color-danger-surface, var(--mn-color-surface-hover));
      color: var(--mn-color-text-danger, var(--mn-color-danger));
    }

    /* Section navigation: a quiet rail of capsules; the current section wears
       the lit control material instead of the old inset stripe. */
    :host(:is(:not([data-skin]), [data-skin='garden'])) .sidebar {
      width: 244px;
      flex-basis: 244px;
      border-right-color: var(--mn-color-rule, var(--mn-color-border-subtle));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav {
      padding: var(--mn-space-5, 20px) var(--mn-space-3, 12px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-group {
      margin-bottom: var(--mn-space-5, 20px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-label {
      padding-inline: 14px;
      color: var(--mn-color-text-muted, #67625b);
      letter-spacing: 0.08em;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-item {
      min-height: 36px;
      margin-bottom: 2px;
      padding: 0 14px 0 12px;
      border: 1px solid transparent;
      border-radius: var(--mn-radius-full, 999px);
      font-size: var(--mn-text-sm, 13px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-item:hover:not(:disabled) {
      background: var(--mn-color-interactive-hover, var(--mn-color-surface-hover));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-item[data-active='true'] {
      border-color: var(--mn-garden-control-edge, var(--mn-color-border-subtle));
      background: var(--mn-garden-control-bg, var(--mn-color-surface-raised));
      color: var(--mn-garden-control-text, var(--mn-color-text-primary));
      box-shadow: var(--mn-garden-control-shadow, none);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-item .mn-icon {
      opacity: 0.8;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .sidebar-footer {
      padding: var(--mn-space-3, 12px) var(--mn-space-3, 12px) var(--mn-space-4, 16px);
      border-top-color: var(--mn-color-rule, var(--mn-color-border-subtle));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .back-button {
      justify-content: center;
      font-weight: 600;
    }

    /* Content: opaque cards on the canvas, generous rhythm. */
    :host(:is(:not([data-skin]), [data-skin='garden'])) .main {
      padding: var(--mn-space-10, 40px) var(--mn-space-12, 48px) var(--mn-space-16, 64px);
      background: transparent;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .content {
      max-width: 800px;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-header {
      align-items: center;
      margin-bottom: var(--mn-space-7, 28px);
      padding-bottom: 0;
      border-bottom: 0;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-heading {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: var(--mn-space-4, 16px);
      align-items: center;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-mark {
      grid-row: 1;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-kicker {
      margin-bottom: 4px;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-title {
      margin-bottom: 0;
      font-size: var(--mn-text-3xl, 30px);
      letter-spacing: -0.025em;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .section-description {
      grid-column: 1 / -1;
      margin-top: var(--mn-space-4, 16px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) :is(.panel, .metric, .feature-card, .identity-card) {
      border-color: var(--mn-garden-card-edge, var(--mn-color-border-subtle));
      border-radius: 18px;
      background: var(--mn-color-surface-raised, #fffefa);
      box-shadow: var(--mn-garden-card-shadow, var(--mn-shadow-card));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .panel {
      margin-bottom: var(--mn-space-6, 24px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .panel-heading {
      align-items: center;
      padding: var(--mn-space-4, 16px) var(--mn-space-6, 24px) var(--mn-space-3, 12px);
      border-bottom-color: var(--mn-color-rule, var(--mn-color-border-subtle));
      background: transparent;
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .panel-title {
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-md, 16px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .row {
      padding: var(--mn-space-4, 16px) var(--mn-space-6, 24px);
      border-bottom-color: var(--mn-color-rule, var(--mn-color-border-subtle));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .row-description {
      margin-top: 4px;
      font-size: var(--mn-text-sm, 13px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .note {
      border: 1px solid var(--mn-garden-card-edge, var(--mn-color-border-subtle));
      border-left: 3px solid var(--mn-color-border-accent, #326f4c);
      border-radius: 12px;
    }

    /* Fields and switches. */
    :host(:is(:not([data-skin]), [data-skin='garden'])) select {
      min-height: 34px;
      padding: 0 12px;
      border-color: var(--mn-color-border-strong, #cbc5ba);
      border-radius: 12px;
      background-color: var(--mn-color-surface-raised, #fffefa);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .toggle {
      width: 44px;
      height: 26px;
      border-color: var(--mn-garden-track-edge, var(--mn-color-border-strong));
      background: var(--mn-garden-track-off, var(--mn-color-surface-sunken));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .toggle::after {
      top: 2px;
      left: 2px;
      width: 20px;
      height: 20px;
      background: #ffffff;
      box-shadow: 0 0 0 1px rgb(0 0 0 / 0.10), 0 1px 0 rgb(0 0 0 / 0.14);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .toggle[aria-pressed='true'] {
      border-color: var(--mn-color-accent-active, #1e4530);
      background: var(--mn-garden-track-on, var(--mn-color-accent));
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .toggle[aria-pressed='true']::after {
      transform: translateX(18px);
    }
    :host(:is(:not([data-skin]), [data-skin='garden'])) .progress-bar {
      background: var(--mn-color-accent, #326f4c);
    }

    /* ── SOPHIA: ruled lists, not cards ─────────────────────────────────────
       The flat tokens above take the frames, corners and shadows away. What is
       left here is what a token cannot say: a card laid out as a row, and which
       control leads. Everything starts at the page's left edge and ends at its
       right one, and hairlines part the rows. */
    :host([data-skin='emporium']) .content {
      --sophia-hair: 1px solid var(--mn-color-border-subtle);
    }

    :host([data-skin='emporium']) .nav-item[data-active='true'] {
      border-radius: 0 var(--mn-flat-control-radius) var(--mn-flat-control-radius) 0;
    }
    :host([data-skin='emporium']) .section-kicker {
      color: var(--mn-color-text-tertiary);
      font-weight: 500;
    }
    :host([data-skin='emporium']) select {
      text-overflow: ellipsis;
    }

    /* Panels: a heading, one rule under it, rows. */
    :host([data-skin='emporium']) .panel {
      margin-bottom: var(--mn-space-10, 40px);
      overflow: visible;
      background: transparent;
    }
    :host([data-skin='emporium']) .panel-heading {
      padding: 0 0 var(--mn-space-2, 8px);
      border-bottom-color: var(--mn-color-border-default);
      background: transparent;
    }
    :host([data-skin='emporium']) .panel-title {
      font-size: var(--mn-text-lg, 17px);
      font-weight: 600;
    }
    :host([data-skin='emporium']) .row {
      padding-inline: 0;
    }
    :host([data-skin='emporium']) .row-title {
      font-weight: 500;
    }

    /* A list that opens the page hangs from the rule under the page's title. */
    :host([data-skin='emporium']) .section-header:has(+ :is(.metric-grid, .history-summary, .card-grid, .identity-card, .endpoint-list, .capability-state)),
    :host([data-skin='emporium']) .section-header:has(+ .job-live:empty + .job-live:empty + .card-grid) {
      margin-bottom: 0;
    }

    /* Figures: the label at the left, the value at the right. */
    :host([data-skin='emporium']) .metric-grid {
      display: block;
    }
    :host([data-skin='emporium']) .metric {
      display: grid;
      grid-template-columns: minmax(0, 1fr) fit-content(70%);  /* a long figure wraps; its label keeps its place */
      column-gap: var(--mn-space-6, 24px);
      align-items: baseline;
      padding: var(--mn-space-3, 12px) 0;
      background: transparent;
    }
    :host([data-skin='emporium']) .metric:not(:last-child) {
      border-bottom: var(--sophia-hair);
    }
    :host([data-skin='emporium']) .metric-label {
      color: var(--mn-color-text-secondary);
      font-size: var(--mn-text-sm, 13px);
      font-weight: 500;
    }
    :host([data-skin='emporium']) .metric-value {
      margin-top: 0;
      overflow: visible;
      overflow-wrap: anywhere;
      font-size: var(--mn-text-base, 15px);
      font-weight: 500;
      text-align: right;
      white-space: normal;
    }
    :host([data-skin='emporium']) .metric-detail {
      grid-column: 1 / -1;
    }
    /* The frame carried the tone; now the value does. */
    :host([data-skin='emporium']) .metric[data-tone='warning'] .metric-value {
      color: var(--mn-color-text-warning);
    }
    :host([data-skin='emporium']) .metric[data-tone='danger'] .metric-value {
      color: var(--mn-color-text-danger);
    }

    /* Cards become rows: the name, its kind beside it, what it does, and its control at the right. */
    :host([data-skin='emporium']) .card-grid {
      display: block;
    }
    :host([data-skin='emporium']) .feature-card {
      position: relative;
      display: grid;
      min-height: 64px;
      grid-template-columns: fit-content(60%) minmax(0, 1fr) auto;
      column-gap: var(--mn-space-3, 12px);
      align-items: baseline;
      align-content: center;
      padding: var(--mn-space-4, 16px) 0;
      background: transparent;
    }
    :host([data-skin='emporium']) .feature-card:not(:last-child) {
      border-bottom: var(--sophia-hair);
    }
    :host([data-skin='emporium']) .card-heading {
      grid-area: 1 / 1;
      margin: 0;
      font-size: var(--mn-text-base, 15px);
      font-weight: 500;
    }
    :host([data-skin='emporium']) .card-icon {
      display: none;
    }
    :host([data-skin='emporium']) .card-eyebrow {
      grid-area: 1 / 2;
      margin: 0;
      font-size: var(--mn-text-xs, 12px);
      font-weight: 400;
    }
    :host([data-skin='emporium']) .card-copy {
      grid-area: 2 / 1 / auto / span 2;
      margin: 3px 0 0;
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.4;
    }
    :host([data-skin='emporium']) .card-footer {
      grid-area: 1 / 3 / span 2;
      align-self: center;
      justify-content: flex-end;
      margin: 0 0 0 var(--mn-space-3, 12px);
    }
    :host([data-skin='emporium']) .feature-card:has(.card-copy:empty) {
      align-items: center;
    }
    :host([data-skin='emporium']) .feature-card:has(.card-copy:empty) .card-footer {
      grid-row: 1;
    }
    :host([data-skin='emporium']) .card-copy:empty {
      display: none;
    }
    :host([data-skin='emporium']) .card-secondary {
      grid-column: 1 / -1;
      margin-top: var(--mn-space-1, 4px);
      padding: 0;
      border: 0;
    }
    :host([data-skin='emporium']) .job-live:not(:empty) ~ .card-secondary {
      margin-top: var(--mn-space-4, 16px);
    }
    :host([data-skin='emporium']) .card-secondary .button:disabled {
      text-decoration-style: dashed;
    }
    :host([data-skin='emporium']) .card-secondary-copy {
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.4;
    }
    :host([data-skin='emporium']) .card-secondary .button {
      background: transparent;
      color: var(--mn-flat-quiet);
    }
    :host([data-skin='emporium']) .card-secondary .button:is(:hover, :focus-visible):not(:disabled) {
      background: var(--mn-color-surface-hover);
      color: var(--mn-color-text-primary);
    }
    :host([data-skin='emporium']) .graph-operation-card .job-live {
      grid-column: 1 / -1;
    }
    :host([data-skin='emporium']) .graph-operation-card .inline-job {
      grid-template-columns: minmax(0, 1fr) auto;
      margin: var(--mn-space-4, 16px) 0 0;
    }
    /* The switch sits inside its heading; the row wants it at the far right. */
    :host([data-skin='emporium']) .feature-toggle-card {
      padding-right: 66px;
    }
    :host([data-skin='emporium']) .feature-toggle-card .toggle {
      position: absolute;
      top: calc(50% - 12px);
      right: 0;
    }
    /* What cannot be used now is faint, and still readable. */
    :host([data-skin='emporium']) :is(.feature-card, .local-ai-row)[data-muted='true'] {
      opacity: 1;
    }
    :host([data-skin='emporium']) .feature-card[data-muted='true'] :is(.card-heading, .card-copy, .secret-state),
    :host([data-skin='emporium']) .local-ai-row[data-muted='true'] :is(.local-ai-status-label, .local-ai-row-copy) {
      color: var(--mn-flat-quiet);
    }

    /* A control that is off for now is a dashed frame with no ground; its words stay readable. */
    :host([data-skin='emporium']) :is(.button, select, .toggle):disabled,
    :host([data-skin='emporium']) [data-action-id='create-restore-point'] .button:disabled {
      border: 1px dashed var(--mn-control-edge);
      background-color: transparent;
      color: var(--mn-flat-quiet);
      opacity: 1;
    }

    /* What another part of the app puts on this page: a heading that follows needs its space. */
    :host([data-skin='emporium']) .custom-content,
    :host([data-skin='emporium']) ::slotted([slot='api-key-manager']) {
      margin-bottom: var(--mn-space-10, 40px);
    }

    /* Account. */
    :host([data-skin='emporium']) .identity-card {
      max-width: none;
      padding: 0;
      background: transparent;
    }
    :host([data-skin='emporium']) .identity-heading {
      margin-bottom: 0;
      padding: var(--mn-space-4, 16px) 0;
    }
    :host([data-skin='emporium']) .identity-mark {
      background: transparent;
      font-weight: 500;
    }
    :host([data-skin='emporium']) .identity-row {
      align-items: baseline;
    }
    :host([data-skin='emporium']) .field-label {
      font-size: var(--mn-text-xs, 12px);
      font-weight: 500;
    }
    :host([data-skin='emporium']) .identity-row .field-label {
      margin-bottom: 0;
    }

    /* What else is known of the account goes on as more rows of the same list. */
    :host([data-skin='emporium']) .identity-card:has(+ .metric-grid) {
      margin-bottom: 0;
      border-bottom: var(--sophia-hair);
    }
    :host([data-skin='emporium']) .identity-card + .metric-grid .metric {
      grid-template-columns: 140px minmax(0, 1fr);
      column-gap: var(--mn-space-4, 16px);
    }
    :host([data-skin='emporium']) .identity-card + .metric-grid .metric-label {
      color: var(--mn-color-text-tertiary);
      font-size: var(--mn-text-xs, 12px);
    }
    :host([data-skin='emporium']) .identity-card + .metric-grid .metric-value {
      font-weight: 400;
      text-align: left;
    }
    :host([data-skin='emporium']) .identity-card + .metric-grid .metric-detail {
      grid-column: 2;
    }

    /* The graph's own figures, under their name. */
    :host([data-skin='emporium']) .context-card {
      margin-bottom: var(--mn-space-6, 24px);
      padding: 0;
      background: transparent;
    }
    :host([data-skin='emporium']) .context-card + .card-grid {
      border-top: 1px solid var(--mn-color-border-default);
    }
    :host([data-skin='emporium']) .context-card > .card-eyebrow {
      padding-bottom: var(--mn-space-2, 8px);
      border-bottom: 1px solid var(--mn-color-border-default);
      color: var(--mn-color-text-primary);
      font-size: var(--mn-text-lg, 17px);
      font-weight: 600;
    }
    :host([data-skin='emporium']) .context-card .metric {
      padding: var(--mn-space-3, 12px) 0;
    }

    /* Endpoints. */
    :host([data-skin='emporium']) .endpoint-list {
      gap: 0;
    }
    :host([data-skin='emporium']) .endpoint-card {
      padding: var(--mn-space-4, 16px) 0;
      background: transparent;
    }
    :host([data-skin='emporium']) .endpoint-card:not(:last-child) {
      border-bottom: var(--sophia-hair);
    }
    :host([data-skin='emporium']) .endpoint-value code {
      padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      background: var(--mn-color-surface-code);
    }

    /* What the app reports: a rule at the left, no ground. */
    :host([data-skin='emporium']) :is(.inline-job, .status-banner) {
      padding: var(--mn-space-1, 4px) 0 var(--mn-space-1, 4px) var(--mn-space-4, 16px);
      border-left: 2px solid var(--mn-color-border-accent);
      background: transparent;
    }
    :host([data-skin='emporium']) .inline-job {
      margin-block: var(--mn-space-5, 20px);
    }
    :host([data-skin='emporium']) .status-banner[data-tone='danger'] {
      border-left-color: var(--mn-color-danger);
    }
    /* The rule is ink while the work goes on, and a hairline once it is over. */
    :host([data-skin='emporium']) .inline-job:not([data-status='running'], [data-status='queued']) {
      border-left: var(--sophia-hair);
    }
    :host([data-skin='emporium']) .inline-job .job-state {
      align-self: start;
    }
    /* The word says how it ended. Red is for a failure; the rest is ink, and a full bar would say it again. */
    :host([data-skin='emporium']) .job-state:where(:not([data-tone='danger'])) {
      border-color: var(--mn-control-edge);
      color: var(--mn-color-text-primary);
    }
    :host([data-skin='emporium']) [data-status='succeeded'] .progress {
      display: none;
    }
    :host([data-skin='emporium']) .job-link {
      color: var(--mn-color-text-primary);
    }
    :host([data-skin='emporium']) .note {
      padding-block: var(--mn-space-1, 4px);
      background: transparent;
    }
    :host([data-skin='emporium']) .progress {
      height: 3px;
      background: var(--mn-color-border-default);
    }

    /* History: the rules part the points; the rail beside them said it again. */
    :host([data-skin='emporium']) .timeline {
      padding-left: 0;
      border-top: 1px solid var(--mn-color-border-default);
    }
    :host([data-skin='emporium']) .timeline::before,
    :host([data-skin='emporium']) .timeline-row::before {
      content: none;
    }

    /* Nothing here: a sentence on the page's own left edge, under one rule. */
    :host([data-skin='emporium']) .capability-state {
      min-height: 0;
      place-items: start;
      padding: var(--mn-space-5, 20px) 0;
      border-top: 1px solid var(--mn-color-border-default);
      background: transparent;
      text-align: left;
    }
    :host([data-skin='emporium']) .section-header + .capability-state {
      border-top: 0;
    }
    :host([data-skin='emporium']) .capability-state > div {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      column-gap: var(--mn-space-3, 12px);
      align-items: center;
    }
    :host([data-skin='emporium']) .capability-state-icon {
      width: auto;
      height: auto;
      margin: 0;
      border-radius: 0;
      background: transparent;
      color: var(--mn-color-text-tertiary);
    }
    :host([data-skin='emporium']) .capability-state-title {
      font-weight: 600;
    }
    :host([data-skin='emporium']) .capability-state-copy {
      grid-column: 2;
    }

    /* Local AI: the rule under each heading is enough; the last row ends the list. */
    :host([data-skin='emporium']) :is(.local-ai-ledger, .local-ai-list) {
      border-bottom: 0;
    }
    :host([data-skin='emporium']) .local-ai-stack .panel {
      margin-bottom: 0;
    }
    :host([data-skin='emporium']) .local-ai-group-header {
      margin-bottom: var(--mn-space-2, 8px);
    }
    :host([data-skin='emporium']) :is(.local-ai-status-value, .local-ai-status-label) {
      font-weight: 500;
    }
    /* Ready is a dot of ink, unknown a ring; only trouble has a colour. */
    :host([data-skin='emporium']) .local-ai-status-mark {
      box-sizing: border-box;
      border: 1px solid var(--mn-color-text-muted);
      background: transparent;
    }
    :host([data-skin='emporium']) .local-ai-status-mark:is([data-tone='success'], [data-tone='accent']) {
      border-color: var(--mn-color-text-primary);
      background: var(--mn-color-text-primary);
    }
    :host([data-skin='emporium']) .local-ai-status-mark[data-tone='warning'] {
      border-color: var(--mn-color-warning);
      background: var(--mn-color-warning);
    }
    :host([data-skin='emporium']) .local-ai-status-mark[data-tone='danger'] {
      border-color: var(--mn-color-danger);
      background: var(--mn-color-danger);
    }

    /* Commands. The page's own is quiet; the one the page is for is solid ink. */
    :host([data-skin='emporium']) .section-header .button {
      background: transparent;
      color: var(--mn-flat-quiet);
    }
    /* With no box, a line under the words says it is a control. */
    :host([data-skin='emporium']) :is(.section-header, .card-secondary) .button {
      text-decoration: underline 1px var(--mn-control-edge);
      text-underline-offset: 4px;
    }
    :host([data-skin='emporium']) .section-header .button:is(:hover, :focus-visible):not(:disabled) {
      background: var(--mn-color-surface-hover);
      color: var(--mn-color-text-primary);
    }
    /* Red is for what destroys, and stays red under the pointer. Restore asks first: its dialog is red, its row is not. */
    :host([data-skin='emporium']) .button[data-variant='danger']:hover:not(:disabled) {
      color: var(--mn-color-danger);
    }
    :host([data-skin='emporium']) .timeline-row .button[data-variant='danger'] {
      border-color: var(--mn-color-border-subtle);
      color: var(--mn-color-text-secondary);
    }
    :host([data-skin='emporium']) .timeline-row .button[data-variant='danger']:hover:not(:disabled) {
      color: var(--mn-color-text-primary);
    }
    :host([data-skin='emporium']) [data-action-id='create-restore-point'] .button {
      border-color: var(--mn-color-accent);
      background: var(--mn-color-accent);
      color: var(--mn-color-text-on-accent);
    }
    :host([data-skin='emporium']) [data-action-id='create-restore-point'] .button:hover:not(:disabled) {
      border-color: var(--mn-color-accent-hover);
      background: var(--mn-color-accent-hover);
      color: var(--mn-color-text-on-accent);
    }

    /* Edges the quiet page goes without. A reader who asks for more contrast keeps them. */
    @media (prefers-contrast: more) {
      /* On the content and not on the host, where the skin's own rule for the same element would win. */
      :host([data-skin='emporium']) .content {
        --mn-flat-quiet: var(--mn-color-text-secondary);
      }
    }
    /* Forced colours take every ground and shadow away: what those alone said is drawn in system colours, in every
       skin. Marked important because each skin paints these parts by a longer selector of its own. */
    @media (forced-colors: active) {
      .nav-item[data-active='true'],
      .toggle[aria-pressed='true']:not(:disabled) {
        forced-color-adjust: none;
        border-color: Highlight !important;
        background: Highlight !important;
        color: HighlightText !important;
      }
      .nav-item[data-active='true'] :is(.mn-icon, .nav-badge) {
        color: HighlightText !important;
      }
      .toggle::after {
        forced-color-adjust: none;
        background: ButtonText !important;
      }
      .toggle[aria-pressed='true']::after {
        background: HighlightText !important;
      }
      .toggle:disabled::after {
        background: GrayText !important;
      }
      .progress {
        outline: 1px solid CanvasText;
      }
      .progress-bar {
        forced-color-adjust: none;
        background: Highlight !important;
      }
    }

    @media not ((prefers-contrast: more) or (forced-colors: active)) {
      :host([data-skin='emporium']) :is(.nav-badge, .endpoint-value code),
      :host([data-skin='emporium']) :is(.section-header, .card-secondary) .button {
        border-color: transparent;
      }
      :host([data-skin='emporium']) :is(.section-header, .card-secondary) .button {
        margin-inline: -12px;  /* its words, not its box, meet the page's edges */
      }
      /* A state is a word, not a button. */
      :host([data-skin='emporium']) :is(.secret-state, .job-state) {
        padding-inline: 0 var(--mn-space-2, 8px);
        border-color: transparent;
      }
      :host([data-skin='emporium']) :is(.secret-state, .job-state):last-child {
        padding-right: 0;
      }
    }

    @media (max-width: 760px) {
      .layout {
        flex-direction: column;
      }

      .sidebar {
        width: 100%;
        flex: 0 0 auto;
        max-height: none;
        flex-direction: row;
        align-items: stretch;
        border-right: 0;
        border-bottom: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      }

      :host(${BEVELLED}) .sidebar,
      :host([data-skin='glass']) .sidebar {
        border-right: 0;
      }

      :host(:is(:not([data-skin]), [data-skin='garden'])) .sidebar {
        width: 100%;
        flex-basis: auto;
      }

      :host(:is(:not([data-skin]), [data-skin='garden'])) .main {
        padding: var(--mn-space-5, 20px);
      }

      :host(:is(:not([data-skin]), [data-skin='garden'])) .nav-item {
        margin-bottom: 0;
      }

      .nav {
        /* The strip scrolls INSIDE its own box and is the containing block of what it holds, including the section labels, which are visually
           hidden here (below). An absolutely positioned label whose containing block lay outside the strip sat at its static position, which for
           the second group's label is wherever that group starts: past the edge of the view when the first group is wide (a Linux face, a long
           translation), unclipped by the strip's overflow, and so a horizontal scrollbar on the whole page. */
        position: relative;
        display: flex;
        min-width: 0;
        gap: var(--mn-space-2, 8px);
        overflow-x: auto;
        overflow-y: hidden;
        padding: var(--mn-space-2, 8px);
        scrollbar-width: thin;
      }

      .nav-group {
        display: flex;
        flex: 0 0 auto;
        gap: var(--mn-space-1, 4px);
        margin: 0;
      }

      /* The strip above hides the groups' names, so the page says its own. */
      .section-kicker {
        display: block;
      }

      :host(:is(:not([data-skin]), [data-skin='garden'])) .section-mark {
        grid-row: 1 / span 2;
      }

      .nav-group + .nav-group {
        padding-left: var(--mn-space-2, 8px);
        border-left: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      }

      .nav-label {
        position: absolute;
        /* Anchored to the strip's corner, not left to follow its group's static position. */
        top: 0;
        left: 0;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        clip-path: inset(50%);
        white-space: nowrap;
      }

      .nav-item {
        width: auto;
        flex: 0 0 auto;
        white-space: nowrap;
      }

      .sidebar-footer {
        display: flex;
        align-items: center;
        padding: var(--mn-space-2, 8px);
        border-top: 0;
        border-left: 1px solid var(--mn-color-border-subtle, #e5e7eb);
      }

      .back-button {
        position: relative;
        width: 34px;
        min-height: 34px;
        justify-content: center;
        padding: 0;
      }

      .back-button span {
        position: absolute;
        top: 0;
        left: 0;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        clip-path: inset(50%);
        white-space: nowrap;
      }

      .main {
        padding: var(--mn-space-5, 20px);
      }

      .row,
      .inline-job,
      .timeline-row,
      .local-ai-status-row,
      .local-ai-row {
        grid-template-columns: minmax(0, 1fr);
      }

      .local-ai-row-control {
        min-width: 0;
        justify-content: flex-start;
      }

      .local-ai-status-mark {
        display: none;
      }

      .card-grid,
      .card-grid[data-columns='3'] {
        grid-template-columns: minmax(0, 1fr);
      }

      .identity-row {
        grid-template-columns: minmax(0, 1fr);
        gap: var(--mn-space-1, 4px);
      }

      .endpoint-value {
        align-items: stretch;
        flex-direction: column;
      }

      .row-actions {
        justify-content: flex-start;
      }

      .panel-heading,
      .section-header {
        align-items: flex-start;
        flex-direction: column;
      }

      .panel-caption {
        text-align: left;
      }

      select,
      .progress {
        width: 100%;
        min-width: 0;
      }
    }

    @media (max-width: 480px) {
      .header {
        padding: 0 var(--mn-space-3, 12px);
      }

      .main {
        padding: var(--mn-space-4, 16px);
      }

      .section-title {
        font-size: var(--mn-text-2xl, 24px);
      }

      .metric-grid {
        grid-template-columns: minmax(0, 1fr);
      }

      .row,
      .panel-heading {
        padding-inline: var(--mn-space-4, 16px);
      }
    }

    /* Sophia's rows again: the rules above outrank the shared ones at these widths. */
    @media (max-width: 760px) {
      :host([data-skin='emporium']) .panel-heading {
        gap: 2px;
      }

      /* A switch is small enough to keep its place at the right; a button is as wide as its words. */
      :host([data-skin='emporium']) .row:has(> .toggle) {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      :host([data-skin='emporium']) :is(.row, .timeline-row) > .button {
        justify-self: start;
      }

      :host([data-skin='emporium']) :is(.row, .timeline-row, .inline-job) {
        row-gap: var(--mn-space-3, 12px);
      }
      :host([data-skin='emporium']) :is(.local-ai-status-row, .local-ai-row) {
        row-gap: var(--mn-space-2, 8px);
      }
      :host([data-skin='emporium']) .local-ai-row-control select {
        width: 100%;
      }
      :host([data-skin='emporium']) .identity-card + .metric-grid .metric {
        grid-template-columns: minmax(0, 1fr);
        row-gap: var(--mn-space-1, 4px);
      }
      :host([data-skin='emporium']) .identity-card + .metric-grid .metric-detail {
        grid-column: 1;
      }

      :host([data-skin='emporium']) .feature-card {
        grid-template-columns: fit-content(65%) minmax(0, 1fr);
      }

      :host([data-skin='emporium']) .feature-card .card-footer,
      :host([data-skin='emporium']) .feature-card:has(.card-copy:empty) .card-footer {
        grid-area: 3 / 1 / auto / span 2;
        justify-content: flex-start;
        margin: var(--mn-space-3, 12px) 0 0;
      }
      :host([data-skin='emporium']) .card-secondary {
        flex-direction: column;
        align-items: flex-start;
        margin-top: var(--mn-space-4, 16px);
      }
      :host([data-skin='emporium']) .graph-operation-card .inline-job {
        grid-template-columns: minmax(0, 1fr);
      }
      :host([data-skin='emporium']) .button {
        min-height: 40px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .job-state[data-tone='accent'] .mn-icon,
      .status-banner[data-tone='loading'] .mn-icon {
        animation: none;
      }
    }
  `

  @property({ type: String }) status: MnSettingsStatus = 'ready'
  @property({ type: String }) error = ''
  @property({ type: String }) activeSection: MnSettingsSectionId = 'account'
  @property({ type: String }) userName = ''
  @property({ type: String }) userEmail = ''
  @property({ type: String }) runtimeMode: 'local' | 'hosted' | '' = ''
  @property({ type: String }) userId = ''
  @property({ type: String }) userUsername = ''
  @property({ attribute: false }) emailVerified: boolean | null = null
  @property({ attribute: false }) navGroups: readonly MnSettingsNavGroup[] = DEFAULT_NAV
  @property({ attribute: false }) sections: readonly MnSettingsSection[] = []
  /**
   * Additive, opt-in — mirrors `mn-presence-inspector`'s own `showClose`
   * (wave1 review r1 WRONG fix: `layout/faces/settings-page-face.ts` used to
   * leave BOTH close controls (`.close` header button, `.back-button`
   * sidebar footer) visibly rendered while treating `mn-settings-close` as a
   * permanent no-op — a leaf has no "close the leaf" channel to request
   * (chrome owns that), so a control that does nothing when clicked is a
   * dead affordance, not an honest scope boundary. Default `true` preserves
   * the full-page route's own real "back to workspace" behavior unchanged;
   * the leaf face sets this `false`.
   */
  @property({ type: Boolean, attribute: 'show-close' }) showClose = true

  private _retainedSection: MnSettingsSection | undefined
  /** The command just given, while it is disabled by the work it started. */
  private _pressed: HTMLButtonElement | null = null
  private _pressedOff = false
  /** The secret whose deletion is being asked about. */
  @state() private _confirming: string | null = null

  protected willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('sections') || changed.has('navGroups') || changed.has('activeSection')) {
      const items = this._navItems()
      if (items.length && !items.some((item) => item.id === this.activeSection)) {
        this.activeSection = items[0]!.id
      }
    }
    // The question belongs to the row it was asked in: it is not left open behind another section, nor for a later key.
    if (this._confirming !== null) {
      const asked = this._section()?.secrets?.find(secret => secret.id === this._confirming)
      if (changed.has('activeSection') || !asked?.configured || asked.disabled) this._confirming = null
    }
  }

  protected updated(): void {
    this._returnFocus()
    if (this.status !== 'ready') return
    const section = this._section()
    if (section) this._retainedSection = section
  }

  /** A focused button that is disabled loses the focus; when the work is over, the reader gets their place back. */
  private _returnFocus(): void {
    const button = this._pressed
    if (!button) return
    if (button.isConnected && button.disabled) {
      this._pressedOff = true
      return
    }
    if (button.isConnected && !this._pressedOff) return
    this._pressed = null
    this._pressedOff = false
    const focused = this.ownerDocument.activeElement
    if (button.isConnected && (!focused || focused === this.ownerDocument.body || focused === this) && !this.shadowRoot?.activeElement) {
      button.focus({ preventScroll: true })
    }
  }

  private _emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }))
  }

  private _availableNavGroups(): MnSettingsNavGroup[] {
    const available = new Map(this.sections.map((section) => [section.id, section]))
    if (!available.size) return []

    const configured = new Map<string, MnSettingsNavItem>()
    const customGroupById = new Map<string, string>()
    for (const group of this.navGroups) {
      for (const item of group.items) {
        configured.set(item.id, item)
        customGroupById.set(item.id, group.label)
      }
    }

    const used = new Set<string>()
    const known = new Set(DEFAULT_NAV.flatMap((group) => group.items.map((item) => item.id)))
    const joining = (groupId: string | undefined): MnSettingsNavItem[] => this.sections
      .filter((section) => !known.has(section.id) && !customGroupById.has(section.id) && groupId !== undefined && section.group === groupId)
      .map((section) => {
        used.add(section.id)
        return { id: section.id, label: section.title, icon: section.icon ?? 'settings' }
      })
    const groups: MnSettingsNavGroup[] = DEFAULT_NAV.map((group) => ({
      id: group.id,
      label: group.label,
      items: [...group.items
        .filter((item) => available.has(item.id))
        .map((item) => {
          used.add(item.id)
          const configuredItem = { ...item, ...configured.get(item.id), id: item.id }
          // The same semantic settings surface can describe an on-device
          // runtime or hosted embeddings. Its controlled title owns that copy.
          return item.id === 'local-ai'
            ? { ...configuredItem, label: available.get(item.id)?.title || configuredItem.label }
            : configuredItem
        })
        .filter((item) => !item.hidden), ...joining(group.id)],
    })).filter((group) => group.items.length)

    const customOrder: string[] = []
    for (const section of this.sections) {
      if (used.has(section.id)) continue
      const label = customGroupById.get(section.id) ?? (section.group || 'Other')
      if (!customOrder.includes(label)) customOrder.push(label)
    }
    for (const label of customOrder) {
      const items = this.sections
        .filter((section) => !used.has(section.id) && (customGroupById.get(section.id) ?? (section.group || 'Other')) === label)
        .map((section) => configured.get(section.id) ?? {
          id: section.id,
          label: section.title || SECTION_COPY[section.id]?.title || String(section.id),
          icon: section.icon ?? 'settings',
        })
        .filter((item) => !item.hidden)
      if (items.length) groups.push({ label, items })
    }
    return groups
  }

  private _navItems(): MnSettingsNavItem[] {
    return this._availableNavGroups().flatMap((group) => group.items)
  }

  private _section(): MnSettingsSection | undefined {
    const items = this._navItems()
    const sectionId = items.some((item) => item.id === this.activeSection)
      ? this.activeSection
      : items[0]?.id
    return sectionId == null ? undefined : this.sections.find((section) => section.id === sectionId)
  }

  private _changeSection(sectionId: MnSettingsSectionId): void {
    if (this.activeSection === sectionId) return
    this.activeSection = sectionId
    this._emit<MnSettingsSectionChangeDetail>('mn-settings-section-change', { sectionId })
  }

  private _toggle(setting: MnSettingsToggle): void {
    if (setting.disabled) return
    this._emit<MnSettingsToggleChangeDetail>('mn-settings-toggle-change', {
      sectionId: this.activeSection,
      settingId: setting.id,
      checked: !setting.checked,
    })
  }

  private _select(setting: MnSettingsSelect, value: string): void {
    if (setting.disabled) return
    this._emit<MnSettingsSelectChangeDetail>('mn-settings-select-change', {
      sectionId: this.activeSection,
      settingId: setting.id,
      value,
    })
  }

  private _action(action: MnSettingsAction): void {
    if (action.disabled) return
    this._emit<MnSettingsActionDetail>('mn-settings-action', {
      sectionId: this.activeSection,
      actionId: action.id,
    })
  }

  private _secret(secret: MnSettingsSecret, action: 'configure' | 'delete'): void {
    if (secret.disabled) return
    this._emit<MnSettingsSecretActionDetail>('mn-settings-secret-action', {
      sectionId: this.activeSection,
      secretId: secret.id,
      action,
    })
  }

  private _askDelete(secret: MnSettingsSecret): void {
    this._confirming = secret.id
    void this.updateComplete.then(() => {
      // Cancel first: opening the question must not land on its destructive answer.
      this.shadowRoot?.querySelector<HTMLButtonElement>('[data-confirm-cancel]')?.focus()
    })
  }

  private _closeDelete(): void {
    const id = this._confirming
    this._confirming = null
    void this.updateComplete.then(() => {
      const row = [...this.shadowRoot?.querySelectorAll<HTMLElement>('[data-secret-id]') ?? []].find(item => item.dataset.secretId === id)
      ;(row?.querySelector<HTMLButtonElement>('[data-delete-secret]') ?? row?.querySelector<HTMLButtonElement>('.button'))?.focus()
    })
  }

  private _confirmKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this._closeDelete()
      return
    }
    if (event.key !== 'Tab') return
    const controls = [...(event.currentTarget as HTMLElement).querySelectorAll('button')]
    const at = controls.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement)
    event.preventDefault()
    controls[(at + (event.shiftKey ? controls.length - 1 : 1)) % controls.length]?.focus()
  }

  private _renderSecretActions(secret: MnSettingsSecret): readonly (TemplateResult | typeof nothing)[] {
    return [
      html`<button type="button" class="button" ?disabled=${secret.disabled} @click=${() => this._secret(secret, 'configure')}>
        ${secret.configured ? t('Replace') : 'Configure'}
      </button>`,
      // It keeps its place while its question is open, so that a second click cannot land on Replace.
      secret.configured
        ? html`<button type="button" class="button" data-delete-secret ?disabled=${secret.disabled || this._confirming === secret.id} @click=${() => this._askDelete(secret)}>${t('Delete…')}</button>`
        : nothing,
    ]
  }

  /** A stored key cannot be read back, so its deletion is asked about first. */
  private _renderSecretConfirm(secret: MnSettingsSecret): TemplateResult | typeof nothing {
    if (this._confirming !== secret.id || !secret.configured || secret.disabled) return nothing
    const provider = localizeLabel(secret.label)
    return html`<div class="confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-copy" @keydown=${(event: KeyboardEvent) => this._confirmKeydown(event)}>
      <strong id="confirm-title">${t('Delete the {provider} key?', { provider })}</strong>
      <p id="confirm-copy">${t('This cannot be undone. A stored key cannot be read back.')}</p>
      <div class="row-actions">
        <button type="button" class="button" data-confirm-cancel @click=${() => this._closeDelete()}>${t('Cancel')}</button>
        <button type="button" class="button" data-variant="danger" @click=${() => {
          this._secret(secret, 'delete')
          this._closeDelete()
        }}>${t('Delete key')}</button>
      </div>
    </div>`
  }

  private _job(job: MnSettingsJob): void {
    if (job.disabled) return
    this._emit<MnSettingsJobActionDetail>('mn-settings-job-action', {
      sectionId: this.activeSection,
      jobId: job.id,
    })
  }

  private _close(): void {
    this._emit('mn-settings-close', {})
  }

  private _refresh(): void {
    this._emit('mn-settings-refresh', { sectionId: this.activeSection })
  }

  private _renderNav(): TemplateResult {
    const groups = this._availableNavGroups()
    return html`
      <aside class="sidebar">
        <nav class="nav" aria-label=${t('Settings navigation')}>
          ${groups.map((group) => html`
              <section class="nav-group">
                <p class="nav-label">${localizeLabel(group.label)}</p>
                ${group.items.map((item) => html`
                  <button
                    type="button"
                    class="nav-item"
                    data-section-id=${item.id}
                    data-active=${item.id === this.activeSection ? 'true' : 'false'}
                    aria-current=${item.id === this.activeSection ? 'page' : nothing}
                    ?disabled=${item.disabled}
                    @click=${() => this._changeSection(item.id)}
                  >
                    ${icon(item.icon || 'settings', { size: 15 })}
                    <span>${localizeLabel(item.label)}</span>
                    ${trimmed(item.badge) ? html`<span class="nav-badge">${item.badge}</span>` : nothing}
                  </button>
                `)}
              </section>
          `)}
        </nav>
        ${this.showClose ? html`<footer class="sidebar-footer">
          <button type="button" class="back-button" @click=${() => this._close()}>
            ${icon('chevron-left', { size: 16 })}
            <span>${t('Back to workspace')}</span>
          </button>
        </footer>` : nothing}
      </aside>
    `
  }

  private _renderMetrics(metrics: readonly MnSettingsMetric[] = []): TemplateResult | typeof nothing {
    if (!metrics.length) return nothing
    return html`
      <div class="metric-grid">
        ${metrics.map((metric) => html`
          <div class="metric" data-metric-id=${metric.id} data-tone=${metric.tone ?? 'neutral'}>
            <div class="metric-label">${localizeLabel(metric.label)}</div>
            <div class="metric-value">${metric.value}</div>
            ${trimmed(metric.detail) ? html`<div class="metric-detail">${metric.detail}</div>` : nothing}
          </div>
        `)}
      </div>
    `
  }

  private _renderPanelHeading(title: string, caption = ''): TemplateResult {
    return html`
      <header class="panel-heading">
        <h3 class="panel-title">${localizeLabel(title)}</h3>
        ${trimmed(caption) ? html`<p class="panel-caption">${localizeLabel(caption)}</p>` : nothing}
      </header>
    `
  }

  private _renderToggles(
    toggles: readonly MnSettingsToggle[] = [],
    title = 'Preferences',
    caption = 'Changes apply as soon as they are saved.',
  ): TemplateResult | typeof nothing {
    if (!toggles.length) return nothing
    return html`
      <section class="panel" aria-label=${t('Toggle settings')}>
        ${this._renderPanelHeading(title, caption)}
        ${toggles.map((setting) => html`
          <div class="row" data-setting-id=${setting.id}>
            <div class="row-main">
              <div class="row-title">${localizeLabel(setting.label)}</div>
              ${trimmed(setting.description) ? html`<div class="row-description">${localizeLabel(setting.description)}</div>` : nothing}
            </div>
            <button
              type="button"
              class="toggle"
              aria-label=${localizeLabel(setting.label)}
              aria-pressed=${setting.checked ? 'true' : 'false'}
              ?disabled=${setting.disabled}
              @click=${() => this._toggle(setting)}
            ></button>
          </div>
        `)}
      </section>
    `
  }

  private _renderSelects(
    selects: readonly MnSettingsSelect[] = [],
    title = 'Options',
    caption = 'Choose how this part of Garden behaves.',
  ): TemplateResult | typeof nothing {
    if (!selects.length) return nothing
    return html`
      <section class="panel" aria-label=${t('Option settings')}>
        ${this._renderPanelHeading(title, caption)}
        ${selects.map((setting) => html`
          <div class="row" data-setting-id=${setting.id}>
            <div class="row-main">
              <div class="row-title">${localizeLabel(setting.label)}</div>
              ${trimmed(setting.description) ? html`<div class="row-description">${localizeLabel(setting.description)}</div>` : nothing}
            </div>
            <select
              aria-label=${localizeLabel(setting.label)}
              .value=${setting.value}
              ?disabled=${setting.disabled}
              @change=${(event: Event) => this._select(setting, (event.target as HTMLSelectElement).value)}
            >
              ${setting.options.map((option) => html`
                <option value=${option.value} ?selected=${option.value === setting.value}>${localizeLabel(option.label)}</option>
              `)}
            </select>
          </div>
        `)}
      </section>
    `
  }

  private _renderSecrets(
    secrets: readonly MnSettingsSecret[] = [],
    title = 'Credentials',
    caption = 'Secret values are write-only.',
  ): TemplateResult | typeof nothing {
    if (!secrets.length) return nothing
    return html`
      <section class="panel" aria-label=${t('Secrets')}>
        ${this._renderPanelHeading(title, caption)}
        ${secrets.map((secret) => html`
          <div class="row" data-secret-id=${secret.id}>
            <div class="row-main">
              <div class="row-title">${localizeLabel(secret.label)}</div>
              ${trimmed(secret.description) ? html`<div class="row-description">${localizeLabel(secret.description)}</div>` : nothing}
            </div>
            <div class="row-actions">
              <span class="secret-state" data-tone=${secret.configured ? 'success' : 'neutral'}>
                ${icon(secret.configured ? 'check' : 'circle', { size: 12 })}
                ${secret.configured ? 'Configured' : t('Not configured')}
              </span>
              ${this._renderSecretActions(secret)}
            </div>
            ${this._renderSecretConfirm(secret)}
          </div>
        `)}
      </section>
    `
  }

  private _renderJobs(
    jobs: readonly MnSettingsJob[] = [],
    title = 'Activity',
    caption = 'Live work reported by the runtime.',
  ): TemplateResult | typeof nothing {
    if (!jobs.length) return nothing
    return html`
      <section class="panel" aria-label=${t('Runtime jobs')}>
        ${this._renderPanelHeading(title, caption)}
        ${jobs.map((job) => {
          const progress = clampPercent(job.progress)
          const tone = jobTone(job.status)
          return html`
            <div class="row" data-job-id=${job.id} data-status=${job.status}>
              <div class="row-main">
                <div class="row-title">${localizeLabel(job.label)}</div>
                ${trimmed(job.detail) ? html`<div class="row-description">${job.detail}</div>` : nothing}
              </div>
              <div class="row-actions">
                ${progress == null
                  ? nothing
                  : html`<span
                      class="progress"
                      role="progressbar"
                      aria-label=${`${localizeLabel(job.label)} progress`}
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-valuenow=${progress}
                    ><span class="progress-bar" style=${`width:${progress}%`}></span></span>`}
                <span class="job-state" data-tone=${tone} aria-live="polite">
                  ${icon(tone === 'success' ? 'check' : tone === 'danger' ? 'alert-circle' : tone === 'accent' ? 'zap' : 'circle', { size: 12 })}
                  ${jobStatusLabel(job.status)}
                </span>
                ${trimmed(job.actionLabel)
                  ? html`<button type="button" class="button" ?disabled=${job.disabled} @click=${() => this._job(job)}>${job.actionLabel}</button>`
                  : nothing}
              </div>
            </div>
          `
        })}
      </section>
    `
  }

  private _renderActions(
    actions: readonly MnSettingsAction[] = [],
    title = 'Actions',
    caption = 'Commands available in this runtime.',
  ): TemplateResult | typeof nothing {
    if (!actions.length) return nothing
    return html`
      <section class="panel" aria-label=${t('Actions')}>
        ${this._renderPanelHeading(title, caption)}
        ${actions.map((action) => html`
          <div class="row" data-action-id=${action.id}>
            <div class="row-main">
              <div class="row-title">${localizeLabel(action.label)}</div>
              ${trimmed(action.description) ? html`<div class="row-description" id=${`action-${action.id}-about`}>${localizeLabel(action.description)}</div>` : nothing}
            </div>
            <button
              type="button"
              class="button"
              data-variant=${action.variant ?? 'default'}
              aria-describedby=${trimmed(action.description) ? `action-${action.id}-about` : nothing}
              ?disabled=${action.disabled}
              @click=${() => this._action(action)}
            >
              ${icon(action.icon || 'settings', { size: 13 })}
              ${localizeLabel(action.label)}
            </button>
          </div>
        `)}
      </section>
    `
  }

  private _renderNotes(notes: readonly string[] = []): TemplateResult | typeof nothing {
    if (!notes.length) return nothing
    return html`<div class="notes">${notes.map((note) => html`<div class="note" data-tone=${noteTone(note)}>${localizeLabel(note)}</div>`)}</div>`
  }

  /** The nav glyph for a section, reused as its heading mark. */
  private _sectionIcon(sectionId: MnSettingsSectionId): string {
    return this._navItems().find((item) => item.id === sectionId)?.icon || 'settings'
  }

  private _sectionTitle(section: MnSettingsSection): string {
    if (section.id === 'api-keys') return t('AI Provider Keys')
    if (section.id === 'history' && section.title === 'History') return t('Version History')
    return localizeLabel(section.title)
  }

  private _sectionGroupLabel(sectionId: MnSettingsSectionId): string {
    return this._availableNavGroups().find((group) => group.items.some((item) => item.id === sectionId))?.label
      ?? 'Settings'
  }

  private _renderCapabilityState(
    id: string,
    stateIcon: string,
    title: string,
    description: string,
  ): TemplateResult {
    return html`
      <section class="capability-state" data-empty-state=${id} aria-label=${localizeLabel(title)}>
        <div>
          <span class="capability-state-icon">${icon(stateIcon, { size: 17 })}</span>
          <h3 class="capability-state-title">${localizeLabel(title)}</h3>
          <p class="capability-state-copy">${localizeLabel(description)}</p>
        </div>
      </section>
    `
  }

  private _renderSectionFrame(
    section: MnSettingsSection,
    body: unknown,
    headerAction: TemplateResult | typeof nothing = nothing,
  ): TemplateResult {
    return html`
      <div class="content" data-wide=${section.wide ? 'true' : 'false'}>
        <header class="section-header">
          <div class="section-heading">
            <span class="section-mark" aria-hidden="true">${icon(this._sectionIcon(section.id), { size: 20 })}</span>
            <p class="section-kicker">${this._sectionGroupLabel(section.id)}</p>
            <h2 class="section-title" id="settings-section-title">${this._sectionTitle(section)}</h2>
            ${trimmed(section.description) ? html`<p class="section-description">${localizeLabel(section.description)}</p>` : nothing}
          </div>
          ${headerAction}
        </header>
        ${body}
      </div>
    `
  }

  /** `announced`: the job stands in a live region, which says its state already. */
  private _renderJobControls(job: MnSettingsJob, announced = false): TemplateResult {
    const progress = clampPercent(job.progress)
    const tone = jobTone(job.status)
    const partial = tone === 'success' && Boolean(job.losses?.length)
    return html`
      <div class="row-actions">
        ${progress == null
          ? nothing
          : html`<span
              class="progress"
              role="progressbar"
              aria-label=${`${localizeLabel(job.label)} progress`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow=${progress}
            ><span class="progress-bar" style=${`width:${progress}%`}></span></span>`}
        <span class="job-state" data-tone=${tone} aria-live=${announced ? nothing : 'polite'}>
          ${icon(partial ? 'info' : tone === 'success' ? 'check' : tone === 'danger' ? 'alert-circle' : tone === 'accent' ? 'zap' : 'circle', { size: 12 })}
          ${partial ? t('Complete, with parts left out') : jobStatusLabel(job.status)}
        </span>
        ${trimmed(job.actionLabel)
          ? html`<button type="button" class="button" ?disabled=${job.disabled} @click=${() => this._job(job)}>${job.actionLabel}</button>`
          : nothing}
      </div>
    `
  }

  private _renderJobReport(job: MnSettingsJob): TemplateResult | typeof nothing {
    const losses = job.losses ?? []
    const notes = job.notes ?? []
    const warnings = job.warnings ?? []
    const engine = trimmed(job.engine)
    if (!losses.length && !notes.length && !warnings.length && !engine && !job.link) return nothing
    return html`<div class="job-report">
      ${job.link ? html`<p><a class="job-link" href=${job.link.href}>${job.link.label}</a></p>` : nothing}
      ${losses.map(loss => html`<p class="job-loss">${loss}</p>`)}
      ${notes.map(note => html`<p class="job-note">${note}</p>`)}
      ${warnings.length ? html`<p class="job-warnings-title">${t('{count} warnings', { count: warnings.length })}</p>` : nothing}
      ${engine || warnings.length ? html`<details class="job-engine">
        <summary>${t('Details from the engine')}</summary>
        ${engine ? html`<p class="job-engine-text">${engine}</p>` : nothing}
        ${warnings.length ? html`<ul class="job-warnings">${warnings.map(item => html`<li>${item}</li>`)}</ul>` : nothing}
      </details>` : nothing}
    </div>`
  }

  /**
   * The two regions are always there, so that what comes into them is announced: a failure at once, the rest in turn.
   * `named`: whether the report says which operation it is of; in that operation's own row it need not.
   */
  private _renderInlineJobs(jobs: readonly MnSettingsJob[] = [], named = true): readonly TemplateResult[] {
    const failed = (job: MnSettingsJob): boolean => jobTone(job.status) === 'danger'
    const list = (items: readonly MnSettingsJob[]) => items.map((job) => html`
      <div class="inline-job" data-job-id=${job.id} data-status=${job.status}>
        <div class="row-main">
          ${named ? html`<div class="row-title">${localizeLabel(job.label)}</div>` : nothing}
          ${trimmed(job.detail) ? html`<div class="row-description">${job.detail}</div>` : nothing}
        </div>
        ${this._renderJobControls(job, true)}
        ${this._renderJobReport(job)}
      </div>
    `)
    return [
      html`<div class="job-live" role="status" aria-atomic="false">${list(jobs.filter(job => !failed(job)))}</div>`,
      html`<div class="job-live" role="alert" aria-atomic="false">${list(jobs.filter(failed))}</div>`,
    ]
  }

  /**
   * `verb`: what the button says in Sophia where its row already names the action. Its accessible name stays whole.
   */
  private _renderActionButton(action: MnSettingsAction, verb?: MessageKey): TemplateResult {
    const short = verb && this.resolvedSkin === 'emporium' ? t(verb) : null
    return html`
      <button
        type="button"
        class="button"
        data-variant=${action.variant ?? 'default'}
        aria-label=${short === null ? nothing : localizeLabel(action.label)}
        ?disabled=${action.disabled}
        @click=${(event: Event) => {
          this._pressed = event.currentTarget as HTMLButtonElement
          this._action(action)
        }}
      >
        ${trimmed(action.icon) ? icon(action.icon!, { size: 13 }) : nothing}
        ${short ?? localizeLabel(action.label)}
      </button>
    `
  }

  private _renderAccount(section: MnSettingsSection): TemplateResult {
    const nonIdentityMetrics = (section.metrics ?? []).filter((metric) => metric.id !== 'identity')
    const actions = (section.actions ?? []).filter((action) => !(action.id === 'sign-out' && action.disabled))
    const hasEmail = Boolean(trimmed(this.userEmail))
    const hosted = this.runtimeMode ? this.runtimeMode === 'hosted' : hasEmail
    const displayName = trimmed(this.userName) || (hasEmail ? this.userEmail : 'Local Garden profile')
    const initial = displayName.slice(0, 1) || 'G'
    return this._renderSectionFrame(section, [
      html`<section class="identity-card" aria-label=${t('Account identity')}>
        <header class="identity-heading">
          <span class="identity-mark" aria-hidden="true">${initial}</span>
          <div>
            <div class="row-title">${displayName}</div>
            <div class="identity-kind">${hosted ? t('Hosted account') : t('On-device identity')}</div>
          </div>
        </header>
        <div class="identity-row">
          <div class="field-label">${hosted ? t('Display name') : t('Local profile')}</div>
          <div class="identity-value" data-identity="name">${displayName}</div>
        </div>
        ${hosted && trimmed(this.userUsername) ? html`
          <div class="identity-row">
            <div class="field-label">${t('Username')}</div>
            <div class="identity-value" data-identity="username">${this.userUsername}</div>
          </div>
        ` : nothing}
        ${hasEmail ? html`
          <div class="identity-row">
            <div class="field-label">${t('Email')}</div>
            <div class="identity-value" data-identity="email">${this.userEmail}</div>
          </div>
        ` : nothing}
        ${hosted && hasEmail && this.emailVerified !== null ? html`
          <div class="identity-row">
            <div class="field-label">${t('Email status')}</div>
            <div class="identity-value">${this.emailVerified ? t('Verified') : t('Not verified')}</div>
          </div>
        ` : nothing}
        ${hosted && trimmed(this.userId) ? html`
          <div class="identity-row">
            <div class="field-label">${t('Account ID')}</div>
            <div class="identity-value" data-identity="id" style="user-select:all;overflow-wrap:anywhere">${this.userId}</div>
          </div>
        ` : nothing}
      </section>`,
      this._renderMetrics(nonIdentityMetrics),
      this._renderNotes(section.notes),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderJobs(section.jobs),
      this._renderActions(actions),
    ])
  }

  private _importCardMeta(actionId: string): { readonly eyebrow: string; readonly icon: string } {
    if (actionId === 'import-files') return { eyebrow: 'Documents', icon: 'file-text' }
    if (actionId === 'import-obsidian') return { eyebrow: 'Vault archive', icon: 'folder' }
    if (actionId === 'import-notion') return { eyebrow: 'Workspace archive', icon: 'package' }
    if (actionId === 'import-roam') return { eyebrow: 'Graph archive', icon: 'graph' }
    return { eyebrow: 'Importer', icon: actionId.includes('file') ? 'file-text' : 'upload' }
  }

  private _renderImports(section: MnSettingsSection): TemplateResult {
    const actions = section.actions ?? []
    return this._renderSectionFrame(section, [
      this._renderInlineJobs(section.jobs),
      actions.length ? html`<div class="card-grid import-grid" aria-label=${t('Supported importers')}>
        ${actions.map((action) => {
          const meta = this._importCardMeta(action.id)
          return html`
            <article class="feature-card importer-card" data-action-id=${action.id} data-muted=${action.disabled ? 'true' : 'false'}>
              <div class="card-eyebrow">${meta.eyebrow}</div>
              <h3 class="card-heading"><span class="card-icon">${icon(meta.icon, { size: 18 })}</span>${localizeLabel(action.label)}</h3>
              <p class="card-copy">${trimmed(action.description) || t('Choose an export and bring its documents into the active graph.')}</p>
              <div class="card-footer">${this._renderActionButton(action, 'Import')}</div>
            </article>
          `
        })}
      </div>` : this._renderCapabilityState(
        'imports',
        'upload',
        'No importers are available',
        'This runtime did not expose a document or archive import contract.',
      ),
      this._renderNotes(section.notes),
      this._renderMetrics(section.metrics),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderSecrets(section.secrets),
    ])
  }

  private _graphActionMeta(actionId: string): { readonly eyebrow: string; readonly icon: string; readonly verb?: MessageKey } {
    if (actionId === 'duplicate-graph') return { eyebrow: t('Copy'), icon: 'copy', verb: 'Duplicate' }
    if (actionId === 'export-graph') return { eyebrow: t('To a graph archive'), icon: 'download', verb: 'Export' }
    if (actionId === 'import-graph') return { eyebrow: t('From a graph archive'), icon: 'upload', verb: 'Import' }
    return { eyebrow: 'Graph operation', icon: 'database' }
  }

  private _renderGraphOps(section: MnSettingsSection): TemplateResult {
    const actions = section.actions ?? []
    const jobs = section.jobs ?? []
    // What an operation reports stands in that operation's row.
    const jobsOf = (id?: string) => jobs.filter(job => job.id === id)
    const placed = new Set(actions.flatMap(action => [...jobsOf(action.id), ...jobsOf(action.secondary?.id)]))
    // Commands wait while one of them works. That is no reason to grey their rows, the report's among them.
    const busy = jobs.some(job => jobTone(job.status) === 'accent')
    return this._renderSectionFrame(section, [
      html`<section class="context-card" aria-label=${t('Graph context')}>
        <div class="card-eyebrow" role="heading" aria-level="3">${t('Current graph')}</div>
        ${[this._renderMetrics(section.metrics), this._renderInlineJobs(jobs.filter(job => !placed.has(job)))]}
      </section>`,
      actions.length ? html`<div class="card-grid" data-columns="3" aria-label=${t('Graph operations')}>
        ${actions.map((action) => {
          const meta = this._graphActionMeta(action.id)
          return html`
            <article class="feature-card graph-operation-card" data-action-id=${action.id} data-muted=${action.disabled && !busy ? 'true' : 'false'}>
              <div class="card-eyebrow">${meta.eyebrow}</div>
              <h3 class="card-heading"><span class="card-icon">${icon(meta.icon, { size: 18 })}</span>${localizeLabel(action.label)}</h3>
              <p class="card-copy">${trimmed(action.description) || t('Run this operation against the active graph.')}</p>
              <div class="card-footer">${this._renderActionButton(action, meta.verb)}</div>
              ${this._renderInlineJobs(jobsOf(action.id), false)}
              ${action.secondary ? [html`<div class="card-secondary" data-action-id=${action.secondary.id}>
                <p class="card-secondary-copy">${action.secondary.description}</p>
                ${this._renderActionButton(action.secondary)}
              </div>`, this._renderInlineJobs(jobsOf(action.secondary.id), false)] : nothing}
            </article>
          `
        })}
      </div>` : this._renderCapabilityState(
        'graph-ops',
        'database',
        'No graph operations are available',
        'The active runtime did not provide a duplicate, export, or import operation.',
      ),
      this._renderNotes(section.notes),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderSecrets(section.secrets),
    ])
  }

  private _renderHistory(section: MnSettingsSection): TemplateResult {
    const actions = section.actions ?? []
    const refresh = actions.find((action) => action.id === 'refresh-history')
    const restoreActions = actions.filter((action) => action.id.startsWith('restore-point:'))
    const contextualActions = actions.filter((action) =>
      action.id !== 'refresh-history' && !action.id.startsWith('restore-point:'))
    const refreshControl = refresh
      ? html`<span data-action-id=${refresh.id}>${this._renderActionButton(refresh)}</span>`
      : html`<button type="button" class="button" @click=${() => this._refresh()}>${icon('refresh', { size: 13 })} Refresh history</button>`

    return this._renderSectionFrame(section, [
      html`<div class="history-summary">${[this._renderMetrics(section.metrics)]}</div>`,
      this._renderInlineJobs(section.jobs),
      contextualActions.length ? html`
        <div class="history-actions" aria-label=${t('History actions')}>
          ${contextualActions.map((action) => html`<span data-action-id=${action.id}>${this._renderActionButton(action)}</span>`)}
        </div>
      ` : nothing,
      restoreActions.length ? html`
        <section class="timeline" aria-label=${t('Restore points')}>
          ${restoreActions.map((action) => html`
            <article class="timeline-row" data-action-id=${action.id}>
              <div class="row-main">
                <div class="row-title">${action.label.replace(/^Restore\s+/, '')}</div>
                ${trimmed(action.description) ? html`<div class="row-description">${localizeLabel(action.description)}</div>` : nothing}
              </div>
              ${this._renderActionButton(action, 'Restore')}
            </article>
          `)}
        </section>
      ` : this._renderCapabilityState(
        'history',
        'history',
        'No restore points yet',
        'Create a restore point before a risky change to this graph.',
      ),
      this._renderNotes(section.notes),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderSecrets(section.secrets),
    ], refreshControl)
  }

  private _renderProviderCards(secrets: readonly MnSettingsSecret[] = []): TemplateResult | typeof nothing {
    if (!secrets.length) return nothing
    return html`
      <div class="card-grid provider-grid" aria-label=${t('AI provider credentials')}>
        ${secrets.map((secret) => html`
          <article class="feature-card" data-secret-id=${secret.id} data-muted=${secret.disabled ? 'true' : 'false'}>
            <div class="card-eyebrow">${t('AI provider')}</div>
            <h3 class="card-heading">${localizeLabel(secret.label)}</h3>
            <p class="card-copy">${trimmed(secret.description) || t('Stored locally and never reflected back into this page.')}</p>
            <div class="card-footer">
              <span class="secret-state" data-tone=${secret.configured ? 'success' : 'neutral'}>
                ${icon(secret.configured ? 'check' : 'circle', { size: 12 })}
                ${secret.configured ? 'Configured' : t('Not configured')}
              </span>
              <span class="row-actions">
                ${this._renderSecretActions(secret)}
              </span>
            </div>
            ${this._renderSecretConfirm(secret)}
          </article>
        `)}
      </div>
    `
  }

  private _renderProviderKeys(section: MnSettingsSection): TemplateResult {
    return this._renderSectionFrame(section, [
      section.secrets?.length
        ? this._renderProviderCards(section.secrets)
        : this._renderCapabilityState(
            'api-keys',
            'hash',
            'Credential storage is unavailable',
            'This runtime did not expose a write-only provider-key store.',
          ),
      this._renderNotes(section.notes),
      this._renderMetrics(section.metrics),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderInlineJobs(section.jobs),
      this._renderActions(section.actions),
    ])
  }

  private _renderApiMcp(section: MnSettingsSection): TemplateResult {
    const actions = [...(section.actions ?? [])]
    const used = new Set<string>()
    const actionForMetric = (metric: MnSettingsMetric): MnSettingsAction | undefined => {
      const expectedId = metric.id === 'api-base' ? 'copy-api-url' : metric.id === 'mcp-url' ? 'copy-mcp-url' : ''
      const action = actions.find((candidate) => candidate.id === expectedId)
      if (action) used.add(action.id)
      return action
    }
    return this._renderSectionFrame(section, [
      section.metrics?.length ? html`<div class="endpoint-list" aria-label=${t('API and MCP endpoints')}>
        ${(section.metrics ?? []).map((metric) => {
          const action = actionForMetric(metric)
          return html`
            <section class="endpoint-card" data-endpoint-id=${metric.id}>
              <div class="field-label">${localizeLabel(metric.label)}</div>
              <div class="endpoint-value">
                <code>${metric.value}</code>
                ${action ? html`<span data-action-id=${action.id}>${this._renderActionButton(action)}</span>` : nothing}
              </div>
              ${trimmed(metric.detail) ? html`<div class="metric-detail">${metric.detail}</div>` : nothing}
            </section>
          `
        })}
      </div>` : this._renderCapabilityState(
        'api-mcp',
        'link',
        'No external endpoint is exposed',
        'This runtime did not provide an API base or MCP endpoint.',
      ),
      html`<slot name="api-key-manager"></slot>`,
      this._renderActions(actions.filter((action) => !used.has(action.id))),
      this._renderNotes(section.notes),
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderProviderCards(section.secrets),
      this._renderInlineJobs(section.jobs),
    ])
  }

  private _renderLocalAiMetrics(metrics: readonly MnSettingsMetric[] = []): TemplateResult | typeof nothing {
    if (!metrics.length) return nothing
    return html`
      <section class="local-ai-group" aria-labelledby="local-ai-overview-title">
        <div class="local-ai-group-header">
          <h3 class="local-ai-group-title" id="local-ai-overview-title">${t('localAi.overview')}</h3>
        </div>
        <div class="local-ai-ledger">
          ${metrics.map(metric => html`
            <div class="local-ai-status-row" data-metric-id=${metric.id} data-tone=${metric.tone ?? 'neutral'}>
              <div class="local-ai-status-label">${localizeLabel(metric.label)}</div>
              <div class="local-ai-status-main">
                <div class="local-ai-status-value">${metric.value}</div>
                ${trimmed(metric.detail) ? html`<div class="local-ai-status-detail">${metric.detail}</div>` : nothing}
              </div>
              <span class="local-ai-status-mark" data-tone=${metric.tone ?? 'neutral'} aria-hidden="true"></span>
            </div>
          `)}
        </div>
      </section>
    `
  }

  private _renderLocalAiSelects(selects: readonly MnSettingsSelect[] = []): TemplateResult | typeof nothing {
    if (!selects.length) return nothing
    return html`
      <section class="local-ai-group" aria-labelledby="local-ai-configuration-title">
        <div class="local-ai-group-header">
          <h3 class="local-ai-group-title" id="local-ai-configuration-title">${t('Configuration')}</h3>
          <p class="local-ai-group-caption">${t('Saved to the local runtime')}</p>
        </div>
        <div class="local-ai-list">
        ${selects.map((setting) => html`
          <div class="local-ai-row" data-setting-id=${setting.id} data-muted=${setting.disabled ? 'true' : 'false'}>
            <div class="local-ai-status-label">${localizeLabel(setting.label)}</div>
            <div class="local-ai-row-main">
              ${trimmed(setting.description) ? html`<div class="local-ai-row-copy">${localizeLabel(setting.description)}</div>` : nothing}
            </div>
            <div class="local-ai-row-control">
              <select
                aria-label=${localizeLabel(setting.label)}
                .value=${setting.value}
                ?disabled=${setting.disabled}
                @change=${(event: Event) => this._select(setting, (event.target as HTMLSelectElement).value)}
              >
                ${setting.options.map((option) => html`
                  <option value=${option.value} ?selected=${option.value === setting.value}>${localizeLabel(option.label)}</option>
                `)}
              </select>
            </div>
          </div>
        `)}
        </div>
      </section>
    `
  }

  private _renderLocalAiJobs(jobs: readonly MnSettingsJob[] = []): TemplateResult | typeof nothing {
    if (!jobs.length) return nothing
    return html`
      <section class="local-ai-group" aria-labelledby="local-ai-maintenance-title">
        <div class="local-ai-group-header">
          <h3 class="local-ai-group-title" id="local-ai-maintenance-title">${t('Maintenance')}</h3>
          <p class="local-ai-group-caption">${t('Explicit, cancellable work')}</p>
        </div>
        <div class="local-ai-list">
        ${jobs.map((job) => html`
          <div class="local-ai-row" data-job-id=${job.id} data-status=${job.status} data-muted=${job.disabled ? 'true' : 'false'}>
            <div class="local-ai-status-label">${localizeLabel(job.label)}</div>
            <div class="local-ai-row-main">
              <div class="local-ai-row-copy">${trimmed(job.detail) || t('Prepare or refresh this runtime resource on this device.')}</div>
            </div>
            <div class="local-ai-row-control">${this._renderJobControls(job)}</div>
          </div>
        `)}
        </div>
      </section>
    `
  }

  private _renderLocalAiProviders(secrets: readonly MnSettingsSecret[] = []): TemplateResult | typeof nothing {
    if (!secrets.length) return nothing
    return html`
      <section class="local-ai-group" aria-labelledby="local-ai-provider-title">
        <div class="local-ai-group-header">
          <h3 class="local-ai-group-title" id="local-ai-provider-title">${t('AI provider')}</h3>
          <p class="local-ai-group-caption">${t('Write-only credential')}</p>
        </div>
        <div class="local-ai-list">
          ${secrets.map(secret => html`
            <div class="local-ai-row" data-secret-id=${secret.id} data-muted=${secret.disabled ? 'true' : 'false'}>
              <div class="local-ai-status-label">${localizeLabel(secret.label)}</div>
              <div class="local-ai-row-main">
                <div class="local-ai-row-copy">${trimmed(secret.description) || t('Stored outside graph and browser state.')}</div>
              </div>
              <div class="local-ai-row-control row-actions">
                <span class="secret-state" data-tone=${secret.configured ? 'success' : 'neutral'}>
                  ${icon(secret.configured ? 'check' : 'circle', { size: 12 })}
                  ${secret.configured ? 'Configured' : t('Not configured')}
                </span>
                ${this._renderSecretActions(secret)}
              </div>
              ${this._renderSecretConfirm(secret)}
            </div>
          `)}
        </div>
      </section>
    `
  }

  private _renderLocalAiNotes(notes: readonly string[] = []): TemplateResult | typeof nothing {
    const unique = [...new Set(notes.map(note => trimmed(note)).filter(Boolean))]
    if (!unique.length) return nothing
    return html`
      <details class="local-ai-diagnostics">
        <summary>
          <span>${t('Runtime notes')}</span>
          <span class="local-ai-diagnostics-count">${unique.length} ${unique.length === 1 ? 'note' : 'notes'}</span>
        </summary>
        <ul class="local-ai-diagnostics-list">
          ${unique.map(note => html`<li class="note" data-tone=${noteTone(note)}>${localizeLabel(note)}</li>`)}
        </ul>
      </details>
    `
  }

  private _renderLocalAi(section: MnSettingsSection): TemplateResult {
    const hasControls = Boolean(
      section.secrets?.length
      || section.metrics?.length
      || section.selects?.length
      || section.jobs?.length
      || section.toggles?.length
      || section.actions?.length,
    )
    return this._renderSectionFrame(section, [
      html`<div class="local-ai-stack">
        ${hasControls ? nothing : this._renderCapabilityState(
          'local-ai',
          'bot',
          t('Local AI is unavailable'),
          t('This runtime did not report a model, index, parser, provider, or maintenance contract.'),
        )}
        ${this._renderLocalAiProviders(section.secrets)}
        ${this._renderLocalAiMetrics(section.metrics)}
        ${this._renderLocalAiSelects(section.selects)}
        ${this._renderLocalAiJobs(section.jobs)}
        ${this._renderToggles(section.toggles)}
        ${this._renderActions(section.actions)}
        ${this._renderLocalAiNotes(section.notes)}
      </div>`,
    ])
  }

  private _renderFeatureCards(section: MnSettingsSection): TemplateResult {
    return this._renderSectionFrame(section, [
      this._renderMetrics(section.metrics),
      section.toggles?.length ? html`<h3 class="group-title">${t('Features')}</h3>` : nothing,
      html`<div class="card-grid feature-grid" aria-label=${`${this._sectionTitle(section)} features`}>
        ${(section.toggles ?? []).map((setting) => html`
          <article class="feature-card feature-toggle-card" data-setting-id=${setting.id} data-muted=${setting.disabled ? 'true' : 'false'}>
            <h3 class="card-heading">
              <span>${localizeLabel(setting.label)}</span>
              <button
                type="button"
                class="toggle"
                aria-label=${localizeLabel(setting.label)}
                aria-pressed=${setting.checked ? 'true' : 'false'}
                ?disabled=${setting.disabled}
                @click=${() => this._toggle(setting)}
              ></button>
            </h3>
            ${trimmed(setting.description) ? html`<p class="card-copy">${localizeLabel(setting.description)}</p>` : nothing}
          </article>
        `)}
        ${(section.actions ?? []).map((action) => html`
          <article class="feature-card" data-action-id=${action.id} data-muted=${action.disabled ? 'true' : 'false'}>
            <div class="card-eyebrow">${t('Data control')}</div>
            <h3 class="card-heading">${localizeLabel(action.label)}</h3>
            <p class="card-copy">${trimmed(action.description)}</p>
            <div class="card-footer">${this._renderActionButton(action)}</div>
          </article>
        `)}
      </div>`,
      this._renderSelects(section.selects),
      this._renderProviderCards(section.secrets),
      this._renderInlineJobs(section.jobs),
      this._renderNotes(section.notes),
    ])
  }

  private _renderAppearance(section: MnSettingsSection): TemplateResult {
    return this._renderSectionFrame(section, [
      this._renderMetrics(section.metrics),
      this._renderSelects(
        section.selects,
        'Reading room',
        'Theme, skin, and editor material.',
      ),
      this._renderToggles(
        section.toggles,
        'Motion',
        'Tune movement without changing the visual identity.',
      ),
      this._renderNotes(section.notes),
      this._renderActions(section.actions),
    ])
  }

  private _renderInterface(section: MnSettingsSection): TemplateResult {
    return this._renderSectionFrame(section, [
      this._renderMetrics(section.metrics),
      this._renderToggles(
        section.toggles,
        'Panels',
      ),
      this._renderSelects(section.selects, 'Workspace options'),
      this._renderNotes(section.notes),
      this._renderActions(section.actions),
    ])
  }

  private _renderGeneric(section: MnSettingsSection): TemplateResult {
    const hasContent = Boolean(
      section.metrics?.length
      || section.toggles?.length
      || section.selects?.length
      || section.secrets?.length
      || section.jobs?.length
      || section.actions?.length
      || section.notes?.length
      || trimmed(section.contentSlot),
    )
    return this._renderSectionFrame(section, [
      hasContent ? nothing : this._renderCapabilityState(
        String(section.id),
        'settings',
        'Nothing to configure here',
        'This runtime did not provide any settings for this section.',
      ),
      this._renderMetrics(section.metrics),
      trimmed(section.contentSlot)
        ? html`<div class="custom-content"><slot name=${section.contentSlot!}></slot></div>`
        : nothing,
      this._renderToggles(section.toggles),
      this._renderSelects(section.selects),
      this._renderSecrets(section.secrets),
      this._renderJobs(section.jobs),
      this._renderActions(section.actions),
      this._renderNotes(section.notes),
    ])
  }

  private _renderSection(section: MnSettingsSection): TemplateResult {
    if (section.id === 'account') return this._renderAccount(section)
    if (section.id === 'appearance') return this._renderAppearance(section)
    if (section.id === 'interface') return this._renderInterface(section)
    if (section.id === 'imports') return this._renderImports(section)
    if (section.id === 'graph-ops') return this._renderGraphOps(section)
    if (section.id === 'history') return this._renderHistory(section)
    if (section.id === 'api-keys') return this._renderProviderKeys(section)
    if (section.id === 'api-mcp') return this._renderApiMcp(section)
    if (section.id === 'local-ai') return this._renderLocalAi(section)
    if (section.id === 'experimental' || section.id === 'privacy') return this._renderFeatureCards(section)
    return this._renderGeneric(section)
  }

  private _renderRetainedStatus(status: 'loading' | 'error'): TemplateResult {
    if (status === 'loading') {
      return html`
        <div class="status-banner" data-tone="loading" role="status">
          ${icon('refresh', { size: 14 })}
          <span>${t('Updating settings…')}</span>
        </div>
      `
    }
    return html`
      <div class="status-banner" data-tone="danger" role="alert">
        ${icon('alert-circle', { size: 14 })}
        <span>${this.error || t('The settings refresh failed.')}</span>
        <button type="button" class="button" @click=${() => this._refresh()}>${t('Try again')}</button>
      </div>
    `
  }

  private _renderMain(): unknown {
    const currentSection = this._section()
    const retainedSection = currentSection ?? (this.sections.length ? this._retainedSection : undefined)
    if (this.status === 'loading' || this.status === 'idle') {
      if (retainedSection) {
        return [this._renderRetainedStatus('loading'), this._renderSection(retainedSection)]
      }
      return html`<div class="state" data-state="loading" role="status"><mn-loading size="sm" text=${t('Loading settings')}></mn-loading></div>`
    }
    if (this.status === 'error') {
      if (retainedSection) {
        return [this._renderRetainedStatus('error'), this._renderSection(retainedSection)]
      }
      return html`
        <div class="state" data-state="error" role="alert">
          <mn-empty-state
            icon="alert-circle"
            title=${t('Settings failed')}
            description=${this.error || t('The settings read failed.')}
            mood="danger"
            variant="compact"
          >
            <button slot="action" type="button" class="button state-action" @click=${() => this._refresh()}>${t('Try again')}</button>
          </mn-empty-state>
        </div>
      `
    }
    const section = retainedSection
    if (!section) {
      return html`
        <div class="state">
          <mn-empty-state
            icon="settings"
            title=${t('No settings available')}
            description=${t('This workspace did not provide any settings sections.')}
            variant="compact"
          ></mn-empty-state>
        </div>
      `
    }
    // In the place it has while a status stands above it: elsewhere it would be made anew after every action, and the
    // focus, an open fold and the regions that announce would be lost.
    return [nothing, this._renderSection(section)]
  }

  render(): TemplateResult {
    return html`
      <section class="root" role="region" aria-label=${t('Settings')}>
        <header class="header">
          <span class="brand"><span class="brand-glyph">${icon('settings', { size: 18 })}</span><span class="brand-orb" aria-hidden="true">${icon('settings', { size: 15 })}</span><h1 class="brand-title">${t('Settings')}</h1></span>
          ${this.showClose ? html`<button type="button" class="close" aria-label=${t('Close settings')} @click=${() => this._close()}>
            ${icon('x', { size: 18 })}
          </button>` : nothing}
        </header>
        <div class="layout">
          ${this._renderNav()}
          <main
            class="main"
            aria-busy=${this.status === 'loading' || this.status === 'idle' ? 'true' : 'false'}
            aria-labelledby=${this._section() ? 'settings-section-title' : nothing}
          >${this._renderMain()}</main>
        </div>
      </section>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-settings-page': MnSettingsPage
  }
}
