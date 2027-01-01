/**
 * frame.ts: the strip above the leaf, drawn from what the leaf says in its
 * header and the commands it registered, and the messages of a page that has no
 * leaf to show.
 */
import { html, nothing, render, type TemplateResult } from 'lit'
import type { Command, MenuSelectDetail } from '@shrubbery/nucleus'
import { icon } from '@shrubbery/components/icons'
import '@shrubbery/components/dropdown-button'
import type { LeafHeader } from '@shrubbery/runtime/layout/leaf-host'

export interface FrameState {
  readonly header: LeafHeader | null
  /** Which channel the leaf follows and what it holds, in words. Null for a leaf that follows nothing. */
  readonly following: string | null
  /** Something true of the page rather than the leaf. */
  readonly note: string | null
}

export interface FrameActions {
  /** Read afresh each time, because a command can come and go with what the leaf shows. */
  commands(): readonly Command[]
  run(commandId: string): void
}

export function renderFrame(into: HTMLElement, { header, following, note }: FrameState, { commands, run }: FrameActions): void {
  const offered = commands()
  const control = ({ commandId, icon: name, pressed }: NonNullable<LeafHeader['controls']>[number]) => {
    const command = offered.find(({ id }) => id === commandId)
    if (!command) return nothing
    return html`<button type="button" class="control" data-command=${commandId} title=${command.label} aria-label=${command.label}
      aria-pressed=${pressed === undefined ? nothing : String(pressed)} @click=${() => run(commandId)}>${icon(name, { size: 15 })}</button>`
  }
  render(html`<div class="line">
    ${header?.icon ? html`<span class="glyph" aria-hidden="true">${icon(header.icon, { size: 15 })}</span>` : nothing}
    <h1>${header?.title ?? ''}</h1>
    ${header?.status ? html`<span class="status" title=${header.status}>${header.status}</span>` : nothing}
    <span class="space"></span>
    ${header?.controls?.map(control) ?? nothing}
    ${offered.length > 0
      ? html`<mn-dropdown-button variant="toolbar" icon-name="more-horizontal" label="Commands" trigger-label="Commands" menu-label="Commands" placement="bottom-end"
          .entries=${offered.map(({ id, label, icon: glyph, variant }) => ({ id, label, icon: glyph, variant }))}
          @click=${{ capture: true, handleEvent: () => renderFrame(into, { header, following, note }, { commands, run }) }}
          @mn-select=${(event: CustomEvent<MenuSelectDetail>) => run(event.detail.id)}></mn-dropdown-button>`
      : nothing}
    </div>
    ${following !== null ? html`<p class="fact" data-following>${following}</p>` : nothing}
    ${note !== null ? html`<p class="fact" data-note>${note}</p>` : nothing}
  `, into)
}

export function renderMessage(into: HTMLElement, title: string, body: TemplateResult | string): void {
  into.hidden = false
  render(html`<h1>${title}</h1><div>${body}</div>`, into)
}
