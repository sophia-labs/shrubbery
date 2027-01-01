/**
 * catalogue.ts: the faces a leaf page can mount. This is the only code here that
 * knows one face from another. Each is loaded when it is asked for.
 */
import type { FaceRegistration, ResourceAdapter } from '@shrubbery/runtime/layout/types'
import { shellExtensionFaces } from '../cell/shell-extensions.js'
import type { LeafEngine } from './engine.js'

export interface CataloguedFace {
  readonly registration: FaceRegistration
  adapters(engine: LeafEngine): readonly ResourceAdapter[]
}

export interface CatalogueEntry {
  readonly title: string
  readonly about: string
  /** What its example link names. */
  readonly example: 'document'
  load(): Promise<CataloguedFace>
}

export const LEAF_FACES: Readonly<Record<string, CatalogueEntry>> = {
  'doc.history': {
    title: 'Version history',
    about: 'The kept versions of a document, two of them compared, and a way back to either.',
    example: 'document',
    async load() {
      const [face, history, snapshots, rooms, access, graphs] = await Promise.all([
        import('@shrubbery/runtime/layout/faces/doc-history-face'),
        import('@shrubbery/runtime/editor-services/document-history-service'),
        import('@shrubbery/runtime/editor-services/document-snapshot-service'),
        import('@shrubbery/runtime/collab/editor-room-pool'),
        import('../cell/document-access.js'),
        import('./graph-index.js'),
      ])
      return {
        registration: face.createDocHistoryFace({ loadPanel: () => import('@shrubbery/components/doc-history-panel') }),
        adapters: ({ crdt, mcp, rest, restBase, headers }) => {
          const pool = new rooms.EditorRoomPool(crdt)
          return [face.createDocHistoryResourceAdapter({
            pool,
            graphIndexes: graphs.createLeafGraphIndexes({ rest, mcp }, pool),
            history: history.createDocumentHistoryService({
              snapshots: snapshots.createDocumentSnapshotService({ resolveBaseUrl: () => restBase, headers: () => ({ ...headers }) }),
              tools: { callTool: (name, args) => mcp.toolsCall(name, args) },
            }),
            canChange: (graphId, documentId) => access.documentCanBeChanged(rest, graphId, documentId),
          }) as ResourceAdapter]
        },
      }
    },
  },
  'doc.wires': {
    title: 'Wires',
    about: 'What a document is wired to, and what is wired to it.',
    example: 'document',
    async load() {
      const [face, wires, rooms, access, graphs] = await Promise.all([
        import('@shrubbery/runtime/layout/faces/doc-wires-face'),
        import('@shrubbery/runtime/editor-services/document-wires'),
        import('@shrubbery/runtime/collab/editor-room-pool'),
        import('../cell/document-access.js'),
        import('./graph-index.js'),
      ])
      return {
        registration: face.createDocWiresFace(),
        adapters: ({ crdt, mcp, rest, restBase, headers }) => {
          const pool = new rooms.EditorRoomPool(crdt)
          return [face.createDocWiresResourceAdapter({
            wires: wires.createDocumentWires({
              rest,
              pool,
              wire: { delete: async (graphId, wireId) => void await mcp.toolsCall('delete', { graphId, type: 'wires', wireId }) },
              baseUrl: () => restBase,
              headers: () => headers,
            }),
            graphIndexes: graphs.createLeafGraphIndexes({ rest, mcp }, pool),
            canChange: (graphId) => access.graphCanBeChanged(rest, graphId),
          }) as ResourceAdapter]
        },
      }
    },
  },
  'doc.comments': {
    title: 'Comments',
    about: 'What has been said about a document, and of which passage.',
    example: 'document',
    async load() {
      const [face, comments, rooms, access, graphs] = await Promise.all([
        import('@shrubbery/runtime/layout/faces/doc-comments-face'),
        import('@shrubbery/runtime/editor-services/document-comments'),
        import('@shrubbery/runtime/collab/editor-room-pool'),
        import('../cell/document-access.js'),
        import('./graph-index.js'),
      ])
      return {
        registration: face.createDocCommentsFace({ loadPanel: () => import('@shrubbery/components/comments-panel') }),
        adapters: ({ crdt, mcp, rest }) => {
          const pool = new rooms.EditorRoomPool(crdt)
          const graphIndexes = graphs.createLeafGraphIndexes({ rest, mcp }, pool)
          return [face.createDocCommentsResourceAdapter({
            // The page has a key and does not know whose it is, so no comment is marked as the reader's own.
            comments: comments.createDocumentComments({ pool, graphIndexes }),
            graphIndexes,
            canChange: (graphId) => access.graphCanBeChanged(rest, graphId),
          }) as ResourceAdapter]
        },
      }
    },
  },
  'doc.outline': {
    title: 'Outline',
    about: 'The headings of a document, in order.',
    example: 'document',
    async load() {
      const [face, outlines, rooms, graphs] = await Promise.all([
        import('@shrubbery/runtime/layout/faces/doc-outline-face'),
        import('@shrubbery/runtime/editor-services/document-outline'),
        import('@shrubbery/runtime/collab/editor-room-pool'),
        import('./graph-index.js'),
      ])
      return {
        registration: face.createDocOutlineFace({ loadPanel: () => import('@shrubbery/components/document-outline') }),
        adapters: ({ crdt, mcp, rest }) => {
          const pool = new rooms.EditorRoomPool(crdt)
          return [face.createDocOutlineResourceAdapter({
            outlines: outlines.createDocumentOutlines({ pool, graphIndexes: graphs.createLeafGraphIndexes({ rest, mcp }, pool) }),
          }) as ResourceAdapter]
        },
      }
    },
  },
  inspector: {
    title: 'Inspector',
    about: 'What a selected thing is and what it is connected to: with nothing selected, the open document.',
    example: 'document',
    async load() {
      const [face, wires, comments, rooms, access, graphs, backlinks] = await Promise.all([
        import('@shrubbery/runtime/layout/faces/inspector-face'),
        import('@shrubbery/runtime/editor-services/document-wires'),
        import('@shrubbery/runtime/editor-services/document-comments'),
        import('@shrubbery/runtime/collab/editor-room-pool'),
        import('../cell/document-access.js'),
        import('./graph-index.js'),
        import('../cell/backlinks-reader.js'),
      ])
      return {
        registration: face.createInspectorFace({ loadPanel: () => import('@shrubbery/components/inspector') }),
        adapters: ({ crdt, mcp, rest, restBase, headers }) => {
          const pool = new rooms.EditorRoomPool(crdt)
          const graphIndexes = graphs.createLeafGraphIndexes({ rest, mcp }, pool)
          return [face.createInspectorResourceAdapter({
            graphIndexes,
            wires: wires.createDocumentWires({
              rest,
              pool,
              wire: { delete: async (graphId, wireId) => void await mcp.toolsCall('delete', { graphId, type: 'wires', wireId }) },
              baseUrl: () => restBase,
              headers: () => headers,
            }),
            comments: comments.createDocumentComments({ pool, graphIndexes }),
            backlinks: backlinks.makeBacklinksReader({ callTool: (name, args) => mcp.toolsCall(name, args) }),
            canChange: (graphId) => access.graphCanBeChanged(rest, graphId),
          }) as ResourceAdapter]
        },
      }
    },
  },
}

/** What this build's leaf page can show: the faces above, and those its extensions gave a place in this list. */
export function leafFaces(): Readonly<Record<string, CatalogueEntry>> {
  const added = shellExtensionFaces().flatMap(({ registration, adapters, catalogue }) => catalogue ? [[registration.faceId, {
    get title() { return catalogue.title },
    get about() { return catalogue.about },
    example: 'document',
    load: async () => ({ registration, adapters: (engine: LeafEngine) => adapters(() => engine) }),
  } satisfies CatalogueEntry] as const] : [])
  return { ...LEAF_FACES, ...Object.fromEntries(added) }
}
