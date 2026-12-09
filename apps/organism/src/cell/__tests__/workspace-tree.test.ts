/**
 * The tree's rows from a workspace Y.Doc, and which of the page's own intents are replayed on top: the pure
 * rules, on real Y.Docs. The tree against a real cell (the room, another writer, a graph past the pull's
 * capacity) is `tests/workspace-tree.integration.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import type { SourceOutboxRecord } from '@shrubbery/source'
import {
  APPLIED_INTENT_GRACE_MS,
  intentsNotInRoom,
  treeRowsFromWorkspace,
  treeRowsSignature,
} from '../workspace-tree.js'

function entry(fields: Record<string, unknown>): Y.Map<unknown> {
  const map = new Y.Map<unknown>()
  for (const [key, value] of Object.entries(fields)) map.set(key, value)
  return map
}

function workspace(build: (doc: Y.Doc) => void): Y.Doc {
  const doc = new Y.Doc()
  doc.transact(() => build(doc))
  return doc
}

function intent(
  operationId: string,
  status: SourceOutboxRecord['status'],
  operation: Record<string, unknown>,
  at: { readonly createdAt: number; readonly updatedAt?: number },
): SourceOutboxRecord {
  return {
    key: operationId,
    mirrorKey: 'user\u001fgraph',
    graphIncarnation: '11111111-1111-4111-8111-111111111111',
    operation: { operationId, ...operation } as SourceOutboxRecord['operation'],
    status,
    createdAt: at.createdAt,
    updatedAt: at.updatedAt ?? at.createdAt,
    attempts: 0,
  }
}

describe('the tree read from a workspace', () => {
  it('reads documents, folders and files with the cell\'s rules', () => {
    const doc = workspace(ws => {
      ws.getMap('folders').set('fld-a', entry({ name: 'Parts', order: 1 }))
      ws.getMap('folders').set('fld-files', entry({ name: 'Scans', section: 'artifacts', parentId: 'urn:mnemosyne:local:graph:g:folder:fld-a', order: 2 }))
      ws.getMap('documents').set('doc-b', entry({ title: 'Beta', order: 1796850409903, createdAt: 1796850409903, parentId: 'fld-a' }))
      ws.getMap('documents').set('doc-a', entry({ title: 'Alpha', order: 5, readOnly: true, documentKind: 'whiteboard', sf_originalFilename: 'alpha.pdf', sf_sizeBytes: 12 }))
      ws.getMap('documents').set('doc-untitled', entry({ order: 9 }))
      ws.getMap('artifacts').set('art-1', entry({ name: 'scan.pdf', order: 3, mimeType: 'application/pdf', ingestedDocId: 'doc-a' }))
      ws.getMap('artifacts').set('art-2', entry({ order: 4 }))
    })
    const rows = treeRowsFromWorkspace(doc)
    expect(rows.docs).toEqual([
      { id: 'doc-a', label: 'Alpha', parentId: null, order: 5, readOnly: true, sourceFile: { originalFilename: 'alpha.pdf', sizeBytes: 12 }, documentKind: 'whiteboard' },
      { id: 'doc-untitled', label: 'Untitled', parentId: null, order: 9, readOnly: false, sourceFile: null },
      // The workspace's own order, exact: the projection's float would have rounded it to 1796850500000.
      { id: 'doc-b', label: 'Beta', parentId: 'fld-a', order: 1796850409903, createdAt: 1796850409903, readOnly: false, sourceFile: null },
    ])
    expect(rows.folders).toEqual([
      { id: 'fld-a', label: 'Parts', parentId: null, order: 1, section: 'documents' },
      { id: 'fld-files', label: 'Scans', parentId: 'fld-a', order: 2, section: 'artifacts' },
    ])
    expect(rows.artifacts).toEqual([
      { id: 'art-1', label: 'scan.pdf', parentId: null, order: 3, mimeType: 'application/pdf', status: 'ready', fileType: null, ingestedDocumentId: 'doc-a' },
      { id: 'art-2', label: 'art-2', parentId: null, order: 4, mimeType: 'application/octet-stream', status: 'ready', fileType: null, ingestedDocumentId: null },
    ])
  })

  it('leaves out a trashed document, an id the cell projects no row for, and an entry that is no entity', () => {
    const doc = workspace(ws => {
      ws.getMap('documents').set('doc-kept', entry({ title: 'Kept', order: 1 }))
      ws.getMap('documents').set('doc-trashed', entry({ title: 'Trashed', order: 2, trashed: true }))
      ws.getMap('documents').set('doc with spaces', entry({ title: 'Not a local id', order: 3 }))
      ws.getMap('documents').set('doc-scalar', 'not a map')
    })
    expect(treeRowsFromWorkspace(doc).docs.map(row => row.id)).toEqual(['doc-kept'])
  })

  it('two workspaces draw the same tree exactly when their signatures are equal; a body write is no change', () => {
    const build = (ws: Y.Doc): void => {
      ws.getMap('documents').set('doc-a', entry({ title: 'Alpha', order: 1, updatedAt: 100 }))
    }
    const one = workspace(build)
    const other = workspace(build)
    expect(treeRowsSignature(treeRowsFromWorkspace(one))).toBe(treeRowsSignature(treeRowsFromWorkspace(other)))
    ;(other.getMap('documents').get('doc-a') as Y.Map<unknown>).set('updatedAt', 200)
    expect(treeRowsSignature(treeRowsFromWorkspace(one))).toBe(treeRowsSignature(treeRowsFromWorkspace(other)))
    ;(other.getMap('documents').get('doc-a') as Y.Map<unknown>).set('title', 'Alpha (renamed)')
    expect(treeRowsSignature(treeRowsFromWorkspace(one))).not.toBe(treeRowsSignature(treeRowsFromWorkspace(other)))
  })

  it('merging an older workspace into a newer one changes nothing (a replica cannot go back)', () => {
    const cell = workspace(ws => {
      ws.getMap('documents').set('doc-a', entry({ title: 'Alpha', order: 1 }))
    })
    const older = Y.encodeStateAsUpdate(cell)
    const page = new Y.Doc()
    Y.applyUpdate(page, older)
    cell.transact(() => {
      ;(cell.getMap('documents').get('doc-a') as Y.Map<unknown>).set('title', 'Alpha (renamed)')
      cell.getMap('documents').set('doc-new', entry({ title: 'Made later', order: 2 }))
    })
    Y.applyUpdate(page, Y.encodeStateAsUpdate(cell))
    const newer = treeRowsSignature(treeRowsFromWorkspace(page))
    Y.applyUpdate(page, older)
    expect(treeRowsSignature(treeRowsFromWorkspace(page))).toBe(newer)
    expect(treeRowsFromWorkspace(page).docs.map(row => row.label)).toEqual(['Alpha (renamed)', 'Made later'])
  })
})

describe('the page\'s own intents on top of the workspace', () => {
  const base = (): Y.Doc => workspace(ws => {
    ws.getMap('folders').set('fld-a', entry({ name: 'Parts', order: 1 }))
    ws.getMap('documents').set('doc-a', entry({ title: 'Alpha', order: 1 }))
  })
  const now = 1_800_000_000_000
  const inStep = { lastAuthorityUpdateAt: now - 60_000, synchronized: true, now }

  it('replays what the cell has not applied: a create, a rename, a move, a delete', () => {
    const outbox = [
      intent('op-1', 'pending', { kind: 'crdtCommand', commandKind: 'workspace.createDocument', documentId: 'doc-new', payload: { title: 'New', parentId: 'fld-a', order: 7 } }, { createdAt: now - 400 }),
      intent('op-2', 'accepted', { kind: 'crdtCommand', commandKind: 'workspace.updateDocument', documentId: 'doc-a', payload: { title: 'Alpha (mine)' } }, { createdAt: now - 300 }),
      intent('op-3', 'pending', { kind: 'crdtCommand', commandKind: 'workspace.createFolder', payload: { folderId: 'fld-new', name: 'Mine' } }, { createdAt: now - 200 }),
    ]
    const rows = treeRowsFromWorkspace(base(), outbox, inStep)
    expect(rows.docs.map(row => [row.id, row.label, row.parentId])).toEqual([
      ['doc-a', 'Alpha (mine)', null],
      ['doc-new', 'New', 'fld-a'],
    ])
    expect(rows.folders.map(row => row.id)).toContain('fld-new')
    const afterDelete = treeRowsFromWorkspace(base(), [
      ...outbox,
      intent('op-4', 'pending', { kind: 'crdtCommand', commandKind: 'workspace.deleteDocument', documentId: 'doc-a', payload: {} }, { createdAt: now - 100 }),
    ], inStep)
    expect(afterDelete.docs.map(row => row.id)).toEqual(['doc-new'])
  })

  it('does not replay a rejected or parked intent', () => {
    const outbox = [
      intent('op-1', 'rejected-stale', { kind: 'crdtCommand', commandKind: 'workspace.createDocument', documentId: 'doc-refused', payload: { title: 'Refused' } }, { createdAt: now - 400 }),
      intent('op-2', 'rejected-permanent', { kind: 'crdtCommand', commandKind: 'workspace.createDocument', documentId: 'doc-never', payload: { title: 'Never' } }, { createdAt: now - 300 }),
    ]
    expect(treeRowsFromWorkspace(base(), outbox, inStep).docs.map(row => row.id)).toEqual(['doc-a'])
  })

  it('an applied intent is replayed until the room next speaks, and not after', () => {
    const applied = intent('op-1', 'applied', { kind: 'crdtCommand', commandKind: 'workspace.createDocument', documentId: 'doc-mine', payload: { title: 'Mine' } }, { createdAt: now - 900, updatedAt: now - 500 })
    // The answer came first; the room's update is on its way.
    expect(intentsNotInRoom([applied], { lastAuthorityUpdateAt: now - 5000, synchronized: true, now })).toHaveLength(1)
    // The room has spoken since: the workspace is the word on it (another writer may have undone it).
    expect(intentsNotInRoom([applied], { lastAuthorityUpdateAt: now - 100, synchronized: true, now })).toHaveLength(0)
    // In step, and silent past the grace: the room's update had come before the answer.
    expect(intentsNotInRoom([applied], { lastAuthorityUpdateAt: now - 5000, synchronized: true, now: now - 500 + APPLIED_INTENT_GRACE_MS })).toHaveLength(0)
    // Not in step (the connection is down): the room cannot say, so the page's own change stays.
    expect(intentsNotInRoom([applied], { lastAuthorityUpdateAt: now - 5000, synchronized: false, now: now + 60_000 })).toHaveLength(1)
  })

  it('a years-old applied intent of a frozen copy is not replayed over a workspace that has spoken', () => {
    const old = intent('op-old', 'applied', { kind: 'crdtCommand', commandKind: 'workspace.updateDocument', documentId: 'doc-a', payload: { title: 'A title from last month' } }, { createdAt: now - 30 * 86_400_000 })
    expect(treeRowsFromWorkspace(base(), [old], inStep).docs.map(row => row.label)).toEqual(['Alpha'])
  })
})
