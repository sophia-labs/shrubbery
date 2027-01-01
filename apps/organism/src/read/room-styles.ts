/**
 * room-styles.ts: the look of the reading room. Ink on paper, rules and no boxes, one small red for the mark in hand.
 * Every colour comes from the person's skin through the Reader's own names (`--rd-*`).
 */
import { css, type CSSResult } from 'lit'

/** What is said in the margin, which looks the same beside the text, beneath a paragraph and under a page. */
export const NOTE_STYLES: CSSResult = css`
  * { box-sizing: border-box; }
  button { font: inherit; color: inherit; background: none; border: 0; border-radius: 0; padding: 0; margin: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  button:focus-visible, a:focus-visible { outline: 2px solid var(--rd-focus); outline-offset: 2px; }
  button:disabled { color: var(--rd-quiet); cursor: default; }
  .m { text-align: left; color: var(--rd-ink); hyphens: manual; -webkit-hyphens: manual; cursor: pointer; }
  .m p { margin: 0; text-indent: 0; text-align: left; white-space: pre-line; overflow-wrap: anywhere; }
  .note { font: 15px/1.45 var(--room-serif); }
  .voice { font: 13px/1.45 var(--room-sans); }
  .voice + .voice, .note + .note, .note + .voice, .voice + .note { margin-top: 10px; }
  .sig, .more, .wait { font: 11.5px/1.4 var(--room-sans); color: var(--rd-muted); margin-top: 3px; }
  .wait[data-state='refused'] { color: var(--room-red); }
  .clamp { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .wire { font: 13px/1.45 var(--room-sans); color: var(--rd-ink); }
  .wire i { font-family: var(--room-serif); font-size: 14px; color: var(--rd-muted); }
  .wire a { color: inherit; text-decoration: none; border-bottom: 1px solid var(--rd-rule-strong); }
  /* An agent's remarks: a small sign that they are there, as large to the finger as anything else. */
  .sign { display: inline-flex; align-items: center; min-width: 44px; min-height: 44px; margin: -12px 0 -12px; font: 12.5px/1 var(--room-sans); color: var(--rd-muted); }
  .sign[aria-expanded='true'] { color: var(--room-red); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; font: 13px/1 var(--room-sans); color: var(--rd-ink); }
  .acts button { min-height: 44px; min-width: 30px; }
  .acts button.ink { min-width: 44px; margin: 0 -8px; display: inline-flex; align-items: center; justify-content: center; }
  .acts button.ink:first-of-type { justify-content: flex-start; margin-left: 0; min-width: 36px; }
  .ink i { display: block; width: 24px; height: 12px; border-bottom: 1px solid transparent; }
  .ink[data-color='yellow'] i { background: var(--rd-hl-yellow); }
  .ink[data-color='green'] i { background: var(--rd-hl-green); }
  .ink[data-color='blue'] i { background: var(--rd-hl-blue); }
  .ink[data-color='pink'] i { background: var(--rd-hl-pink); }
  .ink:disabled i { opacity: 0.45; }
  .ink[aria-pressed='true'] i { border-bottom-color: var(--rd-ink); }
  .hint { flex-basis: 100%; font: 11.5px/1.4 var(--room-sans); color: var(--rd-muted); margin: 0; }
  .do { margin-top: 2px; font-size: 12px; color: var(--rd-muted); }
  @media (hover: hover) {
    .acts button:hover:not(:disabled):not(.ink), .sign:hover { color: var(--rd-ink); text-decoration: underline; text-underline-offset: 4px; text-decoration-thickness: 1px; }
  }
`

/** A note that opens beneath its paragraph, in an element of its own so that it is no part of the text. */
export const FOLD_STYLES: CSSResult = css`
  :host { display: block; margin: 0.5em 0 0.8em 1.5em; padding-left: 12px; border-left: 1px solid var(--rd-rule-strong); text-indent: 0; }
`
export const SIGN_STYLES: CSSResult = css`
  :host { display: inline; text-indent: 0; }
  button.dot {
    font: 0.72em/1 var(--room-sans); vertical-align: 0.4em; color: var(--rd-muted); white-space: nowrap;
    padding: 15px 14px 15px 5px; margin: -15px -14px -15px 0; min-width: 44px; text-align: left; user-select: none; -webkit-user-select: none;
  }
  button.dot[aria-expanded='true'] { color: var(--room-red); }
`

