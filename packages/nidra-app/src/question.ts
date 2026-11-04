/**
 * A question Nidra was asked, as the page shows it: from the service's record (the graph), or from a question still in
 * flight (`/nidra/asks`). Pure: shaping, the links an answer carries, and how a tool call in a session names its
 * question. The element that draws it is `answer.ts`.
 */
import type { AskView, HistoryItem } from './api.js'
import { columnIri } from './glossary-data.js'
import type { Row } from './rows.js'
import { safeIri, type ValueRow } from './terms.js'

export interface ShownStep {
  readonly label: string
  readonly state: 'running' | 'done'
  /** Seconds the step took (so far, for a running one); null when unknown. */
  readonly seconds: number | null
  readonly thought: string | null
}

export interface ShownQuestion {
  readonly id: string
  readonly question: string
  readonly status: 'running' | 'answered' | 'failed'
  readonly answer: string | null
  readonly sql: string | null
  readonly rows: readonly Row[] | null
  /** How many rows the SQL returned (the record keeps at most 1000 of them). */
  readonly rowCount: number | null
  readonly steps: readonly ShownStep[]
  readonly seconds: number | null
  readonly error: string | null
  readonly partialAnswer: string | null
  readonly sqlColumns: readonly string[]
  readonly askedAt: string | null
  /** The being that asked (a Compute agent id), when a being did. */
  readonly agentId: string | null
  readonly iri: string
}

const MODEL_FAILED = /^LLM failed to produce a response/

export function questionIri(id: string): string {
  return `urn:nidra:question/${id}`
}

/** From the service's record of a question (`/nidra/questions/:id`, `/nidra/history`). */
export function fromRecord(item: HistoryItem, live = false, now = Date.now()): ShownQuestion {
  const steps = (item.steps ?? []).map(step => {
    const end = step.endedAt ?? (live ? now : null)
    return {
      label: step.label,
      state: step.endedAt === null && live ? ('running' as const) : ('done' as const),
      seconds: end === null ? null : Math.max(0, Math.round((end - step.startedAt) / 100) / 10),
      thought: step.thought ?? null,
    }
  })
  const answer = item.answer && !MODEL_FAILED.test(item.answer) ? item.answer : null
  return {
    id: item.id,
    question: item.question,
    status: live ? 'running' : item.ok ? 'answered' : 'failed',
    answer,
    sql: item.sql ?? null,
    rows: item.rows ?? null,
    rowCount: item.rowCount ?? item.rows?.length ?? null,
    steps,
    seconds: item.seconds ?? null,
    error: item.ok ? null : item.error ?? (item.answer && MODEL_FAILED.test(item.answer) ? 'The model did not answer (every call to it failed).' : null),
    partialAnswer: item.partialAnswer ?? null,
    sqlColumns: item.sqlColumns ?? [],
    askedAt: item.askedAt || null,
    agentId: item.agentId ?? null,
    iri: questionIri(item.id),
  }
}

/** From a question in flight, as the service reports it with its steps so far. */
export function fromAskView(view: AskView): ShownQuestion {
  return {
    id: view.questionId,
    question: view.question,
    status: view.status,
    answer: view.answer && !MODEL_FAILED.test(view.answer) ? view.answer : null,
    sql: view.sql,
    rows: view.rows.length ? view.rows : null,
    rowCount: view.rowCount,
    steps: view.steps.map(step => ({ label: step.label, state: step.done ? 'done' : 'running', seconds: step.seconds, thought: step.thought })),
    seconds: view.seconds,
    error: view.error,
    partialAnswer: view.partialAnswer,
    sqlColumns: view.sqlColumns ?? [],
    askedAt: null,
    agentId: null,
    iri: view.iri,
  }
}

const QUESTION_IRI = /^urn:nidra:question\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/** The tools of Nidra's being whose call is a question (its face is the question's). */
export const QUESTION_TOOLS: ReadonlySet<string> = new Set(['nidra_ask', 'nidra_question'])

/**
 * The question a being's tool call made, as Compute's record names it: the call's receipt carries the question's IRI
 * (`targets: [{ kind: 'object', iri: 'urn:nidra:question/<id>' }]`), never its content. Null while it runs.
 */
