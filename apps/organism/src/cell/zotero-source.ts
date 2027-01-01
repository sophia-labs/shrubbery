/**
 * Zotero sources in a graph.
 *
 * A source's page is live: its details, notes and highlights are read from the Zotero on this computer each time, by
 * way of the engine's Zotero service (`services/zotero`). What the graph keeps is what was asked for: citing a source
 * saves one document `zot-<key>` with its bibliographic details, and a wire from the citing block to it.
 */

import type {
  CitationNotice,
  CitationPickerItem,
  ZoteroSourceAnnotation,
  ZoteroSourceIncomingWire,
  ZoteroSourceItem,
} from '@shrubbery/runtime'
import type { ShrubberyContract } from '@shrubbery/nucleus'
import { ZoteroProblem, checkZotero, zoteroNotice, zoteroRequest, type ZoteroConnection } from './zotero-connection.js'

type ZoteroCellContract = Pick<ShrubberyContract, 'auth' | 'runtime'> & {
  readonly rawMcp: { callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown> }
  readonly mcp: { callTool(name: string, args: Readonly<Record<string, unknown>>): Promise<unknown> }
}

export interface ZoteroSourceRead {
  readonly item: ZoteroSourceItem | null
  readonly annotations: readonly ZoteroSourceAnnotation[]
  readonly incomingWires: readonly ZoteroSourceIncomingWire[]
  /** How Zotero was when this was read. */
  readonly connection: ZoteroConnection
  /** Why part of it is missing, in words, when Zotero is the reason. */
  readonly notice: CitationNotice | null
  /** What else went wrong. */
  readonly error: string | null
}

export const QUOTES_FROM_PREDICATE = 'http://mnemosyne.ai/vocab#quotesFrom'
export const CITES_EVIDENCE_PREDICATE = 'http://mnemosyne.ai/vocab#citesEvidence'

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

const KEY = /^[A-Z0-9]{8}$/

