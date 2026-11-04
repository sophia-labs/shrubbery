/**
 * nidra-site — the Nidra site's shell: Sophia chrome around a graph-laid-out page.
 *
 *   mn-app-bar (the masthead as a home link, the site's nav, the theme toggle)
 *   nidra-surface (LayoutInterpreter faces, one LayoutDocument per page, read
 *     from the graph's :ux:config; `fit-content`, so the page scrolls as a document)
 *   the footer (the legal line, the contact line, and what was read from where)
 *
 * The shell owns every effect: the graph read, the route (real paths, real
 * links, the History API between them), the theme, the waitlist POST. The
 * legal line is code-owned: every page prints it, whatever the graph says.
 */

import { LitElement, css, html, nothing, type PropertyValues } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import { applySkinTheme, isSkin, type Skin, type Theme } from '@shrubbery/tokens'
import type { LayoutDocument, ViewDescriptor } from '@shrubbery/nucleus/layout'
import {
  defineWorkspaceSurfaceElement,
  type WorkspaceSurfaceElement,
  type WorkspaceSurfaceModel,
} from '@shrubbery/runtime/layout/surface'
import type { MnAppBarControl } from '@shrubbery/components/site'
import { LEGAL_LINE } from './content.js'
import { NIDRA_FACE_CATALOGUE, mark, type FaceValue, type WaitlistState } from './faces.js'
import { ROUTE_NAMES, type NidraRouteName } from './layout.js'
import { readSite, type SiteRead } from './source.js'
import { sendWaitlist } from './waitlist.js'

const SURFACE_TAG = 'nidra-surface'
defineWorkspaceSurfaceElement(SURFACE_TAG, NIDRA_FACE_CATALOGUE)

const THEME_KEY = 'nidra.theme'
/** The engine's repository, for the footer when the graph has not been read (the graph's nid:source wins). */
const SOURCE_HREF = 'https://github.com/sophia-labs/nidra'
const CONTROLS: readonly MnAppBarControl[] = ['theme']

/** The route a path names: one of the site's pages, or none (not found). */
export function routeFor(path: string, read: SiteRead | null): NidraRouteName | null {
  const clean = path.replace(/\/+$/, '') || '/'
  const page = read?.model.pageByPath.get(clean)
  if (page) return (ROUTE_NAMES as readonly string[]).includes(page.slug) ? (page.slug as NidraRouteName) : null
  if (!read) {
    const builtIn: Record<string, NidraRouteName> = { '/': 'home', '/how-it-works': 'how-it-works', '/run-locally': 'run-locally', '/download': 'download' }
    return builtIn[clean] ?? null
  }
  return null
}

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage may be refused (a private window); the system preference stands.
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function initialSkin(): Skin {
  const asked = new URLSearchParams(location.search).get('skin')
  return asked && isSkin(asked) ? asked : 'nidra'
}

