/**
 * The catalog, read straight from the graph: the W3C Direct Mapping of Auto Ontology's catalog tables
 * (the fork's auto_ontology/rdf/vocab.py). A row of table T is `<urn:ao:T/id=…>` typed `<urn:ao:T>`;
 * a column c is `<urn:ao:T#c>`; a foreign key c also yields `<urn:ao:T#ref-c>`, pointing at the row.
 * Every pattern is inside `GRAPH ?g { … }`: gardend's stores are partitioned by named graph, and an
 * unwrapped pattern matches nothing at all.
 */
import { safeIri, type ValueRow } from './terms.js'

const AO = 'urn:ao:'
const p = (table: string, column: string) => `<${AO}${table}#${column}>`
const cls = (table: string) => `<${AO}${table}>`

export const DATABASES_QUERY = `SELECT ?db ?dbName ?dialect ?dbDescription ?pulled ?schema ?schemaName ?table ?tableName ?tableDescription ?tableType WHERE {
  GRAPH ?g {
    ?db a ${cls('catalog_database')} ; ${p('catalog_database', 'name')} ?dbName .
    OPTIONAL { ?db ${p('catalog_database', 'dialect')} ?dialect }
    OPTIONAL { ?db ${p('catalog_database', 'description')} ?dbDescription }
    OPTIONAL { ?db ${p('catalog_database', 'pulled')} ?pulled }
    OPTIONAL {
      ?schema ${p('catalog_schema', 'ref-database_id')} ?db ; ${p('catalog_schema', 'name')} ?schemaName .
      OPTIONAL {
        ?table ${p('catalog_table', 'ref-schema_id')} ?schema ; ${p('catalog_table', 'name')} ?tableName .
        OPTIONAL { ?table ${p('catalog_table', 'description')} ?tableDescription }
        OPTIONAL { ?table ${p('catalog_table', 'table_type')} ?tableType }
      }
    }
  }
}`

export const COLUMN_COUNTS_QUERY = `SELECT ?table (COUNT(DISTINCT ?column) AS ?columns) WHERE {
  GRAPH ?g { ?column ${p('catalog_column', 'ref-table_id')} ?table }
} GROUP BY ?table`

export function columnsQuery(tableIri: string): string {
  if (!safeIri(tableIri)) throw new Error('Not a table of this catalog')
  return `SELECT ?column ?name ?dataType ?description ?nullable ?unique ?position ?samples WHERE {
  GRAPH ?g {
    ?column ${p('catalog_column', 'ref-table_id')} <${tableIri}> ; ${p('catalog_column', 'name')} ?name .
    OPTIONAL { ?column ${p('catalog_column', 'data_type')} ?dataType }
    OPTIONAL { ?column ${p('catalog_column', 'description')} ?description }
    OPTIONAL { ?column ${p('catalog_column', 'is_nullable')} ?nullable }
    OPTIONAL { ?column ${p('catalog_column', 'is_unique')} ?unique }
    OPTIONAL { ?column ${p('catalog_column', 'ordinal_position')} ?position }
    OPTIONAL { ?column ${p('catalog_column', 'sample_values')} ?samples }
  }
}`
}

/** Which table each column hit belongs to (find answers with column IRIs). */
export function tablesOfColumnsQuery(columnIris: readonly string[]): string {
  const safe = columnIris.filter(safeIri)
  if (!safe.length) throw new Error('No columns to look up')
  return `SELECT ?column ?table WHERE {
  GRAPH ?g {
    VALUES ?column { ${safe.map(iri => `<${iri}>`).join(' ')} }
    ?column ${p('catalog_column', 'ref-table_id')} ?table .
  }
}`
}

export interface CatalogTable {
  readonly iri: string
  readonly name: string
  readonly description: string | null
  readonly type: string | null
  columns: number | null
}

export interface CatalogSchema {
  readonly iri: string
  readonly name: string
  readonly tables: CatalogTable[]
}

export interface CatalogDatabase {
  readonly iri: string
  readonly name: string
  readonly dialect: string | null
  readonly description: string | null
  readonly pulled: string | null
  readonly schemas: CatalogSchema[]
}

