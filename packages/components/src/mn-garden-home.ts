/**
 * Controlled account-level Garden home.
 *
 * This is the doorway into graphs, not the existing graph-scoped mn-home-view.
 * The host supplies account and graph-catalog truth; this component emits only
 * graph, access, account, refresh, and create intents. Object kinds and their
 * compatible faces belong to Emporium inside an opened graph — Home never
 * invents an invitation inbox, app template, or launchable "surface".
 */

import { LocaleController, localeSource, t } from '@shrubbery/nucleus'
import { LitElement, css, html, nothing, unsafeCSS } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { SkinAware } from './skin-aware.js'
import { icon, iconStyles } from './icons.js'
import { sophiaMark } from './sophia-mark.js'
import { readerPlate } from './reader-plates.js'
import { workspaceDisambiguatedTitle, workspaceDisplayPath, workspaceKey } from './mn-workspace-selector-model.js'
import { inkRegion, inkText } from './ink-rules.js'
import type {
  MnWorkspaceRole,
  MnWorkspaceSummary,
} from './mn-workspace-selector-model.js'
import './mn-avatar.js'
import './mn-badge.js'
import './mn-button.js'

const orangery = new URL('./orangery.webp', import.meta.url).href
const orangeryNight = new URL('./orangery-night.webp', import.meta.url).href

export type MnGardenHomeStatus = 'idle' | 'loading' | 'ready' | 'error'
export type MnGardenHomeCreateStatus = 'idle' | 'creating' | 'error'

export interface MnGardenHomeAccount {
  readonly userId: string
  readonly displayName: string
  readonly email?: string
  readonly avatarUrl?: string
}

export interface MnGardenHomeWorkspaceDetail {
  readonly workspace: MnWorkspaceSummary
}

export type MnGardenHomeCreateDetail = Readonly<Record<string, never>>

export interface MnGardenHomeAccountDetail {
  readonly account: MnGardenHomeAccount
}

export interface MnGardenHomeIntentDetailMap {
  readonly 'mn-garden-home-refresh': Readonly<Record<string, never>>
  readonly 'mn-garden-home-open-graph': MnGardenHomeWorkspaceDetail
  readonly 'mn-garden-home-device-copy': MnGardenHomeWorkspaceDetail
  readonly 'mn-garden-home-manage-access': MnGardenHomeWorkspaceDetail
  readonly 'mn-garden-home-create': MnGardenHomeCreateDetail
  readonly 'mn-garden-home-start-onboarding': Readonly<Record<string, never>>
  readonly 'mn-garden-home-account': MnGardenHomeAccountDetail
  /** A workspace saved here whose cloud creation was refused or is unconfirmed: ask the cloud again. */
  readonly 'mn-garden-home-retry-create': MnGardenHomeWorkspaceDetail
  /** A refused local workspace: the host confirms, then removes it and its local work. */
  readonly 'mn-garden-home-discard-create': MnGardenHomeWorkspaceDetail
}

/** The card title; another owner's graph that shares a name or id with a listed one reads "… · from <name>". */
function workspaceTitle(workspace: MnWorkspaceSummary, all: readonly MnWorkspaceSummary[] = []): string {
  return workspaceDisambiguatedTitle(
    workspace, all, workspace.title.trim() || workspace.graphId,
    (title, name) => t('sharing.fromOwner', { title, name }),
  )
}

function roleLabel(role: MnWorkspaceRole): string {
  switch (role) {
    case 'owner': return t('Owner')
    case 'editor': return t('Editor')
    case 'viewer': return t('Viewer')
  }
}

function memberLabel(count: number | null | undefined): string | null {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return null
  const integer = Math.floor(count)
  return `${integer} ${integer === 1 ? 'member' : 'members'}`
}

function relativeTime(timestamp: number | null | undefined): string | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return new Intl.DateTimeFormat(localeSource.get(), { month: 'short', day: 'numeric' })
    .format(new Date(timestamp))
}

function initials(account: MnGardenHomeAccount): string {
  const source = account.displayName.trim() || account.email?.trim() || account.userId
  if (source.includes('@')) return source.slice(0, 1).toLocaleUpperCase()
  return source.split(/\s+/u).map(part => part[0]).join('').slice(0, 2).toLocaleUpperCase()
}

function firstName(account: MnGardenHomeAccount | null): string | null {
  const name = account?.displayName.trim()
  return name ? name.split(/\s+/u)[0]! : null
}

@customElement('mn-garden-home')
export class MnGardenHome extends SkinAware(LitElement) {
  protected readonly _locale = new LocaleController(this)

