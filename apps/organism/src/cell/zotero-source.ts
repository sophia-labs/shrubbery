/**
 * Shell-side Zotero source adapter.
 *
 * The controlled `mn-zotero-source-workbench` receives plain render props. This
 * file owns the local-cell HTTP shape: Zotero item JSON, source annotations,
 * incoming artifact wires, and idempotent source materialization.
 */

import type {
  CitationPickerItem,
  ZoteroSourceAnnotation,
  ZoteroSourceIncomingWire,
  ZoteroSourceItem,
} from '@shrubbery/runtime'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import { cellAuthHeaders } from './cell-auth-headers.js'

type ZoteroCellContract = Pick<ShrubberyContract, 'auth' | 'runtime'> & {
  readonly rawMcp: { callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown> }
  readonly mcp: { callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown> }
}

export interface ZoteroSourceRead {
  readonly item: ZoteroSourceItem | null
  readonly annotations: readonly ZoteroSourceAnnotation[]
  readonly incomingWires: readonly ZoteroSourceIncomingWire[]
  readonly error: string | null
}

export const QUOTES_FROM_PREDICATE = 'http://mnemosyne.ai/vocab#quotesFrom'
export const CITES_EVIDENCE_PREDICATE = 'http://mnemosyne.ai/vocab#citesEvidence'

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function headers(contract: ZoteroCellContract): Record<string, string> {
  return cellAuthHeaders(contract)
}

async function fetchJson<T>(
  contract: ZoteroCellContract,
  graphId: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const apiBase = trimTrailingSlash(contract.runtime.graphBaseUrl(graphId))
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      ...headers(contract),
      ...(init.headers ?? {}),
    },
    cache: init.cache ?? 'no-store',
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => response.statusText)
    throw new Error(detail || `Zotero request failed: ${response.status}`)
  }
  return response.json() as Promise<T>
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function yearFrom(...values: unknown[]): string | null {
  for (const value of values) {
    const raw = text(value)
    if (!raw) continue
    const match = /\d{4}/.exec(raw)
    if (match) return match[0]
  }
  return null
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function tagsFrom(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const raw = typeof entry === 'string' ? entry : objectValue(entry).tag
    const tag = text(raw)
    const key = tag?.toLowerCase()
    if (!tag || !key || seen.has(key)) continue
    seen.add(key)
    out.push(tag)
  }
  return out
}

export function zoteroKeyFromArtifactId(artifactId: string): string {
  return artifactId.trim().replace(/^zot-/, '')
}

export function artifactIdFromZoteroKey(key: string): string {
  const clean = key.trim().replace(/^zot-/, '')
  return clean ? `zot-${clean}` : ''
}

export function normalizeZoteroItem(raw: unknown, fallbackKey: string): ZoteroSourceItem {
  const root = objectValue(raw)
  const data = objectValue(root.data)
  const meta = objectValue(root.meta)
  const key = text(root.key) ?? text(data.key) ?? fallbackKey
  return {
    key,
    title: text(data.title) ?? text(root.title) ?? null,
    label: text(root.label) ?? text(data.label) ?? null,
    itemType: text(data.itemType) ?? text(root.itemType) ?? null,
    creatorSummary: text(meta.creatorSummary) ?? text(root.creatorSummary) ?? null,
    year: yearFrom(meta.parsedDate, root.year, data.date),
    abstractNote: text(data.abstractNote) ?? text(root.abstractNote) ?? null,
    tags: tagsFrom(data.tags ?? root.tags),
  }
}

export function normalizeCitationSearchItem(raw: unknown): CitationPickerItem | null {
  const row = objectValue(raw)
  const key = text(row.key) ?? text(row.id)
  if (!key) return null
  return {
    key,
    title: text(row.title) ?? text(row.label) ?? key,
    citation: text(row.citation),
    itemType: text(row.itemType) ?? text(row.item_type),
    creatorSummary: text(row.creatorSummary) ?? text(row.creator_summary),
    year: yearFrom(row.year, row.date),
  }
}

export function normalizeZoteroAnnotation(raw: unknown): ZoteroSourceAnnotation | null {
  const row = objectValue(raw)
  const key = text(row.key) ?? text(row.id)
  if (!key) return null
  return {
    key,
    kind: text(row.kind) ?? 'annotation',
    text: text(row.text),
    comment: text(row.comment),
    color: text(row.color),
    page: text(row.page),
  }
}

