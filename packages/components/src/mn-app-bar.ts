/**
 * mn-app-bar — a RICHER, GENERAL product top bar (backend-free, skin-aware).
 *
 * WHY a new component (not just mn-top-bar):
 * ──────────────────────────────────────────
 * mn-top-bar lifted garden's CHROME shell (masthead + app-switcher + inert
 * breadcrumb slot + theme/skin/settings actions) — the LAYOUT bar a workspace
 * render-host stamps. mn-app-bar lifts MORE of garden's real top bar STRUCTURE
 * (READ-ONLY garden/frontend/src/components/layout/mn-top-bar.ts) — specifically
 * the two data-bearing regions garden's bar has that the chrome bar deliberately
 * dropped:
 *   - a SEARCH / FILTER input (garden's directory/database search field), and
 *   - a real BREADCRUMB TRAIL (garden's workspace → document crumb row),
 * generalized into a CONTROLLED, customizable, skin-aware product bar. It is the
 * bar a DEDICATED app shell (apps/emporium — the 4th shell) drives, where the
 * masthead, search placeholder, breadcrumbs, and nav are all the SHELL's data.
 *
 * GENERALIZED — not a port of garden's app-specific bits:
 *   - NO store/controller/auth/tauri import (same island discipline as the chrome
 *     bars; grep-verified by the components island test).
 *   - the breadcrumb DATA is a CONTROLLED `.crumbs` PROPERTY the shell sets (an
 *     array of {label, id?}); garden sources these from sessionStore — here the
 *     shell owns them. With no crumbs the trail renders EMPTY (never faked).
 *   - the search is a CONTROLLED input: `.query` is the value, typing emits
 *     `mn-search` (detail.query) + Enter emits `mn-search-submit`; the bar holds
 *     no list, does no fetch, keeps no debounce timer tied to any API.
 *   - the masthead label/badge/glyph are PROPS (Emporium sets brand="Emporium").
 *   - nav + extra actions are SLOTS (`nav`, `actions`) the shell fills.
 *
 * SKIN-AWARE: via the SkinAware mixin it mirrors the ambient [data-skin] /
 * [data-theme] onto its host, so `:host([data-skin=emporium])` shadow rules light
 * up (small corners, tight density, the masthead in the serif) and the accent
 * / font / surface colors flow in through the inherited --mn-* role tokens. Under
 * Garden it is the comfortable rounded fern bar; under Emporium (Sophia) the
 * Sophia Blue Swiss bar. NO per-skin color code lives here — only the structural skin bits a
 * token alone cannot express.
 *
 * A PUBLIC SITE'S BAR TOO (2026-11-03, the Nidra site): with `home-href` the
 * masthead is a real link (keyboard, middle-click, a URL to copy) instead of a
 * clickable div; `controls` chooses which built-in actions show (a public page
 * wants the theme toggle and neither the skin picker nor settings); and on a
 * narrow bar the badge folds away, the gaps tighten and the slotted nav may
 * scroll sideways instead of pushing the actions off the edge.
 *
 * THE LIST OF APPS (2027-01-01): given `apps` or `appLinks`, the masthead's place is taken by the picker mn-top-bar has
 * (app-switcher.ts: the app you are in, and the list it opens), and the way home becomes a button beside it. A bar that
 * is given neither is as it was.
 *
 * Dependencies: lit ONLY (+ the SkinAware mixin, which is DOM-only). NO stores,
 * NO auth, NO tauri, NO @shrubbery/runtime, NO @shrubbery/render.
 */

