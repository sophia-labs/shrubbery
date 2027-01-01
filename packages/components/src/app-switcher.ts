/**
 * app-switcher — the picker every bar shares: the app you are in (its picture and its name), and the list of apps it
 * opens (app-registry.ts). mn-top-bar always has it; mn-app-bar has it when a shell gives it apps.
 *
 * It is a controller with a stylesheet, not an element of its own. Drawn in the bar's own shadow root, its parts
 * (`app-picker`, `app-switcher`) and classes stay where the skins, the tests and the shell already reach them.
 */

import { localizeLabel, t } from '@shrubbery/nucleus'
import { css, html, nothing, type ReactiveController, type ReactiveControllerHost, type TemplateResult } from 'lit'
import { orderSophiaApps, sophiaApp, sophiaAppAccessibleName, type AppSubject } from './app-registry.js'
import { BEVELLED } from './bevelled-skins.js'
import { hasIcon, icon } from './icons.js'
import { hidePopover, isPopoverOpen, positionPopover, showPopover } from './popover.js'
import { sophiaMark } from './sophia-mark.js'

/**
 * An app id (the gen-2 dim-app dimension). OPEN — any string a workspace
 * config declares via `appRootRegions`, not a closed union. Slice 10: the
 * switcher used to hardcode exactly `'garden' | 'choreograph'`; it now renders
 * whatever `apps` tabs the shell supplies (config-derived), so this alias is
 * documentation, not a constraint the component enforces.
 */
export type ChromeAppId = string

/**
 * One tab the app switcher renders — the shell computes this list from the
 * active workspace config's declared apps (`deriveAppTabs`, nucleus
 * interpreter); `mn-top-bar` itself holds no app list and mints no ids.
 */
export interface ChromeAppTab {
  readonly id: ChromeAppId
  /** Empty ⇒ the app registry's name for the id. */
  readonly label: string
  /** An icons.ts glyph name. Absent ⇒ no icon, label-only tab. */
  readonly icon?: string
  /** One line for the app launcher. Absent ⇒ a known app's default, else none. */
  readonly description?: string
  /** Release stage tag ('experimental', …). Absent ⇒ a known app's catalogue stage, else none. */
  readonly stage?: string
  /** What the app opens on. An app with a graph of its own, or none, says so in its line. */
  readonly subject?: AppSubject
  /** Why it cannot be used here. The row is then dimmed, says this in place of its line, and does nothing. */
  readonly unavailable?: string
}

/**
 * One app the launcher opens by NAVIGATING (a different page: the standalone
 * Hoja app, the Choreograph route, Garden from outside the organism) rather
 * than by an in-shell `mn-app-change`. The shell builds `href` so the target
 * lands in the same workspace (`sophiaAppHref`, `?graph=`).
 */
export interface ChromeAppLink extends ChromeAppTab {
  readonly href: string
  /** A site of its own: it opens beside this one and does not take its place. */
  readonly external?: boolean
}

/** One launcher row: an in-shell tab (event) or a link (navigation). */
export type LauncherEntry =
  | { readonly kind: 'tab'; readonly app: ChromeAppTab }
  | { readonly kind: 'link'; readonly app: ChromeAppLink }

/** What a bar tells its switcher. All of it is the shell's; the switcher keeps only whether its list is open. */
export interface AppSwitcherHost extends ReactiveControllerHost, HTMLElement {
  readonly renderRoot: HTMLElement | DocumentFragment
  /** The app on screen. An id that is in no list shows as `brand`, with no current row. */
  readonly activeApp: ChromeAppId
  /** Apps that open in this page (`mn-app-change`). */
  readonly apps: readonly ChromeAppTab[]
  /** Apps that load a page. */
  readonly appLinks: readonly ChromeAppLink[]
  /** The name when no app of the list is open. */
  readonly brand: string
  readonly badge: string
  readonly glyph: string
  readonly suiteName: string
  readonly hojaHref?: string
}