@customElement('nidra-site')
export class NidraSite extends LitElement {
  static styles = css`
    :host {
      display: block;
      min-height: 100dvh;
      color: var(--mn-color-text-primary, #221c34);
      background: var(--mn-color-surface-canvas, #f4f3f9);
      font-family: var(--mn-font-prose, system-ui, sans-serif);
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }
    .shell { min-height: 100dvh; display: flex; flex-direction: column; }

    /* ── The bar ── */
    mn-app-bar {
      position: sticky;
      top: 0;
      z-index: 20;
      --mn-app-bar-height: 60px;
      min-width: 0;
      /* The bar's glyph, badge and pressed states read accent roles made for
         the page; on a masthead that is a dark band (Nidra in both themes)
         they take the masthead's own inks instead. */
      --mn-color-accent: var(--mn-top-bar-text-muted);
      --mn-color-text-accent: var(--mn-top-bar-text-muted);
      --mn-color-text-accent-strong: var(--mn-top-bar-text);
      --mn-color-surface-hover: color-mix(in srgb, var(--mn-top-bar-text) 10%, transparent);
      --mn-color-surface-accent: color-mix(in srgb, var(--mn-top-bar-text) 14%, transparent);
      --mn-focus-ring-color: var(--mn-top-bar-text);
    }
    .site-nav { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .site-nav a {
      display: inline-flex;
      align-items: center;
      height: 34px;
      padding: 0 12px;
      border-radius: var(--mn-radius-control, 6px);
      color: var(--mn-top-bar-text-muted, #5b5d66);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: 0.875rem;
      font-weight: 500;
      text-decoration: none;
      white-space: nowrap;
    }
    .site-nav a:hover { color: var(--mn-top-bar-text, #111); background: color-mix(in srgb, var(--mn-top-bar-text, #111) 10%, transparent); }
    .site-nav a[aria-current='page'] { color: var(--mn-top-bar-text, #111); box-shadow: inset 0 -2px 0 var(--mn-top-bar-text-muted, #888); border-radius: 0; }
    .site-nav a.nav-cta { color: var(--mn-top-bar-text, #111); border: 1px solid color-mix(in srgb, var(--mn-top-bar-text, #111) 35%, transparent); margin-left: 6px; }
    .site-nav a:focus-visible { outline: 2px solid var(--mn-top-bar-text, #111); outline-offset: 2px; }
    @media (max-width: 640px) {
      .site-nav a { padding: 0 8px; font-size: 0.8125rem; }
      .site-nav a.nav-optional { display: none; }
      .site-nav a.nav-cta { margin-left: 2px; }
    }

    /* ── The page (the surface grows to its content: fit-content) ── */
    main { flex: 1 0 auto; display: block; min-width: 0; }
    nidra-surface { min-height: 60vh; }
    nidra-surface [data-layout-grid-interior='true'] { gap: 0 !important; padding: 0 0 24px; }
    nidra-surface [data-layout-grid-cell-id] { background: transparent; border: 0; box-shadow: none; overflow: visible !important; }

    .wrap { width: 100%; max-width: 1120px; margin: 0 auto; padding: 0 24px; }
    /* A reading column, left-aligned with the wide sections so every heading starts on one line. */
    .wrap.narrow > * { max-width: 780px; }
    @media (max-width: 640px) { .wrap { padding: 0 16px; } }
    /* The vertical rhythm: one step between sections (the Garden landing's
       breath, scaled to the viewport), a half step from a heading to its body. */
    .face { padding: clamp(48px, 4vw + 24px, 84px) 0 8px; }
    .face:last-child { padding-bottom: clamp(24px, 3vw, 48px); }
    @media (max-width: 640px) { .face { padding-top: 44px; padding-bottom: 4px; } }

    .kicker {
      margin: 0 0 10px;
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: var(--mn-tracking-label, 0.08em);
      text-transform: uppercase;
      color: var(--mn-color-text-accent, #551eae);
    }
    .display, .heading, .wordmark, .step-title, .card-title, .stage-title {
      font-family: var(--mn-font-display, Georgia, serif);
      color: var(--mn-color-text-title, #240e4f);
      font-weight: 500;
      letter-spacing: -0.01em;
      overflow-wrap: anywhere;
      text-wrap: balance;
    }
    .display { margin: 0; font-size: clamp(2.125rem, 1.6rem + 2.4vw, 3.25rem); line-height: 1.08; }
    .heading { margin: 0 0 16px; font-size: clamp(1.5rem, 1.25rem + 1.1vw, 2.125rem); line-height: 1.15; }
    .section-head { margin-bottom: 4px; }
    .prose {
      margin: 0 0 16px;
      max-width: 66ch;
      font-size: 1.0625rem;
      line-height: 1.65;
      color: var(--mn-color-text-secondary, #4f4a62);
      text-wrap: pretty;
    }
    code {
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: 0.88em;
      padding: 1px 4px;
      border-radius: 4px;
      background: var(--mn-color-surface-sunken, #f4f3f9);
      color: var(--mn-color-text-primary, #221c34);
      overflow-wrap: anywhere;
    }
    a { color: var(--mn-color-text-link, #551eae); text-underline-offset: 3px; text-decoration-thickness: 1px; }
    a:hover { color: var(--mn-color-text-link-hover, #3d1484); }
    a:focus-visible { outline: 2px solid var(--mn-focus-ring-color, #6e3cd2); outline-offset: 2px; border-radius: 2px; }
    .quiet, .absent { color: var(--mn-color-text-tertiary, #635e75); font-size: 0.9375rem; }

    /* ── The band (hero, page heads): the brand band roles, any skin ── */
    .band {
      --mn-color-accent: var(--mn-band-accent);
      --mn-color-accent-hover: color-mix(in srgb, var(--mn-band-accent) 82%, var(--mn-band-text));
      --mn-color-text-on-accent: var(--mn-band-bg);
      --mn-color-text-primary: var(--mn-band-text);
      --mn-color-text-title: var(--mn-band-text);
      --mn-color-text-secondary: var(--mn-band-text-muted);
      --mn-color-text-accent: var(--mn-band-accent);
      --mn-color-border-default: var(--mn-band-border);
      --mn-color-border-strong: var(--mn-band-accent);
      --mn-color-surface-hover: color-mix(in srgb, var(--mn-band-text) 8%, transparent);
      --mn-color-surface-active: color-mix(in srgb, var(--mn-band-text) 14%, transparent);
      --mn-focus-ring-color: var(--mn-band-accent);
      --mn-shadow-primary: 0 6px 24px color-mix(in srgb, var(--mn-band-accent) 30%, transparent);
      background-color: var(--mn-band-bg);
      background-image: var(--mn-band-glow);
      color: var(--mn-band-text);
      border-bottom: 1px solid var(--mn-band-border);
    }
    .band .kicker { color: var(--mn-band-accent); }
    .hero { padding: clamp(64px, 9vw, 120px) 0 clamp(64px, 8vw, 104px); position: relative; overflow: hidden; }
    .hero::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background-image:
        radial-gradient(1.5px 1.5px at 12% 22%, color-mix(in srgb, var(--mn-band-text) 70%, transparent), transparent),
        radial-gradient(1px 1px at 28% 68%, color-mix(in srgb, var(--mn-band-text) 55%, transparent), transparent),
        radial-gradient(1.5px 1.5px at 64% 14%, color-mix(in srgb, var(--mn-band-text) 60%, transparent), transparent),
        radial-gradient(1px 1px at 86% 58%, color-mix(in srgb, var(--mn-band-text) 50%, transparent), transparent),
        radial-gradient(1px 1px at 92% 26%, color-mix(in srgb, var(--mn-band-text) 65%, transparent), transparent),
        radial-gradient(1.5px 1.5px at 48% 86%, color-mix(in srgb, var(--mn-band-text) 40%, transparent), transparent);
      opacity: var(--nidra-stars, 0.9);
    }
    .hero-copy { position: relative; z-index: 1; max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; align-items: center; text-align: center; }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 28px;
      padding: 5px 14px;
      border: 1px solid var(--mn-color-border-default, #ddd);
      border-radius: 999px;
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--mn-color-text-accent, #551eae);
    }
    .pill-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 22%, transparent); }
    .wordmark {
      display: flex;
      align-items: center;
      gap: 18px;
      margin: 0 0 22px;
      font-size: clamp(3.5rem, 2.4rem + 6vw, 6.5rem);
      line-height: 0.95;
      font-weight: 400;
      color: var(--mn-band-text);
    }
    .wordmark-mark { flex: none; width: 0.62em; height: 0.62em; color: var(--mn-band-accent); filter: drop-shadow(0 0 14px color-mix(in srgb, var(--mn-band-accent) 40%, transparent)); }
    .pitch { margin: 0 0 36px; max-width: 30ch; font-family: var(--mn-font-display, Georgia, serif); font-size: clamp(1.375rem, 1.1rem + 1.2vw, 2rem); line-height: 1.3; color: var(--mn-band-text); }
    /* The one button: the band's lavender, a soft glow under it so it is the
       brightest thing on the night, 56px tall so a thumb lands on it. */
    .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; filter: drop-shadow(0 10px 28px color-mix(in srgb, var(--mn-band-accent) 36%, transparent)); }
    .actions mn-button { --mn-button-hit-size: 56px; }
    .platform-note { margin: 22px 0 0; max-width: 50ch; font-size: 0.9375rem; line-height: 1.55; color: var(--mn-band-text-muted); text-wrap: pretty; }
    .page-head { padding: clamp(44px, 7vw, 80px) 0 clamp(36px, 5vw, 56px); }
    .page-head .display { color: var(--mn-band-text); }
    .lede { margin: 16px 0 0; max-width: 62ch; font-size: 1.1875rem; line-height: 1.6; color: var(--mn-band-text-muted); }
    .lede code { background: color-mix(in srgb, var(--mn-band-text) 12%, transparent); color: var(--mn-band-text); }

    /* ── Cards ── */
    /* A card on the canvas wears the raised surface (white on paper; one night
       step up in dark, where the base is a shade from the canvas and a card on
       it had no edge). */
    .cards mn-card, .file mn-card { --mn-color-surface-base: var(--mn-color-surface-raised, #fff); }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 16px; margin-top: 12px; }
    .cards mn-card { height: 100%; }
    .card-body { padding: 10px 8px 8px; display: grid; gap: 10px; align-content: start; }
    .card-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 38px; height: 38px; border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-accent, #f7f6ff);
      color: var(--mn-color-text-accent, #551eae);
    }
    .card-title { margin: 0; font-size: 1.1875rem; line-height: 1.25; }
    .card-text { margin: 0; font-size: 0.9375rem; line-height: 1.6; color: var(--mn-color-text-secondary, #4f4a62); }

    /* ── Definition lists (prose items) ── */
    .terms { margin: 8px 0 0; display: grid; gap: 0; border-top: 1px solid var(--mn-color-border-subtle, #eee); }
    .term { display: grid; grid-template-columns: minmax(0, 15rem) minmax(0, 1fr); gap: 6px 24px; padding: 14px 0; border-bottom: 1px solid var(--mn-color-border-subtle, #eee); }
    .term dt { margin: 0; font-weight: 600; color: var(--mn-color-text-primary, #221c34); }
    .term dd { margin: 0; color: var(--mn-color-text-secondary, #4f4a62); line-height: 1.6; }
    @media (max-width: 640px) { .term { grid-template-columns: minmax(0, 1fr); } }

    /* ── The pipeline ── */
    .pipeline { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px; position: relative; }
    .stage { position: relative; padding: 18px 18px 20px; border: 1px solid var(--mn-color-border-default, #e5e7eb); border-radius: var(--mn-radius-surface, 12px); background: var(--mn-color-surface-raised, #fff); box-shadow: var(--mn-shadow-sm, none); }
    .stage:not(:last-child)::after {
      content: '';
      position: absolute;
      top: 34px;
      right: -22px;
      width: 16px;
      height: 16px;
      background: var(--mn-color-text-accent, #551eae);
      clip-path: polygon(0 35%, 55% 35%, 55% 0, 100% 50%, 55% 100%, 55% 65%, 0 65%);
    }
    .stage-top { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .stage-n {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; flex: none; border-radius: 50%;
      background: var(--mn-color-accent, #551eae); color: var(--mn-color-text-on-accent, #fff);
      font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: 0.8125rem; font-weight: 700;
    }
    .stage-icon { color: var(--mn-color-text-accent, #551eae); display: inline-flex; }
    .stage-title { margin: 0; font-size: 1.25rem; }
    .stage-text { margin: 0; font-size: 0.9375rem; line-height: 1.6; color: var(--mn-color-text-secondary, #4f4a62); }
    .graph-floor {
      display: flex; align-items: center; gap: 12px;
      margin-top: 18px; padding: 16px 20px;
      border-radius: var(--mn-radius-surface, 12px);
      background-color: var(--mn-band-bg); background-image: var(--mn-band-glow);
      color: var(--mn-band-text-muted); font-size: 0.9375rem; line-height: 1.5;
    }
    .graph-floor strong { color: var(--mn-band-text); }
    .floor-mark { flex: none; color: var(--mn-band-accent); }
    @media (max-width: 900px) {
      .pipeline { grid-template-columns: minmax(0, 1fr); gap: 22px; }
      .stage:not(:last-child)::after { top: auto; bottom: -19px; right: auto; left: 30px; transform: rotate(90deg); }
    }

    /* ── The run block ── */
    .run-panel { margin-top: 8px; border: 1px solid var(--mn-color-border-default, #e5e7eb); border-radius: var(--mn-radius-surface, 12px); background: var(--mn-color-surface-raised, #fff); box-shadow: var(--mn-shadow-sm, none); overflow: hidden; }
    .run-tabs { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 6px 0; border-bottom: 1px solid var(--mn-color-border-subtle, #eee); background: var(--mn-color-surface-panel, #f9f8fc); }
    .run-tabs [role='tab'] {
      font: inherit; font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: 0.9375rem; font-weight: 600;
      padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; cursor: pointer;
      color: var(--mn-color-text-secondary, #4f4a62); border-radius: var(--mn-radius-control, 6px) var(--mn-radius-control, 6px) 0 0;
    }
    .run-tabs [role='tab']:hover { color: var(--mn-color-text-primary, #221c34); background: var(--mn-color-surface-hover, rgb(0 0 0 / 0.04)); }
    .run-tabs [role='tab'][aria-selected='true'] { color: var(--mn-color-text-accent, #551eae); border-bottom-color: var(--mn-color-border-accent, #551eae); background: var(--mn-color-surface-raised, #fff); }
    .run-tabs [role='tab']:focus-visible { outline: 2px solid var(--mn-focus-ring-color, #6e3cd2); outline-offset: -2px; }
    .run-body { padding: 16px; display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
    .run-after { margin: 0; font-size: 0.9375rem; line-height: 1.6; color: var(--mn-color-text-secondary, #4f4a62); }
    .run-notes { margin: 18px 0 0; padding: 0 0 0 1.1em; display: grid; gap: 6px; font-size: 0.9375rem; line-height: 1.55; color: var(--mn-color-text-secondary, #4f4a62); max-width: 72ch; }
    .run-notes li::marker { color: var(--mn-color-text-accent, #551eae); }
    @media (max-width: 640px) {
      .run-tabs { flex-wrap: nowrap; gap: 0; padding: 4px 4px 0; overflow-x: auto; scrollbar-width: none; }
      .run-tabs [role='tab'] { flex: 1 1 auto; padding: 10px 8px; font-size: 0.8125rem; white-space: nowrap; }
      .run-body { padding: 12px; }
    }

    /* ── Commands ── */
    .steps { display: grid; grid-template-columns: minmax(0, 1fr); gap: 26px; margin-top: 10px; }
    .step { min-width: 0; }
    .step-title { margin: 0 0 8px; font-size: 1.25rem; }
    .step .prose { margin-bottom: 10px; }

    /* ── Downloads: each file a record (name and size in the card's header,
          what it is and its sum in the body, the button in the footer, so the
          two buttons sit on one line whatever the licenses' length) ── */
    .files { list-style: none; margin: 12px 0 14px; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr)); gap: 16px; }
    .file mn-card { height: 100%; }
    .file-head { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 6px 4px; font-weight: 500; letter-spacing: 0; text-transform: none; }
    .file-icon { display: inline-flex; color: var(--mn-color-text-accent, #551eae); }
    .file-name { flex: 1 1 auto; min-width: 0; font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 0.9375rem; font-weight: 600; color: var(--mn-color-text-primary, #221c34); overflow-wrap: anywhere; }
    .file-size { flex: none; font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: 0.8125rem; font-weight: 500; color: var(--mn-color-text-tertiary, #635e75); font-variant-numeric: tabular-nums; }
    .file-body { padding: 8px 4px 6px; display: grid; gap: 14px; align-content: start; }
    .file-text { margin: 0; font-size: 0.9375rem; line-height: 1.55; color: var(--mn-color-text-secondary, #4f4a62); text-wrap: pretty; }
    .file-license { margin: 0; display: grid; gap: 4px; font-size: 0.875rem; line-height: 1.55; color: var(--mn-color-text-secondary, #4f4a62); text-wrap: pretty; }
    .file-foot { padding: 6px 4px; }
    .sha { margin: 0; display: grid; gap: 5px; width: 100%; }
    .sha-label { font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: 0.6875rem; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--mn-color-text-tertiary, #635e75); }
    /* The sum as two lines of 32 hex characters: the shape a sum has in a
       SHA256SUMS file, so a reader compares it line by line, never a lone
       pair of characters orphaned on a second line. */
    .sha-value { display: grid; padding: 9px 12px; font-size: 0.8125rem; line-height: 1.55; letter-spacing: 0.02em; user-select: all; border: 1px solid var(--mn-color-border-subtle, #eee); border-radius: var(--mn-radius-control, 6px); }
    .sha-value span { display: block; white-space: nowrap; overflow: hidden; text-overflow: clip; }

    /* ── Waitlist ── */
    .waitlist-panel {
      padding: clamp(24px, 4vw, 40px);
      border: 1px solid var(--mn-color-border-default, #e5e7eb);
      border-radius: var(--mn-radius-surface, 12px);
      background: var(--mn-color-surface-raised, #fff);
      box-shadow: var(--mn-shadow-md, none);
    }
    /* The panel's head: the kicker and the status pill on one line, the
       heading under them (three "coming soon"s stacked read as a stutter). */
    .panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; margin-bottom: 10px; }
    .panel-head .kicker { margin: 0; }
    .quiet-pill { margin: 0; padding: 4px 12px; font-size: 0.6875rem; }
    .waitlist-form { display: grid; gap: 14px; margin-top: 6px; }
    .field { display: grid; gap: 6px; }
    .field-label { font-family: var(--mn-font-chrome, system-ui, sans-serif); font-size: 0.875rem; font-weight: 600; color: var(--mn-color-text-primary, #221c34); }
    .optional { font-weight: 400; color: var(--mn-color-text-tertiary, #635e75); }
    .field input {
      height: 44px; padding: 0 14px; width: 100%;
      border: 1px solid var(--mn-color-border-strong, #b2afbf);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-primary, #221c34);
      font: inherit; font-size: 1rem;
    }
    .field input:focus-visible { outline: 2px solid var(--mn-focus-ring-color, #6e3cd2); outline-offset: 1px; border-color: var(--mn-color-border-focus, #6e3cd2); }
    .trap { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
    .form-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; }
    .form-note { font-size: 0.8125rem; color: var(--mn-color-text-tertiary, #635e75); }
    .form-error { margin: 0; color: var(--mn-color-text-danger, #b6322d); font-size: 0.9375rem; }
    .joined { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0 0; padding: 12px 14px; border-radius: var(--mn-radius-control, 6px); background: var(--mn-color-success-surface, #edf9f2); color: var(--mn-color-text-success, #0e653f); }
    .contact { margin: 22px 0 0; padding-top: 16px; border-top: 1px solid var(--mn-color-border-subtle, #eee); color: var(--mn-color-text-secondary, #4f4a62); }
    .contact a { white-space: nowrap; }

    /* ── Not found, boot ── */
    .boot { padding: 96px 24px; text-align: center; color: var(--mn-color-text-secondary, #4f4a62); }
    .boot.error { text-align: left; white-space: pre-wrap; font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 0.8125rem; color: var(--mn-color-text-danger, #b6322d); max-width: 80ch; margin: 0 auto; }

    /* ── The footer: the legal line on every page ── */
    footer {
      border-top: 1px solid var(--mn-color-border-default, #e5e7eb);
      background: var(--mn-color-surface-panel, #f9f8fc);
      color: var(--mn-color-text-tertiary, #635e75);
      font-family: var(--mn-font-chrome, system-ui, sans-serif);
      font-size: 0.8125rem;
      line-height: 1.55;
    }
    .foot { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 32px; padding: 28px 24px 32px; }
    .foot p { margin: 0; }
    .legal { color: var(--mn-color-text-secondary, #4f4a62); }
    .foot-brand { display: flex; align-items: center; gap: 8px; color: var(--mn-color-text-title, #240e4f); font-family: var(--mn-font-display, Georgia, serif); font-size: 1.0625rem; margin-bottom: 6px !important; }
    .foot-brand svg { color: var(--mn-color-text-accent, #551eae); }
    .foot-nav { display: flex; flex-wrap: wrap; gap: 6px 18px; justify-content: flex-end; align-content: start; }
    .foot-nav a { color: var(--mn-color-text-secondary, #4f4a62); text-decoration: none; }
    .foot-nav a:hover { color: var(--mn-color-text-link, #551eae); text-decoration: underline; }
    .testimony { grid-column: 1 / -1; font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 0.6875rem; color: var(--mn-color-text-quiet, #635e75); overflow-wrap: anywhere; }
    @media (max-width: 640px) {
      .foot { grid-template-columns: minmax(0, 1fr); padding: 24px 16px 28px; }
      .foot-nav { justify-content: flex-start; }
    }
  `

