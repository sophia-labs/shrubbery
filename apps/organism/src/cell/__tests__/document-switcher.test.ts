import { describe, expect, it } from 'vitest'
import { CommandRegistryImpl, type CommandContext } from '@shrubbery/nucleus'
import {
  DocumentSearchRecall,
  documentSwitcherBlockItemsFromRows,
  documentSwitcherBlocksSparql,
  documentSwitcherActionRows,
  documentSwitcherDocumentsFromEntries,
  documentSwitcherItems,
  documentSwitcherMethod,
  findUnlinkedReferences,
  groupDocumentSwitcherResults,
  documentSwitcherSalienceNudgesFromRows,
  documentSwitcherSalienceSparql,
  loadDocumentSwitcherBlocks,
  reciprocalRankFuseDocumentSwitcherBlocks,
  withDocumentSwitcherSalienceNudge,
} from '../document-switcher.js'
import { graphIndexEntries } from '../graph-index-rows.js'
import type { MnDocumentSwitcherBlockItem } from '@shrubbery/components'

describe('on-demand mentions', () => {
  it('keeps distinct mentions in a linked source, skipping itself, missing and already-linked blocks', async () => {
    const row = (docId: string, blockId: string, text = 'See Willow (B).') => ({ docId, blockId, text })
    const rows = [row('page', 'self'), row('missing', 'ghost'), row('source', 'linked'),
      row('source', 'literal', 'See [[Willow (B)]].'), row('source', 'one', 'Look at WILLOW (B) today.'),
      row('source', 'two'), row('source', 'regex', 'See Willow B.')]
    const found = await findUnlinkedReferences({ async query(graphId, query) {
      expect(graphId).toBe('garden')
      expect(query).toContain('willow (b)')
      return { rows }
    } }, 'garden', 'page', 'Willow (B)', id => id === 'missing' ? null : id, [
      { otherGraphId: 'garden', otherDocumentId: 'source', otherBlockId: 'linked' },
      { otherGraphId: 'another', otherDocumentId: 'source', otherBlockId: 'one' },
    ])
    expect(found.limited).toBe(false)
    expect(found.rows.map(item => item.blockId).sort()).toEqual(['one', 'two'])
    expect(found.rows.find(item => item.blockId === 'one')).toMatchObject({
      before: 'Look at ', match: 'WILLOW (B)', after: ' today.',
    })
  })
  it('preserves the block ID, clips a long preview and indicates the display cap', async () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      docId: 'd', blockId: 'item' + i, text: 'a'.repeat(150) + 'Willow' + 'b'.repeat(200),
    }))
    const found = await findUnlinkedReferences({ async query() { return { rows } } },
      'garden', 'page', 'Willow', () => 'Document', [])
    expect(found.limited).toBe(true)
    expect(found.rows).toHaveLength(20)
    expect(found.rows[0].blockId).toMatch(/^item/)
    expect(found.rows[0].before.startsWith('…')).toBe(true)
    expect(found.rows[0].after.endsWith('…')).toBe(true)
  })
})

const ctx: CommandContext = {
  selection: null,
  graphId: 'graph-a',
  documentId: 'doc-open',
  rightPanelMode: 'none',
  posture: 'application',
}

const doc = (id: string, label: string, parentId: string | null, order: number) => ({ id, label, parentId, order, readOnly: false, sourceFile: null })
const entries = graphIndexEntries({
  docs: [doc('doc-root', 'Root Doc', null, 3), doc('doc-alpha', 'Alpha Notes', 'folder-research', 1), doc('doc-beta', 'Beta Plan', 'folder-deep', 1)],
  folders: [
    { id: 'folder-research', label: 'Research', parentId: null, order: 1, section: 'documents' },
    { id: 'folder-deep', label: 'Deep', parentId: 'folder-research', order: 2, section: 'documents' },
  ],
  artifacts: [{ id: 'artifact-a', label: 'Image', parentId: null, order: 1, mimeType: 'image/png', status: 'ready' }],
})

