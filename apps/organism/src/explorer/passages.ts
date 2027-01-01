import type { Quad } from './source.js'

/** Collect excerpts from neighbor records without flattening a value onto the current resource.
 * A finding always retains both the link and the text statement in the active graph selection.
 */
export function linkedTexts(
  rows: Quad[],
  ids: number[],
  out: (id: number) => number[],
  key: (id: number) => string,
  literal: (id: number) => boolean,
) {
  const targets = new Map<number, number[]>()
  const fields = new Set([
    'rdf:value',
    'dct:description',
    'schema:text',
    'skos:definition',
    'rdfs:comment',
    'oa:exact',
  ])
  for (const link of ids) {
    const [, p, o] = rows[link]
    if (literal(o) || ['rdf:type', 'oa:hasBody'].includes(key(p))) continue
    if (!targets.has(o)) targets.set(o, [])
    targets.get(o)!.push(link)
  }
  const texts: { links: number[]; texts: number[] }[] = []
  for (const [o, links] of targets) {
    const seen = new Map<number, number[]>()
    for (const j of out(o)) {
      const [, prop, value] = rows[j]
      if (!literal(value) || !fields.has(key(prop))) continue
      if (!seen.has(value)) seen.set(value, [])
      seen.get(value)!.push(j)
    }
    for (const copies of seen.values()) {
      texts.push({ links, texts: copies })
      if (texts.length === 32) return texts
    }
  }
  return texts
}

export function excerpt(text: string, word: string, radius = 122) {
  const needle = word.trim()
  // A literal match, even if the search term contains punctuation.
  const match = needle ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').exec(text) : null
  const index = match?.index ?? 0,
    end = index + (match?.[0].length ?? 0)
  return {
    before: (index > radius ? '…' : '') + text.slice(Math.max(0, index - radius), index),
    match: match?.[0] ?? '',
    after: text.slice(end, end + radius) + (end + radius < text.length ? '…' : ''),
  }
}
