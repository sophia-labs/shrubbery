/**
 * flat-marks.ts: the marks that must be strong in a flat skin, for the shadow roots that draw them.
 *
 * A flat skin (Sophia) takes the frames away, so what is left to draw a state or the focus has to be seen on its own.
 * Each colour below is one flat role of the skin (`--mn-flat-ink`, `--mn-flat-danger`, …). Only a flat skin sets those.
 * Where a role is unset the name here is invalid and so unset too, and `var(--sh-…, old value)` gives the old value
 * untouched.
 *
 * The colours used to be made here, by mixing 0% of `--mn-flat-quiet` into a colour so that the declaration was valid
 * only in a flat skin. WebKit's page process crashed on that in the workflow inspector (a mixed colour, of a colour
 * that is itself mixed, read through a fallback in a shadow root), which closed the window in Sophia.app. A role the
 * skin states has no such trick in it. The two insets still test for a flat skin with `calc(0 * …)`: no colour is mixed.
 */
import { css } from 'lit'

export const FLAT_MARKS = css`
  :host {
    /* Full ink, for a mark that must outrank the quiet one beside it. */
    --sh-ink: var(--mn-flat-ink);
    /* The edge of what is unfit, refused or failed: at least 3:1. */
    --sh-danger-edge: var(--mn-flat-danger);
    /* What went well and what is under way, as strong as what failed. */
    --sh-success-edge: var(--mn-flat-success);
    --sh-warning-edge: var(--mn-flat-warning);
    /* The frame of a button that is the browser's own in the other skins. */
    --sh-button-border: 1px solid var(--mn-flat-control-edge);
    /* The edge of what two writers contest: at least 3:1. */
    --sh-contested-edge: 3px solid var(--mn-flat-contested);
    /* The focus ring of a control that has no rule of its own; elsewhere the browser's ring stays (revert). */
    --sh-focus-ring: 2px solid var(--sh-ink);
    /* The same ring drawn inside, where a clipping parent would cut it off: -2px. */
    --sh-focus-inset: calc(0 * var(--mn-flat-control-radius) - 2px);
    /* Room between a state's edge and the text of a pane that has no padding of its own: 12px. */
    --sh-state-inset: calc(0 * var(--mn-flat-control-radius) + 12px);
  }
`
