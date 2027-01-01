/**
 * The Version history leaf's resource. The leaf itself is tested where there is an engine to keep versions:
 * apps/organism/tests/document-history.integration.test.ts and apps/organism/scripts/leaf-gardend-browser.mts.
 */
import { describe, expect, it } from 'vitest'
import type { ResourceLocator } from '@shrubbery/nucleus/layout'
import { EditorRoomPool } from '../../../collab/editor-room-pool.js'
import { createDocumentHistoryService } from '../../../editor-services/document-history-service.js'
import { createDocumentSnapshotService } from '../../../editor-services/document-snapshot-service.js'
import { InProcessCrdtBackend } from '../../../harness/in-process-crdt-backend.js'
import { createDocHistoryResourceAdapter } from '../doc-history-face.js'
import { createHojaDocumentResourceAdapter } from '../hoja-document-face.js'

const creek: ResourceLocator = { kind: 'document', graphId: 'g1', documentId: 'creek' }

describe('the resource of doc.history', () => {
  it('shares the editor\'s room under its own attachment, reads nothing until it is mounted, and lets the room go', async () => {
    const pool = new EditorRoomPool(new InProcessCrdtBackend())
    const editor = createHojaDocumentResourceAdapter(pool)
    const unreachable = (): never => { throw new Error('there is no engine here') }
    const history = createDocHistoryResourceAdapter({
      pool,
      history: createDocumentHistoryService({
        snapshots: createDocumentSnapshotService({ resolveBaseUrl: unreachable, headers: unreachable }),
        tools: { callTool: unreachable },
      }),
      canChange: unreachable,
    })
    expect(history.accepts({ kind: 'query', graphId: 'g', queryId: 'q' })).toBe(false)
    const editorRoom = await editor.load(creek)
    const historyRoom = await history.load(creek)
    expect(historyRoom.room.provider.doc).toBe(editorRoom.provider.doc)
    expect(pool.snapshot().rooms.map(({ refCount }) => refCount)).toEqual([2])
    editor.dispose(editorRoom, 'editor')
    expect(pool.snapshot().rooms.map(({ refCount }) => refCount)).toEqual([1])
    history.dispose(historyRoom, 'history')
    expect(pool.snapshot().roomCount).toBe(0)
  })
})
