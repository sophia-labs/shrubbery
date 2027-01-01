import { describe, expect, it } from 'vitest'
import { tellLeftOut } from '../graph-archive-left-out.js'

const manifest = (graphs: Record<string, number>, files: string[], memories = 0): Record<string, unknown> => ({
  carried: { memories },
  left_out: {
    restore_points: 0,
    other_graph_files: files,
    reserved_graphs: Object.fromEntries(Object.entries(graphs).map(([name, statements]) => [name, { graphs: 1, statements }])),
  },
})

describe('what an archive leaves out', () => {
  it('has nothing to say of what an import makes again and of the engine’s own files', () => {
    expect(tellLeftOut(manifest({ main: 4, 'projection:document': 23, 'projection:semantic': 9, 'projection:song': 0 },
      ['.graph-record-lock', '.history-locks', 'LOCK', 'indexes', 'source-sync', 'artifact-text-operations', 'document-create-once', 'pending-uploads']), 'export'))
      .toEqual({ losses: [], notes: [] })
  })

  it('calls a graph or a folder nobody has sorted lost, and names it', () => {
    expect(tellLeftOut(manifest({ 'projection:grafts': 5, constructor: 2 }, ['grafts', 'toString']), 'export').losses).toEqual([
      '7 statements of records filed in this graph (grafts, constructor) are not in the archive, and importing does not bring them back.',
      'The archive also leaves out these engine folders: grafts, toString.',
    ])
  })

  it('names the files of agents and of filed records only where nothing else tells of them', () => {
    const files = ['emporium', 'ledger', 'narrative', 'values']
    expect(tellLeftOut(manifest({}, files), 'export').losses).toEqual(['The archive also leaves out these engine folders: emporium, ledger, narrative, values.'])
    expect(tellLeftOut(manifest({ 'projection:song': 27 }, files), 'export').losses)
      .toEqual(['27 statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.'])
    expect(tellLeftOut(manifest({ 'ledger:fold': 3 }, ['ledger']), 'export').losses)
      .toEqual(['3 statements of records filed in this graph (ledger:fold) are not in the archive, and importing does not bring them back.'])
  })
})
