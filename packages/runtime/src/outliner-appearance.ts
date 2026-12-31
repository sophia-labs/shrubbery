import { css, unsafeCSS } from 'lit'
import { signPath, type SignName } from '@shrubbery/nucleus/signs'

// Keep the existing native input and fold button. Only the mask uses a print.
function printMask(name: SignName) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path fill-rule="evenodd" d="${signPath(name)}"/></svg>`
  return unsafeCSS(`url("data:image/svg+xml,${encodeURIComponent(svg)}")`)
}

/** Continuous notes. Printed page materials retain their own type and controls. */
export const outlinerAppearance = css`
  :host(:not([editor-material])) .editor-mount {
    --outline-type: var(--mn-editor-font, var(--mn-font-sans, 'Segoe UI', sans-serif));
    --outline-ink: var(--mn-color-text-primary, #1f2933);
    --outline-green: var(--mn-color-success-strong, #34745d);
    --outline-detail: color-mix(in srgb, var(--outline-green) 72%, var(--outline-ink));
    --outline-dot: color-mix(in srgb, var(--mn-color-text-secondary, #63716d) 68%, transparent);
    --outline-halo: color-mix(in srgb, var(--outline-detail) 14%, transparent);
    --outline-leading: 1.52;
    --outline-pad: 2px;
    --outline-step: 1.875rem;
    font-family: var(--outline-type);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror {
    font-size: calc(1rem * var(--mn-editor-text-scale, 1));
    line-height: var(--outline-leading);
    color: color-mix(in srgb, var(--mn-editor-sheet-ink, var(--outline-ink)) 92%, var(--mn-color-surface-editor, white));
    text-rendering: optimizeLegibility;
  }
  :host(:not([editor-material])) .linked-references .reference-passage,
  :host(:not([editor-material])) .editor-mount .ProseMirror :is(h1,h2,h3) {
    font-family: var(--outline-type);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror > :is(h1,h2,h3):not(.outliner-zoom-root) {
    font-weight: 620;
    letter-spacing: -.026em;
    text-wrap: pretty;
    margin-top: 0.65em;
    border-bottom-width: 3px;
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror > :is(h1,h2,h3):first-child {
    margin-top: 0;
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror > h1:first-child:not(.outliner-zoom-root) {
    margin-bottom: .42em;
    letter-spacing: -.035em;
    font-weight: 650;
  }
  /* Only supply a page name when the document has no title block. Keep
     the editor as the flexible remainder so an empty page won't scroll. */
  .editor-mount > .outline-title { display: none; }
  @media (min-width: 761px) and (pointer: fine) {
    :host(:not([editor-material],[zen],[editor-skin='hotdog-stand'])) .editor-mount:has(> .outline-title:not(:empty)):has(> .ProseMirror > :first-child:not(h1)) {
      display: flex;
      flex-direction: column;
      & > .outline-title {
        display: block;
        flex: none;
        width: var(--mn-editor-sheet-width, min(100%, 880px));
        box-sizing: border-box;
        margin: 0 auto;
        padding: var(--mn-space-12, 3rem);
        padding-bottom: .7em;
        padding-left: calc(var(--mn-space-12, 3rem) + 51px);
        border-inline: var(--mn-editor-sheet-border, 1px solid transparent);
        background: var(--mn-editor-sheet-surface, var(--mn-color-surface-editor));
        color: var(--mn-editor-sheet-title, var(--outline-ink));
        font-size: calc(min(var(--mn-text-3xl, 1.875rem), max(1.25rem, .5rem + 4.5cqi)) * var(--mn-editor-text-scale, 1));
        font-weight: 650;
        line-height: 1.2;
        letter-spacing: -.035em;
        overflow-wrap: anywhere;
        text-wrap: pretty;
        @container editor-sheet (max-width: 900px) {
          padding-top: clamp(20px, 8cqi - 24px, var(--mn-space-12, 3rem));
          padding-inline: clamp(12px, 8cqi - 24px, var(--mn-space-12, 3rem));
          padding-left: calc(51px + clamp(12px, 8cqi - 24px, var(--mn-space-12, 3rem)));
        }
        @container editor-sheet (max-width: 700px) {
          padding-inline: clamp(10px, 4cqi - 4px, 24px);
          padding-left: calc(51px + clamp(10px, 4cqi - 4px, 24px));
        }
      }
      & > .ProseMirror {
        padding-top: 0;
        border-top: none;
      }
      &:not(:has(> .reference-slot > .linked-references)) > .ProseMirror {
        flex: 1 0 auto;
        min-height: auto;
      }
    }
  }
  /* Keep the two independent hit areas. Only the ink in each changes size. */
  :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,li[data-list-type]):not(.outliner-zoom-root) {
    margin-block: 0;
    padding-block: var(--outline-pad);
    border-bottom-width: 1px;
    line-height: var(--outline-leading);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,li[data-list-type]):not(.outliner-zoom-root) .outliner-control {
    top: calc(var(--outline-pad) + .5lh);
  }
  @media (min-width: 761px) and (pointer: fine) {
    :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,h1,h2,h3,li,blockquote) {
      padding-left: 51px;
    }
    :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,li) {
      min-height: 21px;
    }
    @container editor-sheet (max-width: 700px) {
      :host(:not([editor-material])) .editor-mount .ProseMirror {
        padding-inline: clamp(10px, 4cqi - 4px, 24px);
      }
    }
  }
  @media (pointer: coarse), (max-width: 760px) {
    :host(:not([editor-material])) .editor-mount { --outline-pad: 5px; }
  }
  @container editor-sheet (max-width: 500px) {
    :host(:not([editor-material])) .editor-mount .ProseMirror { --outline-step: 1.35rem; }
  }
  @container editor-sheet (max-width: 350px) {
    :host(:not([editor-material])) .editor-mount .ProseMirror { --outline-step: 1rem; }
  }
  :host(:not([editor-material])) .ProseMirror > [data-indent='1'] { margin-left: var(--outline-step); }
  :host(:not([editor-material])) .ProseMirror > [data-indent='2'] { margin-left: calc(2 * var(--outline-step)); }
  :host(:not([editor-material])) .ProseMirror > [data-indent='3'] { margin-left: calc(3 * var(--outline-step)); }
  :host(:not([editor-material])) .ProseMirror > [data-indent='4'] { margin-left: calc(4 * var(--outline-step)); }
  :host(:not([editor-material])) .ProseMirror > [data-indent='5'] { margin-left: calc(5 * var(--outline-step)); }
  :host(:not([editor-material])) .ProseMirror > [data-indent='6'] { margin-left: calc(6 * var(--outline-step)); }

  :host(:not([editor-material])) .outliner-gutter { opacity: .26; stroke-linecap: round; }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control > .outliner-node-button::before {
    width: 6px;
    height: 6px;
    border: none;
    background: var(--outline-dot);
    box-shadow: none;
    transform: none;
    border-radius: 50%;
  }
  @media (pointer: fine) and (hover: hover) {
    :host(:not([editor-material])) .ProseMirror > h1:first-child:not(:hover,:focus-within,.outliner-collapsed,.block-selected,[data-block-wired])
      .outliner-control:not([data-block-focused]) > .outliner-node-button::before { opacity: 0; }
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control:has(> .outliner-fold-button[aria-expanded='false']) .outliner-node-button::before {
    background: var(--outline-detail);
    box-shadow: 0 0 0 5px var(--outline-halo);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control:is(:focus-within,:hover) > .outliner-node-button::before,
  :host(:not([editor-material])) .editor-mount .ProseMirror:focus .outliner-control[data-block-focused] > .outliner-node-button::before {
    background: var(--outline-detail);
    box-shadow: 0 0 0 4px var(--outline-halo);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control > .outliner-fold-button::before {
    width: 11px;
    height: 11px;
    border: 0;
    background: currentColor;
    mask: ${printMask('chevron-right')} center/contain no-repeat;
    left: 50%;
    transform-origin: center;
    transform: translate(-50%,-50%) rotate(90deg);
    color: var(--mn-color-text-secondary);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control > .outliner-fold-button[aria-expanded='false']::before {
    transform: translate(-50%,-50%);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control > button:hover {
    background: transparent;
    color: var(--outline-detail);
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-collapsed-count {
    font: 500 .75rem/1 var(--mn-font-sans, sans-serif);
    color: var(--outline-detail);
    background: var(--outline-halo);
    border-radius: 1rem;
    height: 1rem;
    min-width: 1rem;
    box-sizing: border-box;
    padding: 0 .3rem;
  }
  @media (pointer: fine) and (hover: hover) {
    :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,li,h1,h2,h3):not(:hover) .outliner-control:not(:focus-within) .outliner-fold-button[aria-expanded='true']::before {
      opacity: 0;
    }
    :host(:not([editor-material])) .editor-mount .ProseMirror > :is(p,li,h1,h2,h3):hover .outliner-fold-button::before { opacity: .85; }
    :host(:not([editor-material])) .editor-mount:not([data-typing]) .ProseMirror > :is(p,li,h1,h2,h3):hover:not(.block-selected,[data-value-open],[data-wire-highlighted],.tts-reading-highlight) {
      box-shadow: none;
      background-color: transparent;
    }
  }

  /* Task controls are still native, labelled inputs with their original
     focus, disabled, completion, text selection and keyboard behaviour. */
  :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-list-type='task'] {
    gap: .38em;
  }
  @media (forced-colors: none) {
    :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-list-type='task'] input[type='checkbox'] {
      appearance: none;
      box-sizing: border-box;
      width: 1.03em;
      height: 1.03em;
      font: inherit;
      display: grid;
      place-content: center;
      border: 1.6px solid var(--outline-dot);
      border-radius: 50%;
      background: transparent;
    }
    :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-list-type='task'] input[type='checkbox']:checked {
      background: var(--outline-detail);
      border-color: var(--outline-detail);
    }
    :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-list-type='task'] input:checked::before {
      content: '';
      width: .8em;
      height: .8em;
      background: var(--mn-color-surface-editor, white);
      mask: ${printMask('check')} center/contain no-repeat;
    }
    :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-list-type='task'] input:enabled:is(:hover,:focus-visible) {
      border-color: var(--outline-detail);
      box-shadow: 0 0 0 3px var(--outline-halo);
    }
  }
  :host(:not([editor-material])) .editor-mount .ProseMirror > li[data-checked='true'] > .list-item-content > p {
    color: var(--mn-color-text-secondary);
    text-decoration-color: color-mix(in srgb, currentColor 55%, transparent);
    text-decoration-thickness: 1px;
  }
  :host(:not([editor-material])) .ProseMirror .wikilink {
    color: var(--outline-detail);
    text-underline-offset: .17em;
    text-decoration-color: color-mix(in srgb, currentColor 50%, transparent);
  }
  :host(:not([editor-material])) .ProseMirror .tag-chip {
    font-family: var(--mn-font-sans, sans-serif);
    font-weight: 500;
    color: var(--outline-detail);
    padding-inline: .12em;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  :host(:not([editor-material])) .ProseMirror :is(.tag-chip,.wikilink):hover {
    background: var(--outline-halo);
  }
  @media (forced-colors: active) {
    :host(:not([editor-material])) .editor-mount .ProseMirror .outliner-control > .outliner-node-button::before {
      border: 2px solid ButtonText;
    }
  }
`