import { LocaleController, localizeLabel, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { BEVELLED } from './bevelled-skins.js'
import { icon, iconStyles, hasIcon } from './icons.js'
import { AppSwitcher, appSwitcherStyles, type ChromeAppId, type ChromeAppLink, type ChromeAppTab } from './app-switcher.js'
import { CHROME_PICKER_SKINS, type ChromeSkinId } from './chrome-skin.js'
import './mn-skin-picker.js'

/**
 * One breadcrumb in the trail. `id` is the SHELL's opaque handle (a route key, a
 * pack name…) echoed back in the `mn-crumb` event so the shell can navigate; the
 * last crumb is the current location (rendered as plain, non-interactive text).
 */
export interface MnCrumb {
  /** The visible crumb label (e.g. 'Emporium', a pack name, a class name). */
  readonly label: string
  /** The shell's opaque handle for this crumb (echoed in mn-crumb.detail.id). */
  readonly id?: string
}

/** A built-in action the bar can show (`controls`): the theme toggle, the skin picker, settings. */
export type MnAppBarControl = 'theme' | 'skin' | 'settings'

/** The default `controls`: every built-in action, in the bar's order. */
export const MN_APP_BAR_CONTROLS: readonly MnAppBarControl[] = Object.freeze(['theme', 'skin', 'settings'])

@customElement('mn-app-bar')
export class MnAppBar extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    /* Shadow DOM does NOT inherit garden's global icon stylesheet, so the inline
       <svg> icons need this rule locally to follow text color (stroke:
       currentColor) instead of rendering black/invisible. */
    ${unsafeCSS(iconStyles)}

    :host {
      display: flex;
      align-items: center;
      container-type: inline-size;
      container-name: mn-app-bar;
      height: var(--mn-app-bar-height, var(--mn-top-bar-height, 52px));
      padding: 0 var(--mn-space-5, 16px);
      background: var(--mn-top-bar-bg, #fff);
      border-bottom: 2px solid var(--mn-top-bar-border, #e5e7eb);
      gap: var(--mn-space-5, 16px);
      box-sizing: border-box;
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      color: var(--mn-top-bar-text, #111);
    }

    /* ── Masthead / brand (static chrome, click → mn-navigate-home) ── */
    .masthead {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      flex-shrink: 0;
      cursor: pointer;
      border-radius: var(--mn-radius-control, 6px);
      padding: 4px 8px 4px 0;
      transition: background 0.15s;
    }
    .masthead:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
    }
    a.masthead {
      color: inherit;
      text-decoration: none;
    }
    .masthead:focus-visible,
    .action-btn:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #2563eb));
      outline-offset: 2px;
    }
    .masthead-glyph {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      font-size: 20px;
      line-height: 1;
      color: var(--mn-color-accent, var(--mn-top-bar-text, #111));
    }
    .masthead-text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.1;
    }
    .masthead-name {
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-lg, 18px);
      font-weight: 700;
      letter-spacing: 0.01em;
      color: var(--mn-top-bar-text, #111);
    }
    .masthead-badge {
      font-size: 9px;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.08em);
      text-transform: var(--mn-flat-label-case, uppercase);
      color: var(--mn-color-text-accent, #6366f1);
      margin-top: 1px;
    }

    ${appSwitcherStyles}
    a.action-btn { text-decoration: none; }

    /* ── Search / filter (controlled input) ── */
    .search-slot,
    .masthead-slot {
      /* Keep the conditional binding inside an element; happy-dom drops root child markers. */
      display: contents;
    }
    .search {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 1 280px;
      min-width: 0;
      height: var(--mn-control-height, 32px);
      padding: 0 10px;
      background: var(--mn-color-surface-sunken, #f3f4f6);
      border: 1px solid var(--mn-color-border-default, #e5e7eb);
      border-radius: var(--mn-radius-control, 6px);
      transition: border-color 0.12s, background 0.12s;
    }
    .search:focus-within {
      border-color: var(--mn-color-border-focus, var(--mn-color-accent, #6366f1));
      background: var(--mn-color-surface-raised, #fff);
    }
    .search-glyph {
      flex-shrink: 0;
      font-size: 13px;
      color: var(--mn-color-text-muted, #9ca3af);
    }
    .search-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      font: inherit;
      font-size: var(--mn-text-sm, 13px);
      color: var(--mn-color-text-primary, #111);
    }
    .search-input::placeholder {
      color: var(--mn-color-text-muted, #9ca3af);
    }
    .search-clear {
      flex-shrink: 0;
      border: none;
      background: transparent;
      cursor: pointer;
      font-size: 13px;
      line-height: 1;
      color: var(--mn-color-text-muted, #9ca3af);
      padding: 0 2px;
    }
    .search-clear:hover {
      color: var(--mn-color-text-secondary, #374151);
    }

    /* ── Breadcrumb trail (controlled data + an optional slot) ── */
    .breadcrumbs {
      display: flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      flex: 1;
      min-width: 0;
      overflow: hidden;
    }
    .crumb-item {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-1, 4px);
      min-width: 0;
    }
    .crumb {
      display: inline-flex;
      align-items: center;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: var(--mn-text-sm, 13px);
      border: none;
      background: transparent;
      font: inherit;
      padding: 2px 4px;
      border-radius: var(--mn-radius-control, 4px);
      color: var(--mn-color-text-secondary, #4b5563);
    }
    button.crumb {
      cursor: pointer;
    }
    button.crumb:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-color-text-primary, #111);
    }
    .crumb--current {
      color: var(--mn-color-text-primary, #111);
      font-weight: 600;
    }
    .crumb-sep {
      flex-shrink: 0;
      color: var(--mn-color-text-muted, #9ca3af);
      font-size: 12px;
      user-select: none;
    }

    /* ── Nav (shell-slotted) ── */
    .nav {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      flex-shrink: 0;
    }
    /* ── Narrow bars: fold the badge, tighten, let the nav scroll sideways ── */
    @container mn-app-bar (max-width: 560px) {
      .masthead-badge {
        display: none;
      }
      .actions {
        flex-shrink: 1;
        min-width: 0;
        gap: var(--mn-space-1, 4px);
      }
      ::slotted([slot='nav']) {
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
      }
    }

    /* ── Right actions (theme / skin / settings + slot) ── */
    .actions {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 6px);
      flex-shrink: 0;
    }
    .action-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: var(--mn-control-height, 32px);
      height: var(--mn-control-height, 32px);
      border: none;
      border-radius: var(--mn-radius-control, 6px);
      background: transparent;
      color: var(--mn-top-bar-text-muted, #6b7280);
      cursor: pointer;
      transition: all 0.15s;
      font-size: 16px;
    }
    .action-btn:hover {
      background: var(--mn-color-surface-hover, #f3f4f6);
      color: var(--mn-top-bar-text, #111);
    }
    .action-btn.active {
      background: var(--mn-color-surface-accent, #eef2ff);
      color: var(--mn-color-text-accent-strong, #4338ca);
    }

    /* ── EMPORIUM skin structural overrides (sophia structure) ───────────────
       The host carries data-skin=emporium (mirrored by SkinAware), so these light
       up portably. Density / radius flow through the role tokens above; these add
       the structural bits a token alone can't express. */
    :host([data-skin='emporium']) {
      border-bottom: var(--mn-chrome-rule, 1px solid var(--mn-color-border-strong, #e5e7eb));
      --mn-radius-control: var(--mn-flat-control-radius, 3px);
    }
    :host([data-skin='emporium']) .masthead-name {
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
      letter-spacing: 0;
      font-size: var(--mn-text-md, 16px);
    }
    :host([data-skin='emporium']) .action-btn.active:not(:hover) {
      background: transparent;
      color: var(--mn-top-bar-text-muted, #6b7280);
    }

    :host(${BEVELLED}) {
      padding-inline: 6px;
      gap: 8px;
      border: 2px solid var(--mn-98-face, #c0c0c0);
      border-bottom-color: var(--mn-98-dark, #000);
    }
    :host(${BEVELLED}) .masthead {
      padding: 1px 5px 1px 0;
      border-radius: 0;
    }
    :host(${BEVELLED}) .masthead:hover {
      background: transparent;
    }
    :host(${BEVELLED}) .masthead-name {
      font-size: 13px;
      font-weight: 750;
      letter-spacing: 0;
      text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.55);
    }
    :host(${BEVELLED}) .masthead-badge {
      color: var(--mn-top-bar-text, #fff);
      letter-spacing: 0;
    }
    :host(${BEVELLED}) .search {
      border: 0;
      border-radius: 0;
      background: var(--mn-color-surface-sunken, #fff);
      color: var(--mn-color-text-primary, #000);
      box-shadow: var(--mn-98-sunken);
    }
    :host(${BEVELLED}) .crumb:hover {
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

    :host([data-skin='glass']) {
      border: 1px solid var(--mn-top-bar-border);
      border-top-color: rgba(255, 255, 255, 0.82);
      border-radius: 0 0 var(--mn-radius-surface) var(--mn-radius-surface);
      box-shadow: var(--mn-shadow-chrome);
      backdrop-filter: var(--mn-window-backdrop-filter);
    }
    :host([data-skin='glass']) .masthead {
      text-shadow: 0 1px 0 rgba(255, 255, 255, 0.62);
    }
    :host([data-skin='glass']) .search {
      border: var(--mn-control-border);
      background: var(--mn-color-surface-sunken);
      box-shadow: var(--mn-control-shadow-active);
    }
    :host([data-skin='glass']) .action-btn {
      border: var(--mn-control-border);
      background: var(--mn-control-background);
      box-shadow: var(--mn-control-shadow);
    }
    :host([data-skin='glass']) .crumb:hover,
    :host([data-skin='glass']) .action-btn:hover {
      background: var(--mn-control-background-hover);
    }
    :host([data-skin='glass']) .action-btn:active,
    :host([data-skin='glass']) .action-btn.active {
      background: var(--mn-control-background-active);
      box-shadow: var(--mn-control-shadow-active);
    }
  `

  /** The masthead brand label. Default 'App'; a shell sets 'Emporium'. */
  @property({ type: String }) brand = 'App'

  /** The masthead badge (e.g. 'live', 'alpha'). */
  @property({ type: String }) badge = ''

  /**
   * The masthead glyph. Prefer a registered ICON NAME (see icons.ts) — it renders
   * as an inline Goo impression. Default 'diamond' (a real icon, was the '◆' emoji).
   * For backward-compat a non-icon string still renders as literal text (so a
   * shell that sets a custom char/emoji keeps working).
   */
  @property({ type: String }) glyph = 'diamond'

  /** The search input value — CONTROLLED by the shell (never self-mutated). */
  @property({ type: String }) query = ''

  /** The search input placeholder. */
  @property({ type: String }) searchPlaceholder = 'Search…'

  /** When false, the search region is omitted entirely (some shells have no search). */
  @property({ type: Boolean, attribute: 'show-search' }) showSearch = true

  /** The breadcrumb trail — a CONTROLLED array the shell sets. Empty ⇒ no trail. */
  @property({ attribute: false }) crumbs: readonly MnCrumb[] = []

  /** Dark-mode pressed state — CONTROLLED, never read from a theme store. */
  @property({ type: Boolean, attribute: 'is-dark' }) isDark = false

  /** Current visual identity — CONTROLLED, never read from a store. */
  @property({ type: String, attribute: 'active-skin' }) activeSkin: ChromeSkinId = 'garden'

  /** The skins the picker offers, in order; a shell with its own set passes it once. */
  @property({ attribute: false }) skins: readonly ChromeSkinId[] = CHROME_PICKER_SKINS

  /** When false, the built-in theme/skin/settings actions are omitted (slot only). */
  @property({ type: Boolean, attribute: 'show-actions' }) showActions = true

  /**
   * Which built-in actions show, in the bar's order (theme, skin, settings);
   * default all three. `show-actions=false` still hides them all.
   */
  @property({ attribute: false }) controls: readonly MnAppBarControl[] = MN_APP_BAR_CONTROLS

  /**
   * When set, the masthead is a link to this URL (the site's home). Activating
   * it still emits `mn-navigate-home`, so a shell can route in place
   * (`preventDefault()` on the event's original click is the shell's choice).
   */
  @property({ type: String, attribute: 'home-href' }) homeHref = ''

  /** The apps the picker lists (app-registry.ts `listApps`); with these or `appLinks` it stands in the masthead's place. */
  @property({ attribute: false }) apps: readonly ChromeAppTab[] = []

  /** The apps of the list that load a page. */
  @property({ attribute: false }) appLinks: readonly ChromeAppLink[] = []

  /** Which app of the list this is; the picker shows its name and picture. In no list, it shows `brand` and `glyph`. */
  @property({ type: String, attribute: 'active-app' }) activeApp: ChromeAppId = ''

  /** The suite name that captions the list ("Sophia apps"). */
  @property({ type: String, attribute: 'suite-name' }) suiteName = 'Sophia'

  private readonly _apps = new AppSwitcher(this)

  /** Open the list of apps, with the first of them focused. Nothing to list, nothing opens. */
  openApps(): void {
    this._apps.open()
  }

  private _emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  private _onSearchInput(e: Event): void {
    // CONTROLLED: emit the new value; the shell decides whether to set `.query`.
    const value = (e.target as HTMLInputElement).value
    this._emit('mn-search', { query: value })
  }

  private _onSearchKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      this._emit('mn-search-submit', { query: (e.target as HTMLInputElement).value })
    } else if (e.key === 'Escape') {
      this._emit('mn-search', { query: '' })
    }
  }

  private _onCrumb(crumb: MnCrumb): void {
    this._emit('mn-crumb', { id: crumb.id, label: crumb.label })
  }

  /** One crumb's element (current = plain span, earlier interactive = button). */
  private _crumbEl(c: MnCrumb, isCurrent: boolean): TemplateResult {
    if (isCurrent || c.id === undefined) {
      return html`<span
        class="crumb crumb--current"
        aria-current=${isCurrent ? 'page' : nothing}
        >${localizeLabel(c.label)}</span
      >`
    }
    return html`<button class="crumb" @click=${() => this._onCrumb(c)}>${localizeLabel(c.label)}</button>`
  }

  /** Activating a linked masthead: emit, and let a shell that routes in place cancel the navigation. */
  private _onHomeLink(e: MouseEvent): void {
    const routed = !this.dispatchEvent(new CustomEvent('mn-navigate-home', { bubbles: true, composed: true, cancelable: true }))
    // A plain click the shell handled stays in place; modified clicks (new tab) always follow the link.
    if (routed && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) e.preventDefault()
  }

  render() {
    const last = this.crumbs.length - 1
    const shows = (control: MnAppBarControl) => this.showActions && this.controls.includes(control)
    const listed = this._apps.entries().length > 0
    const mastheadBody = html`<span class="masthead-glyph" aria-hidden="true"
          >${hasIcon(this.glyph) ? icon(this.glyph, { size: 20 }) : this.glyph}</span
        >
        <span class="masthead-text">
          <span class="masthead-name">${this.brand}</span>
          ${this.badge ? html`<span class="masthead-badge">${this.badge}</span>` : nothing}
        </span>`
    return html`
      <div class="masthead-slot">
        ${listed
          ? html`<div class="app-title" part="app-title">${this._apps.render()}</div>`
          : this.homeHref
            ? html`<a class="masthead" part="masthead" href=${this.homeHref} @click=${this._onHomeLink}>${mastheadBody}</a>`
            : html`<div class="masthead" part="masthead" @click=${() => this._emit('mn-navigate-home')}>${mastheadBody}</div>`}
      </div>

      <div class="masthead-slot">
        ${!listed
          ? nothing
          : this.homeHref
            ? html`<a class="action-btn" part="home" data-action="home" href=${this.homeHref} aria-label=${t('Home')} title=${t('Home')} @click=${this._onHomeLink}>${icon('home')}</a>`
            : html`<button type="button" class="action-btn" part="home" data-action="home" aria-label=${t('Home')} title=${t('Home')} @click=${() => this._emit('mn-navigate-home')}>${icon('home')}</button>`}
      </div>

      <div class="search-slot">
        ${this.showSearch
          ? html`<div class="search" part="search">
              <span class="search-glyph" aria-hidden="true">${icon('search', { size: 14 })}</span>
              <input
                autocapitalize="off"
                autocorrect="off"
                writingsuggestions="false"
                class="search-input"
                type="text"
                .value=${this.query}
                placeholder=${this.searchPlaceholder}
                aria-label=${this.searchPlaceholder}
                spellcheck="false"
                @input=${this._onSearchInput}
                @keydown=${this._onSearchKeydown}
              />
              ${this.query
                ? html`<button
                    class="search-clear"
                    aria-label=${t('Clear search')}
                    @click=${() => this._emit('mn-search', { query: '' })}
                  >
                    ${icon('x', { size: 13 })}
                  </button>`
                : nothing}
            </div>`
          : nothing}
      </div>

      <nav class="breadcrumbs" part="breadcrumbs" aria-label=${t('Breadcrumb')}>
        ${this.crumbs.map(
          (c, i) => html`<span class="crumb-item"
            >${i > 0 ? html`<span class="crumb-sep" aria-hidden="true">/</span>` : nothing}${this._crumbEl(c, i === last)}</span
          >`,
        )}
        <slot name="breadcrumbs"></slot>
      </nav>

      <div class="actions" part="actions">
        <slot name="nav"></slot>
        ${shows('theme')
          ? html`<button
                class="action-btn ${this.isDark ? 'active' : ''}"
                data-action="theme"
                aria-label=${t('Toggle theme')}
                aria-pressed=${this.isDark ? 'true' : 'false'}
                @click=${() => this._emit('mn-theme-toggle')}
              >
                ${icon(this.isDark ? 'moon' : 'sun')}
              </button>`
          : nothing}
        ${shows('skin')
          ? html`<mn-skin-picker
                class="skin-action"
                data-action="skin"
                .value=${this.activeSkin}
                .skins=${this.skins}
              ></mn-skin-picker>`
          : nothing}
        ${shows('settings')
          ? html`<button
                class="action-btn"
                data-action="settings"
                aria-label=${t('Settings')}
                @click=${() => this._emit('mn-settings-toggle')}
              >
                ${icon('settings')}
              </button>`
          : nothing}
        <slot name="actions">${nothing}</slot>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-app-bar': MnAppBar
  }
}
