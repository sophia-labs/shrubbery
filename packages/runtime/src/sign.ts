import { html, type TemplateResult } from 'lit'
import { signPath, type SignName } from '@shrubbery/nucleus/signs'

/** One SVG fragment keeps the path in the correct namespace in SSR as well. */
export function sign(name: SignName, cls = 'mn-sign', size = 16): TemplateResult {
  return html`<svg class=${cls} width=${size} height=${size} viewBox="0 0 240 240"
    aria-hidden="true" focusable="false" style="vertical-align:middle;pointer-events:none;flex-shrink:0">
    <path fill="currentColor" stroke="none" fill-rule="evenodd" d=${signPath(name)}></path>
  </svg>`
}
