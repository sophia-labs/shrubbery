/**
 * graph-index.ts: the graph index of a page that has no sidebar. It reads a graph as the shell does: its workspace
 * from the workspace room, or the sidebar's queries when the workspace does not come. It reads while someone holds a
 * lease on the graph's index, and only then.
 */
import type { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import { createGraphIndexes, type GraphIndexService } from '@shrubbery/runtime/editor-services/graph-index'
import { graphIndexEntries } from '../cell/graph-index-rows.js'
import { loadSidebarRows } from '../cell/sidebar-documents.js'
import { openWorkspaceTree } from '../cell/workspace-tree.js'
import type { LeafEngine } from './engine.js'

/** As long as the shell gives it. */
const WORKSPACE_READY_MS = 4000

export function createLeafGraphIndexes(
  { rest, mcp }: Pick<LeafEngine, 'rest' | 'mcp'>,
  pool: EditorRoomPool,
): GraphIndexService {
  const indexes = createGraphIndexes()
  const held = new Map<string, { holders: number; stop(): void }>()

  const follow = (graphId: string): (() => void) => {
    const publish = (): void => {
      const rows = tree.rows()
      if (rows) indexes.publish(graphId, graphIndexEntries(rows))
    }
    const tree = openWorkspaceTree({
      pool,
      auth: { whenReady: () => Promise.resolve() },
      graphId,
      fetchSnapshot: (id) => mcp.workspaceSnapshot(id),
      onChange: publish,
      unavailable: (error) => console.warn('[leaf] the names on this page may be out of date', error),
    })
    let stopped = false
    void tree.ready(WORKSPACE_READY_MS).then(async (ready) => {
      if (stopped) return
      if (ready) return publish()
      const rows = await loadSidebarRows(rest, graphId)
      // The workspace may have come while the queries were asked. It is newer.
      if (!stopped && !tree.authoritative()) indexes.publish(graphId, graphIndexEntries(rows))
    }).catch((error: unknown) => console.warn('[leaf] this graph could not be read', error))
    return () => {
      stopped = true
      tree.stop()
      indexes.clear(graphId)
    }
  }

  return {
    acquire(graphId) {
      const holding = held.get(graphId) ?? { holders: 0, stop: follow(graphId) }
      held.set(graphId, holding)
      holding.holders += 1
      let released = false
      return {
        index: indexes.index(graphId),
        release() {
          if (released) return
          released = true
          holding.holders -= 1
          if (holding.holders > 0) return
          held.delete(graphId)
          holding.stop()
        },
      }
    },
  }
}