  static styles = css`
    ${unsafeCSS(iconStyles)}

    :host {
      display: block;
      min-width: 0;
      min-height: 100%;
      color: var(--mn-color-text-primary, #18211b);
      background: var(--mn-color-surface-panel, #f6f3eb);
      font-family: var(--mn-font-utility, var(--mn-font-chrome, system-ui, sans-serif));
    }

    *, *::before, *::after { box-sizing: border-box; }
    button { font: inherit; }

    .home {
      min-height: 100%;
      background-color: var(--mn-color-surface-panel, #f6f3eb);
      background-image: var(--mn-atmosphere, none);
      container-type: inline-size;
    }

    .masthead {
      display: flex;
      min-height: 58px;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-4, 1rem);
      padding: 0 max(var(--mn-space-6, 1.5rem), calc((100vw - 1120px) / 2));
      border-bottom: 1px solid var(--mn-color-border-default, #d8ded9);
      background: var(--mn-color-surface-raised, rgba(255, 254, 249, 0.9));
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: var(--mn-space-2, 0.5rem);
      color: var(--mn-color-text-accent-strong, #2d6a4f);
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
      font-size: 1.35rem;
      font-weight: 650;
      letter-spacing: -0.04em;
    }

    .account {
      display: inline-flex;
      min-height: 42px;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-2, 0.5rem);
      padding: 4px 6px;
      border: 0;
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 8px));
      background: transparent;
      color: var(--mn-color-text-secondary, #526159);
      cursor: pointer;
      text-align: left;
    }

    .account:hover { background: var(--mn-color-surface-hover, #eef2ed); }
    .account:focus-visible,
    .open-graph:focus-visible,
    .recent-card:focus-visible,
    .access:focus-visible,
    .create-toggle:focus-visible,
    .start-onboarding:focus-visible {
      outline: 2px solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #376d57));
      outline-offset: 2px;
    }

    .account-copy {
      display: grid;
      min-width: 0;
    }

    .account-name,
    .account-email {
      overflow: hidden;
      max-width: 24ch;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .account-name { color: var(--mn-color-text-primary, #18211b); font-size: var(--mn-text-sm, 0.8125rem); font-weight: 650; }
    .account-email { color: var(--mn-color-text-muted, #66736a); font-size: var(--mn-text-xs, 0.75rem); }

    main {
      width: min(100%, 1120px);
      margin: 0 auto;
      padding: clamp(1.65rem, 4vw, 3.2rem) var(--mn-space-6, 1.5rem) var(--mn-space-16, 4rem);
    }

    .intro {
      display: grid;
      grid-template-columns: minmax(0, 700px);
      align-items: center;
      margin-bottom: clamp(1.7rem, 3.6vw, 2.4rem);
    }
    .orangery { display: none; }
    /* The plate is ink on nothing. On a dark panel its ink turns pale and its red stays red.
       Mithras prints on white in both themes; Observatory is dark in both. */
    :host([data-theme='dark']:not([data-skin='mithras'])) .orangery,
    :host([data-skin='observatory']) .orangery {
      filter: invert(1) hue-rotate(180deg) brightness(.79) saturate(.33) contrast(4.8) brightness(.94) sepia(.07);
    }
    /* Two drawings of one plate, chosen by the same signal as the filter. Lazy, so the hidden one is not fetched. */
    :host([data-theme='dark']:not([data-skin='mithras'])) .orangery-day,
    :host([data-skin='observatory']) .orangery-day,
    :host(:not([data-theme='dark'], [data-skin='observatory'])) .orangery-night,
    :host([data-skin='mithras']) .orangery-night { display: none; }
    @container (min-width: 760px) {
      .intro {
        grid-template-columns: minmax(0, 700px) min(30%, 284px);
        justify-content: space-between;
        gap: 30px;
      }
      .orangery { display: block; width: 100%; height: auto; user-select: none; }
    }
    @media (forced-colors: active) { .orangery { display: none; } }

    h1 {
      margin: 0;
      color: var(--mn-color-text-title, var(--mn-color-text-primary, #18211b));
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
      font-size: clamp(2.15rem, 5vw, 3.6rem);
      overflow-wrap: anywhere;
      font-weight: 500;
      text-wrap: balance;
      letter-spacing: -0.045em;
      line-height: 1.08;
    }

    .lede {
      max-width: 58ch;
      margin: var(--mn-space-4, 1rem) 0 0;
      color: var(--mn-color-text-secondary, #526159);
      font-family: var(--mn-font-utility, var(--mn-font-sans, system-ui, sans-serif));
      text-wrap: pretty;
      font-size: clamp(1rem, 2vw, 1.15rem);
      line-height: 1.55;
    }

    .layout {
      display: grid;
      grid-template-columns: minmax(0, 1.75fr) minmax(270px, 0.85fr);
      gap: clamp(2rem, 5vw, 4rem);
      align-items: start;
    }

    .column { min-width: 0; }
    section + section { margin-top: var(--mn-space-10, 2.5rem); }

    .section-heading {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--mn-space-3, 0.75rem);
      margin-bottom: var(--mn-space-3, 0.75rem);
      padding-bottom: var(--mn-space-2, 0.5rem);
      border-bottom: 1px solid var(--mn-color-border-default, #d8ded9);
    }

    h2 {
      margin: 0;
      color: var(--mn-color-text-primary, #18211b);
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-xl, 1.25rem);
      font-weight: 550;
      letter-spacing: -.026em;
    }

    .section-count,
    .quiet {
      color: var(--mn-color-text-muted, #66736a);
      font-size: var(--mn-text-xs, 0.75rem);
    }

    .recent-list,
    .graph-list {
      display: grid;
      gap: var(--mn-space-3, 0.75rem);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .recent-entry {
      display: flex;
      gap: var(--mn-space-2, 0.5rem);
      align-items: center;
    }
    .recent-entry .explore { flex: none; min-height: 40px; }
    .recent-card {
      min-width: 0;
      display: grid;
      width: 100%;
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: var(--mn-space-3, 0.75rem);
      align-items: center;
      min-height: 76px;
      padding: var(--mn-space-4, 1rem);
      border: 1px solid var(--mn-color-border-subtle, #d8ded9);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffef9);
      color: inherit;
      cursor: pointer;
      text-align: left;
      transition: border-color 120ms ease, background 120ms ease, transform 120ms ease;
    }

    .recent-card:hover:not(:disabled) {
      border-color: var(--mn-color-border-accent, #89a996);
      background: var(--mn-color-surface-accent, #edf6ef);
      transform: translateY(-1px);
    }

    .recent-card:disabled,
    .open-graph:disabled,
    .access:disabled { cursor: not-allowed; opacity: 0.55; }

    .recent-glyph {
      display: inline-flex;
      width: 36px;
      height: 36px;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: var(--mn-color-surface-accent, #edf6ef);
      color: var(--mn-color-text-accent, #376d57);
    }

    .recent-copy { display: grid; min-width: 0; gap: 2px; }
    .recent-title { overflow: hidden; font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif)); font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
    .recent-meta { color: var(--mn-color-text-muted, #66736a); font-size: var(--mn-text-xs, 0.75rem); }

    .graph-card {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--mn-space-3, 0.75rem) var(--mn-space-4, 1rem);
      padding: var(--mn-space-4, 1rem);
      border: 1px solid var(--mn-color-border-subtle, #d8ded9);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffef9);
    }

    .graph-main { min-width: 0; }

    .graph-heading {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: var(--mn-space-2, 0.5rem);
    }

    .graph-heading h3 {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: inherit;
      font-weight: inherit;
    }

    .open-graph {
      min-width: 0;
      max-width: 100%;
      padding: 3px 0;
      border: 0;
      background: transparent;
      color: var(--mn-color-text-primary, #18211b);
      cursor: pointer;
      font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif));
      font-size: var(--mn-text-base, 1rem);
      font-weight: 600;
      text-align: left;
      text-decoration: underline;
      text-decoration-color: transparent;
      text-underline-offset: 3px;
      line-height: 1.38;
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .open-graph:hover:not(:disabled) { color: var(--mn-color-text-accent-strong, #2d6a4f); text-decoration-color: currentColor; }

    .graph-reference,
    .graph-testimony {
      display: flex;
      flex-wrap: wrap;
      gap: var(--mn-space-2, 0.5rem);
      margin-top: 5px;
      color: var(--mn-color-text-muted, #66736a);
      font-size: var(--mn-text-xs, 0.75rem);
      line-height: 1.4;
    }

    .graph-reference code { overflow-wrap: anywhere; font-family: var(--mn-font-mono, ui-monospace, monospace); }

    .access {
      min-height: 32px;
      border: 1px solid var(--mn-color-border-default, #ccd6cf);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #526159);
      cursor: pointer;
      font-size: var(--mn-text-xs, 0.75rem);
    }

    .access:hover:not(:disabled) { border-color: var(--mn-color-border-accent, #89a996); background: var(--mn-color-surface-accent, #edf6ef); color: var(--mn-color-text-accent-strong, #2d6a4f); }

    .graph-actions { display: flex; align-items: flex-start; flex-wrap: wrap; gap: var(--mn-space-2, 0.5rem); }
    .explore {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 32px;
      padding: 5px 9px;
      font-size: var(--mn-text-sm, 0.8125rem);
      font-weight: 600;
      color: var(--mn-color-text-link, #9b442e);
      text-decoration: none;
      background: color-mix(in srgb, currentColor 4%, transparent);
      border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 7px));
    }
    .explore:hover { color: var(--mn-color-text-link-hover, currentColor); background: color-mix(in srgb, currentColor 9%, transparent); }
    .explore:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    .reader-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .side-card.reader {
      min-width: 0;
      box-shadow: var(--mn-flat-region-shadow, inset 0 1px 0 #fff4, 0 8px 24px #18344008);
      background: var(--mn-flat-region-image, radial-gradient(ellipse at top left, color-mix(in srgb, var(--mn-color-text-accent-strong, #2d6a4f) 9%, transparent), transparent 75%)),
        color-mix(in srgb, var(--mn-color-surface-raised, #fffef9) 88%, transparent);
    }
    .reader .explore { min-height: 40px; }
    .reader h3 {
      font-size: var(--mn-text-sm, 0.8125rem);
      color: var(--mn-color-text-secondary, #526159);
      margin: 22px 0 8px;
      font-weight: 600;
    }
    .studies {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
      gap: 0 18px;
    }
    .studies a {
      display: grid;
      grid-template-columns: auto 1fr;
      align-items: center;
      gap: 12px;
      padding: 12px 4px;
      color: var(--mn-color-text-secondary, #526159);
      text-decoration: none;
      border-top: 1px solid var(--mn-color-border-subtle, #d8ded9);
      font-family: var(--mn-font-prose, Georgia, serif);
      font-size: 0.925rem;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .studies svg { color: var(--mn-color-text-accent-strong, #2d6a4f); }
    .studies strong {
      display: block;
      font-size: 1rem;
      color: var(--mn-color-text-primary, #18211b);
      font-weight: 600;
    }
    .studies a:is(:hover, :focus-visible) strong { text-decoration: underline; text-underline-offset: 3px; }
    .studies a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    .state + section { margin-top: 1.5rem; }
    @media (forced-colors: active) {
      .studies a, .studies strong, .studies svg { color: LinkText; }
    }
    .access { display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; }

    /* A workspace saved here that the cloud refused or has not confirmed: why, then Retry and Discard. */
    .local-creation { grid-column: 1 / -1; display: grid; gap: var(--mn-space-2, 0.5rem); }
    .local-creation-actions { display: flex; flex-wrap: wrap; gap: var(--mn-space-2, 0.5rem); }
    .retry-create,
    .discard-create {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 32px;
      padding: 0 8px;
      border: 1px solid var(--mn-color-border-default, #ccd6cf);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: transparent;
      color: var(--mn-color-text-secondary, #526159);
      cursor: pointer;
      font-size: var(--mn-text-xs, 0.75rem);
    }
    .retry-create:hover:not(:disabled),
    .discard-create:hover:not(:disabled) { border-color: var(--mn-color-border-accent, #89a996); background: var(--mn-color-surface-accent, #edf6ef); }

    .disabled-reason {
      grid-column: 1 / -1;
      margin: 0;
      padding: var(--mn-space-2, 0.5rem) var(--mn-space-3, 0.75rem);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 6px));
      background: var(--mn-color-warning-surface, #fff8e7);
      color: var(--mn-color-warning-strong, #8a5a10);
      font-size: var(--mn-text-xs, 0.75rem);
    }

    .side-card {
      padding: var(--mn-space-4, 1rem);
      border: 1px solid var(--mn-color-border-subtle, #d8ded9);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffef9);
    }

    .side-card p { margin: 0; color: var(--mn-color-text-secondary, #526159); font-family: var(--mn-font-prose, var(--mn-font-serif, Georgia, serif)); font-size: var(--mn-text-sm, 0.8125rem); line-height: 1.5; }
    .create-toggle {
      display: inline-flex;
      min-height: 36px;
      align-items: center;
      gap: var(--mn-space-2, 0.5rem);
      margin-top: var(--mn-space-4, 1rem);
      padding: 0 var(--mn-space-3, 0.75rem);
      border: 1px solid var(--mn-color-border-default, #ccd6cf);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-control, 7px));
      background: var(--mn-color-surface-hover, #eef2ed);
      color: var(--mn-color-text-primary, #18211b);
      cursor: pointer;
      font-size: var(--mn-text-sm, 0.8125rem);
      font-weight: 650;
    }

    .create-toggle:hover:not(:disabled) {
      border-color: var(--mn-color-border-accent, #89a996);
      background: var(--mn-color-surface-accent, #edf6ef);
      color: var(--mn-color-text-accent-strong, #2d6a4f);
    }

    .create-toggle:disabled { cursor: not-allowed; opacity: 0.55; }

    .state {
      display: grid;
      min-height: 180px;
      place-items: center;
      padding: var(--mn-space-8, 2rem);
      border: 1px solid var(--mn-color-border-subtle, #d8ded9);
      border-radius: var(--mn-flat-region-radius, var(--mn-radius-surface, 10px));
      background: var(--mn-color-surface-raised, #fffef9);
      color: var(--mn-color-text-muted, #66736a);
      text-align: center;
    }

    .state-copy { max-width: 44ch; }
    .state h2 { margin-bottom: var(--mn-space-2, 0.5rem); }
    .state p { margin: 0; line-height: 1.5; }
    .state mn-button { margin-top: var(--mn-space-4, 1rem); }
    .error { color: var(--mn-color-danger-strong, #9d2b2b); }

    @media (max-width: 780px) {
      .layout { grid-template-columns: minmax(0, 1fr); }
      .masthead { padding-inline: var(--mn-space-4, 1rem); }
      main { padding-inline: var(--mn-space-4, 1rem); }
      .account-email { display: none; }
    }

    @container (min-width: 781px) and (max-width: 930px) {
      .graph-card { grid-template-columns: minmax(0, 1fr); }
      .graph-actions { justify-content: flex-start; }
    }

    @media (max-width: 520px) {
      .account-copy { display: none; }
      .graph-actions .access, .graph-actions .explore { min-height: 40px; }
      .recent-title { white-space: normal; overflow-wrap: anywhere; }
      .graph-card { grid-template-columns: minmax(0, 1fr); }
      .graph-actions { justify-content: flex-start; }
      .recent-card { grid-template-columns: auto minmax(0, 1fr); }
      .recent-entry:has(.explore) .recent-card { grid-template-columns: minmax(0, 1fr); padding-inline: 12px; }
      .recent-entry:has(.explore) .recent-glyph { display: none; }
      .recent-entry .recent-title { white-space: normal; overflow-wrap: anywhere; }
      .explore { min-height: 40px; }
      .recent-card > .arrow { display: none; }
      .access { min-height: 40px; }
    }

    @media (prefers-reduced-motion: reduce) {
      .recent-card { transition: none; }
      .recent-card:hover:not(:disabled) { transform: none; }
    }

    /* Sophia: rules, not boxes. Each heading's rule opens its section, and a hairline parts the rows under it. */
    ${inkText('.access, .explore, .retry-create, .discard-create, .create-toggle:not(.create-graph)')}
    :host([data-skin='emporium']) :is(.recent-list, .graph-list) { gap: 0; }
    :host([data-skin='emporium']) :is(.recent-list, .graph-list) > li { border-bottom: 1px solid var(--mn-color-border-subtle); }
    ${inkRegion('.recent-card, .graph-card, .side-card, .state', 'border-width: 0; padding-inline: 0;')}
    :host([data-skin='emporium']) :is(.recent-list, .graph-list, .side-card) { margin-top: calc(-1 * var(--mn-space-3, 0.75rem)); }
    :host([data-skin='emporium']) .recent-card { min-height: 60px; padding-block: var(--mn-space-3, 0.75rem); }
    :host([data-skin='emporium']) .recent-card:hover:not(:disabled) { transform: none; background: var(--mn-color-surface-hover); }
    :host([data-skin='emporium']) .recent-glyph { width: 24px; background: transparent; }
    :host([data-skin='emporium']) .explore:not(:hover) { background: transparent; }
    :host([data-skin='emporium']) .create-toggle { background: transparent; }
    /* The second choice has no icon to say it can be followed. */
    :host([data-skin='emporium']) .reader-actions .explore + .explore { text-decoration: underline; text-underline-offset: 3px; }
    /* A text button's words stand on the column's edge; its ground reaches past it on hover. */
    @media not (prefers-contrast: more) {
      :host([data-skin='emporium']) .reader-actions { margin-inline-start: -10px; }
      :host([data-skin='emporium']) .start-onboarding { margin-inline-start: calc(-1px - var(--mn-space-3, 0.75rem)); }
    }
    /* The page's one action. */
    :host([data-skin='emporium']) .create-graph { border-color: var(--mn-color-accent); background: var(--mn-color-accent); color: var(--mn-color-text-on-accent); }
    :host([data-skin='emporium']) .create-graph:hover:not(:disabled) { background: var(--mn-color-accent-hover); color: var(--mn-color-text-on-accent); }
    :host([data-skin='emporium']) .disabled-reason { border-left: 2px solid currentColor; border-radius: 0; background: transparent; }
  `

