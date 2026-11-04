import { describe, expect, it } from 'vitest'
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
} from '../catalog.js'
import { envelopeRows } from '../terms.js'

const XSD = 'http://www.w3.org/2001/XMLSchema#'
const db = '<urn:ao:catalog_database/id=d1>'
const schema = '<urn:ao:catalog_schema/id=s1>'

describe('catalog queries', () => {
  it('wrap every pattern in GRAPH ?g (unwrapped patterns match nothing)', () => {
    for (const query of [DATABASES_QUERY, COLUMN_COUNTS_QUERY, columnsQuery('urn:ao:catalog_table/id=t1'), tablesOfColumnsQuery(['urn:ao:catalog_column/id=c1'])]) {
      const body = query.slice(query.indexOf('WHERE {') + 'WHERE {'.length).trim()
      expect(body.startsWith('GRAPH ?g {')).toBe(true)
    }
  })
  it('use the Direct Mapping vocabulary', () => {
    expect(DATABASES_QUERY).toContain('<urn:ao:catalog_database>')
    expect(DATABASES_QUERY).toContain('<urn:ao:catalog_schema#ref-database_id>')
    expect(DATABASES_QUERY).toContain('<urn:ao:catalog_table#ref-schema_id>')
    expect(columnsQuery('urn:ao:catalog_table/id=t1')).toContain('<urn:ao:catalog_column#ref-table_id> <urn:ao:catalog_table/id=t1>')
  })
  it('refuse an IRI that would break the query', () => {
    expect(() => columnsQuery('x> } <y')).toThrow()
    expect(() => tablesOfColumnsQuery(['bad iri'])).toThrow()
  })
})

describe('shaping the catalog', () => {
  const rows = envelopeRows({
    rows: [
      { db, dbName: '"chinook"', dialect: '"sqlite"', pulled: `"2026-11-04T00:30:00+00:00"^^<${XSD}dateTime>`, schema, schemaName: '"main"', table: '<urn:ao:catalog_table/id=t2>', tableName: '"Track"' },
      { db, dbName: '"chinook"', dialect: '"sqlite"', schema, schemaName: '"main"', table: '<urn:ao:catalog_table/id=t1>', tableName: '"Album"', tableDescription: '"Albums by artist"' },
      { db, dbName: '"chinook"', schema, schemaName: '"main"', table: '<urn:ao:catalog_table/id=t1>', tableName: '"Album"' },
      { db: '<urn:ao:catalog_database/id=d0>', dbName: '"analytics"' },
    ],
  })
  const counts = shapeColumnCounts(envelopeRows({ rows: [{ table: '<urn:ao:catalog_table/id=t1>', columns: `"3"^^<${XSD}integer>` }] }))
  const catalog = shapeCatalog(rows, counts)

  it('nests database → schema → table, sorted, without repeats', () => {
    expect(catalog.map(item => item.name)).toEqual(['analytics', 'chinook'])
    const chinook = catalog[1]
    expect(chinook).toMatchObject({ dialect: 'sqlite', pulled: '2026-11-04T00:30:00+00:00' })
    expect(chinook.schemas).toHaveLength(1)
    expect(chinook.schemas[0].tables.map(table => table.name)).toEqual(['Album', 'Track'])
    expect(chinook.schemas[0].tables[0]).toMatchObject({ description: 'Albums by artist', columns: 3 })
    expect(chinook.schemas[0].tables[1].columns).toBeNull()
    expect(catalog[0].schemas).toEqual([])
  })

  it('finds a table for a hit', () => {
    expect(locateTable(catalog, 'urn:ao:catalog_table/id=t2')?.schema.name).toBe('main')
    expect(locateTable(catalog, 'urn:ao:catalog_table/id=zz')).toBeNull()
  })

  it('orders columns as the source does', () => {
    const columns = shapeColumns(envelopeRows({
      rows: [
        { column: '<urn:ao:catalog_column/id=c2>', name: '"Title"', position: `"2"^^<${XSD}integer>`, nullable: `"false"^^<${XSD}boolean>` },
        { column: '<urn:ao:catalog_column/id=c1>', name: '"AlbumId"', position: `"1"^^<${XSD}integer>`, unique: `"true"^^<${XSD}boolean>`, dataType: '"INTEGER"' },
        { column: '<urn:ao:catalog_column/id=c3>', name: '"ArtistId"' },
      ],
    }))
    expect(columns.map(column => column.name)).toEqual(['AlbumId', 'Title', 'ArtistId'])
    expect(columns[0]).toMatchObject({ unique: true, dataType: 'INTEGER', position: 1 })
    expect(columns[1].nullable).toBe(false)
  })

  it('says what a find hit names', () => {
    expect(hitKind('urn:ao:catalog_column/id=c1')).toBe('column')
    expect(hitKind('urn:ao:catalog_table/id=t1')).toBe('table')
    expect(hitKind('urn:ao:term/id=x')).toBe('term')
    expect(hitKind('https://example.org/x')).toBe('other')
  })
})
