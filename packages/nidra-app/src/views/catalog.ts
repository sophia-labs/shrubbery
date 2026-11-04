/**
 * Catalog: the databases, schemas, tables and columns Nidra has catalogued, read straight from the
 * graph (SPARQL over the Direct Mapping, catalog.ts), with gardend's `find` as the search box.
 */
import { LitElement, html, nothing } from 'lit'
import { property, state } from 'lit/decorators.js'
import type { FindHit, NidraClient } from '../api.js'
import {
  COLUMN_COUNTS_QUERY,
  DATABASES_QUERY,
  columnsQuery,
  hitKind,
  locateTable,
  shapeCatalog,
  shapeColumnCounts,
  shapeColumns,
  tablesOfColumnsQuery,
  type CatalogColumn,
  type CatalogDatabase,
} from '../catalog.js'
import type { NidraContract } from '../shell.js'
import { envelopeRows } from '../terms.js'
import { loading, problem, when } from '../ui.js'

type Columns = CatalogColumn[] | 'loading' | { error: string }

interface ShownHit extends FindHit {
  readonly kind: ReturnType<typeof hitKind>
  readonly table: string | null
}

export class NidraCatalog extends LitElement {
  @property({ attribute: false }) client!: NidraClient
  @property({ attribute: false }) contract: NidraContract | null = null
  @property({ type: String }) graphId = 'nidra'
  /** A table to look for (from a link in an answer). */
  @property({ type: String }) lookFor = ''

  @state() private databases: CatalogDatabase[] | null = null
  @state() private error: string | null = null
  @state() private closed = new Set<string>()
  @state() private openTables = new Set<string>()
  @state() private columns = new Map<string, Columns>()
  @state() private query = ''
  @state() private hits: ShownHit[] | null = null
  @state() private searching = false
  @state() private searchError: string | null = null
  @state() private highlight: string | null = null
  private searchTimer: ReturnType<typeof setTimeout> | null = null
  private searchController: AbortController | null = null

  createRenderRoot(): this {
    return this
  }

  connectedCallback(): void {
    super.connectedCallback()
    void this.load()
  }

  disconnectedCallback(): void {
    super.disconnectedCallback()
    if (this.searchTimer) clearTimeout(this.searchTimer)
    this.searchController?.abort()
  }

  private async sparql(query: string) {
    const rest = this.contract?.rest
    if (!rest) throw new Error('This page has no way to read the graph.')
    return envelopeRows(await rest.query(this.graphId, query))
  }

  async load(): Promise<void> {
    this.error = null
    try {
      const [rows, counts] = await Promise.all([this.sparql(DATABASES_QUERY), this.sparql(COLUMN_COUNTS_QUERY).catch(() => [])])
      this.databases = shapeCatalog(rows, shapeColumnCounts(counts))
    } catch (error) {
      this.error = `The catalog could not be read from the graph: ${(error as Error).message}`
    }
  }

  private toggle(set: 'closed' | 'openTables', key: string): void {
    const next = new Set(this[set])
    if (next.has(key)) next.delete(key)
    else next.add(key)
    this[set] = next
  }

  private async openTable(iri: string): Promise<void> {
    if (!this.openTables.has(iri)) this.openTables = new Set([...this.openTables, iri])
    const known = this.columns.get(iri)
    if (Array.isArray(known) || known === 'loading') return
    this.columns = new Map(this.columns).set(iri, 'loading')
    try {
      const columns = shapeColumns(await this.sparql(columnsQuery(iri)))
      this.columns = new Map(this.columns).set(iri, columns)
    } catch (error) {
      this.columns = new Map(this.columns).set(iri, { error: (error as Error).message })
    }
  }