export const appSwitcherStyles = css`
    /* ── Current app (the Office-style picker trigger) ── */
    .app-title {
      display: flex;
      align-items: center;
      flex-shrink: 0;
    }
    .app-picker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 8px 0 5px;
      border: 1px solid transparent;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-lg, 8px));
      background: transparent;
      color: var(--mn-top-bar-text, #111);
      font: inherit;
      cursor: pointer;
      transition: background var(--mn-transition-fast, 120ms ease), border-color var(--mn-transition-fast, 120ms ease);
    }
    .app-picker:disabled {
      cursor: default;
    }
    .app-picker:hover:not(:disabled),
    .app-picker[aria-expanded='true'] {
      background: var(--mn-color-surface-hover, rgba(0, 0, 0, 0.05));
      border-color: var(--mn-top-bar-border, rgba(0, 0, 0, 0.1));
    }
    .app-picker .masthead-name {
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-md, 16px);
      font-weight: 600;
      letter-spacing: -0.005em;
      line-height: 1;
      color: var(--mn-top-bar-text, #111);
      white-space: nowrap;
    }
    .app-picker .masthead-badge {
      padding: 2px 5px;
      border: 1px solid var(--mn-top-bar-border, rgba(0, 0, 0, 0.12));
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-full, 9999px));
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 9px;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.07em);
      line-height: 1;
      text-transform: var(--mn-flat-label-case, uppercase);
      color: var(--mn-top-bar-text-muted, #4b5563);
    }
    .app-picker .masthead-badge[hidden],
    .app-picker-caret[hidden] { display: none; }
    .app-picker-caret {
      display: inline-flex;
      color: var(--mn-top-bar-text-muted, #4b5563);
    }

    /* One sheet of white behind each application print. */
    .app-tile {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      width: 22px;
      height: 22px;
      border-radius: var(--mn-flat-control-radius, 6px);
      background: var(--mn-app-tile-default, #fff);
      color: var(--mn-app-tile-ink, #000);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 12px;
      font-weight: 700;
    }
    .app-tile[data-app-id='garden'] { background: var(--mn-app-tile-garden, var(--mn-app-tile-default)); }
    .app-tile[data-app-id='choreograph'] { background: var(--mn-app-tile-choreograph, var(--mn-app-tile-default)); }
    .app-tile[data-app-id='hoja'] { background: var(--mn-app-tile-hoja, var(--mn-app-tile-garden, var(--mn-app-tile-default))); }
    .app-tile[data-app-id='grapevine'] { background: var(--mn-app-tile-grapevine, var(--mn-app-tile-default)); }
    .app-tile[data-app-id='flow'] { background: var(--mn-app-tile-flow, var(--mn-app-tile-default)); }
    .app-tile[data-app-id='ovillo'] { background: var(--mn-app-tile-ovillo, var(--mn-app-tile-default)); }

    /* ── Floating panel: the app launcher ────────────────────────────────────
       Native top layer (popover="auto": light dismiss + Escape for free), so
       no ancestor transform/filter/overflow can clip it. This is the ONLY
       glass in the header: Garden's --mn-material-popover-* material. */
    .app-switcher {
      position: fixed;
      inset: auto;
      margin: 0;
      box-sizing: border-box;
      padding: 8px;
      border: 1px solid var(--mn-material-popover-edge, var(--mn-color-border-default, #d1d5db));
      border-radius: var(--mn-radius-popover, 16px);
      background: var(--mn-material-popover-bg, var(--mn-color-surface-raised, #fff));
      color: var(--mn-color-text-primary, #111827);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-material-popover-shadow, var(--mn-shadow-lg, 0 18px 40px rgba(15, 23, 42, 0.16))));
      backdrop-filter: var(--mn-material-popover-filter, var(--mn-window-backdrop-filter, none));
      -webkit-backdrop-filter: var(--mn-material-popover-filter, var(--mn-window-backdrop-filter, none));
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      opacity: 1;
      transform: none;
      transform-origin: top left;
      transition:
        opacity var(--mn-transition-fast, 120ms ease),
        transform var(--mn-transition-fast, 120ms ease),
        display var(--mn-transition-fast, 120ms ease) allow-discrete,
        overlay var(--mn-transition-fast, 120ms ease) allow-discrete;
    }
    .app-switcher:not(:popover-open):not([popover-open]),
    .app-switcher[hidden] {
      display: none;
    }
    @starting-style {
      .app-switcher:popover-open {
        opacity: 0;
        transform: translateY(-4px) scale(0.98);
      }
    }
    .app-switcher { width: 332px; }

    .panel-caption {
      padding: 6px 8px 8px;
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 11px;
      font-weight: 650;
      letter-spacing: var(--mn-flat-label-tracking, var(--mn-tracking-label, 0.05em));
      text-transform: var(--mn-flat-label-case, uppercase);
      color: var(--mn-material-popover-text-muted, var(--mn-color-text-muted, #4b5563));
    }
    .app-grid {
      display: grid;
      gap: 2px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .app-grid > li { min-width: 0; }
    .app-switcher-btn {
      display: grid;
      grid-template-columns: 36px 1fr auto;
      align-items: center;
      column-gap: 12px;
      /* A launcher row may be an <a> (an app link): border-box keeps width + padding inside the panel. */
      box-sizing: border-box;
      width: 100%;
      padding: 8px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--mn-color-text-primary, #111);
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background var(--mn-transition-fast, 120ms ease);
      text-decoration: none;
    }
    .app-switcher-btn .app-tile {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      font-size: 16px;
    }
    /* The plant includes its own paper. */
    .app-tile[data-app-id='garden']:has(.sophia-mark) {
      background: transparent;
      box-shadow: none;
    }
    .sophia-mark { width: 100%; height: 100%; display: block; }
    .app-switcher-btn:hover,
    .app-switcher-btn:focus-visible {
      outline: none;
      background: var(--mn-color-interactive-hover, rgba(0, 0, 0, 0.05));
    }
    .app-switcher-btn--active {
      background: var(--mn-color-interactive-selected, rgba(0, 0, 0, 0.08));
      cursor: default;
    }
    .switcher-text {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }
    .switcher-label {
      font-family: var(--mn-font-display, var(--mn-font-serif, Georgia, serif));
      font-size: 14px;
      font-weight: 650;
      line-height: 1.15;
    }
    /* Release stage tag beside an app's name (sophia-suite SophiaAppStage).
       Tokens only, so it follows light, dark and every skin; inline, so it
       wraps with the label at phone width instead of widening the row. */
    .switcher-name {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 3px 6px;
      min-width: 0;
    }
    .app-stage {
      display: inline-block;
      padding: 2px 6px;
      border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-full, 9999px));
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 9px;
      font-weight: 600;
      letter-spacing: var(--mn-flat-label-tracking, 0.07em);
      line-height: 1;
      text-transform: var(--mn-flat-label-case, uppercase);
      white-space: nowrap;
      color: var(--mn-material-popover-text-muted, var(--mn-color-text-secondary, #4b5563));
    }
    .switcher-description {
      /* Skin label flag: icon-only skins (emporium) drop the one-liners. */
      display: var(--mn-label-display, inline);
      font-family: var(--mn-font-utility, system-ui, sans-serif);
      font-size: 12px;
      line-height: 1.3;
      color: var(--mn-material-popover-text-muted, var(--mn-color-text-secondary, #4b5563));
    }
    .switcher-check {
      display: inline-flex;
      color: var(--mn-color-text-accent, #376d57);
      visibility: hidden;
    }
    .app-switcher-btn--active .switcher-check { visibility: visible; }
    /* A row that loads a page says so: the arrow stands where the current row has its check. */
    .app-switcher-btn[data-app-link] .switcher-check {
      visibility: visible;
      color: var(--mn-material-popover-text-muted, var(--mn-color-text-secondary, #4b5563));
    }
    /* Not usable here: the picture and the name step back, the sentence that says why does not. */
    .app-switcher-btn[aria-disabled='true'] { cursor: default; }
    .app-switcher-btn[aria-disabled='true'] :is(.app-tile, .switcher-name) { opacity: 0.5; }
    .app-switcher-btn[aria-disabled='true'] .switcher-description { display: inline; }
    .app-picker:focus-visible,
    .app-switcher-btn:focus-visible {
      outline: none;
      box-shadow: var(--mn-focus-ring, 0 0 0 2px currentColor);
    }
    /* The app's name as it is written, in the reader's serif. */
    :host([data-skin='emporium']) .app-picker .masthead-name {
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
    }
    :host([data-skin='emporium']) :is(.app-switcher, .app-switcher-btn, .app-switcher-btn .app-tile) {
      border-radius: var(--mn-flat-control-radius, 3px);
    }
    :host(${BEVELLED}) .app-picker {
      border-radius: 0;
    }
    :host(${BEVELLED}) .app-picker:hover:not(:disabled),
    :host(${BEVELLED}) .app-picker[aria-expanded='true'] {
      background: transparent;
      border-color: transparent;
      box-shadow: var(--mn-98-raised);
    }
    :host([data-skin='98']) .app-switcher {
      border: 0;
      border-radius: 0;
      padding: 3px;
      background: var(--mn-98-face, #c0c0c0);
      box-shadow: var(--mn-98-raised), 2px 2px 0 rgba(0, 0, 0, 0.45);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
    :host(${BEVELLED}) :is(.app-switcher-btn, .app-switcher-btn .app-tile) {
      border-radius: 0;
    }
    :host(${BEVELLED}) .app-switcher-btn:hover,
    :host(${BEVELLED}) .app-switcher-btn:focus-visible {
      background: var(--mn-98-selection, #000080);
      color: var(--mn-98-selection-text, #fff);
    }
    :host(${BEVELLED}) .app-switcher-btn:hover :is(.switcher-description, .switcher-check),
    :host(${BEVELLED}) .app-switcher-btn:focus-visible :is(.switcher-description, .switcher-check) {
      color: var(--mn-98-selection-text, #fff);
    }
    :host(${BEVELLED}) .app-picker .masthead-name {
      font-size: 13px;
      font-weight: 750;
      letter-spacing: 0;
      text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.55);
    }
    :host(${BEVELLED}) .app-picker .masthead-badge {
      border-color: currentColor;
      color: var(--mn-top-bar-text, #fff);
      letter-spacing: 0;
    }
    :host(${BEVELLED}) .app-picker-caret {
      color: var(--mn-top-bar-text, #fff);
    }
    :host(${BEVELLED}) .app-switcher-btn--active {
      box-shadow: var(--mn-98-sunken);
    }
    :host([data-skin='glass']) .app-picker {
      text-shadow: 0 1px 0 rgba(255, 255, 255, 0.62);
    }

    @media (max-width: 600px) {
      .app-picker { gap: 6px; padding: 0 4px 0 3px; }
      .app-picker .masthead-name { font-size: 15px; }
      .app-switcher { width: min(332px, calc(100vw - 16px)); }
    }
    /* Phone portrait: the picker is the app's tile and caret. The name stays its accessible label, and the room goes to
       what is open. */
    @media (max-width: 480px) {
      .app-picker .masthead-name,
      .app-picker .masthead-badge { display: none; }
    }
`

