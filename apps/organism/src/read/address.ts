/**
 * address.ts: what the reading room's address says. Pure, so that the page, a link to it and a test read one address
 * the same way.
 *
 *   /read.html                         everything there is to read
 *   /read.html?graph=G&doc=D           a document: its original when it has one, else its text
 *   /read.html?graph=G&doc=D&view=text the text made from the original
 *   /read.html?graph=G&file=A          a file that is no document yet
 *
 * `owner=user:<sub>` stands beside `graph` for another account's graph, as in every address of the app.
 */
export type ReadAddress =
  | { readonly kind: 'library' }
  | {
      readonly kind: 'item'
      readonly graphId: string
      readonly owner: string | null
      readonly documentId: string | null
      readonly artifactId: string | null
      readonly view: 'original' | 'text'
    }

/** The file, by name: a Sophia served by gardend knows only the addresses that are files. The hosted site shortens it. */
export const READ_PATH = '/read.html'

export function readAddress(url: URL): ReadAddress {
  const value = (name: string): string | null => url.searchParams.get(name)?.trim() || null
  const graphId = value('graph')
  const documentId = value('doc')
  const artifactId = documentId ? null : value('file')
  if (!graphId || (!documentId && !artifactId)) return { kind: 'library' }
  return { kind: 'item', graphId, owner: value('owner'), documentId, artifactId, view: value('view') === 'text' ? 'text' : 'original' }
}

export function readHref(item: {
  readonly graphId: string
  readonly owner?: string | null
  readonly documentId?: string | null
  readonly artifactId?: string | null
  readonly view?: 'original' | 'text'
} | null, path: string = READ_PATH): string {
  if (!item) return path
  const query = new URLSearchParams({ graph: item.graphId })
  if (item.owner) query.set('owner', item.owner)
  if (item.documentId) query.set('doc', item.documentId)
  else if (item.artifactId) query.set('file', item.artifactId)
  if (item.view === 'text') query.set('view', 'text')
  return `${path}?${query}`
}

/** The same document in the ordinary app. `explorerDocument` is the name its links have always had. */
export function appHref(graphId: string, documentId: string | null, owner: string | null = null): string {
  if (!graphId) return '/'
  const query = new URLSearchParams()
  if (owner) query.set('owner', owner)
  if (documentId) query.set('explorerDocument', documentId)
  const search = query.toString()
  return `/g/${encodeURIComponent(graphId)}${search ? `?${search}` : ''}`
}
