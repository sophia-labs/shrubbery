/**
 * Shell-side projection for the global document switcher.
 *
 * The controlled `mn-document-switcher` stays pure UI. This file owns the
 * Organism-specific shaping of the graph's documents and command-registry commands
 * into rows the component can render.
 */

import type {
  MnDocumentSwitcherAction,
  MnDocumentSwitcherBlockItem,
  MnDocumentSwitcherDocumentItem,
  MnDocumentSwitcherItem,
  MnDocumentSwitcherScope,
  MnDocumentSwitcherSort,
} from '@shrubbery/components'
import type { Command, CommandContext, CommandRegistry } from '@shrubbery/nucleus'
import type { OfflineSemanticSearchHit } from '@shrubbery/source'
import { graphSubject } from '@shrubbery/runtime'
import type { GraphIndexEntry } from '@shrubbery/runtime/editor-services/graph-index'
import { folderPathOf } from './pane-folder-path.js'

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'

/** One cancelled search, scoped to the live graph. Never retain a closed session. */
export class DocumentSearchRecall {
  private current: { session: WeakRef<object>; graphKey: string; query: string } | null = null

  begin(session: object | null, graphKey: string, eligible: boolean): string {
    const previous = this.current
    this.current = null
    if (!session || !eligible) return ''
    this.current = { session: new WeakRef(session), graphKey, query: '' }
    return previous?.graphKey === graphKey && previous.session.deref() === session ? previous.query : ''
  }

  finish(session: object | null, graphKey: string, escapedQuery: string): void {
    if (!escapedQuery.trim() || !session || this.current?.graphKey !== graphKey || this.current.session.deref() !== session) {
      this.current = null
      return
    }
    this.current.query = escapedQuery
  }
}

interface QueryResult {
  readonly rows?: ReadonlyArray<Record<string, string>>
}

export interface DocumentSwitcherRest {
  query(graphId: string, sparql: string): Promise<unknown>
}

