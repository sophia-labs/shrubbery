/**
 * workspace-entities.ts: a workspace Y.Doc's documents, folders, files and wires as plain records, and the page's own
 * not-yet-applied commands replayed over them. It loads no store and no renderer, so that a page with a single leaf on
 * it can read a graph's tree as the shell does.
 */
import type * as Y from 'yjs'
import type { SourceOutboxRecord } from '@shrubbery/source'

export type Entity = Record<string, unknown>
export type EntityKind = 'documents' | 'folders' | 'artifacts' | 'wires'

function record(value: unknown): Entity {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Entity) }
    : {}
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function entities(doc: Y.Doc, name: EntityKind): Map<string, Entity> {
  const json = doc.getMap(name).toJSON()
  // A trashed document (the cell's `trashed` flag) is not part of the live tree: it is neither listed nor projected.
  // An entry that is not a map of fields is no entity (the cell reads only those: `root_map_entries`).
  const isEntity = (value: unknown): boolean => value != null && typeof value === 'object' && !Array.isArray(value)
  return new Map(Object.entries(json).filter(([, value]) => isEntity(value) && !(name === 'documents' && record(value).trashed === true)).map(([id, value]) => [
    id,
    { id, ...record(value) },
  ]))
}

function setEntity(
  map: Map<string, Entity>,
  touched: Set<string>,
  id: string,
  patch: Entity,
  defaults: Entity = {},
): void {
  map.set(id, { id, ...defaults, ...(map.get(id) ?? {}), ...patch })
  touched.add(id)
}

function removeEntity(map: Map<string, Entity>, touched: Set<string>, id: string): void {
  map.delete(id)
  touched.add(id)
}

/** The workspace's entities by kind, as plain records keyed by id. */
export interface WorkspaceEntityState {
  readonly documents: Map<string, Entity>
  readonly folders: Map<string, Entity>
  readonly artifacts: Map<string, Entity>
  readonly wires: Map<string, Entity>
}

/** The ids a replay touched, by kind. */
export type WorkspaceTouched = Readonly<Record<EntityKind, Set<string>>>

/** A workspace Y.Doc's entities (the cell's `documents`, `folders`, `artifacts` and `wires` maps), trashed documents left out. */
export function workspaceEntitiesOf(ydoc: Y.Doc): WorkspaceEntityState {
  return {
    documents: entities(ydoc, 'documents'),
    folders: entities(ydoc, 'folders'),
    artifacts: entities(ydoc, 'artifacts'),
    wires: entities(ydoc, 'wires'),
  }
}

/**
 * Replay mediated workspace intents (in the order given) over `state`, in place: what the workspace will be once
 * the cell has applied them. Answers the ids touched. The one replay for every reader of not-yet-applied intents:
 * the local copy's projection above, and the tree read from the workspace room (workspace-tree.ts).
 */
