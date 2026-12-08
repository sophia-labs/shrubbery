/**
 * A being's face, when the graph names one (`agt:face`): the marks the house draws for beings that have one of their
 * own. Every other being keeps its botanical mark (colour and initial, `agentMark`). Today: Nidra's crescent.
 */
import { html, nothing, type TemplateResult } from 'lit'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'
import { NIDRA_MARK_NODE } from './nidra-mark.js'

export const NIDRA_FACE = 'urn:sophia:face:nidra-crescent'

const FACES: Readonly<Record<string, ReadonlyArray<[string, Record<string, string>]>>> = {
  [NIDRA_FACE]: NIDRA_MARK_NODE,
}

/** Whether the house can draw this face. */
export function knownBeingFace(face: string | null | undefined): boolean {
  return Boolean(face && FACES[face])
}

const attr = (value: string) => value.replace(/[&"<>]/g, ch => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[ch] ?? ch)

/** The face's shapes as SVG markup (what goes inside the `<svg>`), or null when the house has no drawing for it. */
export function beingFaceShapes(face: string | null | undefined): string | null {
  const node = face ? FACES[face] : undefined
  if (!node) return null
  return node.map(([tag, attrs]) => `<${tag}${Object.entries(attrs).map(([k, v]) => ` ${k}="${attr(v)}"`).join('')}/>`).join('')
}

/** The face as an inline SVG (it takes the text colour), or nothing when the house has no drawing for it. */
export function beingFaceMark(face: string | null | undefined, size = 24): TemplateResult | typeof nothing {
  const children = beingFaceShapes(face)
  if (!children) return nothing
  return html`<svg class="being-face-mark" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${unsafeSVG(children)}</svg>`
}