  protected willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('lookFor') && this.lookFor && this.lookFor !== this.query) this.onQuery(this.lookFor)
  }

  private onQuery(value: string): void {
    this.query = value
    if (this.searchTimer) clearTimeout(this.searchTimer)
    if (value.trim().length < 2) {
      this.hits = null
      this.searchError = null
      return
    }
    this.searchTimer = setTimeout(() => void this.search(value.trim()), 350)
  }

  private async search(q: string): Promise<void> {
    this.searchController?.abort()
    const controller = new AbortController()
    this.searchController = controller
    this.searching = true
    this.searchError = null
    try {
      const { hits } = await this.client.find(q, ['catalog table', 'catalog column'], 25, controller.signal)
      const shaped = (hits ?? []).map(hit => ({ ...hit, kind: hitKind(hit.iri), table: hitKind(hit.iri) === 'table' ? hit.iri : null }))
      const columnIris = shaped.filter(hit => hit.kind === 'column').map(hit => hit.iri)
      let tableOf = new Map<string, string>()
      if (columnIris.length) {
        const rows = await this.sparql(tablesOfColumnsQuery(columnIris)).catch(() => [])
        tableOf = new Map(rows.filter(row => typeof row.column === 'string' && typeof row.table === 'string').map(row => [row.column as string, row.table as string]))
      }
      if (controller.signal.aborted) return
      this.hits = shaped.map(hit => (hit.kind === 'column' ? { ...hit, table: tableOf.get(hit.iri) ?? null } : hit))
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') return
      this.searchError = `Search failed: ${(error as Error).message}`
    } finally {
      if (this.searchController === controller) this.searching = false
    }
  }

  private where(tableIri: string | null): string {
    if (!tableIri || !this.databases) return ''
    const at = locateTable(this.databases, tableIri)
    return at ? `${at.db.name} · ${at.schema.name} · ${at.table.name}` : ''
  }

  private async go(hit: ShownHit): Promise<void> {
    if (!hit.table || !this.databases) return
    const at = locateTable(this.databases, hit.table)
    if (!at) return
    const closed = new Set(this.closed)
    closed.delete(at.db.iri)
    closed.delete(at.schema.iri)
    this.closed = closed
    this.highlight = hit.iri
    await this.openTable(hit.table)
    await this.updateComplete
    const target = this.querySelector(`[data-iri="${CSS.escape(hit.iri)}"]`) ?? this.querySelector(`[data-iri="${CSS.escape(hit.table)}"]`)
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  private renderColumns(tableIri: string) {
    const columns = this.columns.get(tableIri)
    if (!columns || columns === 'loading') return loading('Reading its columns…')
    if (!Array.isArray(columns)) return problem(`Its columns could not be read: ${columns.error}`)
    if (!columns.length) return html`<p class="nidra-quiet">No columns are catalogued for this table.</p>`
    return html`
      <div class="nidra-table-wrap">
        <table class="nidra-table nidra-columns">
          <thead><tr><th scope="col">Column</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
          <tbody>${columns.map(column => html`
            <tr data-iri=${column.iri} class=${this.highlight === column.iri ? 'nidra-hit' : ''}>
              <th scope="row"><code>${column.name}</code>${column.unique ? html` <span class="nidra-tag" title="unique">unique</span>` : nothing}${column.nullable === false ? html` <span class="nidra-tag" title="never empty">required</span>` : nothing}</th>
              <td class="nidra-quiet">${column.dataType ?? ''}</td>
              <td>${column.description ?? ''}${column.samples ? html`<div class="nidra-quiet nidra-samples">e.g. ${column.samples.length > 160 ? `${column.samples.slice(0, 160)}…` : column.samples}</div>` : nothing}</td>
            </tr>`)}</tbody>
        </table>
      </div>`
  }

  private renderTree(databases: CatalogDatabase[]) {
    if (!databases.length) {
      return html`<section class="nidra-card"><p>Nothing is catalogued yet.</p><p class="nidra-quiet">Open <strong>Sources</strong> and ingest a database: its tables and columns land in the <code>${this.graphId}</code> graph and show up here.</p></section>`
    }
    return html`${databases.map(db => {
      const dbOpen = !this.closed.has(db.iri)
      const tableCount = db.schemas.reduce((n, schema) => n + schema.tables.length, 0)
      return html`
        <section class="nidra-card nidra-db">
          <button type="button" class="nidra-disclosure" aria-expanded=${dbOpen ? 'true' : 'false'} @click=${() => this.toggle('closed', db.iri)}>
            <span class="nidra-chevron" aria-hidden="true">${dbOpen ? '▾' : '▸'}</span>
            <span class="nidra-db-name">${db.name}</span>
            <span class="nidra-quiet">${db.dialect ? `${db.dialect} · ` : ''}${tableCount} ${tableCount === 1 ? 'table' : 'tables'} · catalogued ${when(db.pulled)}</span>
          </button>
          ${db.description ? html`<p class="nidra-quiet">${db.description}</p>` : nothing}
          ${dbOpen ? db.schemas.map(schema => {
            const schemaOpen = !this.closed.has(schema.iri)
            return html`
              <div class="nidra-schema">
                <button type="button" class="nidra-disclosure nidra-schema-head" aria-expanded=${schemaOpen ? 'true' : 'false'} @click=${() => this.toggle('closed', schema.iri)}>
                  <span class="nidra-chevron" aria-hidden="true">${schemaOpen ? '▾' : '▸'}</span>
                  <span>${schema.name}</span><span class="nidra-quiet">${schema.tables.length} ${schema.tables.length === 1 ? 'table' : 'tables'}</span>
                </button>
                ${schemaOpen ? html`<ul class="nidra-tables">${schema.tables.map(table => {
                  const open = this.openTables.has(table.iri)
                  return html`
                    <li data-iri=${table.iri} class=${this.highlight === table.iri ? 'nidra-hit' : ''}>
                      <button type="button" class="nidra-disclosure nidra-table-head" aria-expanded=${open ? 'true' : 'false'}
                        @click=${() => (open ? this.toggle('openTables', table.iri) : void this.openTable(table.iri))}>
                        <span class="nidra-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
                        <code>${table.name}</code>
                        ${table.type && !/^(base )?table$/i.test(table.type) ? html`<span class="nidra-tag">${table.type.toLowerCase()}</span>` : nothing}
                        ${table.columns !== null ? html`<span class="nidra-quiet">${table.columns} ${table.columns === 1 ? 'column' : 'columns'}</span>` : nothing}
                      </button>
                      ${table.description ? html`<p class="nidra-table-desc">${table.description}</p>` : nothing}
                      ${open ? this.renderColumns(table.iri) : nothing}
                    </li>`
                })}</ul>` : nothing}
              </div>`
          }) : nothing}
        </section>`
    })}`
  }

  private renderHits() {
    if (this.searchError) return problem(this.searchError)
    if (this.hits === null) return nothing
    if (!this.hits.length) return html`<p class="nidra-quiet">Nothing in the catalog matches “${this.query.trim()}”.</p>`
    return html`
      <ul class="nidra-hits" aria-label="Matches">
        ${this.hits.map(hit => html`
          <li>
            <button type="button" class="nidra-hit-button" ?disabled=${!hit.table} @click=${() => void this.go(hit)}>
              <span class="nidra-tag">${hit.kind === 'column' ? 'column' : hit.kind === 'table' ? 'table' : hit.kind}</span>
              <span class="nidra-hit-says">${hit.says}</span>
              <span class="nidra-quiet nidra-hit-where">${this.where(hit.table)}</span>
            </button>
          </li>`)}
      </ul>`
  }

  render() {
    if (!this.contract?.rest) return html`<section class="nidra-card"><p>This page cannot read the graph, so the catalog cannot be shown here.</p></section>`
    return html`
      <div class="nidra-catalog">
        <div class="nidra-searchbar">
          <label class="nidra-search">
            <span class="nidra-visually-hidden">Search the catalog</span>
            <input type="search" placeholder="Search tables and columns by meaning (“who bought what”, “invoice date”)…" .value=${this.query}
              @input=${(event: Event) => this.onQuery((event.target as HTMLInputElement).value)}
              @keydown=${(event: KeyboardEvent) => {
                if (event.key === 'Enter') {
                  if (this.searchTimer) clearTimeout(this.searchTimer)
                  if (this.query.trim().length >= 2) void this.search(this.query.trim())
                }
              }} />
          </label>
          ${this.searching ? html`<span class="nidra-spinner" role="status" aria-label="Searching"></span>` : nothing}
          <mn-button variant="ghost" size="sm" icon="refresh-cw" @click=${() => void this.load()}>Reload</mn-button>
        </div>
        ${this.renderHits()}
        ${problem(this.error, () => void this.load())}
        ${this.databases === null && !this.error ? loading('Reading the catalog from the graph…') : nothing}
        ${this.databases ? this.renderTree(this.databases) : nothing}
      </div>`
  }
}

if (!customElements.get('nidra-catalog')) customElements.define('nidra-catalog', NidraCatalog)
