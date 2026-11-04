/**
 * What the Glossary reads straight from the graph, beside the engine's API: one example of each kind
 * of thing the semantic layer holds, and the profile of each column an attribute maps to (its type,
 * whether it may be empty or repeat, and the sample values ingest recorded). The vocabulary is the
 * Direct Mapping of Auto Ontology's tables (see catalog.ts); every pattern sits in `GRAPH ?g { … }`.
 */
import { safeIri, type TermValue, type ValueRow } from './terms.js'

const AO = 'urn:ao:'
const p = (table: string, column: string) => `<${AO}${table}#${column}>`
const cls = (table: string) => `<${AO}${table}>`

/** The kinds the Glossary explains, in the order a reader meets them. */
export type KindId = 'term' | 'column-attribute' | 'semantic-fk' | 'sql-attribute' | 'custom-analysis'

export interface KindInfo {
  readonly id: KindId
  readonly label: string
  /** One line: what this kind is. */
  readonly meaning: string
}

export const KINDS: readonly KindInfo[] = [
  { id: 'term', label: 'Term', meaning: 'A business idea in plain words (Customer, Invoice), tied to the tables that hold it.' },
  { id: 'column-attribute', label: 'Column attribute', meaning: 'One fact about a term, read from one column of its table.' },
  { id: 'semantic-fk', label: 'Semantic foreign key', meaning: 'A column elsewhere that points at a term’s attribute, so the two tables can be joined.' },
  { id: 'sql-attribute', label: 'SQL attribute', meaning: 'A named piece of SQL about a term: a measure, a filter or a join the agent can reuse.' },
  { id: 'custom-analysis', label: 'Custom analysis', meaning: 'A whole question with its approved SQL, kept as a worked example for the agent.' },
]

/** One example of a kind, from this catalog, as words. */
export interface KindExample {
  readonly title: string
  readonly detail: string | null
  readonly sql: string | null
}

export const KIND_QUERIES: Readonly<Record<KindId, string>> = {
  term: `SELECT ?name ?description WHERE { GRAPH ?g {
    ?t a ${cls('term')} ; ${p('term', 'name')} ?name .
    OPTIONAL { ?t ${p('term', 'description')} ?description }
  } } ORDER BY ?name LIMIT 1`,
  'column-attribute': `SELECT ?name ?term ?table ?column WHERE { GRAPH ?g {
    ?a a ${cls('column_attribute')} ; ${p('column_attribute', 'name')} ?name ; ${p('column_attribute', 'term_name')} ?term .
    ?h ${p('column__has_attribute', 'ref-attribute_id')} ?a ; ${p('column__has_attribute', 'ref-column_id')} ?c .
    ?c ${p('catalog_column', 'name')} ?column ; ${p('catalog_column', 'ref-table_id')} ?tb .
    ?tb ${p('catalog_table', 'name')} ?table .
  } } ORDER BY ?term ?name LIMIT 1`,
  'semantic-fk': `SELECT ?table ?column ?term ?attribute WHERE { GRAPH ?g {
    ?f a ${cls('column__semantic_fk')} ; ${p('column__semantic_fk', 'ref-column_id')} ?c ; ${p('column__semantic_fk', 'ref-attribute_id')} ?a .
    ?c ${p('catalog_column', 'name')} ?column ; ${p('catalog_column', 'ref-table_id')} ?tb .
    ?tb ${p('catalog_table', 'name')} ?table .
    ?a ${p('column_attribute', 'name')} ?attribute ; ${p('column_attribute', 'term_name')} ?term .
  } } ORDER BY ?table ?column LIMIT 1`,
  'sql-attribute': `SELECT ?name ?source ?expression ?description WHERE { GRAPH ?g {
    ?s a ${cls('sql_attribute')} ; ${p('sql_attribute', 'name')} ?name .
    OPTIONAL { ?s ${p('sql_attribute', 'source')} ?source }
    OPTIONAL { ?s ${p('sql_attribute', 'expression')} ?expression }
    OPTIONAL { ?s ${p('sql_attribute', 'description')} ?description }
  } } ORDER BY ?name LIMIT 1`,
  'custom-analysis': `SELECT ?name ?description WHERE { GRAPH ?g {
    ?x a ${cls('custom_analysis')} ; ${p('custom_analysis', 'name')} ?name .
    OPTIONAL { ?x ${p('custom_analysis', 'description')} ?description }
  } } ORDER BY ?name LIMIT 1`,
}

const text = (value: TermValue | undefined): string => (value === null || value === undefined ? '' : String(value)).trim()

