/**
 * graph-index-rows.ts: between the rows a graph is read as (sidebar-documents.ts, workspace-tree.ts) and the entries
 * of its graph index. The sidebar's tree is made from the entries, so it cannot say something the index does not.
 */
import type { SidebarNode, SidebarSection } from '@shrubbery/runtime'
import type { GraphIndexEntry, GraphSourceFile } from '@shrubbery/runtime/editor-services/graph-index'
import {
  artifactBadge,
  sidebarOneTree,
  sidebarSectionsFromRows,
  type SidebarArtifact,
  type SidebarDocument,
  type SidebarFolder,
  type SidebarRows,
  type SidebarTag,
} from './sidebar-documents.js'

/** The entries in the tree's own order. A file that became a document is not one: the document is. */
export function graphIndexEntries({ docs, folders, artifacts }: Omit<SidebarRows, 'tags'>): GraphIndexEntry[] {
  const entries: GraphIndexEntry[] = []
  const visit = (nodes: readonly SidebarNode[]): void => {
    for (const node of nodes) {
      const base = { id: node.id, title: node.label, parentId: node.parentId ?? null, order: node.order ?? 0 }
      if (node.kind === 'folder') {
        entries.push({ ...base, kind: 'folder', section: node.section === 'artifacts' ? 'artifacts' : 'documents' })
        visit(node.children ?? [])
      } else if (node.kind === 'artifact') {
        entries.push({
          ...base,
          kind: 'artifact',
          mimeType: node.mimeType ?? 'application/octet-stream',
          fileType: node.fileType ?? null,
          status: node.status ?? 'ready',
        })
      } else {
        entries.push({
          ...base,
          kind: 'document',
          documentKind: node.documentKind ?? null,
          textReadOnly: node.textReadOnly === true,
          ...(node.createdAt === undefined ? {} : { createdAt: node.createdAt }),
          // The row's own (a SidebarDocumentSourceFile), which the wider node type lets hold nulls.
          sourceFile: (node.sourceFile ?? null) as GraphSourceFile | null,
        })
      }
    }
  }
  visit(sidebarOneTree(docs, artifacts, folders, null))
  return entries
}

/** The sidebar's sections: its tree from the index, and the tags, which are no part of the index. */
export function sidebarSectionsFromEntries(
  entries: readonly GraphIndexEntry[],
  tags: readonly SidebarTag[],
  activeId: string | null,
  expandedFolders: ReadonlySet<string>,
): SidebarSection[] {
  const docs: SidebarDocument[] = []
  const folders: SidebarFolder[] = []
  const artifacts: SidebarArtifact[] = []
  for (const entry of entries) {
    const row = { id: entry.id, label: entry.title, parentId: entry.parentId, order: entry.order }
    if (entry.kind === 'folder') folders.push({ ...row, section: entry.section })
    else if (entry.kind === 'artifact') {
      artifacts.push({ ...row, mimeType: entry.mimeType, fileType: entry.fileType, status: entry.status })
    } else {
      docs.push({
        ...row,
        readOnly: entry.textReadOnly,
        sourceFile: entry.sourceFile,
        ...(entry.createdAt === undefined ? {} : { createdAt: entry.createdAt }),
        ...(entry.documentKind === null ? {} : { documentKind: entry.documentKind }),
      })
    }
  }
  return sidebarSectionsFromRows({ docs, folders, artifacts, tags }, activeId, expandedFolders)
}

/** An entry as a row, for what still takes one. It carries no children and no highlight. */
export function sidebarNodeOfEntry(entry: GraphIndexEntry): SidebarNode {
  const base = { id: entry.id, label: entry.title, kind: entry.kind, parentId: entry.parentId, order: entry.order }
  switch (entry.kind) {
    case 'folder': return { ...base, section: entry.section }
    case 'document': return { ...base, section: 'documents', documentKind: entry.documentKind, textReadOnly: entry.textReadOnly }
    case 'artifact': return {
      ...base,
      section: 'artifacts',
      badge: artifactBadge(entry),
      mimeType: entry.mimeType,
      fileType: entry.fileType,
      status: entry.status,
    }
  }
}
