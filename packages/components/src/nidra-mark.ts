/**
 * nidra-mark — Nidra's mark: a crescent moon with two stars.
 *
 * Nidra is sleep (Sanskrit निद्रा): the mark nidra.computer launched with, a
 * crescent opening to the upper right and two stars beside it, redrawn in
 * lucide's grammar (24 × 24, stroked in currentColor, round caps and joins) so
 * it sits in the icon system beside lucide's glyphs and reads at 16 px. The
 * crescent is the launch favicon's path scaled from its 64 box (× 0.375); the
 * stars are its two dots.
 */

/** The crescent, as one SVG path in a 0 0 24 24 box. */
export const NIDRA_CRESCENT_PATH = 'M15 2.25a9.75 9.75 0 1 0 6.75 16.5A8.25 8.25 0 0 1 15 2.25z'

/**
 * The mark as a lucide-style icon node: `[tag, attrs][]`. The crescent and the
 * stars are FILLED in currentColor (the icon system strokes every node; a
 * hollow crescent in the masthead beside the solid one of the wordmark and the
 * favicon read as two marks), so at 16-20 px it is the same solid moon.
 */
export const NIDRA_MARK_NODE: Array<[string, Record<string, string>]> = [
  ['path', { d: NIDRA_CRESCENT_PATH, fill: 'currentColor' }],
  ['circle', { cx: '18.75', cy: '6', r: '0.6', fill: 'currentColor' }],
  ['circle', { cx: '21.4', cy: '10.5', r: '0.35', fill: 'currentColor' }],
]
