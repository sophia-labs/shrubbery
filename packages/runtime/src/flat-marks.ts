/**
 * flat-marks.ts: the marks that must be strong in a flat skin, for the shadow roots that draw them.
 *
 * A flat skin (Sophia) takes the frames away, so what is left to draw a state or the focus has to be seen on its own.
 * Each name below mixes 0% of `--mn-flat-quiet` into a colour. Only a flat skin sets that token. Where it is unset the
 * whole declaration is invalid, the name is unset too, and `var(--sh-…, old value)` gives the old value untouched.
 */
import { css } from 'lit'

export const FLAT_MARKS = css`
  :host {
    /* Full ink, for a mark that must outrank the quiet one beside it. */
    --sh-ink: color-mix(in srgb, var(--mn-color-text-primary) 100%, var(--mn-flat-quiet));
    /* The edge of what is unfit, refused or failed: at least 3:1. */
    --sh-danger-edge: color-mix(in srgb, var(--mn-color-danger) 100%, var(--mn-flat-quiet));
    /* What went well and what is under way, as strong as what failed. */
    --sh-success-edge: color-mix(in srgb, var(--mn-color-success) 100%, var(--mn-flat-quiet));
    --sh-warning-edge: color-mix(in srgb, var(--mn-color-warning) 100%, var(--mn-flat-quiet));
    /* The frame of a button that is the browser's own in the other skins. */
    --sh-button-border: 1px solid color-mix(in srgb, var(--mn-control-edge) 100%, var(--mn-flat-quiet));
    /* The edge of what two writers contest: at least 3:1. */
    --sh-contested-edge: 3px solid color-mix(in srgb, var(--mn-stance-contested-ink) 100%, var(--mn-flat-quiet));
    /* The focus ring of a control that has no rule of its own; elsewhere the browser's ring stays (revert). */
    --sh-focus-ring: 2px solid var(--sh-ink);
    /* The same ring drawn inside, where a clipping parent would cut it off: -2px. */
    --sh-focus-inset: calc(0 * var(--mn-flat-control-radius) - 2px);
    /* Room between a state's edge and the text of a pane that has no padding of its own: 12px. */
    --sh-state-inset: calc(0 * var(--mn-flat-control-radius) + 12px);
  }
`
