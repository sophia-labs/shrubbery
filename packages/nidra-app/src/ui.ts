/** Small pieces every Nidra view draws the same way. */
import { html, nothing, type TemplateResult } from 'lit'
import { cellText, columnsOf, isNumeric, type Row } from './rows.js'
import { absoluteTime, relativeTime } from './time.js'

export const MAX_ROWS_DRAWN = 500

/** A problem, said plainly, where the thing would have been. */
export function problem(message: string | null | undefined, retry?: () => void): TemplateResult | typeof nothing {
  if (!message) return nothing
  return html`<p class="nidra-problem" role="alert"><span class="nidra-glyph" aria-hidden="true">✕</span> ${message}${retry
    ? html` <button class="nidra-link" type="button" @click=${retry}>Try again</button>`
    : nothing}</p>`
}

export function loading(words = 'Loading…'): TemplateResult {
  return html`<p class="nidra-quiet nidra-loading" role="status"><span class="nidra-spinner" aria-hidden="true"></span>${words}</p>`
}

export function when(iso: string | null | undefined): TemplateResult {
  if (!iso) return html`<span class="nidra-quiet">never</span>`
  return html`<time datetime=${iso} title=${absoluteTime(iso)}>${relativeTime(iso)}</time>`
}

/** Certification, as a glyph and a word (never colour alone). */
export function certification(state: string | null | undefined): TemplateResult {
  const value = (state ?? '').toLowerCase()
  const [glyph, word, tone] = value === 'certified'
    ? ['✓', 'Certified', 'good']
    : value === 'partial'
      ? ['◐', 'Partly certified', 'partial']
      : value === 'pending' || value === ''
        ? ['○', 'Not yet certified', 'pending']
        : ['•', value.replace(/_/g, ' '), 'pending']
  return html`<span class="nidra-badge" data-tone=${tone}><span aria-hidden="true">${glyph}</span> ${word}</span>`
}

export function certified(flag: boolean | null | undefined): TemplateResult {
  return flag
    ? html`<span class="nidra-badge" data-tone="good"><span aria-hidden="true">✓</span> Certified</span>`
    : html`<span class="nidra-badge" data-tone="pending"><span aria-hidden="true">○</span> Not certified</span>`
}

/** Rows as a table: columns in first-seen order, numbers to the right, at most MAX_ROWS_DRAWN drawn. */
export function rowsTable(rows: readonly Row[]): TemplateResult {
  if (!rows.length) return html`<p class="nidra-quiet">The query returned no rows.</p>`
  const columns = columnsOf(rows)
  const shown = rows.slice(0, MAX_ROWS_DRAWN)
  return html`
    <p class="nidra-quiet nidra-count">${rows.length === 1 ? '1 row' : `${rows.length.toLocaleString()} rows`}${rows.length > shown.length ? html`, the first ${shown.length.toLocaleString()} shown` : nothing}</p>
    <div class="nidra-table-wrap" tabindex="0">
      <table class="nidra-table">
        <thead><tr>${columns.map(column => html`<th scope="col">${column}</th>`)}</tr></thead>
        <tbody>${shown.map(row => html`<tr>${columns.map(column => {
          const value = row[column]
          return html`<td class=${isNumeric(value) ? 'num' : ''}>${cellText(value)}</td>`
        })}</tr>`)}</tbody>
      </table>
    </div>`
}

/** Prose the engine wrote: paragraphs on blank lines, nothing interpreted as markup. */
export function prose(text: string): TemplateResult {
  const paragraphs = text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
  return html`${paragraphs.map(part => html`<p>${part}</p>`)}`
}

export function sqlBlock(sql: string, label = 'SQL'): TemplateResult | typeof nothing {
  if (!sql.trim()) return nothing
  return html`<mn-code-block class="nidra-sql" .code=${sql} .label=${label} language="sql"></mn-code-block>`
}