export const ROOM_STYLES: CSSResult = css`
  :host {
    --room-red: #ac4931;
    --room-serif: var(--mn-font-prose, 'Literata', 'Iowan Old Style', Georgia, serif);
    --room-sans: var(--mn-font-chrome, 'Public Sans', system-ui, sans-serif);
    --rd-canvas: var(--rd-paper);
    height: var(--room-h, 100dvh);
    background: var(--rd-paper);
    -webkit-tap-highlight-color: transparent;
    -webkit-text-size-adjust: 100%;
  }
  :host([data-night]) { --room-red: #c8583e; }
  /* In a pane of the app it is as large as the pane. */
  :host([data-pane]) { flex: 1 1 auto; width: 100%; height: 100%; min-width: 0; min-height: 0; }

  .head, .foot { flex: none; display: flex; align-items: center; color: var(--rd-muted); background: var(--rd-paper); font-family: var(--room-sans);
    padding: 0 max(22px, env(safe-area-inset-right)) 0 max(22px, env(safe-area-inset-left)); }
  .head { min-height: 46px; gap: 20px; font-size: 13px; padding-top: env(safe-area-inset-top); }
  .head h1 { flex: 1; min-width: 0; margin: 0; text-align: center; font: italic 400 14px/1.3 var(--room-serif); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .head nav { display: flex; gap: 18px; }
  .head a, .head > button, .head nav button { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; min-width: 28px; color: var(--rd-muted); text-decoration: none; white-space: nowrap; }
  .head nav button[aria-pressed='true'], .head nav button[aria-expanded='true'] { color: var(--rd-ink); box-shadow: inset 0 -1px 0 var(--rd-ink); }
  .foot { min-height: 36px; gap: 16px; font-size: 12px; justify-content: space-between; padding-bottom: env(safe-area-inset-bottom); }
  .foot .where { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot .far { flex: none; font-variant-numeric: tabular-nums; }
  .foot .waiting { color: var(--rd-ink); display: flex; gap: 12px; align-items: center; min-width: 0; }
  .foot .waiting span { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .foot .waiting button { min-height: 44px; margin: -4px 0; flex: none; text-decoration: underline; text-underline-offset: 3px; }
  @media (hover: hover) { .head a:hover, .head button:hover { color: var(--rd-ink); } }
  @media (max-width: 480px) { .head { gap: 12px; padding-left: 16px; padding-right: 16px; } .head nav { gap: 13px; } .foot { padding-left: 16px; padding-right: 16px; } }

  /* --- the text ------------------------------------------------------------------------------------------------------ */
  .book, .pdf { overscroll-behavior: contain; }
  .book .chapter { width: var(--room-text); max-width: none; margin: 0 0 0 var(--room-left); padding: 26px 0 40px; line-height: 1.62; text-wrap: auto;
    -webkit-user-select: text; user-select: text; }
  .book .chapter ::selection, .book .chapter::selection { background: color-mix(in srgb, var(--rd-ink) 16%, transparent); }
  .book .chapter .rd-title { margin: 1.2em 0 1.6em; font-size: 1.5em; }
  .book .chapter:lang(ja) p { text-indent: 1em; }
  .book .chapter:lang(ja) :is(h4, h5, h6, em), .head h1[lang='ja'], .write q:lang(ja) { font-style: normal; }
  .book .chapter .rd-item:lang(ja) p { text-indent: 0; }
  .book .chapter :is(h1, h2, h3, h4) { overflow-wrap: break-word; }
  .book .chapter .rd-item { display: block; position: relative; margin: 0.3em 0; padding-left: calc(1.5em * (var(--depth, 0) + 1)); }
  .book .chapter .rd-item::before { content: attr(data-sign); position: absolute; left: calc(1.5em * var(--depth, 0)); min-width: 1.2em; color: var(--rd-muted); }
  .book .chapter .rd-item p { text-indent: 0; }
  .book .chapter pre { white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; hyphens: manual; font-size: 0.82em; line-height: 1.5; border-left: 1px solid var(--rd-rule-strong); padding-left: 1em; }
  .book .chapter :is(table, pre, img) { max-width: 100%; }
  /* Plain text: a paragraph typed to a width is set to this one, and lines set by hand stay lines. */
  .book .chapter p.rd-typed { text-indent: 0; margin: 0 0 1em; }
  .book .chapter p.rd-lines { text-indent: 0; margin: 0 0 1em; white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; hyphens: manual; }
  /* Code, its numbers drawn beside it: they are not in what is marked or copied. */
  .book .chapter pre.rd-code { border: 0; padding: 0; margin: 0; counter-reset: line var(--first, 0); tab-size: 2; }
  .book .chapter .rd-line { display: block; position: relative; padding-left: 4.2em; counter-increment: line; }
  .book .chapter .rd-line::before { content: counter(line); position: absolute; left: 0; width: 3.2em; text-align: right; color: var(--rd-muted); user-select: none; -webkit-user-select: none; }
  .hljs-keyword, .hljs-doctag, .hljs-type, .hljs-built_in { font-weight: 600; }
  .hljs-comment, .hljs-quote { color: var(--rd-muted); font-style: italic; }
  .hljs-string, .hljs-regexp, .hljs-number, .hljs-literal { color: var(--mn-color-text-accent, var(--rd-ink)); }
  .book .chapter .rd-absent { color: var(--rd-muted); font-style: italic; }
  .book .chapter a { color: inherit; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.2em; text-decoration-color: var(--rd-rule-strong); }
  .book .chapter .rd-pagenum { display: none; }
  .chapter-nav { max-width: none; width: var(--room-text); margin: 0 0 0 var(--room-left); padding: 8px 0 72px; font-family: var(--room-sans); }
  .chapter-nav button { border: 0; border-top: 1px solid var(--rd-rule-strong); border-radius: 0; min-height: 44px; padding: 10px 0; }
  :host([data-justify='off']) .book .chapter { text-align: left; }

  /* --- pages --------------------------------------------------------------------------------------------------------- */
  .pdf { touch-action: pan-x pan-y; }
  .pdf .pdfViewer { padding: 14px var(--room-reserve, 0px) 24px 0; }
  .pdf .pdfViewer .page { box-shadow: none; outline: 1px solid var(--rd-rule-strong); }
  :host([data-night]:not([data-printed])) .pdf .pdfViewer .page { --page-bg-color: #0f1415; background: #0f1415; }
  :host([data-night]:not([data-printed]):not([data-scan])) .pdf .pdfViewer .page canvas { filter: invert(0.94) hue-rotate(180deg); }
  :host([data-night][data-scan]:not([data-printed])) .pdf .pdfViewer .page canvas { filter: brightness(0.62) contrast(1.05); }
  .banner { border-radius: 0; box-shadow: none; }

  /* --- the margin ---------------------------------------------------------------------------------------------------- */
  .margin { position: absolute; top: 0; height: 0; z-index: 2; }
  .margin > .entry { position: absolute; left: 0; right: 0; }
  .margin > .entry[data-away] { visibility: hidden; }
  .margin > .over { position: absolute; left: 0; right: 0; z-index: 3; background: var(--rd-paper); padding-bottom: 10px; }
  .tie { position: absolute; left: -26px; width: 22px; top: 0.72em; border-top: 1px solid var(--room-red); pointer-events: none; }
  .ticks { position: absolute; top: 0; height: 0; width: 44px; z-index: 2; }
  .ticks button { position: absolute; right: 0; width: 44px; height: 44px; margin-top: -22px; }
  .ticks button::after { content: ''; position: absolute; right: 4px; top: 21px; width: 14px; border-top: 2px solid var(--rd-muted); }
  .ticks button[aria-pressed='true']::after { border-top-color: var(--room-red); }

  .after { padding: 10px 0 90px; margin-left: var(--room-left, 28px); width: var(--room-text, auto); max-width: calc(100% - 36px); display: grid; gap: 14px; }
  .pdf .after { margin: 0 auto; width: min(34em, calc(100% - 56px)); }
  .after h2 { font: 500 12px/1.4 var(--room-sans); color: var(--rd-muted); margin: 18px 0 0; padding-top: 14px; border-top: 1px solid var(--rd-rule-strong); }
  .after q { display: block; quotes: none; font: italic 14px/1.45 var(--room-serif); color: var(--rd-muted); }

  /* What the margin holds, when there is no margin: a strip between the text and the foot, which takes its own room. */
  .under { flex: none; border-top: 1px solid var(--rd-rule-strong); background: var(--rd-paper); max-height: 46%; overflow: auto;
    padding: 6px max(22px, env(safe-area-inset-right)) 6px max(22px, env(safe-area-inset-left)); }
  .under .acts { justify-content: center; gap: 0 22px; }
  .under .entry, .under .write { max-width: 34em; margin: 6px auto 8px; }
  .under .entry .acts { justify-content: flex-start; gap: 0 16px; }

  .write q { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; quotes: none; font: italic 13px/1.4 var(--room-serif); color: var(--rd-muted); margin: 0 0 6px; }
  .write textarea { display: block; width: 100%; min-height: 4.4em; padding: 2px 0 6px; border: 0; border-bottom: 1px solid var(--room-red); border-radius: 0; outline: none; resize: none;
    background: transparent; color: var(--rd-ink); font: 16px/1.45 var(--room-serif); field-sizing: content; max-height: 40vh; }
  .write textarea::placeholder { color: var(--rd-muted); font-style: italic; }
  .write textarea:lang(ja)::placeholder { font-style: normal; }

  /* --- contents and type --------------------------------------------------------------------------------------------- */
  .panel { position: absolute; top: 0; bottom: 0; width: min(330px, 84%); background: var(--rd-paper); z-index: 8; display: flex; flex-direction: column; font-family: var(--room-sans); }
  .panel.left { left: 0; border-right: 1px solid var(--rd-rule-strong); padding-left: env(safe-area-inset-left); }
  .panel.right { right: 0; border-left: 1px solid var(--rd-rule-strong); padding-right: env(safe-area-inset-right); }
  .panel .side-scroll { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 14px 22px 24px; }
  .panel h2 { font: 500 12px/1.3 var(--room-sans); color: var(--rd-muted); margin: 22px 0 6px; }
  .panel h2:first-child { margin-top: 2px; }
  .panel ol { list-style: none; margin: 0; padding: 0; }
  .panel ol ol { padding-left: 16px; }
  .panel li > button { display: flex; width: 100%; min-height: 44px; align-items: center; justify-content: space-between; gap: 12px; text-align: left; font: 15px/1.3 var(--room-serif); padding: 6px 0; }
  .panel li > button span { font: 12px/1 var(--room-sans); color: var(--rd-muted); flex: none; }
  .panel li > button[aria-current='true'] { box-shadow: -12px 0 0 -10px var(--room-red); }
  .panel small { display: block; font: 11.5px/1.5 var(--room-sans); color: var(--rd-muted); }
  .words { display: flex; flex-wrap: wrap; gap: 0 20px; }
  .words button, .words a { display: inline-flex; align-items: center; min-height: 44px; font-size: 14px; color: var(--rd-muted); text-decoration: none; text-align: left; }
  .words button[aria-pressed='true'], .words button[aria-checked='true'] { color: var(--rd-ink); text-decoration: underline; text-underline-offset: 6px; text-decoration-thickness: 1px; }
  .words.does button, .words.does a { color: var(--rd-ink); flex-basis: 100%; }
  .words button:disabled { opacity: 0.55; }
  .goto { display: flex; align-items: center; gap: 12px; font-size: 14px; color: var(--rd-muted); }
  .goto input { width: 4.2em; min-height: 40px; border: 0; border-bottom: 1px solid var(--rd-ink); border-radius: 0; background: none; color: var(--rd-ink); font: 16px var(--room-sans); text-align: center; outline: none; }
  .goto button { min-height: 44px; color: var(--rd-ink); }
  .longrule { position: relative; height: 30px; border-bottom: 1px solid var(--rd-ink); margin: 0 0 8px; cursor: pointer; }
  .longrule i { position: absolute; bottom: 0; width: 1px; height: 11px; background: var(--rd-ink); }
  .longrule i.here { height: 22px; width: 2px; background: var(--room-red); }
  .thumb canvas { border-radius: 0; box-shadow: none; outline: 1px solid var(--rd-rule-strong); outline-offset: 0; }
  .thumb[aria-current='page'] canvas { outline: 2px solid var(--rd-ink); }
  .thumb[aria-current='page'] { color: var(--rd-ink); }

  /* Find is a line under the head. */
  .find { position: static; flex: none; border: 0; border-bottom: 1px solid var(--rd-ink); border-radius: 0; box-shadow: none; background: var(--rd-paper); padding: 0 22px; gap: 6px; }
  .find input { flex: 1; min-width: 0; width: auto; min-height: 44px; font: 16px var(--room-serif); }
  .find .btn { min-width: 44px; height: 44px; border-radius: 0; }
  @media (max-width: 480px) { .find { padding: 0 8px 0 16px; } .find .btn { min-width: 36px; } }

  .veil { background: var(--rd-paper); font: 15px/1.5 var(--room-serif); }
  @media (prefers-reduced-motion: no-preference) { .pdf, .book { scroll-behavior: auto; } }
`
