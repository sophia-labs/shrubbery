/** A document destination and the right to offer creation are supplied by the shell for the selected
 * workspace. File data and the extension URL are never authority for a write. */
export interface NotebookWorkspace {
  readonly writable: boolean
  readonly graphId: string
  readonly label: string
  /** A read-only external client gets a canonical address. It never receives
   * the active session's credentials or the ability to write a document. */
  readonly rdf?: {
    readonly gateway: string
    readonly owner: string
    readonly generation: number
    readonly isCurrent: () => boolean
  }
  /** User-requested, browser-only storage of an already loaded selection. */
  readonly keepSelection?: (data: string, count: number) => Promise<boolean>
  readonly documentHref: (id: string) => string
  readonly isCurrent: () => boolean
}

export function linkableDocumentId(id: string): boolean {
  return /^[\p{L}\p{N}._:-]{1,256}$/u.test(id) && id !== '.' && id !== '..'
}

/** Opening a link does not create a room. Wait for a known document in
 * this workspace's existing list, and never change focus twice on refresh. */
export function notebookLink(url: URL, graphId: string) {
  const id = url.searchParams.get('explorerDocument')
  if (
    !id ||
    !linkableDocumentId(id) ||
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