  @property({ attribute: false }) account: MnGardenHomeAccount | null = null
  @property({ attribute: false }) exploreHref?: (workspace: MnWorkspaceSummary) => string
  @property({ attribute: false }) readerHref?: string
  @property({ type: Boolean, attribute: false }) deviceCopies = false
  @property({ attribute: false }) workspaces: readonly MnWorkspaceSummary[] = []
  @property({ type: String }) status: MnGardenHomeStatus = 'idle'
  @property({ type: String }) error: string | null = null
  @property({ attribute: false }) busyGraphId: string | null = null
  @property({ type: String, attribute: 'create-status' }) createStatus: MnGardenHomeCreateStatus = 'idle'
  @property({ type: String, attribute: 'create-error' }) createError: string | null = null
  @property({ type: Boolean, attribute: 'onboarding-available' }) onboardingAvailable = false
  @property({ type: String, attribute: 'onboarding-status' }) onboardingStatus: MnGardenHomeCreateStatus = 'idle'
  @property({ type: String, attribute: 'onboarding-error' }) onboardingError: string | null = null

  private emit<Name extends keyof MnGardenHomeIntentDetailMap>(
    name: Name,
    detail: MnGardenHomeIntentDetailMap[Name],
  ): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
  }

  private recentWorkspaces(): readonly MnWorkspaceSummary[] {
    return this.workspaces
      .filter(workspace => !workspace.disabled && typeof workspace.lastOpenedAt === 'number' && Number.isFinite(workspace.lastOpenedAt))
      .slice()
      .sort((left, right) => (right.lastOpenedAt ?? 0) - (left.lastOpenedAt ?? 0))
      .slice(0, 3)
  }

  private openGraph(workspace: MnWorkspaceSummary): void {
    if (workspace.disabled || workspace.localCreation || this.busyGraphId === workspaceKey(workspace)) return
    this.emit('mn-garden-home-open-graph', { workspace })
  }

  private renderMasthead() {
    return html`
      <header class="masthead" role="banner">
        <div class="brand" aria-label=${t('Garden home')}>
          ${sophiaMark(34)}
          <span>Garden</span>
        </div>
        ${this.account ? html`
          <button
            class="account"
            type="button"
            aria-label=${t('Open account')}
            @click=${() => this.emit('mn-garden-home-account', { account: this.account! })}
          >
            <mn-avatar
              alone
              size="sm"
              .src=${this.account.avatarUrl ?? ''}
              .alt=${this.account.displayName || this.account.email || t('Account')}
              .initials=${initials(this.account)}
            ></mn-avatar>
            <span class="account-copy">
              <span class="account-name">${this.account.displayName || t('Garden account')}</span>
              ${this.account.email ? html`<span class="account-email">${this.account.email}</span>` : nothing}
            </span>
            ${icon('chevron-down', { size: 14 })}
          </button>
        ` : nothing}
      </header>
    `
  }

  private explorerLink(workspace: MnWorkspaceSummary, title: string, disabled: boolean) {
    if (disabled || workspace.disabled || workspace.localCreation) return nothing
    const href = this.exploreHref?.(workspace)
    if (!href) return nothing
    return html`<a class="explore" href=${href} aria-label=${t('Explore') + ' ' + title}>
      ${icon('network', { size: 14 })}<span>${t('Explore')}</span>
    </a>`
  }

  private renderRecent(workspaces: readonly MnWorkspaceSummary[]) {
    if (workspaces.length === 0) return nothing
    return html`
      <section aria-labelledby="garden-continue-heading">
        <div class="section-heading">
          <h2 id="garden-continue-heading">${t('Continue')}</h2>
          <span class="section-count">${t('Recent graphs')}</span>
        </div>
        <ol class="recent-list">
          ${workspaces.map(workspace => {
            const time = relativeTime(workspace.lastOpenedAt)
            const busy = this.busyGraphId === workspaceKey(workspace)
            const title = workspaceTitle(workspace, this.workspaces)
            return html`
              <li class="recent-entry">
                <button
                  class="recent-card"
                  type="button"
                  ?disabled=${busy || Boolean(workspace.localCreation)}
                  title=${workspace.localCreation ? t('Retry cloud confirmation before opening this workspace.') : title}
                  aria-busy=${busy ? 'true' : 'false'}
                  @click=${() => this.openGraph(workspace)}
                >
                  <span class="recent-glyph" aria-hidden="true">${icon('book-open', { size: 17 })}</span>
                  <span class="recent-copy">
                    <span class="recent-title">${title}</span>
                    <span class="recent-meta">${busy ? t('Opening…') : time ? `Opened ${time}` : roleLabel(workspace.role)}</span>
                  </span>
                  <span class="arrow" aria-hidden="true">${icon('arrow-right', { size: 16 })}</span>
                </button>
                ${this.explorerLink(workspace, title, busy)}
              </li>
            `
          })}
        </ol>
      </section>
    `
  }

  private renderGraph(workspace: MnWorkspaceSummary) {
    const title = workspaceTitle(workspace, this.workspaces)
    const path = workspaceDisplayPath(workspace)
    const count = memberLabel(workspace.memberCount)
    const time = relativeTime(workspace.lastOpenedAt)
    const busy = this.busyGraphId === workspaceKey(workspace)
    const disabled = Boolean(workspace.disabled) || Boolean(workspace.localCreation) || busy
    const shared = workspace.role !== 'owner' ? workspace.ownerName?.trim() || '' : ''
    return html`
      <li>
        <article class="graph-card" data-graph-id=${workspace.graphId} data-workspace-key=${workspaceKey(workspace)}>
          <div class="graph-main">
            <div class="graph-heading">
              <h3>
                <button
                  class="open-graph"
                  type="button"
                  title=${workspace.localCreation ? t('Retry cloud confirmation before opening this workspace.') : title}
                  ?disabled=${disabled}
                  aria-busy=${busy ? 'true' : 'false'}
                  @click=${() => this.openGraph(workspace)}
                >${busy ? `Opening ${title}…` : title}</button>
              </h3>
              <mn-badge pill size="sm" .label=${workspace.localCreation ? t('Saved locally') : roleLabel(workspace.role)}></mn-badge>
            </div>
            ${path.length > 0 ? html`
              <div class="graph-reference" aria-label=${t('Graph reference')}>
                ${path.map(segment => html`<code>${segment}</code>`)}
              </div>
            ` : nothing}
            ${(count || time || shared) ? html`
              <div class="graph-testimony">
                ${shared ? html`<span class="shared-by">${t('sharing.sharedBy', { name: shared })}</span>` : nothing}
                ${count ? html`<span>${count}</span>` : nothing}
                ${time ? html`<span>Opened ${time}</span>` : nothing}
              </div>
            ` : nothing}
          </div>
          <div class="graph-actions">
            ${this.explorerLink(workspace, title, disabled)}
            ${this.deviceCopies && workspace.deviceCopyEligible && !disabled && (workspace.role === 'owner' || workspace.role === 'editor') ? html`
              <button type="button" class="access device-copy"
                aria-label=${t('workspace.deviceCopyFor', { name: title })}
                @click=${() => this.emit('mn-garden-home-device-copy', { workspace })}>
                ${t('workspace.deviceCopy')}
              </button>` : nothing}
            ${workspace.role === 'owner' ? html`<button
              class="access"
              type="button"
              ?disabled=${busy || Boolean(workspace.localCreation)}
              aria-label=${t('sharing.shareGraph', { name: title })}
              @click=${() => this.emit('mn-garden-home-manage-access', { workspace })}
            >
              ${icon('share', { size: 14 })}
              <span>${t('sharing.share')}</span>
            </button>` : nothing}
          </div>
          ${workspace.localCreation ? this.renderLocalCreation(workspace, title) : nothing}
          ${workspace.disabled ? html`
            <p class="disabled-reason">${workspace.disabledReason?.trim() || t('This graph is not available to open.')}</p>
          ` : nothing}
        </article>
      </li>
    `
  }

  /**
   * A workspace saved here that the cloud has not created. Refused (at the workspace limit, or otherwise): say
   * why, and offer Retry (once the limit is raised) and Discard. Unconfirmed: offer Retry. The local work stays
   * until the person discards it.
   */
  private renderLocalCreation(workspace: MnWorkspaceSummary, title: string) {
    const creation = workspace.localCreation!
    const refused = creation.status === 'conflict'
    const reason = creation.reason === 'quota_exceeded'
      ? t('workspace.quotaExceeded')
      : refused ? t('Cloud creation was refused. Local work is retained.') : t('Cloud creation is not yet confirmed. Local work is retained.')
    const busy = this.busyGraphId === workspaceKey(workspace)
    return html`
      <div class="local-creation" data-refused=${refused ? 'true' : 'false'}>
        <p class="disabled-reason" title=${creation.error ?? ''} role=${refused ? 'alert' : nothing}>${reason}</p>
        <div class="local-creation-actions">
          <button
            class="retry-create"
            type="button"
            ?disabled=${busy}
            aria-label=${t('workspace.retryCreateFor', { name: title })}
            @click=${() => this.emit('mn-garden-home-retry-create', { workspace })}
          >${icon('refresh-cw', { size: 13 })}<span>${t('Retry')}</span></button>
          ${refused ? html`<button
            class="discard-create"
            type="button"
            ?disabled=${busy}
            aria-label=${t('workspace.discardCreateFor', { name: title })}
            @click=${() => this.emit('mn-garden-home-discard-create', { workspace })}
          >${icon('trash-2', { size: 13 })}<span>${t('workspace.discard')}</span></button>` : nothing}
        </div>
      </div>
    `
  }

  /** Your graphs, then the graphs other people share with you (any role short of Owner). */
  private renderCatalog() {
    const own = this.workspaces.filter(workspace => workspace.role === 'owner')
    const shared = this.workspaces.filter(workspace => workspace.role !== 'owner')
    return html`
      <section aria-labelledby="garden-all-heading">
        <div class="section-heading">
          <h2 id="garden-all-heading">${shared.length > 0 ? t('sharing.yourGraphs') : t('All graphs')}</h2>
          <span class="section-count">${own.length}</span>
        </div>
        ${own.length > 0
          ? html`<ol class="graph-list">${own.map(workspace => this.renderGraph(workspace))}</ol>`
          : html`
              <div class="side-card">
                <p>${t('You do not have any graphs yet. Create one to begin.')}</p>
              </div>
            `}
      </section>
    `
  }

  /**
   * One section per template: a part placed after a top-level element is dropped by happy-dom's parser, so the
   * shared section is its own part of the column, not a sibling inside renderCatalog's template.
   */
  private renderShared() {
    const shared = this.workspaces.filter(workspace => workspace.role !== 'owner')
    if (shared.length === 0) return nothing
    return html`
      <section aria-labelledby="garden-shared-heading" data-section="shared">
        <div class="section-heading">
          <h2 id="garden-shared-heading">${t('sharing.sharedWithMe')}</h2>
          <span class="section-count">${shared.length}</span>
        </div>
        <ol class="graph-list">${shared.map(workspace => this.renderGraph(workspace))}</ol>
      </section>
    `
  }

  private renderCreate() {
    const creating = this.createStatus === 'creating'
    const busy = creating || this.onboardingStatus === 'creating'
    return html`
      <section aria-labelledby="garden-new-heading">
        <div class="section-heading">
          <h2 id="garden-new-heading">${t('New graph')}</h2>
        </div>
        <div class="side-card">
          <p>${t('A new graph starts empty. Keep the notes, sources and connections for one project together.')}</p>
          <button
            class="create-toggle create-graph"
            type="button"
            ?disabled=${busy}
            aria-busy=${creating ? 'true' : 'false'}
            @click=${() => {
              if (!busy) this.emit('mn-garden-home-create', {})
            }}
          >
            ${icon('plus', { size: 15 })}
            <span>${creating ? t('Creating graph…') : t('Create graph')}</span>
          </button>
          ${this.createStatus === 'error' ? html`
            <p class="disabled-reason error" role="alert">${this.createError?.trim() || t('The graph could not be created.')}</p>
          ` : nothing}
        </div>
      </section>
    `
  }

  private renderReader() {
    if (!this.readerHref) return nothing
    return html`
      <section aria-labelledby="garden-reader-heading">
        <div class="section-heading"><h2 id="garden-reader-heading">${t('Work in this browser')}</h2></div>
        <div class="side-card reader">
          <p>${t('Open Zotero, spreadsheet or RDF files. No workspace slot needed.')}</p>
          <div class="reader-actions">
            <a class="explore" href=${this.readerHref}>${icon('book-open', { size: 14 })}${t('Open a file')}</a>
            <a class="explore" href=${this.readerHref + '?example=passages'}>${t('Paste two passages')}</a>
          </div>
          <h3 id="garden-studies-heading">${t('Try a study')}</h3>
          <div class="studies" role="group" aria-labelledby="garden-studies-heading">
            <a href=${this.readerHref + '?example=hamlet'}>
              ${readerPlate('hamlet')}<span><strong>${t('Hamlet')}</strong>${t('“The point” or “the question”?')}</span>
            </a>
            <a href=${this.readerHref + '?example=letters'}>
              ${readerPlate('letters')}<span><strong>${t('Darwin’s letters')}</strong>${t('Who wrote to whom?')}</span>
            </a>
            <a href=${this.readerHref + '?example=nietzsche'}>
              ${readerPlate('nietzsche')}<span><strong>${t('Nietzsche')}</strong>${t('Which title came first?')}</span>
            </a>
            <a href=${this.readerHref + '?example=claims'}>
              ${readerPlate('claims')}<span><strong>${t('Checking a claim')}</strong>${t('Which date did the catalogue adopt?')}</span>
            </a>
          </div>
        </div>
      </section>
    `
  }

  private renderOnboarding() {
    if (!this.onboardingAvailable) return nothing
    const starting = this.onboardingStatus === 'creating'
    const busy = starting || this.createStatus === 'creating'
    return html`
      <section aria-labelledby="garden-tour-heading">
        <div class="section-heading"><h2 id="garden-tour-heading">${t('Begin with a question')}</h2></div>
        <div class="side-card">
          <p>${t('Try notes, search and connections in an editable project.')}</p>
          <p>${t('The tour uses one workspace slot. Your pages stay as they are. You can add later editions as separate copies.')}</p>
          <button
            class="create-toggle start-onboarding"
            type="button"
            ?disabled=${busy}
            aria-busy=${starting ? 'true' : 'false'}
            @click=${() => {
              if (!busy) this.emit('mn-garden-home-start-onboarding', {})
            }}
          >
            ${icon('book-open', { size: 15 })}
            <span>${starting ? t('Preparing your tour…') : t('Start the Garden tour')}</span>
          </button>
          ${this.onboardingStatus === 'error' ? html`
            <p class="disabled-reason error" role="alert">${this.onboardingError?.trim() || t('The tour could not be completed. Any created graph is retained; inspect it before trying again.')}</p>
          ` : nothing}
        </div>
      </section>
    `
  }

  private renderState() {
    if (this.status === 'error') {
      return html`
        <div class="unavailable">
          <div class="state" role="alert">
            <div class="state-copy error">
              <h2>${t('Your Garden could not be opened')}</h2>
              <p>${this.error?.trim() || t('The graph catalog is unavailable.')}</p>
              <mn-button
                variant="secondary"
                size="sm"
                icon="refresh-cw"
                label=${t('Try again')}
                @click=${() => this.emit('mn-garden-home-refresh', {})}
              ></mn-button>
            </div>
          </div>
          ${this.renderReader()}
        </div>
      `
    }
    return html`
      <div class="state" role="status" aria-live="polite">
        <div class="state-copy">
          <h2>${this.status === 'loading' ? t('Opening your Garden…') : t('Preparing your Garden…')}</h2>
          <p>${t('Your accessible graphs will appear here.')}</p>
        </div>
      </div>
    `
  }

  override render() {
    const name = firstName(this.account)
    const recent = this.recentWorkspaces()
    const shortList = this.workspaces.length + recent.length <= 3
    return html`
      <div class="home">
        ${this.renderMasthead()}
        <main aria-labelledby="garden-home-title">
          <div class="intro">
            <div>
              <h1 id="garden-home-title">${name ? `Welcome back, ${name}.` : 'Welcome to Garden.'}</h1>
              <p class="lede">${this.exploreHref ? t('Open a graph to read and write. Choose Explore to compare sources and follow connections.') : t('Open a graph to read and write, or create one for a new project.')}</p>
            </div>
            <img class="orangery orangery-day" alt="" width="410" height="168" loading="lazy" decoding="async" src=${orangery} />
            <img class="orangery orangery-night" alt="" width="410" height="168" loading="lazy" decoding="async" src=${orangeryNight} />
          </div>
          ${this.status !== 'ready'
            ? this.renderState()
            : html`
                <div class="layout">
                  <div class="column">
                    ${this.renderRecent(recent)}
                    ${this.renderCatalog()}
                    ${this.renderShared()}
                    ${shortList ? this.renderReader() : nothing}
                  </div>
                  <aside class="column" aria-label=${t('Garden account actions')}>
                    ${shortList ? nothing : this.renderReader()}
                    ${this.renderCreate()}
                    ${this.renderOnboarding()}
                  </aside>
                </div>
              `}
        </main>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'mn-garden-home': MnGardenHome
  }
}