/** The first row of a kind's query as an example; null when the catalog has none of that kind. */
export function kindExample(kind: KindId, rows: readonly ValueRow[]): KindExample | null {
  const row = rows[0]
  if (!row) return null
  switch (kind) {
    case 'term':
      return { title: text(row.name), detail: text(row.description) || null, sql: null }
    case 'column-attribute':
      return { title: `${text(row.term)} · ${text(row.name)}`, detail: `read from ${text(row.table)}.${text(row.column)}`, sql: null }
    case 'semantic-fk':
      return { title: `${text(row.table)}.${text(row.column)}`, detail: `points at ${text(row.term)} · ${text(row.attribute)}`, sql: null }
    case 'sql-attribute': {
      const source = sqlKind(text(row.source))
      return { title: text(row.name), detail: [source ? source.label : '', text(row.description)].filter(Boolean).join(' · ') || null, sql: text(row.expression) || null }
    }
    case 'custom-analysis':
      return { title: text(row.name), detail: text(row.description) || null, sql: null }
  }
}

/** The kinds of SQL attribute (`sql_attribute.source`), and what each means. */
export interface SqlKind {
  readonly id: 'manual' | 'table' | 'sql' | 'bridge_table'
  readonly label: string
  readonly meaning: string
}

const SQL_KINDS: Readonly<Record<string, SqlKind>> = {
  manual: { id: 'manual', label: 'manual', meaning: 'Written by a person, here or through the API.' },
  table: { id: 'table', label: 'table', meaning: 'A measure or filter over one table’s own columns.' },
  sql: { id: 'sql', label: 'sql', meaning: 'Found in SQL that has run against the database, and named by the compiler.' },
  bridgetable: { id: 'bridge_table', label: 'bridge table', meaning: 'How a junction table links two others, written by the compiler from the schema alone.' },
}

/** `manual`, `table`, `sql` or `bridgeTable` (the engine's spelling; `bridge_table` in its model files). */
export function sqlKind(source: string | null | undefined): SqlKind | null {
  const key = (source ?? '').trim().toLowerCase().replace(/[_\s-]/g, '')
  return SQL_KINDS[key] ?? null
}

/** A catalog column's profile, as ingest recorded it. */
export interface ColumnProfile {
  readonly id: string
  readonly dataType: string | null
  readonly nullable: boolean | null
  readonly unique: boolean | null
  readonly samples: readonly string[]
}

export const columnIri = (id: string) => `${AO}catalog_column/id=${encodeURIComponent(id)}`

/** The profile of each column by id; ids that are not plain catalog ids are left out. */
export function columnProfilesQuery(ids: readonly string[]): string | null {
  const iris = [...new Set(ids)].filter(id => /^[A-Za-z0-9._~-]+$/.test(id)).map(columnIri).filter(safeIri)
  if (!iris.length) return null
  return `SELECT ?c ?dataType ?nullable ?unique ?samples WHERE { GRAPH ?g {
    VALUES ?c { ${iris.map(iri => `<${iri}>`).join(' ')} }
    ?c a ${cls('catalog_column')} .
    OPTIONAL { ?c ${p('catalog_column', 'data_type')} ?dataType }
    OPTIONAL { ?c ${p('catalog_column', 'is_nullable')} ?nullable }
    OPTIONAL { ?c ${p('catalog_column', 'is_unique')} ?unique }
    OPTIONAL { ?c ${p('catalog_column', 'sample_values')} ?samples }
  } }`
}

/** `sample_values` is a JSON string in the graph (`["Rock", "Jazz"]`); anything else is read as one value. */
export function parseSamples(value: TermValue | undefined | unknown): string[] {
  if (Array.isArray(value)) return value.map(item => String(item))
  if (value === null || value === undefined) return []
  const raw = String(value).trim()
  if (!raw) return []
  if (raw.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.filter(item => item !== null && item !== undefined).map(item => String(item))
    } catch {
      // not JSON after all: fall through
    }
  }
  return [raw]
}

const flag = (value: TermValue | undefined): boolean | null => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : null)

export function columnProfiles(rows: readonly ValueRow[]): Map<string, ColumnProfile> {
  const out = new Map<string, ColumnProfile>()
  for (const row of rows) {
    const iri = text(row.c)
    const prefix = `${AO}catalog_column/id=`
    if (!iri.startsWith(prefix)) continue
    const id = decodeURIComponent(iri.slice(prefix.length))
    out.set(id, { id, dataType: text(row.dataType) || null, nullable: flag(row.nullable), unique: flag(row.unique), samples: parseSamples(row.samples) })
  }
  return out
}

/** How a term's state is counted (the engine's rule, dal_rdf/terms.py): its name, its description, and each attribute. */
export function certificationParts(term: { readonly name_certified?: boolean; readonly description_certified?: boolean }, columns: ReadonlyArray<{ readonly certified?: boolean }>, sqls: ReadonlyArray<{ readonly certified?: boolean }>): { certified: number; total: number } {
  const parts = [Boolean(term.name_certified), Boolean(term.description_certified), ...columns.map(c => Boolean(c.certified)), ...sqls.map(s => Boolean(s.certified))]
  return { certified: parts.filter(Boolean).length, total: parts.length }
}
