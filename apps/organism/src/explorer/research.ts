import type { Quad } from './source.js'

/** Keep graph provenance separate from membership. Two graphs may assert the same link. */
export interface Relationship {
  from: Map<number, number[]>
  to: Map<number, number[]>
  links: number
}
export function relationship(rows: Quad[], ids: number[], literal: (term: number) => boolean): Relationship {
  const from = new Map<number, number[]>()
  const to = new Map<number, number[]>()
  const unique = new Set<string>()
  for (const j of ids) {
    const [s, , o] = rows[j]
    if (literal(o)) continue
    if (!from.has(s)) from.set(s, [])
    if (!to.has(o)) to.set(o, [])
    from.get(s)!.push(j)
    to.get(o)!.push(j)
    unique.add(s + '/' + o)
  }
  return { from, to, links: unique.size }
}

/** Nearest directed chain for each reachable endpoint. Every hop retains a statement index.
 * Paths are reachability in the loaded data, never extra RDF assertions.
 */
export function trace(rows: Quad[], edges: Relationship, root: number, reverse: boolean, depth: number) {
  const routes = new Map<number, number[]>([[root, []]])
  const index = reverse ? edges.to : edges.from
  for (const [at, steps] of routes) {
    if (steps.length >= depth) continue
    for (const j of index.get(at) ?? []) {
      const next = rows[j][reverse ? 0 : 2]
      if (!routes.has(next)) routes.set(next, reverse ? [j, ...steps] : [...steps, j])
    }
  }
  routes.delete(root)
  return routes
}

export function grouped(rows: Quad[], edges: Relationship, targets: boolean) {
  const groups = targets ? edges.to : edges.from
  return Array.from(groups, ([id, js]) => {
    const members = new Set(js.map((j) => rows[j][targets ? 0 : 2]))
    return { id, js, members }
  }).sort((a, b) => b.members.size - a.members.size)
}

/** Evidence for a common object, irrespective of predicate. Avoid a cross product at hubs. */
export function sharedLinks(rows: Quad[], a: number[], b: number[], literal: (id: number) => boolean) {
  const left = new Map<number, number[]>()
  for (const j of a) {
    const end = rows[j][2]
    if (literal(end)) continue
    if (!left.has(end)) left.set(end, [])
    left.get(end)!.push(j)
  }
  const both = new Map<number, number[]>()
  for (const j of b) {
    const end = rows[j][2]
    const js = left.get(end)
    if (!js) continue
    if (!both.has(end)) both.set(end, js.slice())
    both.get(end)!.push(j)
  }
  return both
}
