import { describe, expect, it } from 'vitest'
import { folderPathOf } from '../pane-folder-path.js'

const tree = new Map([
  ['doc', { title: 'Transect protocol', parentId: 'methods' }],
  ['methods', { title: 'Methods', parentId: 'field' }],
  ['field', { title: 'Field notes', parentId: null }],
  ['loose', { title: 'Open questions', parentId: null }],
  ['orphan', { title: 'Orphan', parentId: 'gone' }],
  ['a', { title: 'A', parentId: 'b' }],
  ['b', { title: 'B', parentId: 'a' }],
])
const lookup = (id: string) => tree.get(id) ?? null

describe('folderPathOf', () => {
  it('lists the folders outermost first', () => {
    expect(folderPathOf('doc', lookup).map((folder) => folder.label)).toEqual(['Field notes', 'Methods'])
  })

  it('is empty at the top, and says nothing about a folder the tree does not have', () => {
    expect(folderPathOf('loose', lookup)).toEqual([])
    expect(folderPathOf('orphan', lookup)).toEqual([])
    expect(folderPathOf('unknown', lookup)).toEqual([])
  })

  it('stops on a loop', () => {
    expect(folderPathOf('a', lookup).map((folder) => folder.id)).toEqual(['b'])
  })
})