function normalized(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function title(value: string | null | undefined, fallback: string): string {
  const clean = (value ?? '').trim()
  return clean || fallback
}

function escapeSparqlLiteral(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
  return `"${escaped}"`
}

function iriValue(term: string): string {
  return term.startsWith('<') && term.endsWith('>') ? term.slice(1, -1) : term
}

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

function termText(term: string | undefined): string | null {
  if (!term) return null
  const value = term[0] === '"' ? unquoteLiteral(term) : iriValue(term)
  return value.trim() || null
}

function documentIdFromTerm(term: string | undefined): string | null {
  if (!term) return null
  const iri = iriValue(term)
  const localPrefix = 'urn:mnemosyne:local:document:'
  if (iri.startsWith(localPrefix)) return iri.slice(localPrefix.length)
  const marker = ':document:'
  const markerIndex = iri.lastIndexOf(marker)
  if (markerIndex >= 0) return iri.slice(markerIndex + marker.length)
  const slash = iri.lastIndexOf('/')
  if (slash >= 0 && slash < iri.length - 1) return iri.slice(slash + 1)
  const colon = iri.lastIndexOf(':')
  if (colon >= 0 && colon < iri.length - 1) return iri.slice(colon + 1)
  return null
}

function blockIdFromBlockTerm(term: string | undefined): string | null {
  if (!term) return null
  const iri = iriValue(term)
  const marker = '#block-'
  const index = iri.indexOf(marker)
  return index >= 0 ? iri.slice(index + marker.length) : null
}

function localName(term: string | undefined): string {
  const text = termText(term) ?? ''
  const hash = text.lastIndexOf('#')
  if (hash >= 0 && hash < text.length - 1) return text.slice(hash + 1)
  const slash = text.lastIndexOf('/')
  if (slash >= 0 && slash < text.length - 1) return text.slice(slash + 1)
  return text
}

function scoreDocument(item: MnDocumentSwitcherDocumentItem, query: string): number {
  const q = normalized(query)
  if (!q) return item.score ?? 0
  const label = normalized(item.label)
  const path = normalized(item.path)
  if (label === q) return 100
  if (label.startsWith(q)) return 80
  if (label.includes(q)) return 60
  if (path.includes(q)) return 30
  return 0
}

function scoreBlock(item: MnDocumentSwitcherBlockItem, query: string): number {
  // Continuous lexical relevance, not tiers: RRF needs a real ranking signal,
  // and coarse 100/85/65 tiers collapse every hit to the same score (which is
  // how "smart" used to render as plain a-z). Components: match quality
  // (exact > prefix > substring), position of first match, query-token
  // coverage, and a light brevity bonus so a 2-word heading beats a 900-word
  // paragraph for the same hit.
  const q = normalized(query)
  if (!q) return item.score ?? 0
  const label = normalized(item.label)
  const snippet = normalized(item.snippet)
  const haystack = snippet || label
  if (!haystack.includes(q) && !label.includes(q)) return 0

  let score = 0
  if (snippet === q) score += 100
  else if (snippet.startsWith(q)) score += 70
  else if (snippet.includes(q)) score += 45
  if (label === q) score += 40
  else if (label.startsWith(q)) score += 25
  else if (label.includes(q)) score += 12

  const firstHit = haystack.indexOf(q)
  if (firstHit >= 0) score += Math.max(0, 15 - firstHit / 8)

  const tokens = q.split(' ').filter(Boolean)
  if (tokens.length > 1) {
    const covered = tokens.filter((token) => haystack.includes(token)).length
    score += 20 * (covered / tokens.length)
  }

  const length = Math.max(haystack.length, 1)
  score += Math.min(10, 200 / length)
  return score
}

function matchesDocument(item: MnDocumentSwitcherDocumentItem, query: string): boolean {
  // Sort modes order; they do not filter. ('exact' once filtered to exact
  // label matches, which emptied the list for almost every query — exact is
  // an ORDERING: standard reciprocal-rank fusion, see below.)
  const q = normalized(query)
  if (!q) return true
  const label = normalized(item.label)
  const path = normalized(item.path)
  return label.includes(q) || item.id.toLowerCase().includes(q) || path.includes(q)
}

// Search reorders the full graph on each keystroke. Reuse the default locale
// collator instead of constructing one for every pair of names.
const compareText = new Intl.Collator(undefined, { sensitivity: 'base' }).compare

function sortDocuments(
  items: readonly MnDocumentSwitcherDocumentItem[],
  query: string,
  sort: MnDocumentSwitcherSort,
): MnDocumentSwitcherDocumentItem[] {
  const out = items.map((item) => ({
    ...item,
    compositeScore: scoreDocument(item, query),
  }))
  const byName = sort === 'alphabetical' || !normalized(query)
  out.sort((left, right) => {
    return (byName ? 0 : right.compositeScore - left.compositeScore) || compareText(left.label, right.label)
  })
  return out
}

export function compareDocumentSwitcherBlocksByName(left: MnDocumentSwitcherBlockItem, right: MnDocumentSwitcherBlockItem): number {
  return compareText(left.label, right.label) || compareText(left.snippet ?? '', right.snippet ?? '')
}

function sortBlocks(
  items: readonly MnDocumentSwitcherBlockItem[],
  query: string,
  sort: MnDocumentSwitcherSort,
): MnDocumentSwitcherBlockItem[] {
  const out = items.map((item) => ({
    ...item,
    compositeScore: scoreBlock(item, query),
  }))
  out.sort((left, right) => {
    if (sort === 'alphabetical') return compareDocumentSwitcherBlocksByName(left, right)
    return right.compositeScore - left.compositeScore || compareText(left.label, right.label)
  })
  return out
}

export function documentSwitcherDocumentsFromEntries(
  entries: readonly GraphIndexEntry[],
  graphId: string,
): MnDocumentSwitcherDocumentItem[] {
  const folders = new Map(entries.filter((entry) => entry.kind === 'folder').map((entry) => [entry.id, entry]))
  return entries.filter((entry) => entry.kind === 'document').map((entry) => ({
    kind: 'document',
    id: entry.id,
    documentId: entry.id,
    graphId,
    label: title(entry.title, entry.id),
    path: folderPathOf(entry.id, (id) => (id === entry.id ? entry : folders.get(id) ?? null))
      .map((folder) => title(folder.label, folder.id)).join(' / ') || null,
    readOnly: false,
  }))
}

export function documentSwitcherItems(
  documents: readonly MnDocumentSwitcherDocumentItem[],
  query: string,
  scope: MnDocumentSwitcherScope,
  sort: MnDocumentSwitcherSort,
): MnDocumentSwitcherItem[] {
  if (scope === 'actions' || scope === 'blocks') return []
  return sortDocuments(
    documents.filter((item) => matchesDocument(item, query)),
    query,
    sort,
  )
}

/**
 * One list, grouped by document: the documents whose names matched come first, each followed by its own passages;
 * then the other documents' passages, kept together, in the order of each document's best passage. The incoming
 * order (the sort the person chose) is otherwise preserved. A passage whose words are already listed for that
 * document is left out: nested blocks (a table cell and its paragraph) would show as rows no one can tell apart.
 */
export function groupDocumentSwitcherResults(
  documents: readonly MnDocumentSwitcherItem[],
  blocks: readonly MnDocumentSwitcherBlockItem[],
): MnDocumentSwitcherItem[] {
  const passages = new Map<string, MnDocumentSwitcherBlockItem[]>()
  const listed = new Set<string>()
  for (const block of blocks) {
    const words = block.snippet?.trim()
    if (words) {
      const key = `${block.documentId}\n${words}`
      if (listed.has(key)) continue
      listed.add(key)
    }
    const group = passages.get(block.documentId)
    if (group) group.push(block)
    else passages.set(block.documentId, [block])
  }
  const out: MnDocumentSwitcherItem[] = []
  for (const item of documents) {
    const documentId = item.documentId ?? item.id
    out.push(item, ...(passages.get(documentId) ?? []))
    passages.delete(documentId)
  }
  for (const group of passages.values()) out.push(...group)
  return out
}

/** How this list was matched, said once above it. `similar` is true only when the local index actually answered. */
export function documentSwitcherMethod(scope: MnDocumentSwitcherScope, similar: boolean): string {
  if (scope === 'actions') return ''
  if (scope === 'documents') return 'Matching document names'
  return similar ? 'Matching words and spellings' : 'Matching the exact text'
}

const BLOCK_SCAN_LIMIT = 200
export const DOCUMENT_SWITCHER_BLOCK_LIMIT = 40

export function documentSwitcherBlocksSparql(graphId: string, query: string): string {
  // Block text lives ONLY in the per-document projection graphs
  // ({graph}:projection:document:{id}); the workspace projection carries no
  // doc:textContent at all, so querying it scans ~2M quads to answer empty
  // (~6s measured on default_x1). Scanning the per-doc graphs with GRAPH ?g
  // answers in ~0.4s with real rows. No ORDER BY here: ordering a full scan
  // forces total materialization before LIMIT; rows are scored and sorted
  // client-side instead.
  const docGraphPrefix = `${graphSubject(graphId)}:projection:document:`
  const needle = escapeSparqlLiteral(normalized(query))
  return [
    'PREFIX doc: <http://mnemosyne.dev/doc#>',
    'SELECT ?block ?docId ?blockId ?text ?type',
    'WHERE {',
    '  GRAPH ?g {',
    '    ?block doc:textContent ?text .',
    `    ?block <${RDF_TYPE}> ?type .`,
    '    OPTIONAL { ?block doc:nodeId ?nodeBlockId . }',
    // A list item's text is also projected on its inner paragraph. Keep the
    // actionable parent before applying the scan and ranking limits. Do not
    // discard children with their own distinct text.
    '    FILTER NOT EXISTS { ?owner doc:childNode ?block ; a doc:ListItem ; doc:textContent ?text . ?block a doc:Paragraph . }',
    '  }',
    `  FILTER(STRSTARTS(STR(?g), "${docGraphPrefix}"))`,
    `  FILTER(CONTAINS(LCASE(STR(?text)), ${needle}))`,
    '  BIND(STRAFTER(STR(?g), ":projection:document:") AS ?docId)',
    '  BIND(COALESCE(?nodeBlockId, STRAFTER(STR(?block), "#block-")) AS ?blockId)',
    '}',
    // 200, not 40: the FILTER scan is the cost either way, and RRF can only
    // rank the rows it sees — an arbitrary first-40 loses the best matches
    // for common words (review, 2026-10-02). The fused list is
    // still capped at 40 after scoring.
    `LIMIT ${BLOCK_SCAN_LIMIT}`,
  ].join('\n')
}

export function documentSwitcherBlockFromRow(
  row: Record<string, string>,
  graphId: string,
  query: string,
  resolveTitle?: (documentId: string) => string | null,
): MnDocumentSwitcherBlockItem | null {
  const documentId = termText(row.docId) ?? documentIdFromTerm(row.docUri)
  const blockId = termText(row.blockId) ?? blockIdFromBlockTerm(row.block)
  const text = termText(row.text)
  if (!documentId || !blockId || !text) return null
  const resolvedTitle = termText(row.docTitle) ?? resolveTitle?.(documentId)
  // When a resolver is wired (the sidebar's live document set), a null means
  // the hit belongs to no document the shell can open — an orphaned
  // projection. Drop it rather than show a raw id (review).
  if (resolveTitle && !resolvedTitle) return null
  const label = resolvedTitle ?? documentId
  const type = localName(row.type)
  const path = type ? `${label} / ${type}` : label
  return {
    kind: 'block',
    id: `${documentId}:${blockId}`,
    documentId,
    blockId,
    graphId,
    label,
    snippet: text,
    path,
    matchSource: 'lexical',
    score: scoreBlock({ kind: 'block', id: `${documentId}:${blockId}`, documentId, blockId, graphId, label, snippet: text, path }, query),
  }
}

export function documentSwitcherBlockItemsFromRows(
  rows: readonly Record<string, string>[],
  graphId: string,
  query: string,
  sort: MnDocumentSwitcherSort,
  resolveTitle?: (documentId: string) => string | null,
): MnDocumentSwitcherBlockItem[] {
  const seen = new Set<string>()
  const items: MnDocumentSwitcherBlockItem[] = []
  for (const row of rows) {
    const item = documentSwitcherBlockFromRow(row, graphId, query, resolveTitle)
    if (!item || seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  return sortBlocks(items, query, sort)
}

export async function loadDocumentSwitcherBlocks(
  rest: DocumentSwitcherRest,
  graphId: string,
  query: string,
  sort: MnDocumentSwitcherSort,
  resolveTitle?: (documentId: string) => string | null,
): Promise<{ items: MnDocumentSwitcherBlockItem[]; scanLimitReached: boolean }> {
  if (normalized(query).length < 2) return { items: [], scanLimitReached: false }
  const result = (await rest.query(graphId, documentSwitcherBlocksSparql(graphId, query))) as QueryResult
  const rows = result.rows ?? []
  return {
    items: documentSwitcherBlockItemsFromRows(rows, graphId, query, sort, resolveTitle),
    // Check before removing duplicates and orphaned projections.
    scanLimitReached: rows.length >= BLOCK_SCAN_LIMIT,
  }
}

/** Find literal occurrences of the current title, with no semantic expansion or
 * writes. A linked passage is not a reason to suppress the rest of its source. */
export async function findUnlinkedReferences(
  rest: DocumentSwitcherRest, graphId: string, documentId: string, title: string,
  resolveTitle: (id: string) => string | null,
  incoming: readonly { otherGraphId: string; otherDocumentId: string; otherBlockId?: string }[],
) {
  const linked = new Set(incoming
    .filter(wire => wire.otherGraphId === graphId && wire.otherBlockId)
    .map(wire => JSON.stringify([wire.otherDocumentId, wire.otherBlockId])))
  const { items, scanLimitReached } = await loadDocumentSwitcherBlocks(
    rest, graphId, title, 'exact', resolveTitle,
  )
  const rows: { documentId: string; blockId: string; title: string; before: string; match: string; after: string }[] = []
  // Quoting the title keeps punctuation (including brackets) literal.
  const literal = title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!literal) return { rows, limited: false }
  const pattern = new RegExp(literal, 'iu')
  for (const item of items) {
    if (item.documentId === documentId || linked.has(JSON.stringify([item.documentId, item.blockId]))) continue
    const text = item.snippet ?? ''
    // Some older projections retain the literal wikilink markup.
    const plain = text.replace(/\[\[[^\]]*\]\]/g, value => ' '.repeat(value.length))
    const hit = pattern.exec(plain)
    if (!hit) continue
    if (rows.length === 20) return { rows, limited: true }
    const start = hit.index
    const end = start + hit[0].length
    rows.push({
      documentId: item.documentId, blockId: item.blockId, title: item.label,
      before: (start > 54 ? '…' : '') + text.slice(Math.max(0, start - 54), start).replace(/^[\uDC00-\uDFFF]/, ''),
      match: hit[0],
      after: text.slice(end, end + 90).replace(/[\uD800-\uDBFF]$/, '') + (end + 90 < text.length ? '…' : ''),
    })
  }
  return { rows, limited: scanLimitReached }
}

export function documentSwitcherOfflineSemanticItems(
  hits: readonly OfflineSemanticSearchHit[],
  graphId: string,
): MnDocumentSwitcherBlockItem[] {
  return hits.map(hit => ({
    kind: 'block',
    id: `${hit.documentId}:${hit.blockId}`,
    documentId: hit.documentId,
    blockId: hit.blockId,
    graphId,
    label: hit.documentTitle || hit.documentId,
    snippet: hit.content,
    path: hit.blockType
      ? `${hit.documentTitle || hit.documentId} / ${hit.blockType}`
      : hit.documentTitle || hit.documentId,
    matchSource: 'semantic',
    score: hit.score,
  }))
}

// Reciprocal-rank fusion, k=60 (the standard constant). 'exact' sorts by this
// fused relevance; 'smart' sorts by the same RRF plus a bounded salience
// nudge (mirroring the MCP hybrid mode's relevance + salienceBoost split).
const RRF_K = 60
const SALIENCE_NUDGE_CAP = 0.006
const SALIENCE_NUDGE_RATE = 0.0012

function rankMap(items: readonly MnDocumentSwitcherBlockItem[]): Map<string, number> {
  const sorted = [...items].sort((left, right) => (right.score ?? 0) - (left.score ?? 0))
  const ranks = new Map<string, number>()
  sorted.forEach((item, index) => {
    if (!ranks.has(item.id)) ranks.set(item.id, index)
  })
  return ranks
}

export function reciprocalRankFuseDocumentSwitcherBlocks(
  lexical: readonly MnDocumentSwitcherBlockItem[],
  semantic: readonly MnDocumentSwitcherBlockItem[],
  limit = DOCUMENT_SWITCHER_BLOCK_LIMIT,
): MnDocumentSwitcherBlockItem[] {
  const lexicalRanks = rankMap(lexical)
  const semanticRanks = rankMap(semantic)
  const byId = new Map<string, MnDocumentSwitcherBlockItem & { rrf: number; lexical: boolean; semantic: boolean }>()

  const consider = (
    item: MnDocumentSwitcherBlockItem,
    ranks: Map<string, number>,
    source: 'lexical' | 'semantic',
  ): void => {
    const rank = ranks.get(item.id)
    if (rank === undefined) return
    const contribution = 1 / (RRF_K + rank + 1)
    const existing = byId.get(item.id)
    if (existing) {
      existing.rrf += contribution
      existing[source] = true
    } else {
      byId.set(item.id, {
        ...item,
        rrf: contribution,
        lexical: source === 'lexical',
        semantic: source === 'semantic',
      })
    }
  }
  for (const item of lexical) consider(item, lexicalRanks, 'lexical')
  for (const item of semantic) consider(item, semanticRanks, 'semantic')

  return [...byId.values()]
    .map(({ rrf, lexical: isLexical, semantic: isSemantic, ...item }) => ({
      ...item,
      matchSource: (isLexical && isSemantic ? 'both' : isLexical ? 'lexical' : 'semantic') as MnDocumentSwitcherBlockItem['matchSource'],
      score: rrf,
      compositeScore: rrf,
    }))
    .sort((left, right) =>
      (right.compositeScore ?? 0) - (left.compositeScore ?? 0)
      || left.label.localeCompare(right.label)
      || left.id.localeCompare(right.id))
    .slice(0, limit)
}

/** Salience rows for RRF candidates: valuations live in the cell's reserved
 * :projection:salience graph (one scan, graph-wide — the per-document
 * /salience REST route costs ~3.5s/doc, so fan-out is not an option). */
export function documentSwitcherSalienceSparql(
  graphId: string,
  candidates: ReadonlyArray<{ documentId: string; blockId: string }>,
): string {
  const values = candidates
    .map(({ documentId, blockId }) => {
      const bare = blockId.startsWith('block-') ? blockId : `block-${blockId}`
      return `<urn:mnemosyne:local:document:${documentId}#block-${bare}>`
    })
    .join(' ')
  return [
    'PREFIX local: <https://mnemosyne.local/ns#>',
    'SELECT ?target ?imp ?val ?count',
    'WHERE {',
    `  VALUES ?target { ${values} }`,
    `  GRAPH <${graphSubject(graphId)}:projection:salience> {`,
    '    ?valuation a local:BlockValuation .',
    '    ?valuation local:targetsBlock ?target .',
    '    ?valuation local:cumulativeImportance ?imp .',
    '    OPTIONAL { ?valuation local:cumulativeValence ?val . }',
    '    OPTIONAL { ?valuation local:valuationCount ?count . }',
    '  }',
    '}',
  ].join('\n')
}

export interface BlockSalienceNudge {
  readonly importance: number
  readonly valence: number | null
}

export function documentSwitcherSalienceNudgesFromRows(
  rows: readonly Record<string, string>[],
): Map<string, BlockSalienceNudge> {
  const nudges = new Map<string, BlockSalienceNudge>()
  for (const row of rows) {
    const iri = iriValue(row.target ?? '')
    const docMarker = ':document:'
    const blockMarker = '#block-'
    const docIndex = iri.indexOf(docMarker)
    const blockIndex = iri.indexOf(blockMarker)
    const importance = Number(termText(row.imp) ?? NaN)
    if (docIndex < 0 || blockIndex < 0 || !Number.isFinite(importance)) continue
    const documentId = iri.slice(docIndex + docMarker.length, blockIndex)
    const blockId = iri.slice(blockIndex + blockMarker.length)
    const valenceRaw = termText(row.val)
    const valence = valenceRaw === null ? null : Number(valenceRaw)
    nudges.set(`${documentId}:${blockId}`, {
      importance,
      valence: valence !== null && Number.isFinite(valence) ? valence : null,
    })
  }
  return nudges
}

/** 'smart' only: add the bounded salience nudge on top of the RRF score and
 * re-sort. 'exact' and 'alphabetical' are returned untouched. */
export function withDocumentSwitcherSalienceNudge(
  items: readonly MnDocumentSwitcherBlockItem[],
  nudges: ReadonlyMap<string, BlockSalienceNudge>,
  sort: MnDocumentSwitcherSort,
): MnDocumentSwitcherBlockItem[] {
  if (sort !== 'smart') return [...items]
  return items
    .map((item) => {
      const nudge = nudges.get(item.id)
      if (!nudge) return item
      const boost = Math.min(SALIENCE_NUDGE_CAP, SALIENCE_NUDGE_RATE * Math.max(0, nudge.importance))
      if (boost <= 0) return item
      return { ...item, compositeScore: (item.compositeScore ?? item.score ?? 0) + boost }
    })
    .sort((left, right) =>
      (right.compositeScore ?? 0) - (left.compositeScore ?? 0)
      || left.label.localeCompare(right.label)
      || left.id.localeCompare(right.id))
}

export function documentSwitcherActionRows(
  registry: Pick<CommandRegistry, 'search' | 'available'>,
  query: string,
  ctx: CommandContext,
): MnDocumentSwitcherAction[] {
  const commands = normalized(query)
    ? registry.search(query, ctx, 'palette')
    : registry.available(ctx, 'palette')

  return commands.map((command: Command): MnDocumentSwitcherAction => ({
    id: command.id,
    label: command.label,
    category: command.category,
    icon: command.icon ?? null,
    shortcut: command.shortcut ?? null,
    disabled: command.disabled === true,
  }))
}
