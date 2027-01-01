import { describe, expect, it } from 'vitest'
import { graphIndexEntries, sidebarNodeOfEntry, sidebarSectionsFromEntries } from '../graph-index-rows.js'
import { sidebarSectionsFromRows, type SidebarRows } from '../sidebar-documents.js'

const rows: SidebarRows = {
  docs: [
    { id: 'note', label: 'Tides', parentId: 'deep', order: 2, createdAt: 1_780_000_000_000, readOnly: false, sourceFile: null },
    { id: 'board', label: 'Transects', parentId: 'marsh', order: 1, readOnly: false, sourceFile: null, documentKind: 'whiteboard' },
    { id: 'scan', label: 'Survey 1911', parentId: null, order: 3, readOnly: true, sourceFile: { mimeType: 'application/pdf', sizeBytes: 12 } },
    { id: 'orphan', label: '', parentId: 'gone', order: 4, readOnly: false, sourceFile: null },
    { id: 'tie-b', label: 'B', parentId: null, order: 9, readOnly: false, sourceFile: null },
    { id: 'tie-a', label: 'A', parentId: null, order: 9, readOnly: false, sourceFile: null },
  ],
  folders: [
    { id: 'deep', label: 'Deep', parentId: 'marsh', order: 5, section: 'documents' },
    { id: 'marsh', label: 'Marsh', parentId: null, order: 8, section: 'documents' },
    { id: 'photos', label: '', parentId: null, order: 1, section: 'artifacts' },
  ],
  artifacts: [
    { id: 'photo', label: 'Creek.png', parentId: 'photos', order: 1, mimeType: 'image/png', status: 'ready', fileType: null },
    { id: 'pending', label: '', parentId: 'marsh', order: 6, mimeType: 'application/octet-stream', status: 'processing' },
    { id: 'became-scan', label: 'survey.pdf', parentId: null, order: 1, mimeType: 'application/pdf', status: 'ready', ingestedDocumentId: 'scan' },
  ],
  tags: [{ name: 'tide', count: 3 }],
}

describe('the entries of a graph index', () => {
  const entries = graphIndexEntries(rows)

  it('are in the tree\'s order, folders before what is in them, and without a file that became a document', () => {
    expect(entries.map(({ id }) => id)).toEqual(['photos', 'photo', 'marsh', 'deep', 'note', 'board', 'pending', 'scan', 'orphan', 'tie-a', 'tie-b'])
  })

  it('keep what a reader asks for', () => {
    const entry = (id: string) => entries.find((candidate) => candidate.id === id)
    expect(entry('board')).toEqual({
      id: 'board', title: 'Transects', kind: 'document', documentKind: 'whiteboard', parentId: 'marsh', order: 1, textReadOnly: false, sourceFile: null,
    })
    expect(entry('scan')).toMatchObject({ documentKind: null, textReadOnly: true, sourceFile: { mimeType: 'application/pdf', sizeBytes: 12 } })
    expect(entry('photo')).toEqual({
      id: 'photo', title: 'Creek.png', kind: 'artifact', parentId: 'photos', order: 1, mimeType: 'image/png', fileType: null, status: 'ready',
    })
    // The names the tree gives what has none.
    expect([entry('orphan')?.title, entry('photos')?.title, entry('pending')?.title]).toEqual(['Untitled', 'Untitled Folder', 'pending'])
  })

  it.each([null, 'note', 'scan'])('make the sidebar that the rows made (open: %s)', (open) => {
    for (const expanded of [new Set<string>(), new Set(['marsh', 'photos'])]) {
      expect(sidebarSectionsFromEntries(entries, rows.tags, open, expanded)).toEqual(sidebarSectionsFromRows(rows, open, expanded))
    }
  })

  it('are a row again, for what still takes one', () => {
    expect(entries.filter(({ kind }) => kind === 'artifact').map(sidebarNodeOfEntry)).toMatchObject([
      { id: 'photo', label: 'Creek.png', kind: 'artifact', section: 'artifacts', badge: 'png' },
      { id: 'pending', kind: 'artifact', badge: 'processing' },
    ])
  })
})
