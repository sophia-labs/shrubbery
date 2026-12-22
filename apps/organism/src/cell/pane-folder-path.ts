/** The folders a tree node is filed under, outermost first. */
export interface PaneFolder {
  readonly id: string
  readonly label: string
}

type TreeLookup = (id: string) => { readonly label: string; readonly parentId?: string | null } | null

/**
 * Walk up from a document through the tree the shell holds. A parent the tree
 * does not have ends the walk: the path says only what is known.
 */
export function folderPathOf(nodeId: string, lookup: TreeLookup): readonly PaneFolder[] {
  const path: PaneFolder[] = []
  const seen = new Set([nodeId])
  let parentId = lookup(nodeId)?.parentId
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const folder = lookup(parentId)
    if (!folder) break
    path.unshift({ id: parentId, label: folder.label })
    parentId = folder.parentId
  }
  return path
}