export function questionIdOfTool(tool: { readonly tool: string; readonly metadata?: Record<string, unknown> | null; readonly output?: string | null }): string | null {
  const targets = tool.metadata && Array.isArray(tool.metadata.targets) ? tool.metadata.targets : []
  for (const target of targets) {
    const iri = target && typeof target === 'object' ? (target as { iri?: unknown }).iri : undefined
    const match = typeof iri === 'string' ? QUESTION_IRI.exec(iri) : null
    if (match) return match[1]
  }
  // A live call's output, where the host passed it on: `{ questionId, iri, … }`.
  if (typeof tool.output === 'string' && tool.output.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(tool.output) as { iri?: unknown }
      const match = typeof parsed.iri === 'string' ? QUESTION_IRI.exec(parsed.iri) : null
      if (match) return match[1]
    } catch {
      // not JSON after all
    }
  }
  return null
}

// ── where an answer's names lead: the catalog columns and the glossary terms its SQL used ────────────────────────

export interface Provenance {
  readonly columns: ReadonlyArray<{ readonly iri: string; readonly name: string; readonly table: string }>
  readonly terms: ReadonlyArray<{ readonly iri: string; readonly id: string; readonly name: string }>
}

const AO = 'urn:ao:'

/** The columns the SQL used (`sql_columns`, catalog column ids), with their tables and the terms they realise. */
export function provenanceQuery(columnIds: readonly string[]): string | null {
  const iris = columnIds.filter(id => /^[0-9a-f-]{36}$/.test(id)).map(columnIri).filter(safeIri)
  if (!iris.length) return null
  return `SELECT ?column ?columnName ?tableName ?term ?termName WHERE {
  GRAPH ?g {
    VALUES ?column { ${iris.map(iri => `<${iri}>`).join(' ')} }
    ?column <${AO}catalog_column#name> ?columnName ; <${AO}catalog_column#ref-table_id> ?table .
    ?table <${AO}catalog_table#name> ?tableName .
    OPTIONAL {
      ?has <${AO}column__has_attribute#ref-column_id> ?column ; <${AO}column__has_attribute#ref-attribute_id> ?attribute .
      ?link <${AO}column_attribute__term#ref-attribute_id> ?attribute ; <${AO}column_attribute__term#ref-term_id> ?term .
      ?term <${AO}term#name> ?termName .
    }
  }
}`
}

export function shapeProvenance(rows: readonly ValueRow[]): Provenance {
  const columns = new Map<string, { iri: string; name: string; table: string }>()
  const terms = new Map<string, { iri: string; id: string; name: string }>()
  for (const row of rows) {
    const column = typeof row.column === 'string' ? row.column : null
    if (column && typeof row.columnName === 'string' && typeof row.tableName === 'string') {
      columns.set(column, { iri: column, name: row.columnName, table: row.tableName })
    }
    const term = typeof row.term === 'string' ? row.term : null
    if (term && typeof row.termName === 'string') terms.set(term, { iri: term, id: termIdOf(term), name: row.termName })
  }
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)
  return { columns: [...columns.values()].sort((a, b) => a.table.localeCompare(b.table) || a.name.localeCompare(b.name)), terms: [...terms.values()].sort(byName) }
}

/** `urn:ao:term/id=<id>` → `<id>`. */
export function termIdOf(iri: string): string {
  const at = iri.indexOf('/id=')
  return at >= 0 ? decodeURIComponent(iri.slice(at + 4)) : iri
}

// ── an answer's words: the engine's own links, and names that are catalog objects ────────────────────────────────

/** Where a link in an answer goes: a place on the Nidra page and what to look for there. */
export interface NameIndexEntry {
  readonly tab: 'catalog' | 'glossary'
  readonly focus: string
}

/** Lower-cased names (tables, columns, terms) → where they lead. */
export type NameIndex = ReadonlyMap<string, NameIndexEntry>

export function nameIndex(provenance: Provenance, tables: readonly string[] = []): Map<string, NameIndexEntry> {
  const index = new Map<string, NameIndexEntry>()
  for (const table of tables) index.set(table.toLowerCase(), { tab: 'catalog', focus: table })
  for (const column of provenance.columns) {
    index.set(column.table.toLowerCase(), { tab: 'catalog', focus: column.table })
    index.set(`${column.table}.${column.name}`.toLowerCase(), { tab: 'catalog', focus: column.table })
  }
  for (const term of provenance.terms) index.set(term.name.toLowerCase(), { tab: 'glossary', focus: term.name })
  return index
}

