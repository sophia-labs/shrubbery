/**
 * Glossary: the business terms the engine compiled, through the engine's own API (it works out the
 * certification state of each term from its parts): synonyms, zones, the columns each term means and
 * the SQL attributes defined on it.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { ColumnAttribute, NidraClient, SqlAttribute, Term } from '../api.js'
import { certification, certified, loading, problem, sqlBlock } from '../ui.js'

interface Detail {
  readonly columns: ColumnAttribute[] | null
  readonly sqls: SqlAttribute[] | null
  readonly error: string | null
}

export class NidraGlossary extends LitElement {
  @property({ attribute: false }) client!: NidraClient

  @state() private query = ''
  @state() private terms: Term[] | null = null
  @state() private total = 0
  @state() private counts = new Map<string, number>()
  @state() private error: string | null = null
  @state() private selected: string | null = null
  @state() private detail: Detail | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private loadId = 0

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.timer) clearTimeout(this.timer)
  }

  async load(): Promise<void> {
    const id = ++this.loadId
    this.error = null
    try {
      const page = await this.client.terms(this.query, 0, 100)
      if (id !== this.loadId) return
      this.terms = page.terms ?? []
      this.total = page.total ?? this.terms.length
      this.counts = new Map((page.column_attribute_counts ?? []).map(entry => [entry.term_id, entry.count]))
      if (!this.selected && this.terms.length) void this.select(this.terms[0].id)
    } catch (error) {
      if (id === this.loadId) this.error = `The glossary could not be read: ${(error as Error).message}`
    }
  }

  private onQuery(value: string): void {
    this.query = value
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.load(), 300)
  }

  private async select(id: string): Promise<void> {
    this.selected = id
    this.detail = { columns: null, sqls: null, error: null }
    const [columns, sqls] = await Promise.allSettled([this.client.columnAttributes(id), this.client.sqlAttributes(id)])
    if (this.selected !== id) return
    const failed = [columns, sqls].find(result => result.status === 'rejected') as PromiseRejectedResult | undefined
    this.detail = {
      columns: columns.status === 'fulfilled' ? columns.value.data ?? [] : [],
      sqls: sqls.status === 'fulfilled' ? sqls.value.data ?? [] : [],
      error: failed ? `Part of this term could not be read: ${(failed.reason as Error).message}` : null,
    }
  }

  private renderTerm(term: Term) {
    const detail = this.detail
    return html`
      <article class="nidra-card nidra-term">
        <header>
          <h2>${term.name}</h2>
          ${certification(term.certification)}
        </header>
        ${term.description ? html`<p>${term.description}</p>` : html`<p class="nidra-quiet">No description yet.</p>`}
        <dl class="nidra-facts">
          <div><dt>Name</dt><dd>${certified(term.name_certified)}</dd></div>
          <div><dt>Description</dt><dd>${certified(term.description_certified)}</dd></div>
          ${term.synonyms?.length ? html`<div><dt>Also called</dt><dd>${term.synonyms.map(word => html`<span class="nidra-chip nidra-chip-static">${word}</span>`)}</dd></div>` : nothing}
          ${term.zones?.length ? html`<div><dt>Zones</dt><dd>${term.zones.map(zone => html`<span class="nidra-chip nidra-chip-static"><span class="nidra-dot" style=${zone.color ? `background:${zone.color}` : ''} aria-hidden="true"></span>${zone.name}${zone.enabled === false ? ' (off)' : ''}</span>`)}</dd></div>` : nothing}
          ${term.schema_names?.length ? html`<div><dt>Schemas</dt><dd>${term.schema_names.join(', ')}</dd></div>` : nothing}
        </dl>
        ${!detail || (detail.columns === null && !detail.error) ? loading('Reading what it means…') : nothing}
        ${problem(detail?.error)}
        ${detail?.columns ? html`
          <h3>Columns it means</h3>
          ${detail.columns.length ? html`
            <div class="nidra-table-wrap"><table class="nidra-table">
              <thead><tr><th scope="col">Attribute</th><th scope="col">Column</th><th scope="col">Type</th><th scope="col">State</th></tr></thead>
              <tbody>${detail.columns.map(column => html`
                <tr>
                  <th scope="row">${column.name}${column.description ? html`<div class="nidra-quiet">${column.description}</div>` : nothing}</th>
                  <td><code>${column.primary_column?.table_name ? `${column.primary_column.table_name}.` : ''}${column.primary_column?.column_name ?? column.source_column ?? ''}</code>
                    ${column.referenced_columns?.length ? html`<div class="nidra-quiet">also ${column.referenced_columns.map(ref => `${ref.table_name ?? ''}.${ref.column_name ?? ''}`).join(', ')}</div>` : nothing}</td>
                  <td class="nidra-quiet">${column.datatype ?? ''}</td>
                  <td>${certified(column.certified)}</td>
                </tr>`)}</tbody>
            </table></div>` : html`<p class="nidra-quiet">No columns are tied to this term.</p>`}` : nothing}
        ${detail?.sqls ? html`
          <h3>SQL attributes</h3>
          ${detail.sqls.length ? detail.sqls.map(sql => html`
            <section class="nidra-sql-attr">
              <header><strong>${sql.name}</strong> ${certified(sql.certified)}${sql.database_name ? html` <span class="nidra-quiet">in ${sql.database_name}</span>` : nothing}</header>
              ${sql.description ? html`<p>${sql.description}</p>` : nothing}
              ${sqlBlock(sql.sql ?? sql.expression ?? '', sql.source ? `SQL · ${sql.source}` : 'SQL')}
            </section>`) : html`<p class="nidra-quiet">No SQL attributes are defined on this term.</p>`}` : nothing}
      </article>`
  }

  render() {
    const term = this.terms?.find(item => item.id === this.selected) ?? null
    return html`
      <div class="nidra-glossary">
        <div class="nidra-glossary-list">
          <label class="nidra-search">
            <span class="nidra-visually-hidden">Find a term</span>
            <input type="search" placeholder="Find a term…" .value=${this.query} @input=${(event: Event) => this.onQuery((event.target as HTMLInputElement).value)} />
          </label>
          ${problem(this.error, () => void this.load())}
          ${this.terms === null && !this.error ? loading() : nothing}
          ${this.terms && !this.terms.length ? html`<p class="nidra-quiet">${this.query.trim() ? 'No term matches.' : 'No terms yet. Compile the semantic layer in Sources.'}</p>` : nothing}
          ${this.terms?.length ? html`<p class="nidra-quiet nidra-count">${this.total} ${this.total === 1 ? 'term' : 'terms'}</p>` : nothing}
          <ul>
            ${(this.terms ?? []).map(item => html`
              <li>
                <button type="button" class="nidra-term-item" aria-current=${item.id === this.selected ? 'true' : 'false'} @click=${() => void this.select(item.id)}>
                  <span class="nidra-term-name">${item.name}</span>
                  ${certification(item.certification)}
                  <span class="nidra-quiet nidra-term-meta">${item.synonyms?.length ? item.synonyms.slice(0, 3).join(', ') : ''}${this.counts.get(item.id) ? `${item.synonyms?.length ? ' · ' : ''}${this.counts.get(item.id)} ${this.counts.get(item.id) === 1 ? 'column' : 'columns'}` : ''}</span>
                </button>
              </li>`)}
          </ul>
        </div>
        <div class="nidra-glossary-detail">${term ? this.renderTerm(term) : nothing}</div>
      </div>`
  }
}

if (!customElements.get('nidra-glossary')) customElements.define('nidra-glossary', NidraGlossary)
