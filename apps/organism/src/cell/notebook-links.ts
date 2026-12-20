/** A document destination and the right to offer creation are supplied by the shell for the selected
 * workspace. File data and the extension URL are never authority for a write. */
export interface NotebookWorkspace {
  readonly writable: boolean
  readonly graphId: string
  readonly label: string
  readonly documentHref: (id: string) => string
  readonly isCurrent: () => boolean
}

/** Opening a link does not create a room. Wait for a known document in
 * this workspace's existing list, and never change focus twice on refresh. */
export function notebookLink(url: URL, graphId: string) {
  const id = url.searchParams.get('explorerDocument')
  if (
    !id ||
    !/^[\p{L}\p{N}._:-]{1,256}$/u.test(id) ||
    id === '.' ||
    id === '..' ||
    !graphId ||
    url.pathname !== '/g/' + encodeURIComponent(graphId) ||
    ['wb', 'object', 'workflow'].some((key) => url.searchParams.has(key)) ||
    url.hash
  )
    return null
  let opened = false
  return (current: string, docs: readonly { readonly id: string }[]) => {
    if (opened || current !== graphId || !docs.some((doc) => doc.id === id)) return null
    opened = true
    return id
  }
}