export class AppSwitcher implements ReactiveController {
  private opened = false
  /** Was the list open when the pointer went down on its trigger? (Light dismiss closes it on pointerdown; the click
      that follows must not open it again.) */
  private openAtPointerDown = false

  constructor(private readonly host: AppSwitcherHost) {
    host.addController(this)
  }

  hostDisconnected(): void {
    this.opened = false
  }

  /** One row for each id, in the suite's order. An app that opens in this page wins over a link to it. */
  entries(): readonly LauncherEntry[] {
    const { apps, appLinks, hojaHref } = this.host
    const seen = new Set(apps.map(app => app.id))
    const tabs = apps.map(app => ({ kind: 'tab', app }) as const)
    const links: LauncherEntry[] = []
    const offered: ChromeAppLink[] = [...appLinks]
    if (hojaHref && !offered.some(link => link.id === 'hoja')) offered.push({ id: 'hoja', label: '', href: hojaHref })
    for (const link of offered) {
      if (!link.href || seen.has(link.id)) continue
      seen.add(link.id)
      links.push({ kind: 'link', app: link })
    }
    return orderSophiaApps([...tabs, ...links].map(entry => ({ id: entry.app.id, entry }))).map(item => item.entry)
  }

  /** The name the trigger shows. */
  label(): string {
    const current = this.entries().find(entry => entry.app.id === this.host.activeApp)?.app
    return current ? localizeLabel(current.label || sophiaApp(current.id).label) : this.host.brand
  }

