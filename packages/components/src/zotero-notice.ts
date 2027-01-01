/** Why something of Zotero cannot be shown, and the one thing to do about it: the same words in every place. */
import { localizeLabel } from '@shrubbery/nucleus'
import { html, nothing, type TemplateResult } from 'lit'
import './mn-empty-state.js'

export interface MnZoteroNotice {
  readonly title: string
  readonly description: string
  /** `id` goes back to the shell, which knows how to do it. Absent when nothing here can help. */
  readonly action?: { readonly id: string; readonly label: string }
  readonly tone?: 'neutral' | 'warning'
}

/** `busy` keeps the button (and the focus on it) while the shell does what it says. */
export function renderZoteroNotice(
  notice: MnZoteroNotice,
  onAction: (id: string) => void,
  busy = false,
): TemplateResult {
  return html`
    <mn-empty-state
      data-zotero-notice
      icon="book-open"
      variant="compact"
      mood=${notice.tone ?? 'neutral'}
      title=${notice.title}
      description=${notice.description}
    >
      ${notice.action
        ? html`<button
            slot="action"
            type="button"
            class="notice-action"
            data-zotero-notice-action=${notice.action.id}
            aria-disabled=${busy ? 'true' : 'false'}
            @click=${() => { if (!busy) onAction(notice.action!.id) }}
          >${localizeLabel(busy ? 'Checking Zotero…' : notice.action.label)}</button>`
        : nothing}
    </mn-empty-state>
  `
}
