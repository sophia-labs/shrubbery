import { describe, it, expect } from 'vitest'
import {
  loadTagLensBlocks,
  loadTaskBlocks,
  tagLensBlockFromRow,
  tagLensBlocksSparql,
  type TagLensRest,
} from '../tag-lens.js'

describe('task projection', () => {
  it('keeps empty task text, verifies the source graph and skips duplicate and stale blocks', async () => {
    const row = (doc: string, id: string) => ({
      g: `<urn:mnemosyne:local:graph:g:projection:document:${doc}>`,
      block: `<urn:mnemosyne:local:document:${doc}#block-${id}>`,
      blockId: '"' + id + '"', checked: '"false"^^<http://www.w3.org/2001/XMLSchema#boolean>',
    })
    const rest = {
      async query(graph: string, query: string) {
        expect(graph).toBe('g')
        expect(query).toContain('doc:checked')
        expect(query).not.toContain('doc:data-tags')
        return { rows: [
          { ...row('d10', 'b'), checked: '"true"', text: '"Index cover"' },
          row('d2', 'a'), row('d2', 'a'),
          { ...row('d10', 'invalid'), checked: '"unknown"' },
          { ...row('d2', 'forged'), block: '<urn:mnemosyne:local:document:d10#block-forged>' },
          { ...row('d2', 'foreign'), g: '<urn:mnemosyne:local:graph:other:projection:document:d2>' },
          row('missing', 'c'), row('folder', 'd'),
        ] }
      },
    }
    const result = await loadTaskBlocks(rest, 'g', id => id === 'missing' ? null : {
      title: 'Exhibit ' + id.slice(1), kind: id === 'folder' ? 'folder' : 'document',
    })
    expect(result.map(block => [block.documentId, block.text, block.checked])).toEqual([
      ['d2', '', false], ['d10', 'Index cover', true],
    ])
  })
})

describe('tag lens projection', () => {
  it('builds a GRAPH-scoped tag-block query', () => {
    const sparql = tagLensBlocksSparql('graph-a', ' #Pragma')

    expect(sparql).toContain('GRAPH <urn:mnemosyne:local:graph:graph-a:projection:workspace>')
    expect(sparql).toContain('?block doc:data-tags ?tags .')
    expect(sparql).toContain('FILTER(CONTAINS(LCASE(STR(?tags)), "\\"pragma\\""))')
    expect(sparql).not.toContain('hasTag')
    expect(sparql).toContain('BIND(COALESCE(?flatBlockId, ?nodeBlockId, ?fragmentBlockId) AS ?blockId)')
    expect(sparql).toContain('ORDER BY DESC(?docUpdated) ?docUri ?order ?siblingOrder ?blockId')
  })

  it('parses local tree-materialized tag rows into tag lens blocks', () => {
    expect(
      tagLensBlockFromRow({
        block: '<urn:mnemosyne:local:document:doc-a#block-block-a>',
        docUri: '<urn:mnemosyne:local:document:doc-a>',
        blockId: '"block-a"',
        docTitle: '"Garden plan"',
        text: '"Tagged\\ntext"',
        type: '<http://mnemosyne.dev/doc#paragraph>',
        docUpdated: '"2026-06-23T00:00:00Z"',
      }),
    ).toEqual({
      id: 'doc-a:block-a',
      documentId: 'doc-a',
      documentTitle: 'Garden plan',
      blockId: 'block-a',
      text: 'Tagged\ntext',
      type: 'paragraph',
      updatedAt: '2026-06-23T00:00:00Z',
    })
  })

  it('shows gardend’s epoch-millisecond update time as a date', () => {
    const block = tagLensBlockFromRow({
      block: '<urn:mnemosyne:local:document:doc-a#block-block-a>',
      docUri: '<urn:mnemosyne:local:document:doc-a>',
      docUpdated: '"1797982080847"',
    })
    expect(block?.updatedAt).toContain('2026')
    expect(block?.updatedAt).not.toContain('1797982080847')
  })

  it('parses platform-style document URIs and fragment-derived block ids', () => {
    expect(
      tagLensBlockFromRow({
        block: '<urn:mnemosyne:user:u1:graph:g1:doc:doc-b#block-block-b>',
        docUri: '<urn:mnemosyne:user:u1:graph:g1:doc:doc-b>',
        docTitle: '"Platform doc"',
        text: '"Flat block"',
      }),
    ).toMatchObject({
      id: 'doc-b:block-b',
      documentId: 'doc-b',
      documentTitle: 'Platform doc',
      blockId: 'block-b',
      text: 'Flat block',
    })
  })

  it('loads, maps, and deduplicates row results from the live rest seam', async () => {
    const calls: Array<{ graphId: string; sparql: string }> = []
    const rest: TagLensRest = {
      async query(graphId, sparql) {
        calls.push({ graphId, sparql })
        return {
          rows: [
            {
              block: '<urn:mnemosyne:local:document:doc-a#block-block-a>',
              docUri: '<urn:mnemosyne:local:document:doc-a>',
              blockId: '"block-a"',
              docTitle: '"A"',
              text: '"Tagged"',
              tags: '"[\\"pragma\\"]"',
            },
            {
              block: '<urn:mnemosyne:local:document:doc-a#block-block-a>',
              docUri: '<urn:mnemosyne:local:document:doc-a>',
              blockId: '"block-a"',
              docTitle: '"A"',
              text: '"Tagged"',
              tags: '"[\\"pragma\\"]"',
            },
            // Passed the query's text prefilter, but the array does not hold the name.
            {
              block: '<urn:mnemosyne:local:document:doc-a#block-block-b>',
              docUri: '<urn:mnemosyne:local:document:doc-a>',
              blockId: '"block-b"',
              tags: '"not json \\"pragma\\""',
            },
          ],
        }
      },
    }

    const blocks = await loadTagLensBlocks(rest, 'graph-a', 'pragma')

    expect(calls).toEqual([
      { graphId: 'graph-a', sparql: tagLensBlocksSparql('graph-a', 'pragma') },
    ])
    expect(blocks).toEqual([
      {
        id: 'doc-a:block-a',
        documentId: 'doc-a',
        documentTitle: 'A',
        blockId: 'block-a',
        text: 'Tagged',
        type: null,
        updatedAt: null,
      },
    ])
  })
})
