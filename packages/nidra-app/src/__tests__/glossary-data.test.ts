import { describe, expect, it } from 'vitest'
import {
  KINDS,
  KIND_QUERIES,
  certificationParts,
  columnIri,
  columnProfiles,
  columnProfilesQuery,
  kindExample,
  parseSamples,
  sqlKind,
} from '../glossary-data.js'
import { envelopeRows } from '../terms.js'

const XSD = 'http://www.w3.org/2001/XMLSchema#'

describe('the kinds explainer', () => {
  it('asks the graph for every kind, inside GRAPH ?g', () => {
    for (const kind of KINDS) {
      const query = KIND_QUERIES[kind.id]
      expect(query).toMatch(/GRAPH \?g \{/)
      expect(query).toMatch(/LIMIT 1/)
    }
    expect(KINDS.map(kind => kind.label)).toEqual(['Term', 'Column attribute', 'Semantic foreign key', 'SQL attribute', 'Custom analysis'])
  })

  it('says a kind with no rows has no example (the page says "none in this catalog yet")', () => {
    expect(kindExample('custom-analysis', [])).toBeNull()
  })

  it('words a semantic foreign key as the column that points at an attribute', () => {
    const rows = envelopeRows({ rows: [{ table: '"Track"', column: '"GenreId"', term: '"Genre"', attribute: '"Genre Id"' }] })
    expect(kindExample('semantic-fk', rows)).toEqual({ title: 'Track.GenreId', detail: 'points at Genre · Genre Id', sql: null })
  })

  it('gives an SQL attribute its kind and its SQL', () => {
    const rows = envelopeRows({ rows: [{ name: '"Playlist Tracks"', source: '"bridgeTable"', expression: '"SELECT pt.* FROM main.PlaylistTrack AS pt"', description: '"Links playlists to their tracks."' }] })
    const example = kindExample('sql-attribute', rows)
    expect(example?.title).toBe('Playlist Tracks')
    expect(example?.detail).toBe('bridge table')
    expect(example?.sql).toBe('SELECT pt.* FROM main.PlaylistTrack AS pt')
  })
})

describe('SQL attribute kinds', () => {
  it('reads the engine’s spelling and the model files’ spelling alike', () => {
    expect(sqlKind('bridgeTable')?.id).toBe('bridge_table')
    expect(sqlKind('bridge_table')?.id).toBe('bridge_table')
    expect(sqlKind('manual')?.label).toBe('manual')
    expect(sqlKind('table')?.meaning).toMatch(/one table/)
    expect(sqlKind('sql')?.meaning).toMatch(/run against the database/)
    expect(sqlKind('')).toBeNull()
    expect(sqlKind('something-else')).toBeNull()
  })
})

describe('column profiles', () => {
  it('parses sample values kept as a JSON string, and keeps a plain value as one sample', () => {
    expect(parseSamples('["Rock", "Jazz", "Metal"]')).toEqual(['Rock', 'Jazz', 'Metal'])
    expect(parseSamples('[1, 2, null]')).toEqual(['1', '2'])
    expect(parseSamples('just one')).toEqual(['just one'])
    expect(parseSamples('[not json')).toEqual(['[not json'])
    expect(parseSamples(null)).toEqual([])
    expect(parseSamples(['a', 'b'])).toEqual(['a', 'b'])
  })

  it('looks columns up by their catalog IRIs, and refuses ids that are not plain', () => {
    const query = columnProfilesQuery(['acf66b10-367c-49f1-a924-78eebde5a64a', 'acf66b10-367c-49f1-a924-78eebde5a64a', 'x> } DROP ALL #'])
    expect(query).toContain(`<${columnIri('acf66b10-367c-49f1-a924-78eebde5a64a')}>`)
    expect(query).not.toContain('DROP')
    expect(query?.match(/urn:ao:catalog_column\/id=/g)).toHaveLength(1)
    expect(query).toMatch(/GRAPH \?g \{/)
    expect(columnProfilesQuery([])).toBeNull()
  })

  it('shapes rows into profiles by column id', () => {
    const rows = envelopeRows({
      rows: [{
        c: '<urn:ao:catalog_column/id=64acb853-574c-4e6f-ae9e-99aa8f692bc0>',
        dataType: '"NVARCHAR(120)"',
        nullable: `"true"^^<${XSD}boolean>`,
        unique: `"true"^^<${XSD}boolean>`,
        samples: '"[\\"Rock\\", \\"Jazz\\"]"',
      }],
    })
    expect(columnProfiles(rows).get('64acb853-574c-4e6f-ae9e-99aa8f692bc0')).toEqual({
      id: '64acb853-574c-4e6f-ae9e-99aa8f692bc0', dataType: 'NVARCHAR(120)', nullable: true, unique: true, samples: ['Rock', 'Jazz'],
    })
  })
})

describe('certification parts', () => {
  it('counts the name, the description and each attribute, as the engine does', () => {
    expect(certificationParts({ name_certified: true, description_certified: false }, [{ certified: true }, { certified: false }], [{ certified: false }])).toEqual({ certified: 2, total: 5 })
    expect(certificationParts({}, [], [])).toEqual({ certified: 0, total: 2 })
  })
})
