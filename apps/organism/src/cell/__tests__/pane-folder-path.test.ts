import { describe, expect, it } from 'vitest'
import { folderPathOf } from '../pane-folder-path.js'

const tree = new Map([
  ['doc', { label: 'Transect protocol', parentId: 'methods' }],
  ['methods', { label: 'Methods', parentId: 'field' }],
  ['field', { label: 'Field notes', parentId: null }],
  ['loose', { label: 'Open questions', parentId: null }],
  ['orphan', { label: 'Orphan', parentId: 'gone' }],
  ['a', { label: 'A', parentId: 'b' }],
  ['b', { label: 'B', parentId: 'a' }],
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
