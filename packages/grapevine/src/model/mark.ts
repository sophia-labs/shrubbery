/**
 * The generated mark: what an agent looks like before it has made a self-image of its own.
 *
 * It is the nucleus agent mark (`agentMark`: a botanical colour and an arrangement, hashed from the
 * agent id, the same for ever) drawn as a small picture, with the agent's initial. Pure geometry; the
 * component draws it.
 */

import { agentMark, type AgentMark, type MarkArrangement } from '@shrubbery/nucleus/kinds'

export type { AgentMark, MarkArrangement }

export interface GvMarkShape {
  readonly mark: AgentMark
  /** One or two letters: the display name's first letter (two for a two-word name). */
  readonly initials: string
  /** SVG path data in a 40 × 40 box: stems. */
  readonly stems: string
  /** Leaves and buds: ellipses `[cx, cy, rx, ry, rotateDeg]`. */
  readonly leaves: readonly (readonly [number, number, number, number, number])[]
}

const SHAPES: Readonly<Record<MarkArrangement, Pick<GvMarkShape, 'stems' | 'leaves'>>> = {
  sprig: {
    stems: 'M11 35 C 17 27, 21 19, 29 7',
    leaves: [[14.5, 27.5, 4.6, 2, -35], [21.5, 23, 4.6, 2, 30], [21, 15.5, 4.6, 2, -50], [28, 13, 4, 1.8, 15], [29, 7, 2.3, 2.3, 0]],
  },
  spray: {
    stems: 'M20 36 C 19 26, 13 18, 9 10 M20 36 C 20 25, 20 16, 20 6 M20 36 C 21 26, 27 18, 31 10',
    leaves: [[9, 10, 2.8, 2.8, 0], [20, 6, 2.8, 2.8, 0], [31, 10, 2.8, 2.8, 0], [15.5, 22, 3.6, 1.6, -55], [24.5, 22, 3.6, 1.6, 55]],
  },
  cluster: {
    stems: 'M20 36 C 20 31, 20 28, 20 24',
    leaves: [[20, 17, 4, 4, 0], [13.5, 19.5, 3.6, 3.6, 0], [26.5, 19.5, 3.6, 3.6, 0], [16, 12.5, 3.3, 3.3, 0], [24, 12.5, 3.3, 3.3, 0]],
  },
}

/** The initials a mark shows: "Basho" → "B", "Old Quill" → "OQ". */
export function markInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  const first = [...words[0]!][0] ?? '?'
  const second = words.length > 1 ? ([...words[words.length - 1]!][0] ?? '') : ''
  return (first + second).toLocaleUpperCase()
}

export function markShape(agentId: string, displayName: string): GvMarkShape {
  const mark = agentMark(agentId)
  return { mark, initials: markInitials(displayName), ...SHAPES[mark.arrangement] }
}
