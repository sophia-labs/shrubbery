/** The quiet look of a Settings section whose rows are parted by rules: Services, Model keys. */
import { css } from 'lit'

export const ruledRows = css`
  :host { display: block; color: var(--mn-color-text-primary, #111827); font: var(--mn-text-sm, 13px)/1.5 var(--mn-font-utility, system-ui, sans-serif); }
  p { margin: 0; }
  .quiet { color: var(--mn-color-text-secondary, #4b5563); }
  .lead { max-width: 62ch; padding-bottom: 16px; }
  ul { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--mn-color-border-subtle, #d1d5db); }
  li { padding: 16px 0; border-bottom: 1px solid var(--mn-color-border-subtle, #d1d5db); }
  h3 { display: inline; margin: 0; font: inherit; font-size: var(--mn-text-md, 15px); font-weight: 600; overflow-wrap: anywhere; }
  .state { margin-left: 10px; }
  .detail { max-width: 62ch; margin-top: 4px; overflow-wrap: anywhere; }
  .text {
    padding: 4px 0; cursor: pointer; border: 0; background: none; color: inherit; font: inherit;
    text-decoration: underline; text-decoration-color: var(--mn-color-border-strong, currentColor); text-underline-offset: 3px;
  }
  .text:hover:not(:disabled) { text-decoration-color: currentColor; }
  .text:disabled { cursor: default; opacity: 0.55; text-decoration: none; }
  :is(button, input, pre, .question):focus-visible { outline: 2px solid var(--mn-focus-ring-color, currentColor); outline-offset: 2px; }
  .more { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-top: 6px; }
  .question { margin-top: 12px; padding: 12px 0 4px; border-top: 1px solid var(--mn-color-text-primary, #111827); }
  .question p { max-width: 62ch; }
  .question p + p { margin-top: 6px; }
  .question .strong { font-weight: 600; }
  .refused { margin-top: 8px; color: var(--mn-color-danger, #b91c1c); overflow-wrap: anywhere; }
`
