/** A tag represents the complete ordered selection, never one member. */
export type RoomGraphSet =
  | { readonly kind: 'same'; readonly tag: string }
  | { readonly kind: 'fresh'; readonly tag: string; readonly values: readonly string[] }
  | { readonly kind: 'individual'; readonly first?: string }

export type RoomRequest = (
  args: Readonly<Record<string, unknown>>,
  options?: { readonly background?: boolean },
) => Promise<unknown>

function invalid(): never {
  throw new Error('Incomplete response to the named graph read.')
}

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export async function readRoomSet(
  request: RoomRequest,
  graphId: string,
  names: readonly string[],
  previous: string | undefined,
  options?: { readonly background?: boolean },
): Promise<RoomGraphSet> {
  if (!names.length || names.length > 16 || new Set(names).size !== names.length) return invalid()
  // A legacy engine still sees a request for the first named graph.
  const response = await request({
    graphId, format: 'application/n-triples', sourceGraphIri: names[0],
    alsoGraphIris: names.slice(1),
    ...(previous ? { ifGraphSetTag: previous } : {}),
  }, options)
  const value: unknown = typeof response === 'string' ? JSON.parse(response) : response
  if (!record(value)) return invalid()
  if (!('graphs' in value || 'graphSetTag' in value || 'unchanged' in value)) {
    if (value.splitRequired === true && !('data' in value)) return { kind: 'individual' }
    if (!('splitRequired' in value) && typeof value.data === 'string') {
      return { kind: 'individual', first: value.data }
    }
    return invalid()
  }
  if ('splitRequired' in value || 'data' in value) return invalid()
  const tag = value.graphSetTag
  if (typeof tag !== 'string' || !/^[0-9a-f]{64}$/.test(tag)) return invalid()
  if ('unchanged' in value) {
    if (value.unchanged !== true || tag !== previous || 'graphs' in value) return invalid()
    return { kind: 'same', tag }
  }
  const graphs = value.graphs
  if (value.mediaType !== 'application/n-triples' || !Array.isArray(graphs) || graphs.length !== names.length) return invalid()
  const values = names.map((name, index) => {
    const row: unknown = graphs[index]
    if (!record(row) || row.sourceGraphIri !== name || typeof row.data !== 'string') return invalid()
    // The writer ends each triple with LF and escapes line breaks inside
    // literals. Check completeness before replacing any member of the room.
    const nt = row.data
    let lines = 0
    for (let start = 0; start < nt.length;) {
      const end = nt.indexOf('\n', start)
      if (end <= start) return invalid()
      lines++
      start = end + 1
    }
    if (row.tripleCount !== lines) return invalid()
    return nt
  })
  return { kind: 'fresh', values, tag }
}