  /** Open the list with the first app focused (the shell's command and key). Nothing to list, nothing opens. */
  open(): void {
    const panel = this.panel()
    if (panel && !panel.hidden && !isPopoverOpen(panel)) this.toggle()
  }

  private panel(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>('.app-switcher')
  }

  private trigger(): HTMLElement | null {
    return this.host.renderRoot.querySelector<HTMLElement>('.app-picker')
  }

  private focused(): Element | null {
    return this.host.shadowRoot?.activeElement ?? null
  }

  private setOpened(opened: boolean): void {
    if (this.opened === opened) return
    this.opened = opened
    this.host.requestUpdate()
  }

  private toggle(): void {
    const panel = this.panel()
    const trigger = this.trigger()
    if (!panel || !trigger) return
    const wasOpen = this.openAtPointerDown || isPopoverOpen(panel)
    this.openAtPointerDown = false
    if (wasOpen) {
      this.close()
      return
    }
    showPopover(panel)
    positionPopover(trigger, panel, { placement: 'bottom-start', gap: 8 })
    this.setOpened(true)
    panel.querySelector<HTMLElement>('[data-app-row]')?.focus({ preventScroll: true })
  }

  private close(restoreFocus = false): void {
    const panel = this.panel()
    if (panel && isPopoverOpen(panel)) hidePopover(panel)
    this.setOpened(false)
    if (restoreFocus) this.trigger()?.focus({ preventScroll: true })
  }

