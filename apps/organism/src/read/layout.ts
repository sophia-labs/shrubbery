/**
 * layout.ts: how the room is divided, from the width it is given and nothing else. A window half as wide is laid out as
 * any window of that width, whatever it stands on.
 */
/** Below this the margin has no column: its notes open beneath their paragraphs. */
export const FOLD = 700

export const GAP = 30
const EDGE = 28

/** The margin's column, when it has one. */
export function marginWidth(width: number): number {
  if (width >= 1280) return 300
  if (width >= 1100) return 280
  if (width >= 1000) return 260
  return width >= FOLD ? 200 : 0
}

/** A book keeps its margin open wherever there is a column for it; a page of a PDF needs the width for itself sooner. */
export const marginOpens = (width: number, kind: 'book' | 'pdf'): boolean => width >= (kind === 'pdf' ? 1000 : FOLD)

/** Letters are a little larger on a larger sheet (20 and 19 points where the app has 18). */
export const typeScale = (width: number, height: number): number => (Math.max(width, height) >= 1280 ? 20 : 19) / 18

export interface BookLayoutPx { readonly left: number; readonly text: number; readonly margin: number }

/** Text and margin, centred together. `measure` is the width the person chose for a line, in pixels. */
export function bookColumns(width: number, measure: number, margin: number): BookLayoutPx {
  const beside = margin ? GAP + margin : 0
  const edge = width < FOLD ? Math.max(18, Math.min(EDGE, width * 0.055)) : EDGE
  const text = Math.max(160, Math.min(measure, width - 2 * edge - beside))
  return { left: Math.max(edge, (width - text - beside) / 2), text, margin }
}
