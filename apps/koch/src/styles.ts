import { css } from 'lit'

/** How Koch's panes look wherever they stand: on Koch's page, and alone beside a document. */
export const kochFaceStyles = css`
    * { box-sizing: border-box; }

    .koch-face {
      container: koch / inline-size;
      width: 100%;
      height: 100%;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: var(--mn-color-text-primary, #17231d);
      background: var(--mn-color-surface-base, #fff);
    }

    .face-scroll,
    .practice-scroll {
      min-height: 0;
      flex: 1 1 auto;
      overflow: auto;
      padding: var(--mn-space-4, 16px);
    }

    .practice-scroll {
      display: flex;
      flex-direction: column;
      gap: var(--mn-space-4, 16px);
    }

    .practice-heading {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--mn-space-5, 20px);
    }

    .face-kicker,
    .practice-heading h1,
    .practice-heading p { margin: 0; }

    .face-kicker {
      color: var(--mn-color-text-accent, var(--mn-color-accent, #356d4d));
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }

    .practice-heading h1 {
      margin-top: var(--mn-space-1, 4px);
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: clamp(30px, 3vw, 42px);
      font-weight: 520;
      line-height: 1.1;
      letter-spacing: -0.025em;
    }

    .lesson-method {
      margin-top: var(--mn-space-3, 12px) !important;
      max-width: 52ch;
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.45;
    }

    .active-alphabet {
      display: flex;
      flex-wrap: wrap;
      gap: var(--mn-space-1, 4px);
      margin-top: var(--mn-space-3, 12px) !important;
    }

    .active-alphabet span {
      display: grid;
      min-width: 32px;
      height: 32px;
      place-items: center;
      border: 1px solid var(--mn-color-border-default, #ccd3ce);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-base, #fff);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-base, 15px);
      font-weight: 700;
    }

    .active-alphabet span.newest {
      border-color: var(--mn-color-accent, #356d4d);
      background: var(--mn-color-interactive-selected, #e1eee6);
      color: var(--mn-color-text-accent, #285c40);
      box-shadow: inset 0 -2px 0 var(--mn-color-accent, #356d4d);
    }

    .first-run { margin: 0; color: var(--mn-color-text-secondary); font-size: var(--mn-text-sm, 13px); }

    .practice-options {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--mn-space-3, 12px);
      flex: 0 0 auto;
    }

    .practice-options label,
    .practice-options fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }

    .practice-options label > span,
    .practice-options legend {
      display: block;
      margin-bottom: var(--mn-space-1, 4px);
      color: var(--mn-color-text-tertiary, #78827c);
      font-size: var(--mn-text-2xs, 11px);
      font-weight: 650;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    select,
    .segmented,
    .segmented button {
      min-height: max(34px, var(--mn-control-height, 30px));
      border: 1px solid var(--mn-color-border-default, #ccd3ce);
      background: var(--mn-color-surface-base, #fff);
      color: inherit;
      font: inherit;
      font-size: var(--mn-text-sm, 13px);
    }

    select {
      max-width: 180px;
      padding: 0 var(--mn-space-2, 8px);
      border-radius: var(--mn-radius-control, 6px);
    }

    .segmented {
      display: flex;
      overflow: hidden;
      border-radius: var(--mn-radius-control, 6px);
    }

    .segmented button {
      min-width: 38px;
      border: 0;
      border-right: 1px solid var(--mn-color-border-default, #ccd3ce);
      cursor: pointer;
    }

    .segmented button:last-child { border-right: 0; }
    .segmented button[aria-pressed='true'] {
      background: var(--mn-color-interactive-selected, #e1eee6);
      color: var(--mn-color-text-accent, #285c40);
      font-weight: 700;
    }

    .receiver-controls {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--mn-space-3, 12px);
      padding: var(--mn-space-3, 12px) 0;
      border-block: 1px solid var(--mn-color-border-default, #ccd3ce);
    }

    .receiver-controls label > span {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--mn-space-2, 8px);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-xs, 12px);
    }

    .receiver-controls label > span strong {
      color: var(--mn-color-text-primary, #17231d);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-2xs, 11px);
      white-space: nowrap;
    }

    .receiver-controls input {
      width: 100%;
      min-height: 24px;
      margin: 3px 0 0;
      accent-color: var(--mn-color-accent, #356d4d);
      cursor: pointer;
    }
    .receiver-controls.sending-controls { grid-template-columns: repeat(2, minmax(0, 1fr)); }

    .copy-card::part(body) { padding: var(--mn-space-4, 16px); }
    .copy-card-header,
    .review-header,
    .character-card-header,
    .copy-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--mn-space-3, 12px);
    }

    .copy-card-header {
      color: var(--mn-color-text-secondary, #5b665f);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 500;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    .copy-card-header .active-signal {
      color: var(--mn-color-text-accent, #285c40);
      font-weight: 750;
    }

    .copy-instruction {
      display: flex;
      justify-content: space-between;
      gap: var(--mn-space-3, 12px);
      margin-bottom: var(--mn-space-3, 12px);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-sm, 13px);
    }

    .copy-instruction strong { color: var(--mn-color-text-primary, #17231d); }

    hoja-editor {
      display: block;
      min-height: 160px;
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: 20px;
      letter-spacing: 0.09em;
    }

    .send-target {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      min-height: 58px;
      padding: var(--mn-space-3, 12px) 0;
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 0.08em;
    }
    .send-target span {
      display: grid;
      min-width: 29px;
      height: 34px;
      place-items: center;
      border-radius: 4px;
    }
    .send-target span.complete { color: var(--mn-color-text-tertiary, #78827c); text-decoration: line-through; }
    .send-target span.current {
      background: var(--mn-color-interactive-selected, #e1eee6);
      color: var(--mn-color-text-accent, #285c40);
      box-shadow: inset 0 -3px 0 var(--mn-color-accent, #356d4d);
    }
    .straight-key-station {
      display: grid;
      grid-template-columns: minmax(120px, 1fr) minmax(180px, 1fr);
      gap: var(--mn-space-4, 16px);
      align-items: stretch;
      margin-top: var(--mn-space-3, 12px);
    }
    .live-pattern {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: var(--mn-space-2, 8px);
      color: var(--mn-color-text-tertiary, #78827c);
      font-size: var(--mn-text-xs, 12px);
    }
    .live-pattern code {
      min-height: 28px;
      color: var(--mn-color-text-primary, #17231d);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-size: 22px;
      letter-spacing: 0.2em;
    }
    .straight-key {
      position: relative;
      min-height: 88px;
      border: 1px solid var(--mn-color-border-strong, #aeb8b1);
      border-radius: var(--mn-radius-surface, 8px);
      background: var(--mn-color-surface-base);
      color: var(--mn-color-text-secondary, #5b665f);
      cursor: pointer;
      touch-action: none;
      user-select: none;
    }
    .straight-key span {
      display: block;
      width: 54px;
      height: 12px;
      margin: 0 auto 10px;
      border-radius: 999px;
      background: var(--mn-color-text-primary, #17231d);
    }
    .straight-key.pressed {
      border-color: var(--mn-color-accent, #356d4d);
      background: var(--mn-color-interactive-selected, #e1eee6);
      color: var(--mn-color-text-accent, #285c40);
    }
    .straight-key:disabled { cursor: not-allowed; opacity: 0.55; box-shadow: none; }

    .copy-actions { flex-wrap: wrap; }
    .key-help {
      color: var(--mn-color-text-tertiary, #78827c);
      font-size: var(--mn-text-2xs, 11px);
    }

    kbd {
      padding: 1px 4px;
      border: 1px solid var(--mn-color-border-default, #ccd3ce);
      border-radius: 3px;
      background: var(--mn-color-surface-sunken, #f4f5f2);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
    }

    .review-card::part(body) { padding: var(--mn-space-4, 16px); }
    .review-header strong { font-size: var(--mn-text-lg, 18px); color: var(--mn-color-danger, #a13a35); }
    .review-header strong.passed { color: var(--mn-color-success-strong, #2c6948); }

    .copy-review {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: var(--mn-space-2, 8px) var(--mn-space-3, 12px);
      margin: 0;
      font-size: var(--mn-text-sm, 13px);
    }

    .copy-review dt { color: var(--mn-color-text-tertiary, #78827c); }
    .copy-review dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
    .copy-review code { font-family: var(--mn-font-mono, ui-monospace, monospace); }
    .threshold-copy { margin: var(--mn-space-3, 12px) 0 0; color: var(--mn-color-text-secondary, #5b665f); font-size: var(--mn-text-sm, 13px); }

    .inline-error,
    .backend-error {
      margin: 0;
      padding: var(--mn-space-3, 12px);
      border: 1px solid var(--mn-color-danger-border, #d7aaa6);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-danger-surface, #fff2f0);
      color: var(--mn-color-danger-strong, #8e2f2b);
      font-size: var(--mn-text-sm, 13px);
      white-space: pre-wrap;
    }

    .inline-state {
      margin: 0;
      padding: var(--mn-space-3, 12px);
      border-left: 3px solid var(--mn-color-warning, #a77720);
      background: var(--mn-color-warning-surface, #fff9e9);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-sm, 13px);
      line-height: 1.45;
    }

    .character-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(42px, 1fr));
      gap: var(--mn-space-1, 4px);
    }

    .character {
      min-width: 0;
      min-height: 42px;
      border: 1px solid var(--mn-color-border-subtle, #e2e6e2);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-base, #fff);
      color: var(--mn-color-text-tertiary, #78827c);
      font-family: var(--mn-font-mono, ui-monospace, monospace);
      font-weight: 650;
      cursor: pointer;
    }

    .character.learned { color: var(--mn-color-text-primary, #17231d); border-color: var(--mn-color-border-default, #ccd3ce); }
    .character.current { box-shadow: inset 0 -3px 0 var(--mn-color-accent, #356d4d); }
    .character.selected {
      border-color: var(--mn-color-accent, #356d4d);
      background: var(--mn-color-interactive-selected, #e1eee6);
      color: var(--mn-color-text-accent, #285c40);
    }
    .character:disabled { cursor: not-allowed; opacity: 0.52; }

    .character-card::part(body) { padding: var(--mn-space-4, 16px); }
    .character-card-header { font-size: var(--mn-text-xs, 12px); color: var(--mn-color-text-secondary, #5b665f); }
    .character-detail {
      display: grid;
      grid-template-columns: auto 1fr;
      align-items: center;
      gap: var(--mn-space-2, 8px) var(--mn-space-4, 16px);
    }
    .character-detail > strong {
      grid-row: 1 / span 2;
      font-family: var(--mn-font-serif, Georgia, serif);
      font-size: 54px;
      font-weight: 500;
      line-height: 1;
    }
    .character-detail code { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 20px; letter-spacing: 0.12em; }
    .character-detail span { color: var(--mn-color-text-secondary, #5b665f); font-size: var(--mn-text-sm, 13px); }
    .character-detail .notation-hidden { grid-row: 1 / span 2; line-height: 1.45; }

    .notation-toggle {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-xs, 12px);
    }

    .active-set,
    .sequence-disclosure,
    .method-note {
      margin-top: var(--mn-space-4, 16px);
      padding-top: var(--mn-space-4, 16px);
      border-top: 1px solid var(--mn-color-border-subtle, #e2e6e2);
      font-size: var(--mn-text-sm, 13px);
    }

    .section-heading {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--mn-space-2, 8px);
      margin-bottom: var(--mn-space-2, 8px);
    }
    .section-heading span { color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-xs, 12px); }
    .active-character-grid { grid-template-columns: repeat(auto-fit, minmax(54px, 1fr)); }

    .sequence-disclosure summary {
      display: flex;
      justify-content: space-between;
      gap: var(--mn-space-2, 8px);
      cursor: pointer;
      font-weight: 650;
      list-style-position: inside;
    }
    .sequence-disclosure summary span { color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-xs, 12px); font-weight: 500; }
    .full-character-grid { margin-top: var(--mn-space-3, 12px); }
    .method-note { margin-bottom: 0; color: var(--mn-color-text-secondary, #5b665f); line-height: 1.5; }

    .stat-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-top: var(--mn-space-5, 20px);
      border-top: 1px solid var(--mn-color-border-default, #ccd3ce);
    }
    .stat-grid > div { padding: var(--mn-space-3, 12px) 0; border-bottom: 1px solid var(--mn-color-border-default, #ccd3ce); }
    .stat-grid strong,
    .stat-grid span { display: block; }
    .stat-grid strong { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-lg, 18px); }
    .stat-grid span { margin-top: 2px; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); text-transform: uppercase; }

    .record-section { margin-top: var(--mn-space-5, 20px); }
    .record-section h2 {
      margin: 0 0 var(--mn-space-2, 8px);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-xs, 12px);
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .empty-copy { margin: 0; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-sm, 13px); }

    .room-card::part(body) { padding: var(--mn-space-3, 12px); }
    .room-heading,
    .room-heading > div {
      display: flex;
      align-items: center;
      gap: var(--mn-space-2, 8px);
    }
    .room-heading { justify-content: space-between; }
    .room-heading > div { min-width: 0; }
    .room-heading span { color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); }
    .room-card p { margin: var(--mn-space-2, 8px) 0 0; color: var(--mn-color-text-secondary, #5b665f); font-size: var(--mn-text-xs, 12px); line-height: 1.45; }
    .room-reference { display: block; overflow: hidden; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); text-overflow: ellipsis; white-space: nowrap; }
    .room-fields { display: grid; gap: var(--mn-space-3, 12px); margin-top: var(--mn-space-3, 12px); }
    .room-fields label { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 8px; align-items: end; }
    .room-fields label > span { grid-column: 1 / -1; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); font-weight: 650; text-transform: uppercase; }
    .room-fields input {
      min-width: 0;
      min-height: max(34px, var(--mn-control-height, 30px));
      padding: 0 var(--mn-space-2, 8px);
      border: 1px solid var(--mn-color-border-default, #ccd3ce);
      border-radius: var(--mn-radius-control, 6px);
      background: var(--mn-color-surface-base);
      color: inherit;
      font: inherit;
      font-size: var(--mn-text-sm, 13px);
    }
    .people-section .section-heading { margin: 0 0 var(--mn-space-2, 8px); }
    .people-section h2 { margin: 0; }
    .people-list { display: grid; gap: var(--mn-space-2, 8px); margin: 0; padding: 0; list-style: none; }
    .people-list > li { padding: var(--mn-space-2, 8px) 0; border-top: 1px solid var(--mn-color-border-default, #ccd3ce); }
    .person-heading { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--mn-space-2, 8px); align-items: baseline; }
    .person-heading strong { overflow: hidden; font-size: var(--mn-text-sm, 13px); text-overflow: ellipsis; white-space: nowrap; }
    .person-rank,
    .self-mark { color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); text-transform: uppercase; }
    .person-performance { display: grid; grid-template-columns: 1fr 1fr; gap: var(--mn-space-3, 12px); margin-top: var(--mn-space-2, 8px); }
    .person-performance > div { min-width: 0; }
    .person-performance > div > span { display: block; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); font-weight: 700; text-transform: uppercase; }
    .person-performance strong,
    .person-performance small,
    .person-performance em { display: block; margin-top: 2px; }
    .person-performance strong { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-md, 15px); }
    .person-performance small,
    .person-performance em { overflow: hidden; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); font-style: normal; text-overflow: ellipsis; white-space: nowrap; }
    .person-asof { display: block; margin-top: 5px; color: var(--mn-color-text-tertiary, #78827c); font-size: var(--mn-text-2xs, 11px); text-align: right; }

    .session-list { margin: 0; padding: 0; list-style: none; }
    .session-list li {
      display: grid;
      grid-template-columns: 28px 46px 1fr auto;
      gap: var(--mn-space-2, 8px);
      align-items: center;
      padding: 6px 0;
      border-bottom: 1px solid var(--mn-color-border-subtle, #e2e6e2);
      font-size: var(--mn-text-xs, 12px);
    }
    .session-list small,
    .session-list time { color: var(--mn-color-text-tertiary, #78827c); }

    .character-stats > div {
      display: grid;
      grid-template-columns: 24px 1fr 38px;
      gap: var(--mn-space-2, 8px);
      align-items: center;
      margin-top: 7px;
      font-size: var(--mn-text-xs, 12px);
    }
    progress { width: 100%; height: 5px; accent-color: var(--mn-color-accent, #356d4d); }

    .unlock-rule {
      margin: var(--mn-space-5, 20px) 0 0;
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-xs, 12px);
      line-height: 1.45;
    }

    .testimony {
      margin-top: var(--mn-space-5, 20px);
      padding-top: var(--mn-space-3, 12px);
      border-top: 1px solid var(--mn-color-border-subtle, #e2e6e2);
      color: var(--mn-color-text-secondary, #5b665f);
      font-size: var(--mn-text-xs, 12px);
    }
    .testimony summary { cursor: pointer; font-weight: 650; }
    .testimony dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 5px 10px; }
    .testimony dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
    .testimony code { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: var(--mn-text-2xs, 11px); }

    .koch-practice:focus { outline: none; }

    @container koch (max-width: 640px) {
      .practice-heading { flex-direction: column; }
      .practice-options { width: 100%; }
      .receiver-controls, .receiver-controls.sending-controls { grid-template-columns: 1fr; }
      .copy-instruction { flex-direction: column; }
      .straight-key-station { grid-template-columns: 1fr; }
      .key-help { display: none; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { scroll-behavior: auto !important; transition-duration: 0.001ms !important; }
    }
`
