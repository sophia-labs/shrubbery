import { unsafeCSS } from 'lit'

/**
 * Sophia's rules for controls, written once. Values a token can carry are read from the `--mn-flat-*` roles where
 * they are used; these are the rules a token cannot carry, because they change which declarations apply. Every rule is
 * keyed on `:host([data-skin='emporium'])`, so no other skin sees one, and the host must be SkinAware.
 */
const S = ":host([data-skin='emporium'])"
const FOCUS = 'var(--mn-focus-ring-color, currentColor)'
/** 3:1 on the paper, by day and by night: the least a field's edge may have (WCAG 1.4.11). */
const FIELD_EDGE = 'var(--mn-control-edge, color-mix(in srgb, var(--mn-color-text-primary) 56%, var(--mn-color-surface-base)))'

/** Keyboard focus: a 2px outline of ink, clear of the control. Pass a negative offset where the parent clips. */
export const inkFocus = (selectors: string, offset = 2) => unsafeCSS(`
    ${S} :is(${selectors}):focus-visible { outline: 2px solid ${FOCUS}; outline-offset: ${offset}px; box-shadow: none; }`)

/** Secondary buttons are text: no frame at rest, their own ground on hover. More contrast keeps the frame. */
export const inkText = (selectors: string) => unsafeCSS(`
    @media not (prefers-contrast: more) { ${S} :is(${selectors}) { border-color: transparent; } }`)

/** The chosen one of a list: an ink edge as well as a ground, so it is not hover's wash a second time. */
export const inkChosen = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { background: var(--mn-color-interactive-selected); box-shadow: inset 2px 0 0 var(--mn-color-text-primary); }`)

/** A field at rest has an edge one can see; its focus and error edges are its own. */
export const inkField = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}):not(:focus, :focus-within, .error-state, .error, .disabled, [aria-invalid='true']) { border-color: ${FIELD_EDGE}; }`)

/** Attached cards become rows: a hairline under each and nothing round it. */
export const inkRows = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { border-width: 0 0 1px; border-radius: 0; }`)

/** The page behind a dialog is dimmed, never blurred. */
export const inkScrim = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { backdrop-filter: none; -webkit-backdrop-filter: none; }`)