export function normalizeIncomingWire(raw: unknown): ZoteroSourceIncomingWire | null {
  const row = objectValue(raw)
  const id = text(row.id) ?? text(row.wireId) ?? text(row.wire_id)
  if (!id) return null
  return {
    id,
    predicateLabel: text(row.predicateLabel) ?? text(row.predicate_label),
    otherDocumentId: text(row.otherDocumentId) ?? text(row.other_document_id),
    otherBlockId: text(row.otherBlockId) ?? text(row.other_block_id),
    otherTitle: text(row.otherTitle) ?? text(row.other_title),
    otherSnippet: text(row.otherSnippet) ?? text(row.other_snippet),
  }
}

const localBase = '/services/zotero'

function localItem(key: string): string {
  if (!/^[A-Z0-9]{8}$/.test(key)) throw new Error('Invalid Zotero key.')
  return localBase + '/items/' + key
}

export function openLocalZotero(contract: ZoteroCellContract, graphId: string, url: string): Promise<unknown> {
  const match = /^zotero:\/\/(select|open-pdf)\/library\/items\/([A-Z0-9]{8})$/.exec(url)
  if (!match || contract.runtime.mode() !== 'local') return Promise.reject(new Error('Invalid local Zotero link.'))
  return fetchJson(contract, graphId, localItem(match[2]) + (match[1] === 'select' ? '/open' : '/pdf'), { method: 'POST' })
}

// The local engine supports document links. Store a bibliographic snapshot only
// on explicit citation. Never rewrite an existing document or copy private notes.
async function localSource(contract: ZoteroCellContract, graphId: string, key: string) {
  const path = localItem(key)
  const artifactId = artifactIdFromZoteroKey(key)
  const marker = 'Zotero item ' + key
  try {
    const existing = objectValue(await contract.mcp.callTool('read_document', { graphId, documentId: artifactId }))
    if (!text(existing.content)?.includes(marker)) throw new Error('A different document already uses ' + artifactId)
    return { artifactId }
  } catch (e) {
    if (!(e instanceof Error && e.message.endsWith('document not found: ' + artifactId))) throw e
  }
  const raw = await fetchJson<unknown>(contract, graphId, path)
  const item = normalizeZoteroItem(raw, key)
  if (item.key !== key || !item.title) throw new Error('This Zotero reference has no matching title.')
  const data = objectValue(objectValue(raw).data)
  const lines = [marker, item.title, [item.creatorSummary, item.year].filter(Boolean).join(' · '),
    text(data.DOI), text(data.url), 'zotero://select/library/items/' + key].filter(Boolean)
  const content = lines.map((line, i) => ({
    type: 'paragraph', attrs: { 'data-block-id': artifactId + '-' + i },
    content: [{ type: 'text', text: line }],
  }))
  await contract.mcp.callTool('create_document_once', {
    graph_id: graphId, document_id: artifactId, title: Array.from('Zotero · ' + item.title).slice(0, 96).join('').trimEnd(),
    order: Date.now(), tiptapJson: { type: 'doc', content },
  })
  return { artifactId }
}

async function localIncoming(contract: ZoteroCellContract, graphId: string, documentId: string) {
  const raw = objectValue(await contract.mcp.callTool('get_wires', { graphId, documentId, direction: 'incoming' }))
  if (!Array.isArray(raw.wires)) throw new Error('Could not read incoming citations.')
  return raw.wires.map(objectValue).map(w => ({
    ...w, predicateUri: w.predicateUri, otherDocumentId: w.sourceDocumentId, otherBlockId: w.sourceBlockId,
    otherTitle: w.sourceTitle, otherSnippet: w.sourceSnippet,
  }))
}

export async function materializeZoteroSource(
  contract: ZoteroCellContract,
  graphId: string,
  zoteroKey: string,
): Promise<unknown> {
  if (contract.runtime.mode() === 'local') return localSource(contract, graphId, zoteroKey)
  return fetchJson<unknown>(
    contract,
    graphId,
    `/zotero/${encodeURIComponent(graphId)}/sources`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: zoteroKey }),
    },
  )
}

export function materializedSourceArtifactId(raw: unknown, fallbackKey: string): string {
  const row = objectValue(raw)
  return (
    text(row.artifactId) ??
    text(row.artifact_id) ??
    text(row.id) ??
    artifactIdFromZoteroKey(fallbackKey)
  )
}

export async function searchZoteroItems(
  contract: ZoteroCellContract,
  graphId: string,
  query: string,
  limit = 20,
): Promise<readonly CitationPickerItem[]> {
  const qs = new URLSearchParams({ q: query, limit: String(limit) })
  const rows = await fetchJson<unknown[]>(
    contract,
    graphId,
    contract.runtime.mode() === 'local' ? `${localBase}/search?${qs.toString()}` :
      `/zotero/${encodeURIComponent(graphId)}/search?${qs.toString()}`,
  )
  return Array.isArray(rows)
    ? rows.map(normalizeCitationSearchItem).filter((item): item is CitationPickerItem => item !== null)
    : []
}

