/**
 * mn-top-bar — the CHROME top-bar shell (backend-free).
 *
 * STRUCTURE lifted from garden/frontend/src/components/layout/mn-top-bar.ts
 * (READ-ONLY source). What garden's top bar is: a flex row of
 *   masthead(brand) → app-switcher → breadcrumbs(nav) → actions(buttons).
 *
 * What was DROPPED in the lift (this is what makes it backend-free):
 *   - EVERY store/controller import: sessionStore, filesystemStore, billingStore,
 *     apiCacheStore, ApiClient, ThemeController, nativeBridge, runtimeConfig.
 *     None are read; the component holds no zustand subscription and no token.
 *   - the breadcrumb DATA (workspace name, document title, sync state) — those
 *     come from sessionStore/filesystemStore in garden. Here the breadcrumb area
 *     is an INERT slot (`<slot name="breadcrumbs">`): a shell that has a live
 *     session binds real crumbs into it; with no binding it renders EMPTY. We do
 *     NOT fabricate "Select Workspace" / a fake doc title.
 *   - the share panel / members / directory search (all REST + apiCacheStore)
 *     — out of scope for chrome; not lifted. Quick Clip is present only as the
 *     backend-free controlled mn-quick-clip surface; the shell still owns all
 *     fetching, auth, progress, errors, and refresh behavior.
 *   - the rename/delete/create dialogs (sessionStore actions) — not lifted.
 *   - the native title-bar drag guard (Tauri-only) — not lifted.
 *
 * What was KEPT as REAL chrome (no backend coupling — pure DOM + events):
 *   - the app picker (current app tile + name) opening an Office-style app
 *     launcher, and to its right the contextual app toolbar, whose buttons are
 *     declared per app in app-toolbar.ts (Garden: Home → `mn-navigate-home`).
 *   - the app-switcher (Garden / Choreograph toggle): a controlled tab strip.
 *     `activeApp` is a PROPERTY a shell sets; clicking a tab emits
 *     `mn-app-change` (detail.app) and does NOT mutate any store.
 *   - the action buttons (theme / skin / settings): chrome that emits composed
 *     events (`mn-theme-toggle`, `mn-skin-select`, `mn-settings-toggle`); their
 *     pressed state is driven by PROPERTIES, never read from a theme store.
 *
 * This is a REAL @customElement, not a stub-that-pretends: it renders the chrome
 * shell with working interactions, and leaves the one data-bearing area (the
 * breadcrumb trail) as an inert, clearly-labeled slot rather than faking data.
 *
 * SKIN-AWARE (iteration 3b): the component mirrors the ambient [data-skin] /
 * [data-theme] onto its own host (via the SkinAware mixin — pure DOM, no
 * backend) so its shadow CSS can light up `:host([data-skin=emporium])` rules
 * and consume the skin's density / radius / label-display role tokens. Under
 * Emporium the chrome becomes 24px-tight, square-shouldered, and icon-only
 * (labels hidden via --mn-label-display); under Garden it stays the comfortable
 * rounded fern chrome. The accent / font / surface colors flow in for free
 * through the inherited --mn-* custom properties (no per-skin color code here).
 *
 * Dependencies: lit ONLY (+ nucleus contract TYPES are import-type-able but this
 * component needs none of them). The skin contract with @shrubbery/tokens is the
 * ATTRIBUTE + CSS-var NAMES, never a module import. grep-verified by the island
 * test — NO stores, NO auth, NO tauri, NO @shrubbery/runtime.
 */

