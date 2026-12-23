import { describe, expect, it } from 'vitest'
import { createGraphIndexes, graphIndexReady, type GraphDocumentEntry, type GraphFolderEntry } from '../graph-index.js'

const folder: GraphFolderEntry = { id: 'f', title: 'Marsh', kind: 'folder', parentId: null, order: 1, section: 'documents' }
const board: GraphDocumentEntry = { id: 'b', title: 'Transects', kind: 'document', documentKind: 'whiteboard', parentId: 'f', order: 2, textReadOnly: false, sourceFile: null }

describe('the graph index', () => {
  it('says what an id is, and whether it has been read at all', () => {
    const indexes = createGraphIndexes()
    const index = indexes.index('g')
    expect([index.ready, index.entry('b'), index.entries()]).toEqual([false, null, []])
    indexes.publish('g', [folder, board])
    expect([index.ready, index.entry('b'), index.entry('nothing')]).toEqual([true, board, null])
    expect(index.entries()).toEqual([folder, board])
    expect(indexes.index('g')).toBe(index)
    expect(indexes.acquire('g').index).toBe(index)
    expect(indexes.index('another').ready).toBe(false)
  })

  it('is read when the graph is empty', () => {
    const indexes = createGraphIndexes()
    indexes.publish('g', [])
    expect(indexes.index('g').ready).toBe(true)
  })

  it('has the new name when it says that something changed, and says nothing when nothing did', () => {
    const indexes = createGraphIndexes()
    const index = indexes.index('g')
    const heard: (string | undefined)[] = []
    const stop = index.subscribe(() => heard.push(index.entry('b')?.title))
    indexes.publish('g', [folder, board])
    const before = index.entries()
    indexes.publish('g', [{ ...folder }, { ...board }])
    expect(index.entries()).toBe(before)
    indexes.publish('g', [folder, { ...board, title: 'Transects, 2026' }])
    indexes.clear('g')
    stop()
    indexes.publish('g', [folder, board])
    expect(heard).toEqual(['Transects', 'Transects, 2026', undefined])
  })

  it('keeps following a graph that is left and opened again', () => {
    const indexes = createGraphIndexes()
    const index = indexes.index('g')
    indexes.publish('g', [folder])
    indexes.clear('g')
    expect([index.ready, index.entry('f')]).toEqual([false, null])
    indexes.publish('g', [folder])
    expect(index.entry('f')).toEqual(folder)
  })

  it('can be waited for, but not for ever', async () => {
    const indexes = createGraphIndexes()
    const index = indexes.index('g')
    expect(await graphIndexReady(index, 5)).toBe(false)
    const waiting = graphIndexReady(index, 5_000)
    indexes.publish('g', [])
    expect(await waiting).toBe(true)
    expect(await graphIndexReady(index, 0)).toBe(true)
  })
})
