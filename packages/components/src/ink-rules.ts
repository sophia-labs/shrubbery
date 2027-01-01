import { unsafeCSS } from 'lit'

/**
 * Sophia's rules for controls, written once. Values a token can carry are read from the `--mn-flat-*` roles where
 * they are used; these are the rules a token cannot carry, because they change which declarations apply. Every rule is
 * keyed on `:host([data-skin='emporium'])`, so no other skin sees one, and the host must be SkinAware.
 */
const S = ":host([data-skin='emporium'])"
const FOCUS = 'var(--mn-focus-ring-color, currentColor)'
/** 3:1 on the paper, by day and by night: the least a field's edge may have (WCAG 1.4.11). */
const EDGE = 'var(--mn-control-edge, var(--emporium-edge, color-mix(in srgb, var(--mn-color-text-primary) 56%, var(--mn-color-surface-base))))'
const INK = 'var(--mn-color-text-primary)'
/** Forced colours drop shadows and grounds, so what is chosen is outlined there; focus keeps its own outline. */
const forced = (selectors: string) => `
    @media (forced-colors: active) { ${S} :is(${selectors}):not(:focus-visible) { outline: 2px solid Highlight; outline-offset: -2px; } }`
const contrast = (selectors: string) => `
    @media (prefers-contrast: more) { ${S} :is(${selectors}) { border-color: ${EDGE}; } }`

/** Keyboard focus: a 2px outline of ink, clear of the control. Pass a negative offset where the parent clips. */
export const inkFocus = (selectors: string, offset = 2) => unsafeCSS(`
    ${S} :is(${selectors}):focus-visible { outline: 2px solid ${FOCUS}; outline-offset: ${offset}px; box-shadow: none; }`)

/**
 * Secondary buttons are text: no frame at rest, a ground on hover and a darker one while pressed. More contrast keeps
 * the frame. The grounds weigh no more than a component's own Sophia rule, so never list a filled button here.
 */
export const inkText = (selectors: string) => unsafeCSS(`
    @media not (prefers-contrast: more) { ${S} :is(${selectors}) { border-color: transparent; } }${contrast(selectors)}
    ${S} :where(${selectors}):hover:not(:disabled) { background: var(--mn-color-surface-hover); }
    ${S} :where(${selectors}):active:not(:disabled) { background: var(--mn-color-interactive-selected); }`)

/** The chosen one of a list: an ink edge as well as a ground, so it is not hover's wash a second time. */
export const inkChosen = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { background: var(--mn-color-interactive-selected); box-shadow: inset 2px 0 0 ${INK}; }${forced(selectors)}`)

/** The chosen one of a few side by side: a line under it. Solid ink is kept for a view's one main action. */
export const inkSegment = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { border-color: transparent; border-radius: 0; background: transparent; color: ${INK}; box-shadow: inset 0 -2px 0 ${INK}; }${forced(selectors)}`)

/** A field at rest has an edge one can see, and in error a red one at least as strong; focus is its own. */
export const inkField = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}):not(:focus, :focus-within, .error-state, .error, .disabled, [aria-invalid='true']) { border-color: ${EDGE}; }
    ${S} :is(${selectors}):is(.error-state, .error, [aria-invalid='true']) { border-color: var(--mn-color-danger); }`)

/** An edge that comes back for a reader who asks for more contrast comes back at 3:1. */
export const inkContrast = (selectors: string) => unsafeCSS(contrast(selectors))

/** A region loses its box (by default to one rule above it), unless the reader asks for more contrast. */
export const inkRegion = (selectors: string, declarations = 'border-width: 1px 0 0;') => unsafeCSS(`
    @media not (prefers-contrast: more) { ${S} :is(${selectors}) { ${declarations} } }${contrast(selectors)}`)

/** Attached cards become rows: a hairline under each and nothing round it. */
export const inkRows = (selectors: string) => inkRegion(selectors, 'border-width: 0 0 1px; border-radius: 0;')

/** The page behind a dialog is dimmed, never blurred. */
export const inkScrim = (selectors: string) => unsafeCSS(`
    ${S} :is(${selectors}) { backdrop-filter: none; -webkit-backdrop-filter: none; }`)
