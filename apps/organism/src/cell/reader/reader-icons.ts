/** Shared engraved controls for the PDF and book readers. */
import { html, type TemplateResult } from 'lit'
import { signPath } from '@shrubbery/nucleus/signs'

const labels: Record<string, string> = {
  sidebar: 'panel-left', margin: 'panel-right', left: 'chevron-left', right: 'chevron-right',
  up: 'chevron-up', down: 'chevron-down', type: 'plain-text',
}

export const icon = (name: string): TemplateResult => html`<svg width="15" height="15" style="vertical-align:middle;pointer-events:none" viewBox="0 0 240 240" aria-hidden="true" focusable="false">
  <path d=${signPath(labels[name] ?? name)} stroke="none" fill="currentColor" fill-rule="evenodd"></path>
</svg>`
