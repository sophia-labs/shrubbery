/**
 * Nidra's page styles, scoped under `.nidra` (the views draw in light DOM so Hoja's editor works as it
 * does everywhere else). Every colour is a role token: the Nidra skin, stamped while the route is open,
 * supplies light and dark.
 */
export const NIDRA_CSS = `
.nidra-route-host { display: block; width: 100%; height: 100%; overflow: auto; background: var(--mn-color-surface-canvas); color: var(--mn-color-text-primary); }
.nidra { font-family: var(--mn-font-sans); font-size: var(--mn-text-base, 15px); line-height: 1.5; max-width: 1180px; margin: 0 auto; padding: var(--mn-space-4, 16px) var(--mn-space-4, 16px) var(--mn-space-12, 48px); box-sizing: border-box; }
.nidra *, .nidra *::before, .nidra *::after { box-sizing: border-box; }
.nidra [hidden] { display: none !important; }
.nidra h2 { font-family: var(--mn-font-display, var(--mn-font-sans)); font-size: 1.2rem; font-weight: var(--mn-font-weight-semibold, 600); color: var(--mn-color-text-title); margin: 0 0 var(--mn-space-2, 8px); line-height: 1.3; }
.nidra h3 { font-size: 0.95rem; font-weight: var(--mn-font-weight-semibold, 600); color: var(--mn-color-text-title); margin: var(--mn-space-5, 20px) 0 var(--mn-space-2, 8px); }
.nidra p { margin: 0 0 var(--mn-space-2, 8px); }
.nidra code { font-family: var(--mn-font-mono); font-size: 0.92em; }
.nidra-quiet { color: var(--mn-color-text-secondary); }
.nidra-text-danger { color: var(--mn-color-text-danger); }
.nidra-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.nidra-wrap { overflow-wrap: anywhere; }
.nidra-mark { color: var(--mn-color-accent); flex: none; }

.nidra-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--mn-space-3, 12px); margin-bottom: var(--mn-space-4, 16px); }
.nidra-brand { display: flex; align-items: center; gap: var(--mn-space-2, 8px); min-width: 0; flex-wrap: wrap; }
.nidra-wordmark { font-family: var(--mn-font-display, var(--mn-font-sans)); font-size: 1.35rem; font-weight: var(--mn-font-weight-semibold, 600); color: var(--mn-color-text-title); letter-spacing: 0.01em; }
.nidra-tagline { font-size: var(--mn-text-sm, 13px); }
.nidra-tabs { display: flex; gap: 2px; padding: 3px; border-radius: var(--mn-radius-lg, 10px); background: var(--mn-color-surface-sunken); overflow-x: auto; max-width: 100%; scrollbar-width: none; }
.nidra-tab { appearance: none; border: 0; background: transparent; color: var(--mn-color-text-secondary); font: inherit; font-size: var(--mn-text-sm, 13px); font-weight: var(--mn-font-weight-medium, 500); padding: 6px 14px; border-radius: var(--mn-radius-md, 8px); cursor: pointer; white-space: nowrap; }
.nidra-tab:hover:not([disabled]) { color: var(--mn-color-text-primary); background: var(--mn-color-interactive-hover); }
.nidra-tab[aria-selected='true'] { background: var(--mn-color-surface-raised, var(--mn-color-surface-elevated)); color: var(--mn-color-text-accent); box-shadow: var(--mn-shadow-xs); }
.nidra-tab[disabled] { opacity: 0.5; cursor: default; }
.nidra-tab:focus-visible, .nidra button:focus-visible, .nidra input:focus-visible, .nidra select:focus-visible { outline: 2px solid var(--mn-color-focus, var(--mn-color-border-focus)); outline-offset: 2px; }

.nidra-card { background: var(--mn-color-surface-raised, var(--mn-color-surface-elevated)); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-surface, 12px); padding: var(--mn-space-4, 16px) var(--mn-space-5, 20px); box-shadow: var(--mn-shadow-card, none); margin-bottom: var(--mn-space-4, 16px); min-width: 0; }
.nidra-card-head { display: flex; align-items: center; justify-content: space-between; gap: var(--mn-space-3, 12px); flex-wrap: wrap; margin-bottom: var(--mn-space-2, 8px); }
.nidra-card-head h2 { margin: 0; }
.nidra-status h2 { display: flex; align-items: center; gap: var(--mn-space-2, 8px); }
.nidra-actions { display: flex; gap: var(--mn-space-2, 8px); flex-wrap: wrap; margin: var(--mn-space-3, 12px) 0; }
.nidra-problem { color: var(--mn-color-text-danger); background: var(--mn-color-danger-surface); border: 1px solid var(--mn-color-danger-border); border-radius: var(--mn-radius-md, 8px); padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px); }
.nidra-note { color: var(--mn-color-text-primary); background: var(--mn-color-info-surface, var(--mn-color-surface-accent-subtle)); border: 1px solid var(--mn-color-info-border, var(--mn-color-border-accent)); border-radius: var(--mn-radius-md, 8px); padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px); }
.nidra-link { appearance: none; border: 0; background: none; padding: 0; font: inherit; color: var(--mn-color-text-link); text-decoration: underline; cursor: pointer; }
.nidra-glyph { font-weight: 700; }
.nidra-loading { display: flex; align-items: center; gap: var(--mn-space-2, 8px); }
.nidra-spinner { display: inline-block; width: 0.9em; height: 0.9em; border-radius: 50%; border: 2px solid var(--mn-color-border-subtle); border-top-color: var(--mn-color-accent); animation: nidra-spin 0.9s linear infinite; vertical-align: -0.1em; flex: none; }
@keyframes nidra-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .nidra-spinner { animation-duration: 3s; } }

.nidra-badge { display: inline-flex; align-items: center; gap: 4px; font-size: var(--mn-text-xs, 12px); font-weight: var(--mn-font-weight-medium, 500); padding: 1px 8px; border-radius: var(--mn-radius-full, 999px); border: 1px solid var(--mn-color-border-subtle); white-space: nowrap; color: var(--mn-color-text-secondary); background: var(--mn-color-surface-subtle, var(--mn-color-surface-sunken)); }
.nidra-badge[data-tone='good'] { color: var(--mn-color-text-success); border-color: var(--mn-color-success-border); background: var(--mn-color-success-surface); }
.nidra-badge[data-tone='partial'] { color: var(--mn-color-text-warning); border-color: var(--mn-color-warning-border); background: var(--mn-color-warning-surface); }
.nidra-tag { display: inline-block; font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-sm, 4px); padding: 0 6px; margin-left: 4px; vertical-align: 1px; }
.nidra-chip { display: inline-flex; align-items: center; gap: 6px; appearance: none; font: inherit; font-size: var(--mn-text-sm, 13px); color: var(--mn-color-text-primary); background: var(--mn-color-surface-subtle, var(--mn-color-surface-sunken)); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-full, 999px); padding: 4px 12px; margin: 0 6px 6px 0; cursor: pointer; text-align: left; }
.nidra-chip:hover { border-color: var(--mn-color-border-accent); color: var(--mn-color-text-accent); }
.nidra-chip-static { cursor: default; padding: 1px 10px; }
.nidra-chip-static:hover { border-color: var(--mn-color-border-subtle); color: var(--mn-color-text-primary); }
.nidra-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mn-color-accent); flex: none; }

.nidra-table-wrap { overflow: auto; max-width: 100%; max-height: 60vh; border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-md, 8px); margin: var(--mn-space-2, 8px) 0; }
.nidra-table { border-collapse: collapse; width: 100%; font-size: var(--mn-text-sm, 13px); }
.nidra-table th, .nidra-table td { padding: 6px 10px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--mn-color-border-subtle); }
.nidra-table thead th { position: sticky; top: 0; background: var(--mn-color-surface-panel, var(--mn-color-surface-sunken)); color: var(--mn-color-text-secondary); font-weight: var(--mn-font-weight-semibold, 600); white-space: nowrap; z-index: 1; }
.nidra-table tbody th { font-weight: var(--mn-font-weight-medium, 500); }
.nidra-table tbody tr:last-child > * { border-bottom: 0; }
.nidra-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.nidra-count { font-size: var(--mn-text-sm, 13px); margin: var(--mn-space-3, 12px) 0 0; }
.nidra-hit { background: var(--mn-color-surface-accent-subtle, var(--mn-color-interactive-selected)); }
.nidra-sql { display: block; margin: var(--mn-space-3, 12px) 0; }

.nidra-field { display: grid; gap: 4px; margin-bottom: var(--mn-space-3, 12px); font-size: var(--mn-text-sm, 13px); font-weight: var(--mn-font-weight-medium, 500); }
.nidra-field small { font-weight: var(--mn-font-weight-normal, 400); }
.nidra-field input, .nidra-search input, .nidra select { font: inherit; font-size: var(--mn-text-base, 15px); color: var(--mn-color-text-primary); background: var(--mn-color-surface-base); border: 1px solid var(--mn-color-border-default, var(--mn-color-border)); border-radius: var(--mn-radius-control, 8px); padding: 8px 10px; min-width: 0; width: 100%; }
.nidra select { width: auto; padding: 4px 8px; font-size: var(--mn-text-sm, 13px); }
.nidra-field-inline { display: inline-flex; align-items: center; gap: 6px; font-size: var(--mn-text-sm, 13px); color: var(--mn-color-text-secondary); }
.nidra-settings form { max-width: 560px; }

/* Ask */
.nidra-ask { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: var(--mn-space-4, 16px); align-items: start; }
.nidra-ask-form { background: var(--mn-color-surface-raised, var(--mn-color-surface-elevated)); border: 1px solid var(--mn-color-border-default, var(--mn-color-border)); border-radius: var(--mn-radius-surface, 12px); padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px); margin-bottom: var(--mn-space-4, 16px); box-shadow: var(--mn-shadow-composer, none); }
.nidra-ask-form:focus-within { box-shadow: var(--mn-shadow-composer-focus, var(--mn-shadow-composer, none)); border-color: var(--mn-color-border-accent); }
.nidra-composer { min-height: 48px; font-size: 1.05rem; }
.nidra-ask-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--mn-space-2, 8px); border-top: 1px solid var(--mn-color-border-subtle); padding-top: var(--mn-space-2, 8px); margin-top: var(--mn-space-1, 4px); }
.nidra-answer-head h2 { font-size: 1.15rem; }
.nidra-prose { font-family: var(--mn-font-prose, var(--mn-font-sans)); font-size: 1.02rem; margin: var(--mn-space-3, 12px) 0; }
.nidra-steps { margin: var(--mn-space-2, 8px) 0 var(--mn-space-3, 12px); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-md, 8px); padding: var(--mn-space-2, 8px) var(--mn-space-3, 12px); background: var(--mn-color-surface-subtle, var(--mn-color-surface-sunken)); }
.nidra-steps summary { cursor: pointer; font-size: var(--mn-text-sm, 13px); font-weight: var(--mn-font-weight-medium, 500); display: flex; align-items: center; gap: 6px; list-style: none; }
.nidra-steps summary::-webkit-details-marker { display: none; }
.nidra-steps summary::before { content: '▸'; color: var(--mn-color-text-secondary); }
.nidra-steps[open] summary::before { content: '▾'; }
.nidra-steps ol { list-style: none; margin: var(--mn-space-2, 8px) 0 0; padding: 0; display: grid; gap: 4px; }
.nidra-steps li { display: grid; grid-template-columns: 1.4em minmax(0, 1fr) auto; column-gap: 6px; font-size: var(--mn-text-sm, 13px); }
.nidra-steps li[data-state='done'] .nidra-step-glyph { color: var(--mn-color-text-success); }
.nidra-step-time { font-variant-numeric: tabular-nums; font-size: var(--mn-text-xs, 12px); }
.nidra-step-thought { grid-column: 2 / 4; color: var(--mn-color-text-secondary); margin: 2px 0 6px; font-size: var(--mn-text-sm, 13px); }
.nidra-examples { margin-top: var(--mn-space-3, 12px); }
.nidra-history { position: sticky; top: var(--mn-space-4, 16px); max-height: calc(100vh - 140px); overflow: auto; }
.nidra-history h3 { margin-top: 0; }
.nidra-history ul, .nidra-plain-list, .nidra-tables, .nidra-hits, .nidra-glossary-list ul { list-style: none; margin: 0; padding: 0; }
.nidra-history-item, .nidra-term-item, .nidra-hit-button { appearance: none; display: grid; gap: 2px; width: 100%; text-align: left; font: inherit; color: var(--mn-color-text-primary); background: transparent; border: 0; border-radius: var(--mn-radius-md, 8px); padding: 8px 10px; cursor: pointer; }
.nidra-history-item:hover:not([disabled]), .nidra-term-item:hover, .nidra-hit-button:hover:not([disabled]) { background: var(--mn-color-interactive-hover); }
.nidra-history-q { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: var(--mn-text-sm, 13px); }
.nidra-history-meta { font-size: var(--mn-text-xs, 12px); }

/* Catalog */
.nidra-searchbar { display: flex; align-items: center; gap: var(--mn-space-2, 8px); margin-bottom: var(--mn-space-3, 12px); }
.nidra-search { flex: 1; min-width: 0; display: block; }
.nidra-hits { margin-bottom: var(--mn-space-4, 16px); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-md, 8px); background: var(--mn-color-surface-raised, var(--mn-color-surface-elevated)); }
.nidra-hit-button { grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; }
.nidra-hit-button .nidra-tag { margin: 2px 0 0; }
.nidra-hit-where { grid-column: 2; font-size: var(--mn-text-xs, 12px); }
.nidra-disclosure { appearance: none; display: flex; align-items: baseline; gap: 8px; width: 100%; text-align: left; font: inherit; color: inherit; background: transparent; border: 0; padding: 4px 0; cursor: pointer; flex-wrap: wrap; }
.nidra-chevron { width: 1em; color: var(--mn-color-text-secondary); flex: none; }
.nidra-db-name { font-weight: var(--mn-font-weight-semibold, 600); font-size: 1.05rem; color: var(--mn-color-text-title); }
.nidra-schema { margin-left: var(--mn-space-4, 16px); }
.nidra-schema-head { font-weight: var(--mn-font-weight-medium, 500); }
.nidra-tables { margin-left: var(--mn-space-4, 16px); }
.nidra-tables > li { border-top: 1px solid var(--mn-color-border-subtle); padding: 2px 0; }
.nidra-table-desc { margin: 0 0 4px 1.6em; color: var(--mn-color-text-secondary); font-size: var(--mn-text-sm, 13px); }
.nidra-samples { font-size: var(--mn-text-xs, 12px); overflow-wrap: anywhere; }

/* Glossary */
.nidra-glossary { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: var(--mn-space-4, 16px); align-items: start; }
.nidra-glossary-list .nidra-search { margin-bottom: var(--mn-space-2, 8px); }
.nidra-term-item { grid-template-columns: minmax(0, 1fr) auto; column-gap: 8px; align-items: center; }
.nidra-term-item[aria-current='true'] { background: var(--mn-color-interactive-selected, var(--mn-color-surface-selected)); }
.nidra-term-name { font-weight: var(--mn-font-weight-medium, 500); }
.nidra-term-meta { grid-column: 1 / 3; font-size: var(--mn-text-xs, 12px); }
.nidra-term header { display: flex; align-items: center; gap: var(--mn-space-2, 8px); flex-wrap: wrap; margin-bottom: var(--mn-space-2, 8px); }
.nidra-term header h2 { margin: 0; }
.nidra-facts { display: grid; gap: 6px; margin: var(--mn-space-3, 12px) 0; }
.nidra-facts > div { display: grid; grid-template-columns: 9em minmax(0, 1fr); gap: 8px; align-items: baseline; }
.nidra-facts dt { color: var(--mn-color-text-secondary); font-size: var(--mn-text-sm, 13px); }
.nidra-facts dd { margin: 0; }
.nidra-sql-attr { border-top: 1px solid var(--mn-color-border-subtle); padding-top: var(--mn-space-2, 8px); margin-top: var(--mn-space-2, 8px); }
.nidra-sql-attr > header { display: flex; align-items: center; gap: var(--mn-space-2, 8px); flex-wrap: wrap; }
.nidra-sql-attr > header .nidra-chip { margin: 0; }
.nidra-spacer { flex: 1 1 auto; }
.nidra-note { font-size: var(--mn-text-sm, 13px); color: var(--mn-color-text-secondary); border-left: 3px solid var(--mn-color-border-accent, var(--mn-color-border-subtle)); padding: 4px 10px; margin: 0 0 var(--mn-space-3, 12px); background: var(--mn-color-surface-subtle, transparent); border-radius: 0 6px 6px 0; }
.nidra-cert-toggle { display: inline-flex; align-items: center; gap: 5px; appearance: none; font: inherit; font-size: var(--mn-text-xs, 12px); font-weight: var(--mn-font-weight-medium, 500); padding: 2px 10px; border-radius: var(--mn-radius-full, 999px); border: 1px solid var(--mn-color-border-default, var(--mn-color-border-subtle)); background: var(--mn-color-surface-raised, transparent); color: var(--mn-color-text-accent, var(--mn-color-text-primary)); cursor: pointer; white-space: nowrap; }
.nidra-cert-toggle:hover { border-color: var(--mn-color-border-accent); }
.nidra-cert-toggle:focus-visible { outline: 2px solid var(--mn-color-focus-ring, var(--mn-color-border-accent)); outline-offset: 2px; }
.nidra-cert-toggle[aria-pressed='true'] { color: var(--mn-color-text-success); border-color: var(--mn-color-success-border); background: var(--mn-color-success-surface); }
.nidra-cert-toggle:disabled { opacity: 0.6; cursor: progress; }
.nidra-attr-table td, .nidra-attr-table th { vertical-align: top; }
.nidra-profile + .nidra-profile { margin-top: 6px; }
.nidra-profile code { font-size: var(--mn-text-sm, 13px); }
.nidra-also { margin-top: 6px; font-size: var(--mn-text-xs, 12px); }
.nidra-samples { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 4px; }
.nidra-samples .nidra-chip { margin: 0; }
.nidra-sample { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-xs, 12px); max-width: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nidra-kinds > summary { cursor: pointer; list-style-position: outside; }
.nidra-kinds > summary .nidra-quiet { font-size: var(--mn-text-sm, 13px); }
.nidra-kind-list { list-style: none; margin: var(--mn-space-3, 12px) 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: var(--mn-space-3, 12px); }
.nidra-kind { border: 1px solid var(--mn-color-border-subtle); border-radius: 8px; padding: 10px 12px; min-width: 0; }
.nidra-kind h3 { margin: 0 0 4px; font-size: var(--mn-text-md, 15px); }
.nidra-kind p { margin: 0 0 6px; font-size: var(--mn-text-sm, 13px); }
.nidra-kind-example { overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.nidra-kind-sql { display: block; font-size: var(--mn-text-xs, 12px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--mn-color-text-secondary); }
.nidra-sql-attr header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }

/* Sources */
.nidra-plain-list li { padding: 4px 0; }

@media (max-width: 860px) {
  .nidra-ask, .nidra-glossary { grid-template-columns: minmax(0, 1fr); }
  .nidra-history { position: static; max-height: none; }
  .nidra-facts > div { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
@media (max-width: 520px) {
  .nidra { padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px) var(--mn-space-10, 40px); }
  .nidra-card { padding: var(--mn-space-3, 12px) var(--mn-space-3, 12px); }
  .nidra-tagline { display: none; }
  .nidra-head { flex-direction: column; align-items: stretch; }
  .nidra-schema, .nidra-tables { margin-left: var(--mn-space-2, 8px); }
}

/* Round 2: Ask is a conversation with Nidra's being (the house chat surface), Questions lists its runs. */
.nidra-ask-chat { grid-template-columns: 260px minmax(0, 1fr); align-items: stretch; min-height: calc(100vh - 170px); }
.nidra-conversations { position: sticky; top: var(--mn-space-4, 16px); align-self: start; max-height: calc(100vh - 150px); overflow: auto; display: grid; gap: var(--mn-space-2, 8px); align-content: start; }
.nidra-conversations ul { list-style: none; margin: 0; padding: 0; }
.nidra-history-item[aria-current='true'] { background: var(--mn-color-interactive-selected, var(--mn-color-surface-accent-subtle)); color: var(--mn-color-text-accent); }
.nidra-being-line { display: flex; align-items: center; gap: var(--mn-space-2, 8px); }
.nidra-being-line > div { display: grid; line-height: 1.25; }
.nidra-being-line .nidra-quiet { font-size: var(--mn-text-xs, 12px); }
.nidra-fork { color: var(--mn-color-text-accent); }
.nidra-small { font-size: var(--mn-text-xs, 12px); }
.nidra-chat-column { min-width: 0; display: flex; flex-direction: column; min-height: calc(100vh - 170px); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-surface, 12px); background: var(--mn-color-surface-raised, var(--mn-color-surface-elevated)); overflow: hidden; }
.nidra-chat-host { display: flex; flex: 1; min-height: 0; height: calc(100vh - 172px); }
.nidra-chat-host sh-chat-panel { flex: 1; min-width: 0; }
.tool-call.tool-call-face { border: 0; background: none; padding: 0; margin: var(--mn-space-2, 8px) 0; }

nidra-answer { display: block; font-family: var(--mn-font-sans); color: var(--mn-color-text-primary); line-height: 1.5; }
nidra-answer *, nidra-answer *::before, nidra-answer *::after { box-sizing: border-box; }
nidra-answer code { font-family: var(--mn-font-mono); font-size: 0.92em; }
nidra-answer p { margin: 0 0 var(--mn-space-2, 8px); }
nidra-answer .nidra-table-wrap { max-height: 420px; }
.nidra-answer-card { display: grid; gap: var(--mn-space-2, 8px); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-lg, 10px); padding: var(--mn-space-3, 12px) var(--mn-space-4, 16px); background: var(--mn-color-surface-canvas); min-width: 0; }
.nidra-answer-card[data-status='running'] { border-color: var(--mn-color-border-accent); }
.nidra-answer-meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mn-space-2, 8px); font-size: var(--mn-text-sm, 13px); }
.nidra-answer-q { color: var(--mn-color-text-title); }
.nidra-answer-link { margin-left: auto; font-size: var(--mn-text-xs, 12px); }
.nidra-badge[data-tone='bad'] { color: var(--mn-color-text-danger); border-color: var(--mn-color-danger-border); background: var(--mn-color-danger-surface); }
.nidra-trace > summary { cursor: pointer; font-size: var(--mn-text-sm, 13px); color: var(--mn-color-text-secondary); font-weight: var(--mn-font-weight-medium, 500); }
.nidra-trace[open] > summary { margin-bottom: var(--mn-space-2, 8px); }
.nidra-markdown { font-size: var(--mn-text-base, 15px); }
.nidra-markdown > :first-child { margin-top: 0; }
.nidra-markdown h1, .nidra-markdown h2, .nidra-markdown h3, .nidra-markdown h4 { font-size: 1rem; margin: var(--mn-space-3, 12px) 0 var(--mn-space-1, 4px); color: var(--mn-color-text-title); }
.nidra-markdown ul, .nidra-markdown ol { margin: 0 0 var(--mn-space-2, 8px); padding-left: 1.4em; }
.nidra-markdown li { margin: 2px 0; }
.nidra-markdown code { background: var(--mn-color-surface-subtle, var(--mn-color-surface-sunken)); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-sm, 4px); padding: 0 4px; }
.nidra-markdown table { border-collapse: collapse; font-size: var(--mn-text-sm, 13px); margin: var(--mn-space-2, 8px) 0; }
.nidra-markdown th, .nidra-markdown td { border: 1px solid var(--mn-color-border-subtle); padding: 4px 8px; }
.nidra-ref { color: var(--mn-color-text-link); text-decoration: none; }
.nidra-ref:hover code, .nidra-ref:hover { text-decoration: underline; }
.nidra-ref code { border-color: var(--mn-color-border-accent); color: var(--mn-color-text-accent); }
.nidra-provenance { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: var(--mn-text-sm, 13px); }
.nidra-provenance .nidra-chip { margin: 0; padding: 1px 10px; }
.nidra-answer-actions { display: flex; flex-wrap: wrap; gap: var(--mn-space-2, 8px); }
.nidra-correction { display: grid; gap: var(--mn-space-2, 8px); width: 100%; border-top: 1px solid var(--mn-color-border-subtle); padding-top: var(--mn-space-2, 8px); }
.nidra-correction textarea { font: inherit; width: 100%; padding: 6px 10px; border-radius: var(--mn-radius-md, 8px); border: 1px solid var(--mn-color-border-default, var(--mn-color-border)); background: var(--mn-color-surface-input, var(--mn-color-surface-canvas)); color: var(--mn-color-text-primary); }
.nidra-ok { color: var(--mn-color-text-success); }

.nidra-questions { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: var(--mn-space-4, 16px); align-items: start; }
.nidra-question-list { position: sticky; top: var(--mn-space-4, 16px); max-height: calc(100vh - 150px); overflow: auto; }
.nidra-question-list h3:first-child { margin-top: 0; }
.nidra-question-list ul, .nidra-runs { list-style: none; margin: 0; padding: 0; }
.nidra-run { border-bottom: 1px solid var(--mn-color-border-subtle); padding: var(--mn-space-2, 8px) 0; }
.nidra-run-head { display: flex; align-items: center; gap: var(--mn-space-2, 8px); font-size: var(--mn-text-sm, 13px); }
.nidra-run .nidra-small { margin: 2px 0 4px; overflow-wrap: anywhere; }

.nidra-being-card { display: flex; gap: var(--mn-space-3, 12px); align-items: flex-start; }
.nidra-being-face { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 50%; background: var(--mn-color-surface-accent-subtle, var(--mn-color-surface-sunken)); border: 1px solid var(--mn-color-border-accent); flex: none; }
.nidra-tool { display: inline-block; margin: 0 4px 4px 0; }
.nidra-cast { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--mn-space-2, 8px); }
.nidra-cast-card { display: flex; align-items: center; gap: var(--mn-space-2, 8px); border: 1px solid var(--mn-color-border-subtle); border-radius: var(--mn-radius-lg, 10px); padding: 8px 12px; min-width: 240px; background: var(--mn-color-surface-canvas); }
.nidra-cast-card[aria-current='true'] { border-color: var(--mn-color-border-accent); box-shadow: var(--mn-shadow-xs); }
.nidra-cast-face { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; flex: none; color: var(--mn-color-text-accent); background: color-mix(in srgb, var(--being-color, var(--mn-color-accent)) 22%, var(--mn-color-surface-raised, #fff)); font: 650 19px/1 var(--mn-font-display, Georgia, serif); }
.nidra-cast-body { display: grid; line-height: 1.3; }
.nidra-cast-body small { font-size: var(--mn-text-xs, 12px); }
.nidra-testimony { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--mn-space-2, 8px); }
.nidra-testimony li { display: flex; flex-wrap: wrap; gap: var(--mn-space-2, 8px); align-items: baseline; font-size: var(--mn-text-sm, 13px); }
.nidra-witness { font-style: italic; }

@media (max-width: 900px) {
  .nidra-ask-chat, .nidra-questions { grid-template-columns: minmax(0, 1fr); }
  .nidra-conversations, .nidra-question-list { position: static; max-height: none; }
}
`