export function replayWorkspaceIntents(
  state: WorkspaceEntityState,
  replay: readonly SourceOutboxRecord[],
): WorkspaceTouched {
  const { documents, folders, artifacts, wires } = state
  const touched = {
    documents: new Set<string>(),
    folders: new Set<string>(),
    artifacts: new Set<string>(),
    wires: new Set<string>(),
  }

  for (const item of replay) {
    const operation = item.operation
    const at = item.createdAt
    if (operation.kind === 'documentLifecycle') {
      const id = text(operation.documentId)
      if (!id) continue
      if (operation.action === 'delete') {
        removeEntity(documents, touched.documents, id)
      } else if (operation.action === 'create' || operation.action === 'recreate') {
        setEntity(documents, touched.documents, id, {
          title: text(operation.title) ?? 'Untitled',
          parentId: null,
          section: 'documents',
          order: at,
          createdAt: at,
          updatedAt: at,
          readOnly: false,
        })
      }
      continue
    }
    if (operation.kind !== 'crdtCommand') continue
    const payload = record(operation.payload)
    const command = text(operation.commandKind)
    const documentId = text(operation.documentId) ?? text(payload.documentId)
    const folderId = text(payload.folderId) ?? text(operation.documentId)
    switch (command) {
      case 'workspace.createDocument':
        if (documentId) {
          setEntity(documents, touched.documents, documentId, {
            ...payload,
            title: text(payload.title) ?? 'Untitled',
            parentId: text(payload.parentId) ?? null,
            section: 'documents',
            order: number(payload.order, at),
            createdAt: number(payload.createdAt, at),
            updatedAt: number(payload.updatedAt, at),
            readOnly: payload.readOnly === true,
          })
        }
        break
      case 'workspace.updateDocument':
        if (documentId) {
          const patch: Entity = { ...payload, updatedAt: number(payload.updatedAt, at) }
          if (Object.hasOwn(payload, 'parentId')) patch.parentId = text(payload.parentId) ?? null
          if (Object.hasOwn(payload, 'order') && payload.order == null) delete patch.order
          setEntity(documents, touched.documents, documentId, patch)
        }
        break
      case 'workspace.deleteDocument':
        if (documentId) removeEntity(documents, touched.documents, documentId)
        break
      case 'workspace.createFolder':
        if (folderId) {
          setEntity(folders, touched.folders, folderId, {
            ...payload,
            name: text(payload.name) ?? 'Untitled Folder',
            parentId: text(payload.parentId) ?? null,
            section: payload.section === 'artifacts' ? 'artifacts' : 'documents',
            order: number(payload.order, at),
          })
        }
        break
      case 'workspace.updateFolder':
      case 'workspace.moveFolder':
        if (folderId) {
          const patch: Entity = { ...payload, updatedAt: number(payload.updatedAt, at) }
          if (Object.hasOwn(payload, 'newParentId') || Object.hasOwn(payload, 'parentId')) {
            patch.parentId = text(payload.newParentId) ?? text(payload.parentId) ?? null
          }
          const movedOrder = payload.newOrder ?? payload.order
          if (movedOrder != null) patch.order = number(movedOrder, at)
          setEntity(folders, touched.folders, folderId, patch)
        }
        break
      case 'workspace.deleteFolder':
        if (folderId) {
          const cascade = payload.cascade === true
          if (cascade) {
            const deleting = new Set([folderId])
            let changed = true
            while (changed) {
              changed = false
              for (const [id, value] of folders) {
                if (deleting.has(id) || !deleting.has(text(value.parentId) ?? '')) continue
                deleting.add(id)
                changed = true
              }
            }
            for (const id of deleting) removeEntity(folders, touched.folders, id)
            for (const [id, value] of documents) {
              if (deleting.has(text(value.parentId) ?? '')) removeEntity(documents, touched.documents, id)
            }
            for (const [id, value] of artifacts) {
              if (deleting.has(text(value.parentId) ?? '')) removeEntity(artifacts, touched.artifacts, id)
            }
          } else {
            removeEntity(folders, touched.folders, folderId)
          }
        }
        break
      case 'workspace.moveDocuments': {
        const ids = Array.isArray(payload.documentIds)
          ? payload.documentIds.filter((value): value is string => typeof value === 'string')
          : []
        const parentId = text(payload.parentId) ?? null
        const baseOrder = number(payload.order, at)
        ids.forEach((id, index) => setEntity(documents, touched.documents, id, {
          parentId,
          order: baseOrder + index,
          updatedAt: at,
        }))
        break
      }
      case 'workspace.putArtifact': {
        const artifactId = text(payload.artifactId) ?? text(operation.documentId)
        if (artifactId) {
          setEntity(artifacts, touched.artifacts, artifactId, {
            ...payload,
            name: text(payload.name) ?? text(payload.label) ?? artifactId,
            parentId: text(payload.parentId) ?? null,
            order: number(payload.order, at),
            updatedAt: at,
          })
        }
        break
      }
      case 'workspace.deleteArtifact': {
        const artifactId = text(payload.artifactId) ?? text(operation.documentId)
        if (artifactId) removeEntity(artifacts, touched.artifacts, artifactId)
        break
      }
      case 'workspace.createWire': {
        const wireId = text(payload.wireId)
        if (wireId) setEntity(wires, touched.wires, wireId, {
          ...payload,
          updatedAt: at,
          createdAt: payload.createdAt ?? at,
        })
        break
      }
      case 'workspace.deleteWire': {
        const wireId = text(payload.wireId)
        if (wireId) removeEntity(wires, touched.wires, wireId)
        break
      }
    }
  }

  return touched
}