describe('cancelled document search', () => {
  it('recalls a query in the same session and clears it after acceptance or clearing the input', () => {
    const memory = new DocumentSearchRecall()
    const session = {}
    expect(memory.begin(session, 'a', true)).toBe('')
    memory.finish(session, 'a', 'Draft notes')
    expect(memory.begin(session, 'a', true)).toBe('Draft notes')
    memory.finish(session, 'a', '')
    expect(memory.begin(session, 'a', true)).toBe('')
    memory.finish(session, 'a', '   ')
    expect(memory.begin(session, 'a', true)).toBe('')
  })

  it('drops the previous query when a graph, session or picker context changes', () => {
    const first = {}
    const second = {}
    for (const [session, graph, eligible] of [[first, 'b', true], [second, 'a', true], [first, 'a', false], [null, 'a', true]] as const) {
      const memory = new DocumentSearchRecall()
      memory.begin(first, 'a', true)
      memory.finish(first, 'a', 'Draft notes')
      expect(memory.begin(session, graph, eligible)).toBe('')
      expect(memory.begin(first, 'a', true)).toBe('')
    }
  })

  it('cannot save a query after switching graph or when opening a targeted picker', () => {
    const memory = new DocumentSearchRecall()
    const session = {}
    memory.begin(session, 'a', true)
    memory.finish(session, 'b', 'Draft notes')
    expect(memory.begin(session, 'b', true)).toBe('')
    memory.begin(session, 'b', false)
    memory.finish(session, 'b', 'Some target')
    expect(memory.begin(session, 'b', true)).toBe('')
  })
})

describe('document switcher results', () => {
  const block = (documentId: string, blockId: string): MnDocumentSwitcherBlockItem => ({
    kind: 'block', id: `${documentId}:${blockId}`, documentId, blockId, label: documentId,
  })

  it('puts a name match first with its passages under it, and keeps each other document together', () => {
    const names = [{ kind: 'document' as const, id: 'marsh', documentId: 'marsh', label: 'Salt Marsh' }]
    const grouped = groupDocumentSwitcherResults(names, [block('essay', '1'), block('marsh', '2'), block('log', '3'), block('essay', '4'), block('marsh', '5')])
    expect(grouped.map(item => item.id)).toEqual(['marsh', 'marsh:2', 'marsh:5', 'essay:1', 'essay:4', 'log:3'])
  })

  it('lists the same words of one document once', () => {
    const cell = { ...block('marsh', '1'), snippet: 'Low marsh' }
    const inner = { ...block('marsh', '2'), snippet: 'Low marsh ' }
    const elsewhere = { ...block('log', '3'), snippet: 'Low marsh' }
    expect(groupDocumentSwitcherResults([], [cell, inner, elsewhere]).map(item => item.id)).toEqual(['marsh:1', 'log:3'])
  })

  it('claims similar spellings only when the local index answered', () => {
    expect(documentSwitcherMethod('all', true)).toBe('Matching words and spellings')
    expect(documentSwitcherMethod('blocks', false)).toBe('Matching the exact text')
    expect(documentSwitcherMethod('documents', true)).toBe('Matching document names')
    expect(documentSwitcherMethod('actions', true)).toBe('')
  })
})