  @state() private read: SiteRead | null = null
  @state() private bootError = ''
  @state() private path: string = location.pathname
  @state() private theme: Theme = initialTheme()
  @state() private skin: Skin = initialSkin()
  @state() private waitlist: WaitlistState = { status: 'idle', message: '' }
  /** The run block's tab: Windows for a Windows visitor, macOS and Linux for everyone else. */
  @state() private runTab: number = /windows/i.test(globalThis.navigator?.userAgent ?? '') ? 1 : 0

  private bindingsCache: { key: unknown[]; map: Map<string, unknown> } | null = null

  connectedCallback(): void {
    super.connectedCallback()
    this.applyAppearance()
    window.addEventListener('popstate', this.onPop)
    this.addEventListener('click', this.onClick)
    void this.boot()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('popstate', this.onPop)
    this.removeEventListener('click', this.onClick)
  }

  private async boot(): Promise<void> {
    try {
      this.read = await readSite(location.origin)
    } catch (cause) {
      this.bootError = cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)
    }
  }

  // ── Routing: real paths, real links ────────────────────────────────────────

  private readonly onPop = (): void => {
    this.path = location.pathname
    this.afterNavigation(location.hash)
  }

  /** Same-origin links to a page of the site route in place; everything else is an ordinary link. */
  private readonly onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement && node.hasAttribute('href'))
    if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return
    const url = new URL(anchor.href, location.href)
    if (url.origin !== location.origin || routeFor(url.pathname, this.read) === null) return
    event.preventDefault()
    this.go(url.pathname, url.hash)
  }

  private go(path: string, hash = ''): void {
    const target = `${path}${hash}`
    if (`${location.pathname}${location.hash}` !== target) history.pushState(null, '', target)
    const changed = path !== this.path
    this.path = path
    if (!changed && hash) this.scrollToHash(hash)
    else this.afterNavigation(hash)
  }

  private afterNavigation(hash: string): void {
    void this.updateComplete.then(async () => {
      await this.surface()?.whenReady()
      if (hash) this.scrollToHash(hash)
      else window.scrollTo({ top: 0 })
    })
  }

  private scrollToHash(hash: string): void {
    const id = decodeURIComponent(hash.replace(/^#/, ''))
    const target = id ? this.renderRoot.querySelector<HTMLElement>(`[id="${id.replace(/"/g, '')}"]`) : null
    if (!target) return
    const bar = this.renderRoot.querySelector('mn-app-bar')?.getBoundingClientRect().height ?? 0
    window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top - bar - 8, behavior: 'smooth' })
  }

  private surface(): WorkspaceSurfaceElement | null {
    return this.renderRoot.querySelector<WorkspaceSurfaceElement>(SURFACE_TAG)
  }

  // ── Appearance ─────────────────────────────────────────────────────────────

  private applyAppearance(): void {
    applySkinTheme({ skin: this.skin, theme: this.theme })
    applySkinTheme({ skin: this.skin, theme: this.theme, target: document.body })
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', this.theme === 'dark' ? '#100a23' : '#240e4f')
  }

  private toggleTheme(): void {
    this.theme = this.theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(THEME_KEY, this.theme)
    } catch {
      // The choice holds for this visit.
    }
    this.applyAppearance()
  }

  // ── The waitlist ───────────────────────────────────────────────────────────

  private readonly onWaitlistSubmit = (form: HTMLFormElement): void => {
    if (this.waitlist.status === 'sending') return
    const data = new FormData(form)
    const email = String(data.get('email') ?? '').trim()
    this.waitlist = { status: 'sending', message: '' }
    void sendWaitlist({ email, note: String(data.get('note') ?? ''), website: String(data.get('website') ?? '') }).then((result) => {
      this.waitlist = result.ok ? { status: 'joined', message: email } : { status: 'error', message: result.error }
    })
  }

  private readonly onRunTab = (index: number): void => {
    this.runTab = index
  }

  // ── The surface model ──────────────────────────────────────────────────────

  private surfaceModel(read: SiteRead, route: NidraRouteName): WorkspaceSurfaceModel<null> {
    const document: LayoutDocument = read.layouts.docs[route]
    const key = [read, route, this.waitlist, this.runTab]
    let bindings = this.bindingsCache?.key.every((part, i) => part === key[i]) ? this.bindingsCache.map : null
    if (!bindings) {
      bindings = new Map<string, unknown>()
      const bind = (d: ViewDescriptor): void => {
        const id = d.params?.bindingId
        if (typeof id !== 'string' || d.resource.kind !== 'iri') return
        const value: FaceValue = {
          model: read.model, iri: d.resource.iri, waitlist: this.waitlist, onWaitlistSubmit: this.onWaitlistSubmit,
          runTab: this.runTab, onRunTab: this.onRunTab,
        }
        bindings!.set(id, value)
      }
      for (const node of Object.values(document.nodes)) {
        if (node.kind === 'leaf') bind(node.descriptor)
        else if (node.kind === 'grid' && node.children.kind === 'fixed') for (const c of node.children.cells) bind(c.descriptor)
      }
      this.bindingsCache = { key, map: bindings }
    }
    const map = bindings
    return { build: () => ({ document, bindings: map, metadata: null }) }
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('path') || changed.has('read')) {
      const route = routeFor(this.path, this.read)
      const page = route && this.read ? this.read.model.pageBySlug.get(route) : null
      document.title = !route ? 'Not found · Nidra' : !page || route === 'home' ? 'Nidra' : `${page.title} · Nidra`
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  private nav(route: NidraRouteName | null) {
    const link = (path: string, label: string, name: NidraRouteName, extra = '') =>
      html`<a href=${path} class=${extra} aria-current=${route === name ? 'page' : 'false'}>${label}</a>`
    return html`<nav slot="nav" class="site-nav" aria-label="Site">
      ${link('/how-it-works', 'How it works', 'how-it-works', 'nav-optional')}
      ${link('/run-locally', 'Run it locally', 'run-locally')}
      <a href="/#run" class="nav-cta">Run Nidra</a>
    </nav>`
  }

  private body(route: NidraRouteName | null) {
    if (this.bootError) {
      return html`<div class="boot error" role="alert">Nidra could not read its site graph; nothing is shown in its place.\n\n${this.bootError}</div>`
    }
    if (!route) {
      return html`<section class="face band page-head"><div class="wrap">
        <p class="kicker">404</p><h1 class="display">Not found</h1>
        <p class="lede">There is no page at ${this.path}. <a href="/">Go to the home page</a>.</p>
      </div></section>`
    }
    if (!this.read) return html`<div class="boot" role="status">Reading the site graph…</div>`
    return html`<nidra-surface fit-content .model=${this.surfaceModel(this.read, route)}></nidra-surface>`
  }

  private footer() {
    const r = this.read
    const p = r?.model.product
    const layout = r ? (routeFor(this.path, r) ? r.layouts.sources[routeFor(this.path, r)!] : '—') : '—'
    const mail = p ? `mailto:${p.contactEmail}?subject=${encodeURIComponent(p.contactSubject)}` : 'mailto:vera@sophia-labs.com?subject=Nidra'
    return html`<footer>
      <div class="wrap foot">
        <div>
          <p class="foot-brand">${mark(18)} Nidra</p>
          <p class="legal">${LEGAL_LINE}</p>
          <p>${p?.copyright ?? '© 2026 Sophia Labs'} · ${p?.contactLabel ?? 'Early access and questions:'} <a href=${mail}>${p?.contactEmail ?? 'vera@sophia-labs.com'}</a></p>
        </div>
        <nav class="foot-nav" aria-label="Footer">
          <a href="/">Home</a><a href="/how-it-works">How it works</a><a href="/run-locally">Run it locally</a><a href="/download">Advanced</a><a href="/#waitlist">Waitlist</a><a href=${p?.source || SOURCE_HREF} class="foot-source">Source</a>
        </nav>
        ${r
          ? html`<p class="testimony">This page is read from the nidra-site graph: ${r.model.tripleCount} triples (${r.sourceKind}, captured ${new Date(r.capturedAt).toISOString().slice(0, 10)}), layout from ${layout === 'graph' ? 'the graph' : 'the site’s built-in layout'}.</p>`
          : nothing}
      </div>
    </footer>`
  }

  render() {
    const route = routeFor(this.path, this.read)
    return html`<div class="shell">
      <mn-app-bar
        brand="Nidra"
        glyph="nidra"
        badge="Local edition"
        home-href="/"
        .showSearch=${false}
        .controls=${CONTROLS}
        .isDark=${this.theme === 'dark'}
        @mn-navigate-home=${(e: Event) => { e.preventDefault(); this.go('/') }}
        @mn-theme-toggle=${() => this.toggleTheme()}
      >${this.nav(route)}</mn-app-bar>
      <main>${this.body(route)}</main>
      ${this.footer()}
    </div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'nidra-site': NidraSite
    'nidra-surface': WorkspaceSurfaceElement<null>
  }
}