/** `zot-` and a Zotero key, which is what citing a source makes. Another document may begin with `zot-` too. */
export function isZoteroSourceId(documentId: string): boolean {
  return documentId.startsWith('zot-') && KEY.test(documentId.slice(4))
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

function incomingWire(raw: unknown): ZoteroSourceIncomingWire | null {
  const row = objectValue(raw)
  const id = text(row.id) ?? text(row.wireId)
  if (!id) return null
  return {
    id,
    predicateUri: text(row.predicateUri),
    otherDocumentId: text(row.sourceDocumentId),
    otherBlockId: text(row.sourceBlockId),
    otherTitle: text(row.sourceTitle),
    otherSnippet: text(row.sourceSnippet),
  }
}

function itemPath(key: string): string {
  if (!KEY.test(key)) throw new Error(`${key} is not a Zotero key.`)
  return `/items/${key}`
}

/** Open a source or a PDF in the Zotero on the computer Sophia runs on. */
export function openLocalZotero(contract: ZoteroCellContract, graphId: string, url: string): Promise<unknown> {
  const [, verb, key] = /^zotero:\/\/(select|open-pdf)\/library\/items\/([A-Z0-9]{8})$/.exec(url) ?? []
  if (!key) return Promise.reject(new Error('That is not a link to a source in My Library.'))
  return zoteroRequest(contract, graphId, itemPath(key) + (verb === 'select' ? '/open' : '/pdf'), 'POST')
}

const snapshotMarker = (key: string): string => `Zotero item ${key}`

/** The saved document of a source, null when there is none. A document that is not one is an error, never touched. */
async function readSnapshot(contract: ZoteroCellContract, graphId: string, artifactId: string): Promise<Record<string, unknown> | null> {
  try {
    const saved = objectValue(await contract.mcp.callTool('read_document', { graphId, documentId: artifactId }))
    if (!text(saved.content)?.includes(snapshotMarker(zoteroKeyFromArtifactId(artifactId)))) {
      throw new Error(`A different document already uses ${artifactId}`)
    }
    return saved
  } catch (error) {
    if (error instanceof Error && error.message.endsWith(`document not found: ${artifactId}`)) return null
    throw error
  }
}

/**
 * Save a source's bibliographic details in the graph, once: an existing document is left as it is. Its notes and
 * highlights are never saved by this. A source that is already in the graph can be cited with Zotero closed.
 */
export async function materializeZoteroSource(contract: ZoteroCellContract, graphId: string, key: string): Promise<string> {
  const path = itemPath(key)
  const artifactId = artifactIdFromZoteroKey(key)
  if (await readSnapshot(contract, graphId, artifactId)) return artifactId
  const raw = await zoteroRequest<unknown>(contract, graphId, path)
  const item = normalizeZoteroItem(raw, key)
  if (item.key !== key || !item.title) throw new Error('This Zotero reference has no matching title.')
  const data = objectValue(objectValue(raw).data)
  const lines = [snapshotMarker(key), item.title, [item.creatorSummary, item.year].filter(Boolean).join(' · '),
    text(data.DOI), text(data.url), `zotero://select/library/items/${key}`].filter(Boolean)
  const content = lines.map((line, i) => ({
    type: 'paragraph', attrs: { 'data-block-id': `${artifactId}-${i}` },
    content: [{ type: 'text', text: line }],
  }))
  await contract.mcp.callTool('create_document_once', {
    graph_id: graphId, document_id: artifactId, title: Array.from(SNAPSHOT_TITLE + item.title).slice(0, 96).join('').trimEnd(),
    order: Date.now(), tiptapJson: { type: 'doc', content },
  })
  return artifactId
}

const SNAPSHOT_TITLE = 'Zotero · '

async function readIncoming(contract: ZoteroCellContract, graphId: string, documentId: string): Promise<readonly ZoteroSourceIncomingWire[]> {
  const raw = objectValue(await contract.mcp.callTool('get_wires', { graphId, documentId, direction: 'incoming' }))
  if (!Array.isArray(raw.wires)) throw new Error('Could not read incoming citations.')
  return raw.wires.map(incomingWire).filter((wire): wire is ZoteroSourceIncomingWire => wire !== null)
}

export async function searchZoteroItems(
  contract: ZoteroCellContract,
  graphId: string,
  query: string,
  limit = 20,
): Promise<readonly CitationPickerItem[]> {
  const rows = await zoteroRequest<unknown>(contract, graphId, `/search?${new URLSearchParams({ q: query, limit: String(limit) })}`)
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

/** Wire the citing block to the source's document. The same wire is made once however often it is asked for. */
export async function createZoteroGroundingWire(
  contract: ZoteroCellContract,
  graphId: string,
  request: ZoteroGroundingWireRequest,
): Promise<void> {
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
  const incoming = await readIncoming(contract, graphId, targetDocumentId)
  if (incoming.some(wire => wire.otherDocumentId === sourceDocumentId &&
    (wire.otherBlockId ?? null) === sourceBlockId && wire.predicateUri === predicate)) return
  await contract.mcp.callTool('create_wires', { graphId, wires: [{
    sourceDocumentId, ...(sourceBlockId ? { sourceBlockId } : {}), targetDocumentId, predicate, bidirectional: false,
  }] })
}

const message = (error: unknown): string => error instanceof Error ? error.message : String(error)

async function savedItem(contract: ZoteroCellContract, graphId: string, artifactId: string): Promise<ZoteroSourceItem | null> {
  const saved = await readSnapshot(contract, graphId, artifactId)
  if (!saved) return null
  const key = zoteroKeyFromArtifactId(artifactId)
  // The document's own title is cut at 96 characters; its second block has the whole of it.
  const block = objectValue(objectValue(await contract.mcp.callTool('get_block', {
    graphId, documentId: artifactId, blockId: `${artifactId}-1`,
  }).catch(() => null)).block)
  return { key, title: text(block.textContent) ?? text(saved.title)?.replace(SNAPSHOT_TITLE, '') ?? null }
}

/** Everything a source's page shows. Without Zotero it is what the graph has, and a notice that says why. */
export async function loadZoteroSource(
  contract: ZoteroCellContract,
  graphId: string,
  artifactId: string,
  zoteroKey = zoteroKeyFromArtifactId(artifactId),
): Promise<ZoteroSourceRead> {
  const path = itemPath(zoteroKey.trim())
  const errors: string[] = []
  const reading = readIncoming(contract, graphId, artifactId).catch(error => {
    errors.push(message(error))
    return []
  })
  let connection = await checkZotero(contract, graphId)
  let item: ZoteroSourceItem | null = null
  let annotations: readonly ZoteroSourceAnnotation[] = []
  if (connection.state === 'ready' || connection.state === 'empty') {
    try {
      const [raw, children] = await Promise.all([
        zoteroRequest<unknown>(contract, graphId, path),
        zoteroRequest<{ notes?: unknown[]; pdfs?: { key: string; title: string }[] }>(contract, graphId, `${path}/annotations`),
      ])
      item = { ...normalizeZoteroItem(raw, zoteroKey.trim()), localPdfs: children.pdfs ?? [] }
      annotations = (children.notes ?? []).map(normalizeZoteroAnnotation)
        .filter((annotation): annotation is ZoteroSourceAnnotation => annotation !== null)
      connection = { ...connection, state: 'ready' }
    } catch (error) {
      if (error instanceof ZoteroProblem) connection = { ...connection, state: error.connection.state }
      else errors.push(message(error))
    }
  }
  if (!item) {
    item = await savedItem(contract, graphId, artifactId).catch(error => {
      errors.push(message(error))
      return null
    })
  }
  const incomingWires = await reading
  return {
    item, annotations, incomingWires, connection,
    notice: zoteroNotice(connection),
    error: errors.length ? [...new Set(errors)].join('\n') : null,
  }
}
