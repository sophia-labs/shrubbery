import { css } from 'lit'

/** How vocab-views.ts looks. The cards, chips and badges in it bring their own looks. */
export const vocabStyles = css`
  .vocab-catalogue, .vocab-pack {
    padding: var(--mn-space-6, 24px) var(--mn-space-6, 24px) var(--mn-space-8, 32px);
    max-width: 1080px;
  }
  .vocab-catalogue__intro, .vocab-pack__desc {
    font-size: var(--mn-text-sm, 13px);
    line-height: 1.5;
    color: var(--mn-color-text-secondary);
    margin: 0 0 var(--mn-space-5, 20px);
  }
  .vocab-catalogue__intro strong {
    color: var(--mn-color-text-accent, var(--mn-color-accent));
  }
  .vocab-catalogue__grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: var(--mn-space-4, 16px);
  }
  .vocab-card__header, .vocab-pack__title, .vocab-class__header {
    display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;
  }
  .vocab-card__name, .vocab-pack__name, .vocab-class__name {
    font-family: var(--mn-font-mono, ui-monospace, monospace);
    font-weight: 600;
  }
  .vocab-card__title, .vocab-pack__subtitle {
    font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-muted);
  }
  .vocab-card__chips, .vocab-pack__chips {
    display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
  }
  .vocab-pack__nav { margin-bottom: 16px; }
  .vocab-pack__head { margin-bottom: 18px; }
  .vocab-pack__classes { display: flex; flex-direction: column; gap: 14px; }
  .vocab-pack__stats { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  .vocab-pack__section-head { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .vocab-pack__rel-groups { display: flex; flex-direction: column; gap: 12px; }
  .vocab-pack__rel-label, .vocab-class__group-label {
    font-size: var(--mn-text-2xs, 11px); text-transform: var(--mn-flat-label-case, uppercase); letter-spacing: var(--mn-flat-label-tracking, 0.04em);
    color: var(--mn-color-text-muted); margin: 8px 0 4px;
  }
  .vocab-pack__rel-toggle {
    display: inline-flex;
    margin-left: auto;
    border: 1px solid var(--mn-color-border-default);
    border-radius: var(--mn-radius-control, 6px);
    overflow: hidden;
  }
  .vocab-pack__rel-toggle-btn {
    appearance: none;
    border: none;
    background: transparent;
    cursor: pointer;
    font: inherit;
    font-size: var(--mn-text-2xs, 10px);
    font-weight: 600;
    letter-spacing: var(--mn-flat-label-tracking, 0.06em);
    text-transform: var(--mn-flat-label-case, uppercase);
    padding: 4px 11px;
    color: var(--mn-color-text-muted);
    transition: background 0.14s ease, color 0.14s ease;
  }
  .vocab-pack__rel-toggle-btn:hover {
    background: var(--mn-color-surface-hover);
    color: var(--mn-color-text-secondary);
  }
  .vocab-pack__rel-toggle-btn.is-active {
    background: var(--mn-color-accent);
    color: var(--mn-color-on-accent);
  }
  .vocab-pack__rel-toggle-btn:focus-visible {
    outline: 2px solid var(--mn-color-border-focus, var(--mn-color-accent));
    outline-offset: -2px;
  }
  .vocab-pack__rel-graph {
    margin-top: 8px;
  }
  .vocab-pack__rel-graph mn-graph {
    display: block;
    border: var(--mn-rule-hair, 1px solid var(--mn-color-border-subtle));
    border-radius: var(--mn-radius-surface, 4px);
    background:
      radial-gradient(circle, var(--mn-color-border-subtle) 0.5px, transparent 0.5px)
      0 0 / 16px 16px,
      var(--mn-color-surface-sunken);
    padding: 8px;
    max-height: 480px;
    overflow: auto;
  }
  .vocab-class__subject { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
  .vocab-class__subject-rule, .vocab-pack__mint-rule {
    font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-2xs, 11px);
    color: var(--mn-color-text-secondary);
  }
  .vocab-pack__ns, .vocab-class__preds, .vocab-pack__mint {
    width: 100%; border-collapse: collapse; margin-top: 12px; font-size: var(--mn-text-xs, 12px);
  }
  .vocab-pack__ns th, .vocab-class__preds th, .vocab-pack__mint th {
    text-align: left; font-weight: 600; color: var(--mn-color-text-muted);
    padding: 4px 8px 4px 0; border-bottom: 1px solid var(--mn-color-border-subtle);
    text-transform: var(--mn-flat-label-case, uppercase); letter-spacing: var(--mn-flat-label-tracking, 0.04em); font-size: var(--mn-text-2xs, 11px);
  }
  .vocab-pack__ns td, .vocab-class__preds td, .vocab-pack__mint td {
    padding: 4px 8px 4px 0; vertical-align: top;
    border-bottom: 1px solid var(--mn-color-border-subtle);
  }
  .vocab-pack__ns-uri, .vocab-class__dt {
    font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-2xs, 11px);
    color: var(--mn-color-text-secondary); word-break: break-all;
  }
  .vocab-class__flags, .vocab-class__enum, .vocab-pack__slug {
    display: flex; gap: 6px; align-items: center; flex-wrap: wrap;
  }
  .vocab-empty {
    color: var(--mn-color-text-muted); font-size: var(--mn-text-sm, 13px); font-style: italic;
  }
  .vocab-catalogue h2 {
    margin: 0 0 var(--mn-space-3, 12px);
    color: var(--mn-color-text-secondary);
    font-size: var(--mn-text-xs, 12px);
    font-weight: 600;
  }
  .vocab-catalogue section + section { margin-top: var(--mn-space-6, 24px); }
  .vocab-card[data-open] .vocab-card__name { text-decoration: underline; text-underline-offset: 3px; }
  button.vocab-class__name {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-size: inherit;
    text-align: start;
    cursor: pointer;
  }
  button.vocab-class__name:hover, button.vocab-class__name[aria-current] { text-decoration: underline; text-underline-offset: 3px; }
  .vocab-pack__desc { margin-block: 0 var(--mn-space-3, 12px); }
  .vocab-pack__ns, .vocab-class__preds, .vocab-pack__mint { overflow-wrap: anywhere; }
`
