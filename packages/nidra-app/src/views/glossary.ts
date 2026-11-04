/**
 * Glossary: the business terms the engine compiled. Terms, their column and SQL attributes, and their
 * certification come through the engine's own API (it works out each term's state from its parts, and
 * its PATCH routes certify them). What the kinds are, with one example of each, and the profile of each
 * column an attribute maps to (type, empty or not, unique or not, sample values) come straight from the
 * graph.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { ColumnAttribute, ColumnRef, NidraClient, SqlAttribute, Term } from '../api.js'
import {
  KINDS,
  KIND_QUERIES,
  certificationParts,
  columnProfiles,
  columnProfilesQuery,
  kindExample,
  sqlKind,
  type ColumnProfile,
  type KindExample,
  type KindId,
} from '../glossary-data.js'
import type { NidraContract } from '../shell.js'
import { envelopeRows } from '../terms.js'
import { certification, loading, problem, sqlBlock } from '../ui.js'

interface Detail {
  readonly columns: ColumnAttribute[] | null
  readonly sqls: SqlAttribute[] | null
  readonly error: string | null
}

const SAMPLES_SHOWN = 8

export class NidraGlossary extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'

  @state() private query = ''
  @state() private terms: Term[] | null = null
  @state() private total = 0
  @state() private counts = new Map<string, number>()
  @state() private error: string | null = null
  @state() private selected: string | null = null
  @state() private detail: Detail | null = null
  @state() private kinds: Map<KindId, KindExample | null> | null = null
  @state() private kindsError: string | null = null
  @state() private profiles = new Map<string, ColumnProfile>()
  @state() private busy = new Set<string>()
  @state() private writeError: string | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private loadId = 0

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
    void this.loadKinds()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.timer) clearTimeout(this.timer)
  }

  private async sparql(query: string) {
    const rest = this.contract?.rest
    if (!rest) throw new Error('This page has no way to read the graph.')
    return envelopeRows(await rest.query(this.graphId, query))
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

  /** One example of each kind, from this catalog. */
  private async loadKinds(): Promise<void> {
    this.kindsError = null
    try {
      const entries = await Promise.all(KINDS.map(async kind => [kind.id, kindExample(kind.id, await this.sparql(KIND_QUERIES[kind.id]))] as const))
      this.kinds = new Map(entries)
    } catch (error) {
      this.kindsError = `The examples could not be read from the graph: ${(error as Error).message}`
    }
  }

  private onQuery(value: string): void {
    this.query = value
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.load(), 300)
  }

  private async select(id: string, quiet = false): Promise<void> {
    if (!quiet) {
      this.selected = id
      this.writeError = null
      this.detail = { columns: null, sqls: null, error: null }
    }
    const [columns, sqls] = await Promise.allSettled([this.client.columnAttributes(id), this.client.sqlAttributes(id)])
    if (this.selected !== id) return
    const failed = [columns, sqls].find(result => result.status === 'rejected') as PromiseRejectedResult | undefined
    const detail: Detail = {
      columns: columns.status === 'fulfilled' ? columns.value.data ?? [] : [],
      sqls: sqls.status === 'fulfilled' ? sqls.value.data ?? [] : [],
      error: failed ? `Part of this term could not be read: ${(failed.reason as Error).message}` : null,
    }
    this.detail = detail
    if (!quiet) void this.loadProfiles(id, detail.columns ?? [])
  }

  /** The profile of every column the term's attributes map to (they are the examples of what each attribute holds). */
  private async loadProfiles(termId: string, columns: readonly ColumnAttribute[]): Promise<void> {
    const ids = columns.flatMap(column => [column.primary_column, ...(column.referenced_columns ?? [])]).map(ref => ref?.id).filter((id): id is string => Boolean(id))
    const query = columnProfilesQuery(ids)
    if (!query) return
    try {
      const profiles = columnProfiles(await this.sparql(query))
      if (this.selected === termId) this.profiles = new Map([...this.profiles, ...profiles])
    } catch {
      // The attributes still show; only their examples are missing.
    }
  }

  /** One certification write, then the term's state worked out again by the engine. */
  private async certify(key: string, write: () => Promise<unknown>): Promise<void> {
    const termId = this.selected
    if (!termId || this.busy.has(key)) return
    this.busy = new Set([...this.busy, key])
    this.writeError = null
    try {
      await write()
      const [term] = await Promise.all([this.client.term(termId), this.select(termId, true)])
      const fresh = term.data
      if (fresh && this.terms) this.terms = this.terms.map(item => (item.id === fresh.id ? { ...item, ...fresh } : item))
    } catch (error) {
      this.writeError = `That was not saved: ${(error as Error).message}`
    } finally {
      const next = new Set(this.busy)
      next.delete(key)
      this.busy = next
    }
  }

  private toggle(key: string, on: boolean | undefined, what: string, write: (next: boolean) => Promise<unknown>) {
    const busy = this.busy.has(key)
    const pressed = Boolean(on)
    return html`<button
      type="button"
      class="nidra-cert-toggle"
      aria-pressed=${pressed ? 'true' : 'false'}
      aria-label=${`${what}: ${pressed ? 'certified; press to take the certification off' : 'not certified; press to certify'}`}
      ?disabled=${busy}
      @click=${() => void this.certify(key, () => write(!pressed))}
    ><span aria-hidden="true">${busy ? '…' : pressed ? '✓' : '○'}</span> ${busy ? 'Saving…' : pressed ? 'Certified' : 'Certify'}</button>`
  }

  private renderKinds() {
    return html`
      <details class="nidra-card nidra-kinds" open>
        <summary><strong>What the kinds are</strong> <span class="nidra-quiet">what Nidra’s semantic layer holds, with one example of each from this catalog</span></summary>
        ${problem(this.kindsError, () => void this.loadKinds())}
        ${!this.kinds && !this.kindsError ? loading('Reading examples…') : nothing}
        ${this.kinds ? html`<ul class="nidra-kind-list">${KINDS.map(kind => {
          const example = this.kinds?.get(kind.id) ?? null
          return html`<li class="nidra-kind">
            <h3>${kind.label}</h3>
            <p class="nidra-quiet">${kind.meaning}</p>
            ${example
              ? html`<p class="nidra-kind-example"><span class="nidra-quiet">e.g.</span> <strong>${example.title}</strong>${example.detail ? html`<span class="nidra-quiet"> · ${example.detail}</span>` : nothing}</p>
                ${example.sql ? html`<code class="nidra-kind-sql" title=${example.sql}>${example.sql}</code>` : nothing}`
              : html`<p class="nidra-quiet nidra-kind-example">None in this catalog yet.</p>`}
          </li>`
        })}</ul>` : nothing}
      </details>`
  }

  private renderColumn(ref: ColumnRef | null | undefined, fallback: string) {
    const name = `${ref?.table_name ? `${ref.table_name}.` : ''}${ref?.column_name ?? fallback}`
    const profile = ref?.id ? this.profiles.get(ref.id) : undefined
    const facts = profile
      ? [profile.dataType, profile.unique === true ? 'unique' : profile.unique === false ? 'repeats' : null, profile.nullable === true ? 'may be empty' : profile.nullable === false ? 'never empty' : null].filter(Boolean)
      : []
    return html`<div class="nidra-profile">
      <code>${name}</code>${facts.length ? html` <span class="nidra-quiet">${facts.join(' · ')}</span>` : nothing}
      ${profile?.samples.length ? html`<div class="nidra-samples"><span class="nidra-quiet">e.g.</span> ${profile.samples.slice(0, SAMPLES_SHOWN).map(value => html`<span class="nidra-chip nidra-chip-static nidra-sample">${value}</span>`)}${profile.samples.length > SAMPLES_SHOWN ? html`<span class="nidra-quiet">+${profile.samples.length - SAMPLES_SHOWN}</span>` : nothing}</div>` : nothing}
    </div>`
  }

  private renderTerm(term: Term) {
    const detail = this.detail
    const parts = detail?.columns && detail.sqls ? certificationParts(term, detail.columns, detail.sqls) : null
    return html`
      <article class="nidra-card nidra-term">
        <header>
          <h2>${term.name}</h2>
          ${certification(term.certification)}
          ${parts ? html`<span class="nidra-quiet">${parts.certified} of ${parts.total} parts certified</span>` : nothing}
        </header>
        <p class="nidra-note">Certification is a flag today: Nidra keeps whether each part is certified, not who certified it or when, and the engine does not yet act on it when it answers. A term is certified when its name, its description and every attribute are; partly certified when some are.</p>
        ${term.description ? html`<p>${term.description}</p>` : html`<p class="nidra-quiet">No description yet.</p>`}
        ${problem(this.writeError)}
        <dl class="nidra-facts">
          <div><dt>Name</dt><dd>${this.toggle(`name:${term.id}`, term.name_certified, `${term.name}, its name`, next => this.client.certifyTerm(term.id, 'name', next))}</dd></div>
          <div><dt>Description</dt><dd>${this.toggle(`description:${term.id}`, term.description_certified, `${term.name}, its description`, next => this.client.certifyTerm(term.id, 'description', next))}</dd></div>
          ${term.synonyms?.length ? html`<div><dt>Also called</dt><dd>${term.synonyms.map(word => html`<span class="nidra-chip nidra-chip-static">${word}</span>`)}</dd></div>` : nothing}
          ${term.zones?.length ? html`<div><dt>Zones</dt><dd>${term.zones.map(zone => html`<span class="nidra-chip nidra-chip-static"><span class="nidra-dot" style=${zone.color ? `background:${zone.color}` : ''} aria-hidden="true"></span>${zone.name}${zone.enabled === false ? ' (off)' : ''}</span>`)}</dd></div>` : nothing}
          ${term.schema_names?.length ? html`<div><dt>Schemas</dt><dd>${term.schema_names.join(', ')}</dd></div>` : nothing}
        </dl>
        ${!detail || (detail.columns === null && !detail.error) ? loading('Reading what it means…') : nothing}
        ${problem(detail?.error)}
        ${detail?.columns ? html`
          <h3>Columns it means</h3>
          ${detail.columns.length ? html`
            <div class="nidra-table-wrap"><table class="nidra-table nidra-attr-table">
              <thead><tr><th scope="col">Attribute</th><th scope="col">Column, and what it holds</th><th scope="col">Certified</th></tr></thead>
              <tbody>${detail.columns.map(column => html`
                <tr>
                  <th scope="row">${column.name}${column.description ? html`<div class="nidra-quiet">${column.description}</div>` : nothing}</th>
                  <td>
                    ${this.renderColumn(column.primary_column, column.source_column ?? '')}
                    ${column.referenced_columns?.length ? html`<div class="nidra-quiet nidra-also">also in</div>${column.referenced_columns.map(ref => this.renderColumn(ref, ''))}` : nothing}
                  </td>
                  <td>${this.toggle(`column:${column.id}`, column.certified, `${column.name}`, next => this.client.certifyColumnAttribute(term.id, column.id, next))}</td>
                </tr>`)}</tbody>
            </table></div>` : html`<p class="nidra-quiet">No columns are tied to this term.</p>`}` : nothing}
        ${detail?.sqls ? html`
          <h3>SQL attributes</h3>
          ${detail.sqls.length ? detail.sqls.map(sql => {
            const kind = sqlKind(sql.source)
            return html`
            <section class="nidra-sql-attr">
              <header>
                <strong>${sql.name}</strong>
                ${kind ? html`<span class="nidra-chip nidra-chip-static" title=${kind.meaning}>${kind.label}</span>` : nothing}
                ${sql.database_name ? html`<span class="nidra-quiet">in ${sql.database_name}</span>` : nothing}
                <span class="nidra-spacer"></span>
                ${this.toggle(`sql:${sql.id}`, sql.certified, sql.name, next => this.client.certifySqlAttribute(sql.id, next))}
              </header>
              ${kind ? html`<p class="nidra-quiet">${kind.label}: ${kind.meaning}</p>` : nothing}
              ${sql.description ? html`<p>${sql.description}</p>` : nothing}
              ${sqlBlock(sql.sql ?? sql.expression ?? '', 'SQL')}
            </section>`
          }) : html`<p class="nidra-quiet">No SQL attributes are defined on this term.</p>`}` : nothing}
      </article>`
  }

  render() {
    const term = this.terms?.find(item => item.id === this.selected) ?? null
    return html`
      ${this.renderKinds()}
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
