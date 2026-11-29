/**
 * Shared pane styles. Every colour, face and radius is a design token from @shrubbery/tokens; the
 * fallbacks after each var() are only for a host that has not loaded the tokens.
 */

import { css } from 'lit'

export const baseStyles = css`
  :host {
    color: var(--mn-color-text-primary, #1c2420);
    font: var(--mn-text-sm, 13px) / var(--mn-leading-normal, 1.5) var(--mn-font-chrome, system-ui, sans-serif);
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  h1, h2, h3, h4, p, ul, ol, dl, dd, figure { margin: 0; }
  ul, ol { padding: 0; list-style: none; }
  .muted { color: var(--mn-color-text-secondary, #56615a); }
  .quiet { color: var(--mn-color-text-tertiary, #6b746e); }
  .eyebrow {
    color: var(--mn-color-text-tertiary, #6b746e);
    font: 650 var(--mn-text-2xs, 10px) / 1.2 var(--mn-font-utility, system-ui, sans-serif);
    letter-spacing: var(--mn-tracking-label, 0.06em);
    text-transform: uppercase;
  }
  code, .mono { font: var(--mn-text-xs, 12px) / 1.4 var(--mn-font-mono, ui-monospace, monospace); overflow-wrap: anywhere; }
  .visually-hidden {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
  }

  button {
    font: inherit; color: inherit; cursor: pointer;
    min-height: 32px;
    padding: 0 var(--mn-space-3, 12px);
    border: 1px solid var(--mn-color-border-default, #cfd6d1);
    border-radius: var(--mn-radius-control, 6px);
    background: var(--mn-color-surface-raised, #fff);
    transition: background var(--mn-transition-fast, 120ms ease), border-color var(--mn-transition-fast, 120ms ease);
  }
  button:hover { background: var(--mn-color-surface-hover, #f1f4f2); }
  button:disabled { opacity: 0.55; cursor: default; }
  button.primary {
    border-color: var(--mn-color-action-primary, #2f6b4f);
    background: var(--mn-color-action-primary, #2f6b4f);
    color: var(--mn-color-text-on-accent, #fff);
  }
  button.primary:hover { background: var(--mn-color-accent-hover, #285c44); }
  button.danger {
    border-color: var(--mn-color-danger-border, #e3a5a0);
    background: var(--mn-color-danger-surface, #fdf0ef);
    color: var(--mn-color-text-danger, #a3302a);
  }
  button.link {
    min-height: 0; padding: 0; border: 0; background: none;
    color: var(--mn-color-text-link, #2f6b4f);
    text-decoration: underline; text-underline-offset: 2px;
  }
  button.link:hover { background: none; color: var(--mn-color-text-link-hover, #1f4a36); }
  :is(button, a, textarea, input, select, [tabindex]):focus-visible {
    outline: var(--mn-focus-ring-width, 2px) solid var(--mn-focus-ring-color, var(--mn-color-border-focus, #2f6b4f));
    outline-offset: 2px;
  }

  .tag {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 1px 6px;
    border-radius: var(--mn-radius-full, 999px);
    border: 1px solid var(--mn-color-border-subtle, #dfe5e1);
    color: var(--mn-color-text-secondary, #56615a);
    font: 650 var(--mn-text-2xs, 10px) / 1.5 var(--mn-font-utility, system-ui, sans-serif);
    letter-spacing: 0.04em; text-transform: uppercase; white-space: nowrap;
  }
  .tag.warning { border-color: var(--mn-color-warning-border, #e8cf95); background: var(--mn-color-warning-surface, #fff7e3); color: var(--mn-color-text-warning, #7a5412); }
  .tag.danger { border-color: var(--mn-color-danger-border, #e3a5a0); background: var(--mn-color-danger-surface, #fdf0ef); color: var(--mn-color-text-danger, #a3302a); }
  .tag.accent { border-color: var(--mn-color-border-accent, #9cc4ae); background: var(--mn-color-surface-accent, #eaf4ee); color: var(--mn-color-text-accent-strong, #24543d); }
  .tag.info { border-color: var(--mn-color-info-border, #a9c4e6); background: var(--mn-color-info-surface, #eef4fc); color: var(--mn-color-info-strong, #24548c); }

  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`
