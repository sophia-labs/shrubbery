import type { Quad } from './source.js'
export type Hop = [statement: number, next: number]
export interface Scope {
  rows: Quad[]
  out: (id: number) => number[]
  inc: (id: number) => number[]
  allowed: (predicate: number) => boolean
  literal: (term: number) => boolean
}
export interface Routes {
  paths: Hop[][]
  more: boolean
}
/**
 * Store all shortest incoming steps once, then unroll only the requested number
 * of routes. Do not materialize a combinatorial set of equivalent witnesses.
 * Two otherwise identical statements in different named graphs remain distinct.
 */
export function shortest(scope: Scope, from: number, to: number, forwardOnly = false, cap = 8): Routes {
  const { rows, out, inc, allowed, literal } = scope
  const paths: Hop[][] = []
  if (from === to) return { paths, more: false }
  const depth = new Map([[from, 0]])
  const previous = new Map<number, [number, number][]>()
  let frontier = [from]
  for (let d = 1; d <= 5 && !depth.has(to) && frontier.length; d++) {
    const next: number[] = []
    const edge = (at: number, j: number, other: number) => {
      if (literal(other) || !allowed(rows[j][1])) return
      if (!depth.has(other)) {
        depth.set(other, d)
        next.push(other)
        previous.set(other, [])
      }
      if (depth.get(other) === d) previous.get(other)!.push([j, at])
    }
    for (const here of frontier) {
      for (const j of out(here)) edge(here, j, rows[j][2])
      if (!forwardOnly) for (const j of inc(here)) edge(here, j, rows[j][0])
      if (cap === 1 && depth.has(to)) break
    }
    frontier = next
  }
  const visit = (i: number, tail: Hop[]) => {
    if (i === from) {
      paths.push(tail)
      return
    }
    for (const [j, at] of previous.get(i) ?? []) {
      visit(at, [[j, i], ...tail])
      if (paths.length > cap) return
    }
  }
  if (depth.has(to)) visit(to, [])
  return { paths: paths.slice(0, cap), more: paths.length > cap }
}