describe('document switcher shell projection', () => {
  it('preserves the default locale sort and stable case ties for document names', () => {
    const rows = ['Memo 2', 'memo 2', 'Memo 10', 'Ärende', 'Brief'].map((label, i) => ({
      kind: 'document' as const, id: String(i), label,
    }))
    const expected = [...rows].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
    expect(documentSwitcherItems(rows, '', 'all', 'smart').map(row => row.id)).toEqual(expected.map(row => row.id))
    expect(documentSwitcherItems(rows, 'me', 'documents', 'alphabetical').map(row => row.id))
      .toEqual(expected.filter(row => row.label.toLowerCase().startsWith('me')).map(row => row.id))
  })

  it('lists the documents of the graph index with graph ids and folder paths', () => {
    expect(documentSwitcherDocumentsFromEntries(entries, 'graph-a')).toEqual([
      {
        kind: 'document',
        id: 'doc-beta',
        documentId: 'doc-beta',
        graphId: 'graph-a',
        label: 'Beta Plan',
        path: 'Research / Deep',
        readOnly: false,
      },
      {
        kind: 'document',
        id: 'doc-alpha',
        documentId: 'doc-alpha',
        graphId: 'graph-a',
        label: 'Alpha Notes',
        path: 'Research',
        readOnly: false,
      },
      {
        kind: 'document',
        id: 'doc-root',
        documentId: 'doc-root',
        graphId: 'graph-a',
        label: 'Root Doc',
        path: null,
        readOnly: false,
      },
    ])
  })

  it('does not take a document for a folder', () => {
    const filed = graphIndexEntries({ docs: [doc('essay', 'Essay', null, 1), doc('draft', 'Draft', 'essay', 2)], folders: [], artifacts: [] })
    expect(filed.find(({ id }) => id === 'draft')?.parentId).toBe('essay')
    expect(documentSwitcherDocumentsFromEntries(filed, 'graph-a').map(({ id, path }) => [id, path])).toEqual([['essay', null], ['draft', null]])
  })

  it('filters and sorts document switcher items without inventing block rows synchronously', () => {
    const docs = documentSwitcherDocumentsFromEntries(entries, 'graph-a')

    expect(documentSwitcherItems(docs, 'plan', 'all', 'smart').map((item) => item.id)).toEqual(['doc-beta'])
    expect(documentSwitcherItems(docs, 'research', 'documents', 'smart').map((item) => item.id)).toEqual([
      'doc-alpha',
      'doc-beta',
    ])
    expect(documentSwitcherItems(docs, 'alpha notes', 'all', 'exact').map((item) => item.id)).toEqual(['doc-alpha'])
    expect(documentSwitcherItems(docs, '', 'blocks', 'smart')).toEqual([])
    expect(documentSwitcherItems(docs, '', 'actions', 'smart')).toEqual([])
  })

  it('projects graph-scoped block rows into switcher block items', async () => {
    const rows = [
      {
        block: '<urn:mnemosyne:local:document:doc-beta#block-block-plan>',
        docId: '"doc-beta"',
        blockId: '"block-plan"',
        text: '"Launch plan and invoice workflow"',
        type: '<http://mnemosyne.dev/doc#Paragraph>',
      },
      {
        block: '<urn:mnemosyne:local:document:doc-alpha#block-block-heading>',
        docId: '"doc-alpha"',
        blockId: '"block-heading"',
        text: '"Invoice architecture"',
        type: '<http://mnemosyne.dev/doc#Heading>',
      },
    ]
    const titles = new Map([
      ['doc-alpha', 'Alpha Notes'],
      ['doc-beta', 'Beta Plan'],
    ])
    const resolveTitle = (documentId: string) => titles.get(documentId) ?? null

    const projected = documentSwitcherBlockItemsFromRows(rows, 'graph-a', 'invoice', 'smart', resolveTitle)
    expect(projected.map((item) => item.id)).toEqual(['doc-alpha:block-heading', 'doc-beta:block-plan'])
    expect(projected.map((item) => item.label)).toEqual(['Alpha Notes', 'Beta Plan'])
    expect(projected.map((item) => item.path)).toEqual(['Alpha Notes / Heading', 'Beta Plan / Paragraph'])
    expect(projected.map((item) => item.matchSource)).toEqual(['lexical', 'lexical'])
    // Continuous relevance: a prefix hit at offset 0 in a short heading beats
    // a mid-paragraph substring hit — no more tier ties collapsing to a-z.
    expect(projected[0]!.score!).toBeGreaterThan(projected[1]!.score!)
    expect(projected[0]!.compositeScore).toBe(projected[0]!.score)

    const sparql = documentSwitcherBlocksSparql('graph-a', 'invoice')
    expect(sparql).toContain('urn:mnemosyne:local:graph:graph-a:projection:document:')
    expect(sparql).toContain('doc:textContent')
    expect(sparql).toContain('FILTER NOT EXISTS { ?owner doc:childNode ?block ; a doc:ListItem ; doc:textContent ?text . ?block a doc:Paragraph . }')
    expect(sparql).not.toContain('projection:workspace')

    const calls: Array<{ graphId: string; sparql: string }> = []
    const loaded = await loadDocumentSwitcherBlocks(
      {
        async query(graphId, query) {
          calls.push({ graphId, sparql: query })
          return { rows }
        },
      },
      'graph-a',
      'invoice',
      'smart',
      resolveTitle,
    )
    expect(calls).toHaveLength(1)
    expect(loaded.items.map((item) => item.id)).toEqual(['doc-alpha:block-heading', 'doc-beta:block-plan'])
    expect(loaded.scanLimitReached).toBe(false)

    expect(await loadDocumentSwitcherBlocks({ async query() { throw new Error('should not query') } }, 'graph-a', 'i', 'smart'))
      .toEqual({ items: [], scanLimitReached: false })
  })

  it('tracks a full block scan before duplicate rows are collapsed', async () => {
    const row = { docId: 'doc-alpha', blockId: 'b1', text: 'Cobalt registration mark' }
    const loaded = await loadDocumentSwitcherBlocks({
      async query(_, sparql) {
        expect(sparql).toContain('LIMIT 200')
        return { rows: Array(200).fill(row) }
      },
    }, 'graph-a', 'cobalt', 'smart')
    expect(loaded.items).toHaveLength(1)
    expect(loaded.scanLimitReached).toBe(true)
  })

  it('fuses lexical and semantic ranks with RRF, nudging smart by salience', () => {
    const mk = (
      id: string,
      score: number,
      matchSource: MnDocumentSwitcherBlockItem['matchSource'] = 'lexical',
    ): MnDocumentSwitcherBlockItem => {
      const [documentId, blockId] = id.split(':') as [string, string]
      return {
        kind: 'block',
        id,
        documentId,
        blockId,
        graphId: 'graph-a',
        label: id,
        snippet: '',
        path: null,
        matchSource,
        score,
      }
    }
    const lexical = [mk('doc-a:block-b1', 90), mk('doc-b:block-b2', 80), mk('doc-c:block-b3', 70)]
    const semantic = [
      mk('doc-c:block-b3', 0.9, 'semantic'),
      mk('doc-a:block-b1', 0.8, 'semantic'),
      mk('doc-d:block-b4', 0.7, 'semantic'),
    ]

    const fused = reciprocalRankFuseDocumentSwitcherBlocks(lexical, semantic)
    // b1: lex rank 0 + sem rank 1. b3: lex rank 2 + sem rank 0. b1 wins by a hair.
    expect(fused.map((item) => item.id)).toEqual([
      'doc-a:block-b1',
      'doc-c:block-b3',
      'doc-b:block-b2',
      'doc-d:block-b4',
    ])
    expect(fused[0]!.matchSource).toBe('both')
    expect(fused[1]!.matchSource).toBe('both')
    expect(fused[2]!.matchSource).toBe('lexical')
    expect(fused[3]!.matchSource).toBe('semantic')
    expect(fused[0]!.score!).toBeCloseTo(1 / 61 + 1 / 62, 6)

    // exact: salience changes nothing.
    const nudges = new Map([['doc-c:block-b3', { importance: 100, valence: null }]])
    expect(withDocumentSwitcherSalienceNudge(fused, nudges, 'exact').map((item) => item.id)).toEqual(
      fused.map((item) => item.id),
    )
    // smart: the bounded nudge (capped at 0.006) lifts the valuated block above the tie.
    const smart = withDocumentSwitcherSalienceNudge(fused, nudges, 'smart')
    expect(smart[0]!.id).toBe('doc-c:block-b3')
    expect(smart[0]!.compositeScore!).toBeCloseTo(1 / 63 + 1 / 61 + 0.006, 6)

    // salience rows: target IRIs parse back into docId:blockId keys.
    const salienceSparql = documentSwitcherSalienceSparql('graph-a', [
      { documentId: 'doc-c', blockId: 'block-b3' },
      { documentId: 'doc-e', blockId: 'b5' },
    ])
    expect(salienceSparql).toContain(':projection:salience')
    expect(salienceSparql).toContain('<urn:mnemosyne:local:document:doc-c#block-block-b3>')
    expect(salienceSparql).toContain('<urn:mnemosyne:local:document:doc-e#block-block-b5>')
    const parsed = documentSwitcherSalienceNudgesFromRows([
      {
        target: '<urn:mnemosyne:local:document:doc-c#block-block-b3>',
        imp: '"3"^^<http://www.w3.org/2001/XMLSchema#float>',
        val: '"-1"^^<http://www.w3.org/2001/XMLSchema#float>',
      },
    ])
    expect(parsed.get('doc-c:block-b3')).toEqual({ importance: 3, valence: -1 })
  })

  it('projects palette commands into action rows through the command registry', () => {
    const registry = new CommandRegistryImpl()
    registry.register([
      {
        id: 'panel.toggle.chat',
        label: 'Toggle Chat Panel',
        category: 'View',
        icon: 'message-circle',
        shortcut: 'Mod+Shift+C',
        keywords: ['assistant'],
        surfaces: ['palette'],
        run: () => {},
      },
      {
        id: 'document.history',
        label: 'Open Version History',
        category: 'Document',
        icon: 'clock',
        keywords: ['snapshots'],
        surfaces: ['palette'],
        run: () => {},
      },
      {
        id: 'hidden.context',
        label: 'Hidden Context Command',
        category: 'Hidden',
        surfaces: ['context'],
        run: () => {},
      },
    ])

    expect(documentSwitcherActionRows(registry, 'assistant', ctx)).toEqual([
      {
        id: 'panel.toggle.chat',
        label: 'Toggle Chat Panel',
        category: 'View',
        icon: 'message-circle',
        shortcut: 'Mod+Shift+C',
        disabled: false,
      },
    ])
    expect(documentSwitcherActionRows(registry, '', ctx).map((action) => action.id)).toEqual([
      'panel.toggle.chat',
      'document.history',
    ])
  })
})