export interface ZoteroGroundingWireRequest {
  readonly sourceDocumentId: string
  readonly sourceBlockId?: string | null
  readonly targetArtifactId: string
  readonly targetGraphId?: string | null
  readonly predicate?: string
}

export async function createZoteroGroundingWire(
  contract: ZoteroCellContract,
  graphId: string,
  request: ZoteroGroundingWireRequest,
): Promise<unknown> {
  if (contract.runtime.mode() === 'local') {
    const { sourceDocumentId, targetArtifactId: targetDocumentId } = request
    const predicate = request.predicate ?? CITES_EVIDENCE_PREDICATE
    const sourceBlockId = request.sourceBlockId || null
    // The editor can show a block before the engine has received it. Wait
    // for the authoritative block, never retry a possibly accepted write.
    for (let attempt = 0; ; attempt++) {
      try {
        const doc = { graphId, documentId: sourceDocumentId }
        if (sourceBlockId) await contract.rawMcp.callTool('get_block', { ...doc, blockId: sourceBlockId })
        else await contract.rawMcp.callTool('read_document', { ...doc, maxChars: 100 })
        break
      } catch (error) {
        const pending = error instanceof Error && (
          error.message.endsWith('document not found: ' + sourceDocumentId) ||
          error.message.endsWith('block ' + sourceBlockId + ' not found in document ' + sourceDocumentId)
        )
        if (attempt >= 40 || !pending) throw error
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    const incoming = await localIncoming(contract, graphId, targetDocumentId)
    const existing = incoming.find(w => w.otherDocumentId === sourceDocumentId &&
      (w.otherBlockId ?? null) === sourceBlockId && w.predicateUri === predicate)
    if (existing) return existing
    return contract.mcp.callTool('create_wires', { graphId, wires: [{
      sourceDocumentId, ...(sourceBlockId ? { sourceBlockId } : {}), targetDocumentId, predicate, bidirectional: false,
    }] })
  }
  return fetchJson<unknown>(
    contract,
    graphId,
    `/wires/${encodeURIComponent(graphId)}/document/${encodeURIComponent(request.sourceDocumentId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_block_id: request.sourceBlockId || null,
        target_kind: 'artifact',
        target_graph_id: request.targetGraphId || graphId,
        target_artifact_id: request.targetArtifactId,
        predicate: request.predicate ?? CITES_EVIDENCE_PREDICATE,
        bidirectional: false,
      }),
    },
  )
}

export async function loadZoteroSource(
  contract: ZoteroCellContract,
  graphId: string,
  artifactId: string,
  zoteroKey = zoteroKeyFromArtifactId(artifactId),
): Promise<ZoteroSourceRead> {
  const key = zoteroKey.trim()
  if (!key) throw new Error(`Zotero source artifact has no key: ${artifactId}`)
  const local = contract.runtime.mode() === 'local'
  const path = local ? localItem(key) : `/zotero/items/${encodeURIComponent(key)}`
  const [itemRes, wiresRes, annotationsRes] = await Promise.allSettled([
    fetchJson<unknown>(contract, graphId, path),
    local ? localIncoming(contract, graphId, artifactId) :
      fetchJson<unknown[]>(contract, graphId, `/wires/${encodeURIComponent(graphId)}/artifact/${encodeURIComponent(artifactId)}/incoming`),
    local ? fetchJson<{ notes: unknown[], pdfs: { key: string, title: string }[] }>(contract, graphId, path + '/annotations') :
      fetchJson<unknown[]>(contract, graphId, `/zotero/${encodeURIComponent(graphId)}/sources/${encodeURIComponent(key)}/annotations`),
  ])
  const children = annotationsRes.status === 'fulfilled' ? annotationsRes.value : []
  const notes = Array.isArray(children) ? children : children.notes
  const item = itemRes.status === 'fulfilled' ? {
    ...normalizeZoteroItem(itemRes.value, key),
    ...(local ? { localPdfs: Array.isArray(children) ? [] : children.pdfs } : {}),
  } : null
  const incomingWires = wiresRes.status === 'fulfilled' && Array.isArray(wiresRes.value)
    ? wiresRes.value.map(normalizeIncomingWire).filter((wire): wire is ZoteroSourceIncomingWire => wire !== null)
    : []
  const annotations = Array.isArray(notes)
    ? notes.map(normalizeZoteroAnnotation).filter((annotation): annotation is ZoteroSourceAnnotation => annotation !== null)
    : []

  const errors = [itemRes, wiresRes, annotationsRes]
    .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
    .map(result => result.reason instanceof Error ? result.reason.message : String(result.reason))
  return {
    item,
    incomingWires,
    annotations,
    error: errors.length ? [...new Set(errors)].join('\n') : null,
  }
}
