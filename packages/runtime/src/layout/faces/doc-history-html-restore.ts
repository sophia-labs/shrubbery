/**
 * doc-history-html-restore.ts: write a version's HTML into the live document,
 * for a version the engine kept no stored document for. Only an editor can turn
 * that HTML into the document, so one is mounted unseen for as long as it takes.
 * It brings the whole editor with it: load this module by dynamic import.
 */
import '../../editor-host.js'
import type { ShEditorHost } from '../../editor-host.js'
import { NULL_EDITOR_HOST_STATE, type EditorHostState } from '../../editor-host-binding.js'
import type { EditorRoomLease } from '../../collab/editor-room-pool.js'

const READY_WITHIN_MS = 15_000

export async function restoreHtmlThroughEditor(
  parent: HTMLElement,
  room: EditorRoomLease,
  { graphId, documentId, html, mayWrite }: {
    readonly graphId: string
    readonly documentId: string
    readonly html: string
    /** Asked last, because the editor can take long to become ready. False: write nothing. */
    readonly mayWrite: () => Promise<boolean>
  },
): Promise<void> {
  const state: EditorHostState = {
    ...NULL_EDITOR_HOST_STATE,
    centerMode: 'document',
    graphId,
    documentId,
    status: 'ready',
    provider: room.provider,
  }
  const editor = document.createElement('sh-editor-host') as ShEditorHost
  editor.layoutMode = 'contained'
  editor.paneActive = false
  editor.tabIndex = -1
  editor.setAttribute('aria-hidden', 'true')
  editor.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;'
  editor.binding = { get: () => state, subscribe: () => () => {} }
  parent.append(editor)
  try {
    const deadline = Date.now() + READY_WITHIN_MS
    // Written before the room has synced, the version would be merged into the document and not replace it.
    let synced = false
    void room.provider.whenSynced.then(() => { synced = true })
    while (!synced || !editor.liveEditor) {
      if (Date.now() > deadline) throw new Error('The editor that restores this older version did not become ready.')
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (!await mayWrite()) return
    // Nobody sees this editor, and the person may be typing somewhere else.
    if (!editor.liveEditor?.restoreHtml(html, { focus: false })) throw new Error('The editor refused the content of this older version.')
  } finally {
    editor.remove()
  }
}
