/**
 * tagged-blocks.ts — the one reader of the tags gardend stores.
 *
 * For each tagged block gardend writes one triple in that DOCUMENT's projection
 * graph: `<block> doc:data-tags "[\"todo\",\"tides\"]"`, a JSON array of
 * lowercase names. The workspace projection graph says which documents exist.
 * The sidebar, the tag page and `#` autocomplete all read the stored value here.
 */

import { workspaceProjectionGraphIri } from './sparql-terms.js'

function unquoteLiteral(term: string): string {
  if (term[0] !== '"') return term
  let out = ''
  for (let i = 1; i < term.length; i++) {
    const ch = term[i]
    if (ch === '\\') {
      const next = term[i + 1]
      out += next === 'n' ? '\n' : next === 'r' ? '\r' : next === 't' ? '\t' : next ?? ''
      i++
      continue
    }
    if (ch === '"') break
    out += ch
  }
  return out
}

/** A tag name as it is compared and shown, or null when it is not one. */
export function normalizeStoredTagName(value: string): string | null {
  const name = value.trim().replace(/^#/, '').toLowerCase()
  return /^[a-z0-9_-]+$/.test(name) ? name : null
}

/**
 * The names in a row's `tags` term (a quoted, escaped literal). Anything that is
 * not a JSON array of strings has none; a name appears once.
 */
export function tagNamesFromTerm(term: string | undefined): string[] {
  if (!term) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(unquoteLiteral(term))
  } catch {
    return []
  }
  if (!Array.isArray(parsed) || !parsed.every((item): item is string => typeof item === 'string')) return []
  const names = new Set<string>()
  for (const item of parsed) {
    const name = normalizeStoredTagName(item)
    if (name) names.add(name)
  }
  return [...names]
}

/** Every tagged block of a live document: `?block ?tags`. */
export function taggedBlocksSparql(graphId: string): string {
  const ws = workspaceProjectionGraphIri(graphId)
  return [
    'PREFIX doc: <http://mnemosyne.dev/doc#>',
    'SELECT ?block ?tags WHERE {',
    '  GRAPH ?g { ?block doc:data-tags ?tags . }',
    '  BIND(IRI(STRBEFORE(STR(?block), "#")) AS ?docUri)',
    `  GRAPH <${ws}> { ?docUri a doc:TipTapDocument . }`,
    '}',
  ].join('\n')
}

/** Each used name with the number of distinct blocks carrying it, by name. */
export function taggedBlockCounts(
  rows: readonly Record<string, string>[],
): Array<{ readonly name: string; readonly count: number }> {
  const blocks = new Map<string, Set<string>>()
  for (const row of rows) {
    if (!row.block) continue
    for (const name of tagNamesFromTerm(row.tags)) {
      const held = blocks.get(name) ?? new Set<string>()
      held.add(row.block)
      blocks.set(name, held)
    }
  }
  return [...blocks]
    .map(([name, held]) => ({ name, count: held.size }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
