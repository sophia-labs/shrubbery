/** Nidra's crescent and two stars, drawn from the mark Shrubbery's components carry (nidra-mark.ts). */
import { NIDRA_MARK_NODE } from '@shrubbery/components/nidra-mark'
import { html } from 'lit'
import { unsafeSVG } from 'lit/directives/unsafe-svg.js'

const attr = (value: string) => value.replace(/[&"<>]/g, ch => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[ch] ?? ch)

const CHILDREN = NIDRA_MARK_NODE.map(([tag, attrs]) => `<${tag}${Object.entries(attrs).map(([k, v]) => ` ${k}="${attr(v)}"`).join('')}/>`).join('')

export function nidraMark(size = 24) {
  return html`<svg class="nidra-mark" aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${unsafeSVG(CHILDREN)}</svg>`
}
