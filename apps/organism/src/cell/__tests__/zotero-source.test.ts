import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GardendContract } from '../gardend-contract.js'
import {
  artifactIdFromZoteroKey,
  createZoteroGroundingWire,
  loadZoteroSource,
  materializeZoteroSource,
  materializedSourceArtifactId,
  normalizeIncomingWire,
  normalizeCitationSearchItem,
  normalizeZoteroAnnotation,
  normalizeZoteroItem,
  searchZoteroItems,
  zoteroKeyFromArtifactId,
} from '../zotero-source.js'

function contract(mode: 'local' | 'hosted' = 'local'): GardendContract {
  return {
    auth: {
      userId: () => 'local-user',
      token: () => 'zotero-token',
      isAuthenticated: () => true,
      whenReady: () => Promise.resolve(),
      onChange: () => () => {},
    },
    runtime: {
      mode: () => mode,
      isGateway: () => mode === 'hosted',
      graphBaseUrl: () => '/cell',
    },
  } as unknown as GardendContract
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('zotero source cell adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('derives deterministic artifact and Zotero keys', () => {
    expect(zoteroKeyFromArtifactId('zot-A1')).toBe('A1')
    expect(zoteroKeyFromArtifactId('A1')).toBe('A1')
    expect(artifactIdFromZoteroKey('A1')).toBe('zot-A1')
    expect(artifactIdFromZoteroKey('zot-A1')).toBe('zot-A1')
  })

  it('normalizes Garden Zotero item, annotation, and incoming wire shapes', () => {
    expect(normalizeZoteroItem({
      data: {
        key: 'A1',
        title: 'Situated Cognition',
        itemType: 'journalArticle',
        date: '1989-01-01',
        abstractNote: 'Learning is situated.',
        tags: [{ tag: 'Cognition' }, { tag: 'cognition' }, { tag: 'Practice' }],
      },
      meta: { creatorSummary: 'Brown et al.', parsedDate: '1989-02-01' },
    }, 'fallback')).toEqual({
      key: 'A1',
      title: 'Situated Cognition',
      label: null,
      itemType: 'journalArticle',
      creatorSummary: 'Brown et al.',
      year: '1989',
      abstractNote: 'Learning is situated.',
      tags: ['Cognition', 'Practice'],
    })
    expect(normalizeZoteroAnnotation({
      key: 'ann-1',
      kind: 'highlight',
      text: 'Knowledge is situated.',
      comment: 'Core claim',
      color: '#facc15',
      page: '42',
    })).toEqual({
      key: 'ann-1',
      kind: 'highlight',
      text: 'Knowledge is situated.',
      comment: 'Core claim',
      color: '#facc15',
      page: '42',
    })
    expect(normalizeIncomingWire({
      wire_id: 'wire-1',
      predicate_label: 'quotes from',
      other_document_id: 'doc-a',
      other_block_id: 'block-a',
      other_title: 'Reading Notes',
      other_snippet: 'Grounded claim.',
    })).toEqual({
      id: 'wire-1',
      predicateLabel: 'quotes from',
      otherDocumentId: 'doc-a',
      otherBlockId: 'block-a',
      otherTitle: 'Reading Notes',
      otherSnippet: 'Grounded claim.',
    })
  })

  it('loads source item, incoming wires, and annotations from the cell routes', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const path = String(url)
      calls.push(path)
      if (path.endsWith('/zotero/items/A1')) {
        return jsonResponse({ data: { key: 'A1', title: 'Situated Cognition' }, meta: { creatorSummary: 'Brown et al.' } })
      }
      if (path.endsWith('/wires/graph-a/artifact/zot-A1/incoming')) {
        return jsonResponse([{ id: 'wire-1', predicateLabel: 'quotes from', otherDocumentId: 'doc-a' }])
      }
      if (path.endsWith('/zotero/graph-a/sources/A1/annotations')) {
        return jsonResponse([{ key: 'ann-1', kind: 'highlight', text: 'Knowledge is situated.' }])
      }
      return jsonResponse({ detail: 'not found' }, 404)
    }))

    const read = await loadZoteroSource(contract('hosted'), 'graph-a', 'zot-A1')

    expect(calls).toEqual([
      '/cell/zotero/items/A1',
      '/cell/wires/graph-a/artifact/zot-A1/incoming',
      '/cell/zotero/graph-a/sources/A1/annotations',
    ])
    expect(read.error).toBeNull()
    expect(read.item).toMatchObject({ key: 'A1', title: 'Situated Cognition', creatorSummary: 'Brown et al.' })
    expect(read.incomingWires).toEqual([{
      id: 'wire-1',
      predicateLabel: 'quotes from',
      otherDocumentId: 'doc-a',
      otherBlockId: null,
      otherTitle: null,
      otherSnippet: null,
    }])
    expect(read.annotations).toEqual([{ key: 'ann-1', kind: 'highlight', text: 'Knowledge is situated.', comment: null, color: null, page: null }])
  })

  it('materializes a source through the idempotent Zotero source route', async () => {
    const fetchSpy = vi.fn(async () => jsonResponse({ artifactId: 'zot-A1' }))
    vi.stubGlobal('fetch', fetchSpy)

    await materializeZoteroSource(contract('hosted'), 'graph-a', 'A1')

    expect(fetchSpy).toHaveBeenCalledWith('/cell/zotero/graph-a/sources', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ key: 'A1' }),
    }))
    expect(materializedSourceArtifactId({ artifactId: 'zot-A1' }, 'A1')).toBe('zot-A1')
  })

  it.each(['local', 'hosted'] as const)('searches %s Zotero citation rows with mode-correct identity', async mode => {
    expect(normalizeCitationSearchItem({
      key: 'A1',
      title: 'Situated Cognition',
      citation: 'Brown et al. (1989)',
      item_type: 'journalArticle',
      creator_summary: 'Brown et al.',
      year: '1989',
    })).toEqual({
      key: 'A1',
      title: 'Situated Cognition',
      citation: 'Brown et al. (1989)',
      itemType: 'journalArticle',
      creatorSummary: 'Brown et al.',
      year: '1989',
    })
    const fetchSpy = vi.fn<typeof globalThis.fetch>(async (_input, init) => {
      const headers = new Headers(init?.headers)
      expect(headers.get('Authorization')).toBe('Bearer zotero-token')
      expect(headers.get('X-User-ID')).toBe(mode === 'local' ? 'local-user' : null)
      return jsonResponse([{ key: 'A1', title: 'Situated Cognition' }])
    })
    vi.stubGlobal('fetch', fetchSpy)

    const items = await searchZoteroItems(contract(mode), 'graph-a', 'situated', 7)

    const base = mode === 'local' ? '/cell/services/zotero' : '/cell/zotero/graph-a'
    expect(fetchSpy).toHaveBeenCalledWith(base + '/search?q=situated&limit=7', expect.objectContaining({
      cache: 'no-store',
    }))
    expect(items).toEqual([{ key: 'A1', title: 'Situated Cognition', citation: null, itemType: null, creatorSummary: null, year: null }])
  })

  it('creates an artifact-target grounding wire through the cell wire route', async () => {
    const fetchSpy = vi.fn(async () => jsonResponse({ id: 'wire-1' }))
    vi.stubGlobal('fetch', fetchSpy)

    await createZoteroGroundingWire(contract('hosted'), 'graph-a', {
      sourceDocumentId: 'daily-note-2026-06-23',
      sourceBlockId: 'block-a',
      targetArtifactId: 'zot-A1',
    })

    expect(fetchSpy).toHaveBeenCalledWith('/cell/wires/graph-a/document/daily-note-2026-06-23', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        source_block_id: 'block-a',
        target_kind: 'artifact',
        target_graph_id: 'graph-a',
        target_artifact_id: 'zot-A1',
        predicate: 'http://mnemosyne.ai/vocab#citesEvidence',
        bidirectional: false,
      }),
    }))
  })

  it('uses the local service for notes and real document links for backlinks', async () => {
    const cell = { ...contract(), rawMcp: { callTool: vi.fn().mockResolvedValue({}) }, mcp: { callTool: vi.fn().mockResolvedValue({ wires: [
      { id: 'w1', sourceDocumentId: 'a', sourceTitle: 'Journal', predicateUri: 'http://mnemosyne.ai/vocab#citesEvidence' },
    ] }) } }
    vi.stubGlobal('fetch', vi.fn(async url => jsonResponse(url.endsWith('/annotations')
      ? { notes: [{ key: 'TEST2222', text: 'Hello' }], pdfs: [{ key: 'TEST3333', title: 'Paper' }] }
      : { key: 'TEST1111', data: { title: 'Example' } })))
    const result = await loadZoteroSource(cell, 'g', 'zot-TEST1111')
    expect(result.item?.localPdfs?.[0]?.key).toBe('TEST3333')
    expect(result.annotations[0]?.text).toBe('Hello')
    expect(result.incomingWires[0]?.otherTitle).toBe('Journal')
    await createZoteroGroundingWire(cell, 'g', { sourceDocumentId: 'a', targetArtifactId: 'zot-TEST1111' })
    expect(cell.mcp.callTool.mock.calls.map(c => c[0])).toEqual(['get_wires', 'get_wires'])
  })

  it('creates a snapshot once and fails closed on an unrelated document', async () => {
    const callTool = vi.fn().mockRejectedValueOnce(new Error('document not found: zot-TEST1111'))
      .mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ content: 'Zotero item TEST1111' })
      .mockResolvedValueOnce({ content: 'Another document' })
    const cell = { ...contract(), mcp: { callTool } }
    const get = vi.fn(async () => jsonResponse({ key: 'TEST1111', data: { title: 'X'.repeat(86) + ' two', DOI: '10.123/a' } }))
    vi.stubGlobal('fetch', get)
    const cite = () => materializeZoteroSource(cell, 'g', 'TEST1111')
    await cite()
    await cite()
    await expect(cite()).rejects.toThrow('different document')
    expect(callTool.mock.calls[1][1].title).toBe('Zotero · ' + 'X'.repeat(86))
    expect(get).toHaveBeenCalledTimes(1)
    expect(callTool.mock.calls.map(c => c[0])).toEqual(['read_document','create_document_once','read_document','read_document'])
  })

  it('waits for a newly created daily note and paragraph, then grounds exactly once', async () => {
    const raw = vi.fn().mockRejectedValueOnce(new Error('document not found: daily'))
      .mockRejectedValueOnce(new Error('block b1 not found in document daily')).mockResolvedValueOnce({})
    const callTool = vi.fn().mockResolvedValueOnce({ wires: [] }).mockResolvedValueOnce({ success: true })
    const cell = { ...contract(), rawMcp: { callTool: raw }, mcp: { callTool } }
    await createZoteroGroundingWire(cell, 'g', {
      sourceDocumentId: 'daily', sourceBlockId: 'b1', targetArtifactId: 'zot-TEST1111',
      predicate: 'http://mnemosyne.ai/vocab#quotesFrom',
    })
    expect(raw.mock.calls.map(c => c[0])).toEqual(['get_block', 'get_block', 'get_block'])
    expect(callTool.mock.calls.map(c => c[0])).toEqual(['get_wires', 'create_wires'])
    expect(callTool.mock.calls[1][1].wires[0].sourceBlockId).toBe('b1')
  })
})
