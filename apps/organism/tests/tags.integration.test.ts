/**
 * REAL INTEGRATION — tags are read from what gardend stores.
 *
 * gardend keeps a block's tags as one `doc:data-tags` JSON literal in that document's projection graph. The
 * three readers once asked the workspace graph for `doc:hasTag`, which gardend never wrote: the sidebar
 * counted nothing, every tag page was empty and `#` offered no used tag.
 */
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assembleEditorServices } from '@shrubbery/runtime'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { loadSidebarRows, loadSidebarTags } from '../src/cell/sidebar-documents.js'
import { loadTagLensBlocks } from '../src/cell/tag-lens.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'tagged'

describe('REAL INTEGRATION — tags', () => {
  let cell: GardendCell
  let contract: GardendContract

  beforeAll(async () => {
    if (!existsSync(GARDEN_BIN)) {
      throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test REQUIRES the real binary (set GARDEN_BIN).`)
    }
    cell = await spawnGardend({ readyTimeoutMs: 60_000 })
    contract = createGardendContract({
      transport: { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' },
    })
    await contract.mcp.toolsCall('create_graph', { graph_id: GRAPH, title: 'Tagged' })
    const bodies = [
      ['creek', 'Tidal creek', `<paragraph data-tags='["overview","tides"]'>The creek fills twice a day.</paragraph><paragraph data-tags='["todo"]'>Read the gauge.</paragraph><paragraph>Untagged.</paragraph>`],
      ['questions', 'Open questions', `<paragraph data-tags='["todo","Tides"]'>Why did the pannes widen?</paragraph><paragraph data-tags='["tide"]'>One tide only.</paragraph>`],
    ] as const
    for (const [documentId, title, content] of bodies) {
      await contract.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title })
      await contract.mcp.toolsCall('write_document', { graphId: GRAPH, documentId, content })
    }
  })
  afterAll(async () => { await cell?.kill() })

  const counts = [
    { name: 'overview', count: 1 },
    { name: 'tide', count: 1 },
    { name: 'tides', count: 2 },
    { name: 'todo', count: 2 },
  ]

  it('counts the blocks carrying each name for the sidebar', async () => {
    await expect.poll(() => loadSidebarTags(contract.rest, GRAPH), { timeout: 20_000 }).toEqual(counts)
    expect((await loadSidebarRows(contract.rest, GRAPH)).tags).toEqual(counts)
  })

  it('lists a tag’s blocks with their document title and text', async () => {
    const blocks = await loadTagLensBlocks(contract.rest, GRAPH, 'Todo')
    expect(blocks.map(({ documentId, documentTitle, text }) => ({ documentId, documentTitle, text }))
      .sort((a, b) => a.documentId.localeCompare(b.documentId))).toEqual([
      { documentId: 'creek', documentTitle: 'Tidal creek', text: 'Read the gauge.' },
      { documentId: 'questions', documentTitle: 'Open questions', text: 'Why did the pannes widen?' },
    ])
    expect(blocks.every(block => !!block.blockId)).toBe(true)
    // A whole name, not a prefix, and stored capitals still match.
    expect((await loadTagLensBlocks(contract.rest, GRAPH, 'tide')).map(block => block.text)).toEqual(['One tide only.'])
    expect((await loadTagLensBlocks(contract.rest, GRAPH, 'tides')).map(block => block.text).sort())
      .toEqual(['The creek fills twice a day.', 'Why did the pannes widen?'])
    expect(await loadTagLensBlocks(contract.rest, GRAPH, 'absent')).toEqual([])
  })

  it('reads the tags of a paragraph inside a table cell, which the editor writes them on', async () => {
    const graphId = 'nested'
    await contract.mcp.toolsCall('create_graph', { graph_id: graphId, title: 'Nested' })
    await contract.mcp.toolsCall('create_document', { graphId, documentId: 'zones', title: 'Zones' })
    await contract.mcp.toolsCall('write_document', {
      graphId,
      documentId: 'zones',
      // TipTap JSON, as the editor holds it: gardend's XML writer does not keep a table's nesting.
      tiptapJson: { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [
        { type: 'paragraph', attrs: { 'data-block-id': 'block-incell', 'data-tags': '["incell"]' }, content: [{ type: 'text', text: 'Daily' }] },
      ] }] }] }] },
    })
    await expect.poll(() => loadSidebarTags(contract.rest, graphId), { timeout: 20_000 }).toEqual([{ name: 'incell', count: 1 }])
    const [block] = await loadTagLensBlocks(contract.rest, graphId, 'incell')
    expect(block).toMatchObject({ documentId: 'zones', documentTitle: 'Zones', text: 'Daily' })
  })

  it('offers the used names to # autocomplete', async () => {
    const services = assembleEditorServices(
      contract.rest,
      contract.wire,
      () => ({ centerMode: 'document', graphId: GRAPH, documentId: 'creek' }),
    )
    expect((await services.tagSearch.suggest('ov')).map(item => item.name)).toEqual(['overview'])
    expect((await services.tagSearch.suggest('tid')).map(item => item.name).sort()).toEqual(['tide', 'tides'])
  })
})