export interface CatalogColumn {
  readonly iri: string
  readonly name: string
  readonly dataType: string | null
  readonly description: string | null
  readonly nullable: boolean | null
  readonly unique: boolean | null
  readonly position: number | null
  readonly samples: string | null
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : typeof value === 'number' ? String(value) : null)
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : value === 'true' ? true : value === 'false' ? false : null)
const num = (value: unknown): number | null => (typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null)
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

/** Database → schema → table, from the flat rows of DATABASES_QUERY; sorted by name at every level. */
export function shapeCatalog(rows: readonly ValueRow[], columnCounts: ReadonlyMap<string, number> = new Map()): CatalogDatabase[] {
  const databases = new Map<string, CatalogDatabase>()
  const schemas = new Map<string, CatalogSchema>()
  const tables = new Set<string>()
  for (const row of rows) {
    const dbIri = text(row.db)
    const dbName = text(row.dbName)
    if (!dbIri || !dbName) continue
    let db = databases.get(dbIri)
    if (!db) {
      db = { iri: dbIri, name: dbName, dialect: text(row.dialect), description: text(row.dbDescription), pulled: text(row.pulled), schemas: [] }
      databases.set(dbIri, db)
    }
    const schemaIri = text(row.schema)
    const schemaName = text(row.schemaName)
    if (!schemaIri || !schemaName) continue
    let schema = schemas.get(schemaIri)
    if (!schema) {
      schema = { iri: schemaIri, name: schemaName, tables: [] }
      schemas.set(schemaIri, schema)
      db.schemas.push(schema)
    }
    const tableIri = text(row.table)
    const tableName = text(row.tableName)
    if (!tableIri || !tableName || tables.has(tableIri)) continue
    tables.add(tableIri)
    schema.tables.push({ iri: tableIri, name: tableName, description: text(row.tableDescription), type: text(row.tableType), columns: columnCounts.get(tableIri) ?? null })
  }
  const out = [...databases.values()].sort(byName)
  for (const db of out) {
    db.schemas.sort(byName)
    for (const schema of db.schemas) schema.tables.sort(byName)
  }
  return out
}

export function shapeColumnCounts(rows: readonly ValueRow[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const table = text(row.table)
    const n = num(row.columns)
    if (table && n !== null) counts.set(table, n)
  }
  return counts
}

/** The columns of one table, in the source's own order (then by name). */
export function shapeColumns(rows: readonly ValueRow[]): CatalogColumn[] {
  const seen = new Map<string, CatalogColumn>()
  for (const row of rows) {
    const iri = text(row.column)
    const name = text(row.name)
    if (!iri || !name || seen.has(iri)) continue
    seen.set(iri, {
      iri,
      name,
      dataType: text(row.dataType),
      description: text(row.description),
      nullable: bool(row.nullable),
      unique: bool(row.unique),
      position: num(row.position),
      samples: text(row.samples),
    })
  }
  return [...seen.values()].sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || byName(a, b))
}

/** What a `find` hit names, from its IRI. */
export type HitKind = 'database' | 'schema' | 'table' | 'column' | 'term' | 'other'

export function hitKind(iri: string): HitKind {
  if (iri.startsWith(`${AO}catalog_database/`)) return 'database'
  if (iri.startsWith(`${AO}catalog_schema/`)) return 'schema'
  if (iri.startsWith(`${AO}catalog_table/`)) return 'table'
  if (iri.startsWith(`${AO}catalog_column/`)) return 'column'
  if (iri.startsWith(`${AO}term/`)) return 'term'
  return 'other'
}

/** Where a table sits: its database and schema, for opening the tree down to it. */
export function locateTable(databases: readonly CatalogDatabase[], tableIri: string): { db: CatalogDatabase; schema: CatalogSchema; table: CatalogTable } | null {
  for (const db of databases) for (const schema of db.schemas) for (const table of schema.tables) if (table.iri === tableIri) return { db, schema, table }
  return null
}