  /** Light dismiss and Escape close the list without our help; mirror it. */
  private onToggle(event: Event): void {
    const opened = (event as Event & { newState?: string }).newState === 'open'
    this.setOpened(opened)
    if (opened) return
    // A native close must also clear the attribute fallback, or isPopoverOpen() keeps reporting a closed list as open
    // and the next click on the trigger "closes" it.
    const panel = this.panel()
    panel?.removeAttribute('popover-open')
    const active = this.focused()
    if (active && panel?.contains(active)) this.trigger()?.focus({ preventScroll: true })
  }

  /** The arrow keys, Home and End move between the apps (Tab and Escape stay native). */
  private onKeydown(event: KeyboardEvent): void {
    const panel = event.currentTarget as HTMLElement
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[data-app-row]'))
    if (items.length === 0) return
    const index = items.indexOf(this.focused() as HTMLElement)
    let next = -1
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next < 0) return
    event.preventDefault()
    items[next].focus()
  }

  private select(app: ChromeAppId): void {
    this.close(true)
    if (this.host.activeApp === app) return
    this.host.dispatchEvent(new CustomEvent('mn-app-change', { detail: { app }, bubbles: true, composed: true }))
  }

  private row(entry: LauncherEntry): TemplateResult {
    const app = entry.app
    const active = this.host.activeApp === app.id
    const identity = sophiaApp(app.id)
    const label = app.label || identity.label
    const glyph = app.icon ?? (identity.description ? identity.icon : undefined)
    const tile = glyph
      ? html`<span class="app-tile switcher-icon" data-app-id=${app.id} aria-hidden="true">${app.id === 'garden' && glyph === 'sprout' ? sophiaMark(36) : icon(glyph, { size: 27 })}</span>`
      : html`<span class="app-tile" data-app-id=${app.id} aria-hidden="true">${label.slice(0, 1)}</span>`
    const about = app.subject === 'own' ? t('Works on its own graph') : app.subject === 'none' ? t('Does not use a graph') : ''
    const description = app.unavailable || [app.description ?? identity.description, about].filter(Boolean).join(' · ')
    const stage = app.stage ?? identity.stage ?? ''
    const name = sophiaAppAccessibleName(localizeLabel(label), localizeLabel(stage))
    const stageTag = stage ? html`<span class="app-stage" data-stage=${stage} aria-hidden="true">${localizeLabel(stage)}</span>` : nothing
    const line = `app-line-${app.id}`
    // The row markup is written out in each branch (not shared through one
    // nested template that OPENS with a part): under the pinned lit-html +
    // happy-dom pair such a template commits its values one part off.
    if (entry.kind === 'link' && !active && !app.unavailable) {
      return html`<li><a
        class="app-switcher-btn"
        aria-label=${t('{app}, opens its own page', { app: name })}
        aria-describedby=${description ? line : nothing}
        data-app-row=""
        data-app-id=${app.id}
        data-app-link=""
        href=${entry.app.href}
        target=${entry.app.external ? '_blank' : nothing}
        rel=${entry.app.external ? 'noopener' : nothing}
        @click=${() => this.close()}
      >${tile}<span class="switcher-text"><span class="switcher-name"><span class="switcher-label">${localizeLabel(label)}</span>${stageTag}</span><span class="switcher-description" id=${line}>${description}</span></span><span class="switcher-check" aria-hidden="true">${icon('arrow-up-right', { size: 16 })}</span></a></li>`
    }
    return html`<li><button
      type="button"
      class="app-switcher-btn ${active ? 'app-switcher-btn--active' : ''}"
      aria-current=${active ? 'true' : 'false'}
      aria-disabled=${app.unavailable && !active ? 'true' : nothing}
      aria-label=${name}
      aria-describedby=${description ? line : nothing}
      data-app-row=""
      data-app-id=${app.id}
      @click=${() => { if (!app.unavailable || active) this.select(app.id) }}
    >${tile}<span class="switcher-text"><span class="switcher-name"><span class="switcher-label">${localizeLabel(label)}</span>${stageTag}</span><span class="switcher-description" id=${line}>${description}</span></span><span class="switcher-check" aria-hidden="true">${icon('check', { size: 16 })}</span></button></li>`
  }

  /** The trigger and its list: the whole content of an element in the bar. */
  render(): TemplateResult {
    const entries = this.entries()
    const current = entries.find(entry => entry.app.id === this.host.activeApp)?.app
    const label = this.label()
    const glyph = current
      ? current.icon ?? (sophiaApp(current.id).description ? sophiaApp(current.id).icon : this.host.glyph)
      : this.host.glyph
    // A page that is no app (Settings) has no current row, and wears the desk's picture.
    const tileId = current?.id ?? (this.host.activeApp || 'garden')
    const canPick = entries.length > 0
    return html`<button
          type="button"
          class="app-picker"
          part="app-picker"
          ?disabled=${!canPick}
          aria-expanded=${this.opened ? 'true' : 'false'}
          aria-controls="app-launcher"
          aria-label=${canPick ? `${label}. ${t('Switch app')}` : label}
          @pointerdown=${() => { const panel = this.panel(); this.openAtPointerDown = panel ? isPopoverOpen(panel) : false }}
          @click=${() => this.toggle()}
        >
          <span class="app-tile masthead-icon" data-app-id=${tileId} aria-hidden="true">${tileId === 'garden' && glyph === 'sprout' ? sophiaMark(22) : hasIcon(glyph) ? icon(glyph, { size: 17 }) : glyph}</span>
          <span class="masthead-name">${label}</span>
          <span class="masthead-badge" ?hidden=${!this.host.badge}>${this.host.badge}</span>
          <span class="app-picker-caret" aria-hidden="true" ?hidden=${!canPick}>${icon('chevron-down', { size: 12 })}</span>
        </button>
        <nav
          class="app-switcher"
          id="app-launcher"
          part="app-switcher"
          popover="auto"
          aria-label=${t('Switch app')}
          ?hidden=${entries.length === 0}
          @toggle=${(event: Event) => this.onToggle(event)}
          @keydown=${(event: KeyboardEvent) => this.onKeydown(event)}
        >
          <div class="panel-caption">${t('{suite} apps', { suite: this.host.suiteName })}</div>
          <ul class="app-grid" role="list">
          ${entries.map(entry => this.row(entry))}
          </ul>
        </nav>`
  }
}