import { LocaleController, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { BEVELLED } from './bevelled-skins.js'
import { icon, iconStyles } from './icons.js'
import { CHROME_PICKER_SKINS, type ChromeSkinId } from './chrome-skin.js'
import './mn-skin-picker.js'
import { appToolbarActions, type AppToolbarAction } from './app-toolbar.js'
import { AppSwitcher, appSwitcherStyles, type ChromeAppId, type ChromeAppLink, type ChromeAppTab, type LauncherEntry } from './app-switcher.js'
import { sophiaApp } from './app-registry.js'
import './mn-workspace-selector.js'
import './mn-quick-clip.js'
import './mn-access-manager.js'
import type { MnWorkspaceSelectorStatus, MnWorkspaceSummary } from './mn-workspace-selector.js'
import type { MnWorkspaceActionCapability } from './mn-workspace-selector-model.js'
import type { MnQuickClipStatus } from './mn-quick-clip.js'
import type { MnAccessManagerModel } from './mn-access-manager.js'

const WORKSPACE_CREATE_ENABLED: MnWorkspaceActionCapability = Object.freeze({ available: true })
const WORKSPACE_CREATE_ABSENT: MnWorkspaceActionCapability = Object.freeze({ available: false })

export type { ChromeAppId, ChromeAppLink, ChromeAppTab } from './app-switcher.js'

/** The built-in right-side controls a shell may show (see `controls`). */
export type ChromeControl = 'appearance' | 'quick-clip' | 'access' | 'theme' | 'skin' | 'settings'

export type { ChromeSkinId } from './chrome-skin.js'

export interface ChromeBreadcrumb {
  readonly id: string
  readonly label: string
  readonly kind?: 'graph' | 'document' | 'artifact' | 'view'
  readonly current?: boolean
  readonly disabled?: boolean
}

export interface ChromeBreadcrumbOpenDetail {
  readonly breadcrumb: ChromeBreadcrumb
}

export interface ChromeBreadcrumbMenuOpenDetail {
  readonly breadcrumb: ChromeBreadcrumb
  readonly x: number
  readonly y: number
}

@customElement('mn-top-bar')
export class MnTopBar extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    /* Shadow DOM does NOT inherit garden's global icon stylesheet, so the inline
       <svg> icons need this rule locally to follow text color (stroke:
       currentColor) instead of rendering black/invisible. */
    ${unsafeCSS(iconStyles)}

    :host {
      display: flex;
      align-items: center;
      height: var(--mn-top-bar-height, 40px);
      min-height: var(--mn-top-bar-height, 40px);
      flex: 0 0 var(--mn-top-bar-height, 40px);
      padding: 0 var(--mn-space-5, 16px);
      background: var(--mn-top-bar-bg, #fff);
      border-bottom: 1px solid var(--mn-top-bar-border, #e5e7eb);
      gap: var(--mn-space-5, 16px);
      box-sizing: border-box;
      box-shadow: var(--mn-shadow-chrome, 0 1px 4px rgba(0, 0, 0, 0.05));
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      position: relative;
      z-index: 2;
    }

    /* ── Contextual app toolbar ─────────────────────────────────────────────
       Icon-only buttons declared per app in app-toolbar.ts. A hairline rule
       separates them from the picker; they share the action buttons' size,
       radius, hover and focus treatment so the bar reads as one instrument. */
    .app-toolbar {
      display: flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
      padding-left: var(--mn-space-2, 8px);
      margin-left: calc(var(--mn-space-2, 8px) * -1);
      border-left: 1px solid var(--mn-top-bar-border, rgba(0, 0, 0, 0.12));
    }
    .app-toolbar[hidden] { display: none; }
    .toolbar-btn:disabled { opacity: 0.45; cursor: default; }
    .toolbar-btn:disabled:hover { background: transparent; color: var(--mn-top-bar-text-muted, #6b7280); }

    ${appSwitcherStyles}

    /* ── Breadcrumbs (INERT data slot) ── */
    .breadcrumbs {
      display: flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      flex: 1;
      min-width: 0;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
    }
    /* When nothing is slotted, the area is genuinely empty (no faked crumbs). */
    .breadcrumbs::slotted(*) {
      min-width: 0;
    }
    .breadcrumb-list {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      overflow: hidden;
    }
    .breadcrumb {
      max-width: min(28ch, 32vw);
      overflow: hidden;
      padding: 2px 4px;
      border: 0;
      border-radius: var(--mn-radius-control, 4px);
      background: transparent;
      color: var(--mn-top-bar-text-muted, #6b7280);
      cursor: pointer;
      font: inherit;
      font-size: var(--mn-text-xs, 12px);
      transition:
        background var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .breadcrumb:hover:not(:disabled) {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-top-bar-text, #111);
    }
    .breadcrumb[aria-current='page'] {
      color: var(--mn-top-bar-text, #111);
      cursor: default;
      font-weight: 650;
    }
    .breadcrumb--menu[aria-current='page'] {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      cursor: pointer;
    }
    /* A flex box cannot ellipsize its own bare text. */
    .breadcrumb-label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .breadcrumb-menu-caret {
      display: inline-flex;
      flex: none;
      color: var(--mn-top-bar-text-muted, #9ca3af);
    }
    .breadcrumb--menu:hover .breadcrumb-menu-caret,
    .breadcrumb--menu:focus-visible .breadcrumb-menu-caret {
      color: var(--mn-top-bar-text, #111);
    }
    .breadcrumb-separator {
      flex: 0 0 auto;
      color: var(--mn-top-bar-text-muted, #9ca3af);
    }

    /* ── Right actions ── */
    .actions {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 6px);
      flex-shrink: 0;
    }
    .actions .action-btn[hidden] { display: none; }
    /* A graph shared with this account as a Viewer: everything in it opens read-only. */
    .view-only-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: calc(var(--mn-control-height, 32px) - 8px);
      padding: 0 var(--mn-space-2, 8px);
      border: var(--mn-flat-region-border, 1px solid var(--mn-color-border-default, #d1d5db));
      border-radius: var(--mn-flat-region-radius, 999px);
      color: var(--mn-top-bar-text-muted, #6b7280);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 600;
      white-space: nowrap;
    }
    .action-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      /* Density role: a control is --mn-control-height square. Garden 28px,
         Emporium tight 24px. (Was a fixed 32px before skinning.) */
      width: var(--mn-control-height, 32px);
      height: var(--mn-control-height, 32px);
      /* WebKit's default button padding on macOS is uneven (2px top, 3px
         bottom), which set every icon half a pixel high. */
      padding: 0;
      border: none;
      /* Control radius role: Garden rounded, Emporium square. */
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-top-bar-text-muted, #6b7280);
      cursor: pointer;
      transition:
        background var(--mn-transition-fast, 120ms ease),
        color var(--mn-transition-fast, 120ms ease),
        box-shadow var(--mn-transition-fast, 120ms ease);
      font-size: 16px;
    }
    .action-btn:hover {
      background: var(--mn-color-surface-accent, #f3f4f6);
      color: var(--mn-top-bar-text, #111);
    }
    .action-btn.active {
      background: var(--mn-color-surface-accent-strong, #eef2ff);
      color: var(--mn-color-text-accent-strong, #4338ca);
      box-shadow: inset 0 0 0 1px var(--mn-color-border-subtle, transparent);
    }
    .breadcrumb:focus-visible,
    .action-btn:focus-visible {
      outline: none;
      box-shadow: var(--mn-focus-ring, 0 0 0 2px currentColor);
    }

    /* ── EMPORIUM skin (sophia structure) overrides ──────────────────────────
       The host carries data-skin=emporium (mirrored from the ambient root by the
       SkinAware mixin), so these light up portably (no :host-context needed). The
       density / radius / label flags already flow through the role tokens above;
       these add the STRUCTURAL bits a token alone can't express. */
    :host([data-skin='emporium']) {
      /* Region boundary = the stronger Emporium frame rule (Albers figure-ground)
         rather than Garden's soft 2px parchment border. */
      border-bottom: var(--mn-chrome-rule, 1px solid var(--mn-color-border-strong, #e5e7eb));
      --mn-radius-control: var(--mn-flat-control-radius, 3px);
    }
    /* By night the moon is a state, not a pressed button: quiet like its neighbours; aria-pressed says it. */
    :host([data-skin='emporium']) .theme-action.active:not(:hover) {
      background: transparent;
      color: var(--mn-top-bar-text-muted, #6b7280);
    }
    :host([data-skin='emporium']) :is(.action-btn, .theme-action.active):focus-visible { color: var(--mn-top-bar-text, #111); }
    :host([data-skin='emporium']) .theme-action.active:not(:focus-visible) { box-shadow: none; }

    /* ── 98 skin structural overrides ───────────────────────────────
       The caption bar remains the host background. Controls inside it become
       discrete silver widgets with period-correct raised/sunken bevels. */
    :host(${BEVELLED}) {
      padding-inline: 6px;
      gap: 8px;
      border: 2px solid var(--mn-98-face, #c0c0c0);
      border-bottom-color: var(--mn-98-dark, #000);
    }
    :host(${BEVELLED}) .app-toolbar {
      border-left-color: var(--mn-98-dark, #000);
    }
    :host(${BEVELLED}) .breadcrumb:hover:not(:disabled) {
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) .action-btn {
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-raised);
    }
    :host(${BEVELLED}) .action-btn:hover {
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
    }
    :host(${BEVELLED}) .action-btn:active,
    :host(${BEVELLED}) .action-btn.active {
      background: var(--mn-98-face, #c0c0c0);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-sunken);
      transform: translate(1px, 1px);
    }

    /* Glass chrome keeps the existing information architecture and replaces
       only its material: polished translucent bars and luminous controls. */
    :host([data-skin='glass']) {
      border: 1px solid var(--mn-top-bar-border);
      border-top-color: rgba(255, 255, 255, 0.82);
      border-radius: 0 0 var(--mn-radius-surface) var(--mn-radius-surface);
      box-shadow: var(--mn-shadow-chrome);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .action-btn {
      border: var(--mn-control-border);
      background: var(--mn-control-background);
      box-shadow: var(--mn-control-shadow);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .breadcrumb:hover:not(:disabled),
    :host([data-skin='glass']) .action-btn:hover {
      background: var(--mn-control-background-hover);
    }
    :host([data-skin='glass']) .action-btn:active,
    :host([data-skin='glass']) .action-btn.active {
      background: var(--mn-control-background-active);
      box-shadow: var(--mn-control-shadow-active);
    }

    /* ── Phone widths ─────────────────────────────────────────────────────
       One bar at every width, in every app: at 600px and below the bar keeps
       the picker (tile + name), the app toolbar and theme + settings, and
       folds the rest so nothing overflows a 390px screen. The breadcrumb
       region is the only flexible part; it shrinks first. */
    @media (max-width: 600px) {
      :host {
        padding: 0 var(--mn-top-bar-compact-padding, 8px);
        gap: 6px;
      }
      :host(${BEVELLED}) { padding-inline: 4px; gap: 4px; }
      .app-toolbar { padding-left: 4px; margin-left: 0; }
      .actions { gap: 2px; }
      .appearance-btn,
      .skin-action { display: none; }
      .breadcrumb { max-width: 40vw; }
    }
  `

  /**
   * The active app id — a CONTROLLED property a shell sets (gen-2 dim-app). NOT
   * read from sessionStore; the component is a pure function of this prop.
   * May legitimately match NO entry in `apps` (a stale/programmatic app the
   * active config doesn't declare) — the switcher then simply shows no tab as
   * active, rather than guessing. See `apps` and the confess-absence render
   * host (`render-workspace.ts`), which is what actually explains that state.
   */
  @property({ type: String, attribute: 'active-app' }) activeApp: ChromeAppId = 'garden'

  /**
   * The apps to render as tabs, IN ORDER — config-derived (Slice 10,
   * `06-observatory-app-dimension-defect.md` D1). Empty (the default) HIDES
   * the switcher entirely (zero pixels, out of tab order, `hidden` reflected):
   * a route with no workspace config (auth, settings, …) has nothing to
   * switch between, and a dead/disabled tab would be a worse answer than
   * confessing there is no switcher here. This replaced a hardcoded
   * two-button Garden/Choreograph strip — `mn-top-bar` itself now holds no
   * app list and mints no ids; it only ever renders what it's given.
   *
   * The switcher's wrapping `<div>` is ALWAYS in the template (never a
   * conditionally-included ChildPart) and toggles via `?hidden=`, not DOM
   * presence — this is deliberate, not stylistic. This exact template
   * position (a ChildPart sibling of the masthead) miscompiles under this
   * project's pinned lit-html/happy-dom versions when it is EVER bound an
   * empty value (`nothing`, `[]`, even an empty `html\`\``, unconditionally
   * or not): a later, unrelated attribute binding
   * (`.app-actions`'s `data-active-skin`) is committed a stale directive
   * result and throws `unsafeHTML() can only be used in child bindings` on
   * the very first render — reproduced down to a bare `${[]}` at this exact
   * spot with no other change. Filed nowhere upstream yet; worked around
   * here by keeping this ChildPart's shape constant and moving the
   * emptiness into an attribute instead.
   */
  @property({ attribute: false }) apps: readonly ChromeAppTab[] = []

  /**
   * The CURRENT APP's title when no `apps` are configured (a route with no
   * workspace config). With apps, the title is the active app's label.
   */
  @property({ type: String }) brand = sophiaApp('garden').label

  /** The suite name that captions the app launcher ("Sophia apps"). */
  @property({ type: String, attribute: 'suite-name' }) suiteName = 'Sophia'

  /**
   * Override for the contextual toolbar. Null (the default) reads the active
   * app's declared set from the registry in app-toolbar.ts; an array replaces
   * it (a shell or story with its own set).
   */
  @property({ attribute: false }) toolbarActions: readonly AppToolbarAction[] | null = null

  /** Standalone apps may supply their own actions in the slot. */
  @property({ type: Boolean, attribute: 'custom-actions-only' }) customActionsOnly = false

  /**
   * Suite route for the standalone Hoja app, separate from graph-local app
   * tabs. Unused since the app registry lists Hoja like any other app
   * (app-registry.ts): kept for one release, for shells that still set it.
   */
  @property({ type: String }) hojaHref = ''

  /**
   * Apps the launcher opens by navigation (see ChromeAppLink). Merged with
   * `apps` into ONE list in the suite's canonical order (sophia-suite.ts); an
   * in-shell tab wins over a link with the same id.
   */
  @property({ attribute: false }) appLinks: readonly ChromeAppLink[] = []

  /**
   * Which built-in right-side controls render. Null (the default) = all of
   * them, unless `customActionsOnly` is set (then none). An app that owns only
   * some of them (Hoja: its own theme, no skins) lists exactly those.
   */
  @property({ attribute: false }) controls: readonly ChromeControl[] | null = null

  /**
   * The masthead brand glyph — a configurable ICON NAME (see icons.ts), default a
   * Garden identity (printed by the masthead and app picker). A shell may set any
   * registered icon name (e.g. 'hexagon', 'leaf', 'diamond').
   */
  @property({ type: String }) glyph = 'sprout'

  /** Optional badge beside the app title (e.g. 'staging'). Empty — the default — renders nothing. */
  @property({ type: String }) badge = ''

  /** Dark-mode pressed state — a CONTROLLED prop, never read from a theme store. */
  @property({ type: Boolean, attribute: 'is-dark' }) isDark = false

  /** Current visual identity — a CONTROLLED prop, never read from a store. */
  @property({ type: String, attribute: 'active-skin' }) activeSkin: ChromeSkinId = 'garden'

  /** The skins the picker offers, in order; a shell with its own set passes it once. */
  @property({ attribute: false }) skins: readonly ChromeSkinId[] = CHROME_PICKER_SKINS

  /** Live graph/document path supplied by the shell. Empty preserves the slot seam. */
  @property({ attribute: false }) breadcrumbs: readonly ChromeBreadcrumb[] = []

  /** Null preserves the original inert breadcrumb-only seam. An array enables tenancy UI. */
  @property({ attribute: false }) workspaces: readonly MnWorkspaceSummary[] | null = null

  @property({ type: String }) workspaceStatus: MnWorkspaceSelectorStatus = 'idle'
  @property({ type: String }) workspaceError = ''
  @property({ type: String }) activeWorkspaceId = ''
  @property({ type: String }) workspaceBusyId = ''
  /** False leaves "New Workspace" out of the selector (a person who may not create graphs). */
  @property({ type: Boolean, attribute: 'workspace-create-available' }) workspaceCreateAvailable = true

  /** Controlled Quick Clip visibility/status; absent graph means no trigger. */
  @property({ type: Boolean }) quickClipAvailable = false
  @property({ type: String }) quickClipStatus: MnQuickClipStatus = 'idle'
  @property({ type: String }) quickClipError = ''

  /** Hosted gateway member grants. Null means this deployment has no access surface. */
  @property({ attribute: false }) access: MnAccessManagerModel | null = null

  private readonly _apps = new AppSwitcher(this)

  /** Open the list of apps, with the first of them focused (the shell's command and key). Nothing to list, nothing opens. */
  openApps(): void {
    this._apps.open()
  }

  /** Close the list, when something else is about to take the keyboard. */
  closeApps(): void {
    this._apps.close()
  }

  /** Left/Right/Home/End move between toolbar buttons (Tab leaves the group). */
  private _onToolbarKeydown(event: KeyboardEvent): void {
    const bar = event.currentTarget as HTMLElement
    const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>('button:not([disabled])'))
    if (buttons.length < 2) return
    const index = buttons.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement)
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % buttons.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = buttons.length - 1
    if (next < 0) return
    event.preventDefault()
    buttons[next].focus()
  }

  /** The launcher rows: tabs + links (+ the Hoja sugar), one per id, in suite order. */
  launcherEntries(): readonly LauncherEntry[] {
    return this._apps.entries()
  }

  private _showControl(control: ChromeControl): boolean {
    if (this.controls) return this.controls.includes(control)
    return !this.customActionsOnly
  }

  /** The toolbar for the active app: the override, else the registry entry. */
  private _toolbar(): readonly AppToolbarAction[] {
    return this.toolbarActions ?? appToolbarActions(this.activeApp)
  }

  private _emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  private _openBreadcrumb(breadcrumb: ChromeBreadcrumb, event: MouseEvent): void {
    if (breadcrumb.disabled) return
    // The current crumb has nowhere to navigate to (you're already there) —
    // that click was previously just a no-op. For a document crumb, open a
    // document-actions menu instead, giving the top bar a per-document menu
    // at all (there wasn't one anywhere before this).
    if (breadcrumb.current) {
      if (breadcrumb.kind !== 'document') return
      const target = event.currentTarget as HTMLElement
      const rect = target.getBoundingClientRect()
      this._emit('mn-breadcrumb-menu-open', {
        breadcrumb,
        x: rect.left,
        y: rect.bottom,
      } satisfies ChromeBreadcrumbMenuOpenDetail)
      return
    }
    this._emit('mn-breadcrumb-open', { breadcrumb } satisfies ChromeBreadcrumbOpenDetail)
  }

  render() {
    const appLabel = this._apps.label()
    const toolbar = this._toolbar()
    const visibleBreadcrumbs = this.workspaces === null
      ? this.breadcrumbs
      : this.breadcrumbs.filter(breadcrumb => breadcrumb.kind !== 'graph')
    return html`
      <div class="app-title" part="app-title">${this._apps.render()}</div>

      <!-- Contextual toolbar: the active app's declared set (app-toolbar.ts).
           Always in the template and hidden when empty, for the same ChildPart
           reason the launcher is (see the note on \`apps\`). -->
      <div
        class="app-toolbar"
        part="app-toolbar"
        role="toolbar"
        aria-label=${`${appLabel} tools`}
        ?hidden=${toolbar.length === 0}
        @keydown=${this._onToolbarKeydown}
      >
        ${toolbar.map(action => html`<button
          type="button"
          class="action-btn toolbar-btn"
          data-app-action=${action.id}
          aria-label=${localizeLabel(action.label)}
          title=${localizeLabel(action.label)}
          ?disabled=${Boolean(action.disabled)}
          @click=${() => { if (!action.disabled) this._emit(action.event, action.detail) }}
        >${icon(action.icon)}</button>`)}
      </div>

      <!--
        INERT breadcrumb slot. In garden this renders live workspace + document
        crumbs sourced from the session. Here it is an empty slot — a shell with
        a live session binds crumbs in; with no binding it stays empty (no faked
        "Select Workspace" / fake doc title).
      -->
      <nav
        class="breadcrumbs"
        part="breadcrumbs"
        aria-label=${t('Breadcrumb')}
        data-inert-slot=${this.breadcrumbs.length === 0 ? 'breadcrumbs' : nothing}
      >
        ${this.workspaces !== null ? html`<mn-workspace-selector
          .workspaces=${this.workspaces}
          .status=${this.workspaceStatus}
          .error=${this.workspaceError}
          .activeGraphId=${this.activeWorkspaceId}
          .busyGraphId=${this.workspaceBusyId}
          .createCapability=${this.workspaceCreateAvailable ? WORKSPACE_CREATE_ENABLED : WORKSPACE_CREATE_ABSENT}
        ></mn-workspace-selector>` : nothing}
        ${visibleBreadcrumbs.length > 0
          ? html`<div class="breadcrumb-list">
              ${visibleBreadcrumbs.map((breadcrumb) => {
                const isCurrentDocument = Boolean(breadcrumb.current) && breadcrumb.kind === 'document'
                return html`<button
                  type="button"
                  class="breadcrumb ${isCurrentDocument ? 'breadcrumb--menu' : ''}"
                  data-breadcrumb-id="${breadcrumb.id}"
                  data-kind="${breadcrumb.kind ?? 'view'}"
                  aria-current="${breadcrumb.current ? 'page' : 'false'}"
                  aria-haspopup=${isCurrentDocument ? 'menu' : nothing}
                  title=${isCurrentDocument ? `${breadcrumb.label} — ${t('Document actions')}` : nothing}
                  ?disabled=${Boolean(breadcrumb.disabled)}
                  @click=${(event: MouseEvent) => this._openBreadcrumb(breadcrumb, event)}
                >${isCurrentDocument
                  ? html`<span class="breadcrumb-label">${breadcrumb.label}</span><span class="breadcrumb-menu-caret" aria-hidden="true">${icon('chevron-down', { size: 12 })}</span>`
                  : breadcrumb.label}</button>`
              })}
            </div>`
          : this.workspaces === null ? html`<slot name="breadcrumbs"></slot>` : nothing}
      </nav>

      <div class="actions" part="actions">
        <button
          class="action-btn appearance-btn"
          ?hidden=${!this._showControl('appearance')}
          title=${t('Appearance menu')}
          aria-label=${t('Appearance menu')}
          aria-haspopup="menu"
          @click=${(event: MouseEvent) => {
            const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
            this.dispatchEvent(new CustomEvent('mn-appearance-menu', { detail: { x: box.left, y: box.bottom + 4 }, bubbles: true, composed: true }))
          }}
        >${icon('sliders', { size: 16 })}</button>
        ${this.quickClipAvailable && this._showControl('quick-clip') ? html`<mn-quick-clip
          .status=${this.quickClipStatus}
          .error=${this.quickClipError}
        ></mn-quick-clip>` : nothing}
        ${this.access?.currentRole === 'viewer' ? html`<span class="view-only-chip" data-view-only role="status" title=${t('sharing.readOnlyViewer')}>
          ${icon('eye', { size: 13 })}${t('sharing.viewOnly')}
        </span>` : nothing}
        ${this.access && this._showControl('access') ? html`<mn-access-manager .model=${this.access}></mn-access-manager>` : nothing}
        <button
          class="action-btn theme-action ${this.isDark ? 'active' : ''}"
          data-action="theme"
          ?hidden=${!this._showControl('theme')}
          aria-label=${t('Toggle theme')}
          aria-pressed=${this.isDark ? 'true' : 'false'}
          @click=${() => this._emit('mn-theme-toggle')}
        >
          ${icon(this.isDark ? 'moon' : 'sun')}
        </button>
        <mn-skin-picker
          class="skin-action"
          ?hidden=${!this._showControl('skin')}
          data-action="skin"
          .value=${this.activeSkin}
          .skins=${this.skins}
        ></mn-skin-picker>
        <button
          class="action-btn settings-action"
          data-action="settings"
          ?hidden=${!this._showControl('settings')}
          aria-label=${t('Settings')}
          @click=${() => this._emit('mn-settings-toggle')}
        >
          ${icon('settings')}
        </button>
        <!-- A shell may slot extra actions (search, share, feedback) here. -->
        <slot name="actions">${nothing}</slot>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-top-bar': MnTopBar
  }
}