/**
 * The engine writes catalog links in a syntax of its own, `<data/{id}|name>`; before the Markdown is rendered they
 * become plain `code` names (which `linkNames` then links when it knows them), so nothing private reaches the page.
 */
export function engineLinksToMarkdown(text: string): string {
  return text.replace(/<data\/[^|>\s]+\|([^>]+)>/g, (_, name: string) => `\`${name.trim().replace(/`/g, '')}\``)
}

const HTML_UNESCAPE: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
const attr = (value: string) => value.replace(/[&"<>]/g, ch => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[ch] ?? ch)

/**
 * In sanitized HTML, a `<code>name</code>` whose name is a table, a `table.column` or a term becomes a link into the
 * Catalog or the Glossary (`data-nidra-tab`, `data-nidra-focus`; the page handles the click). Everything else is left
 * exactly as it was.
 */
export function linkNames(html: string, index: NameIndex): string {
  if (!index.size) return html
  return html.replace(/<code>([^<]{1,120})<\/code>/g, (whole, inner: string) => {
    const name = inner.replace(/&(amp|lt|gt|quot|#39);/g, entity => HTML_UNESCAPE[entity] ?? entity).replace(/"/g, '').trim()
    const hit = index.get(name.toLowerCase())
    if (!hit) return whole
    return `<a class="nidra-ref" href="#" data-nidra-tab="${hit.tab}" data-nidra-focus="${attr(hit.focus)}" title="${hit.tab === 'glossary' ? 'Open in the Glossary' : 'Open in the Catalog'}">${whole}</a>`
  })
}

// ── testimony: who says what about a term ───────────────────────────────────────────────────────────────────────────

/** A person's own witness in the graph's memory: gardend names every witness in one URN space, `user-<id>` for people. */
export function personWitness(userId: string): string {
  const token = userId.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'owner'
  return `user-${token}`
}

/** Who a witness IRI names, in words: the being, you, or another witness. */
export function witnessWords(witness: string | null, being: { readonly agentId: string; readonly label: string } | null, me: string | null): string {
  if (!witness) return 'the commons'
  const token = witness.replace(/^urn:sophia:agent:/, '')
  if (being && token === being.agentId) return being.label
  if (me && token === me) return 'you'
  if (token.startsWith('user-')) return token.slice(5)
  return token
}

export const TESTIMONY_QUERY = (graphId: string) => `PREFIX mem: <http://mnemosyne.dev/memory#>
SELECT ?record ?content ?witness ?at ?tag ?about WHERE {
  GRAPH ?g {
    ?record mem:tag "nidra" ; mem:content ?content .
    OPTIONAL { ?record mem:observedBy ?witness }
    OPTIONAL { ?record mem:createdAt ?at }
    OPTIONAL { ?record mem:tag ?tag }
    OPTIONAL { ?record mem:derivedFrom ?source . ?source mem:externalUri ?about }
  }
  FILTER(STRSTARTS(STR(?g), "urn:mnemosyne:local:graph:${graphId.replace(/[^A-Za-z0-9_.-]/g, '')}:projection:memory"))
}`

export interface TestimonyRow {
  readonly subject: string
  readonly content: string
  readonly witness: string | null
  readonly at: string | null
  readonly tags: string[]
  readonly about: string[]
}

export function shapeTestimonies(rows: readonly ValueRow[]): TestimonyRow[] {
  const bySubject = new Map<string, TestimonyRow>()
  for (const row of rows) {
    const subject = typeof row.record === 'string' ? row.record : null
    if (!subject || typeof row.content !== 'string') continue
    let item = bySubject.get(subject)
    if (!item) {
      item = { subject, content: row.content, witness: typeof row.witness === 'string' ? row.witness : null, at: row.at === null || row.at === undefined ? null : String(row.at), tags: [], about: [] }
      bySubject.set(subject, item)
    }
    if (typeof row.tag === 'string' && !item.tags.includes(row.tag)) item.tags.push(row.tag)
    if (typeof row.about === 'string' && !item.about.includes(row.about)) item.about.push(row.about)
  }
  return [...bySubject.values()].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
}
