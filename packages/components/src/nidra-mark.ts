import { signPath } from '@shrubbery/nucleus/signs'

/** The crescent and both stars are cut from a single impression. */
export const NIDRA_CRESCENT_PATH = signPath('nidra')
export const NIDRA_MARK_NODE: Array<[string, Record<string, string>]> = [
  ['path', { d: NIDRA_CRESCENT_PATH, transform: 'scale(.1)', 'fill-rule': 'evenodd', fill: 'currentColor', stroke: 'none' }],
]
