/**
 * Reuse bodies from one committed bundle. Never reuse authority, metadata,
 * the manifest or receipts. A reassembled object goes through exactly the
 * same validation and atomic commit as an ordinary pull.
 */
import { sha256Digest } from '@shrubbery/nucleus/web-crypto'
import type { SourceBundle, SourceManifestMember } from './source-mirror.js'

const format = 'sophia.source-parts/1'
const limit = 256
const bytes = new TextEncoder()
type ObjectValue = Record<string, unknown>
type Slot = { parent: ObjectValue; field: string }
type Offered = { member: SourceManifestMember; body: unknown; size: number; key: string }

function invalid(): never {
  throw Error('SourceMirror: incomplete or mismatched source transfer')
}

function record(value: unknown): ObjectValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as ObjectValue
}

function bounded(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024 && bytes.encode(value).length <= 1024
}

function slots(bundle: ObjectValue): Map<string, Slot> {
  const found = new Map<string, Slot>()
  function add(id: string, value: unknown, field: string) {
    const parent = record(value)
    if (!Object.hasOwn(parent, field) || found.has(id)) invalid()
    found.set(id, { parent, field })
  }
  add('workspace', bundle.workspace, 'updateBase64')
  add('legacy-rdf-baseline', record(bundle.legacyBaseline).rdfSnapshot, 'data')
  add('rdf-projection-snapshot', bundle.projectionSnapshot, 'data')
  if ('semanticCorpus' in bundle) add('semantic-corpus', bundle, 'semanticCorpus')
  for (const [property, prefix, id, field] of [
    ['documents', 'document:', 'documentId', 'updateBase64'],
    ['documentHistory', 'document-history:', 'historyId', 'payload'],
    ['resources', 'resource:', 'resourceId', 'dataBase64'],
  ] as const) {
    if (!(property in bundle)) continue
    const rows = bundle[property]
    if (!Array.isArray(rows)) invalid()
    for (const item of rows) {
      const key = record(item)[id]
      if (typeof key !== 'string') invalid()
      add(prefix + key, item, field)
    }
  }
  return found
}

function bodySize(body: unknown): number {
  // Size only ranks offers. The complete manifest always decides identity.
  if (typeof body === 'string') return body.length
  if (body && typeof body === 'object') return JSON.stringify(body).length
  return 0
}

export async function partKey(graph: string, life: string, m: SourceManifestMember): Promise<string> {
  const framed = JSON.stringify([
    format, graph, life, m.sourceKind, m.objectId, m.objectIncarnation ?? null, m.localDigest,
  ])
  const digest = new Uint8Array(await sha256Digest(bytes.encode(framed).buffer as ArrayBuffer))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function offerParts(bundle: SourceBundle): Promise<Offered[]> {
  if (bundle.provisional || !bundle.complete || !bundle.manifest.complete ||
      !bounded(bundle.graphId) || !bounded(bundle.graphIncarnation)) return []
  const candidates: Offered[] = []
  const bodies = slots(record(bundle))
  for (const member of bundle.manifest.members) {
    const slot = bodies.get(member.objectId)
    if (!slot || !member.durable || !bounded(member.objectId) || !bounded(member.sourceKind) ||
        (member.objectIncarnation != null && !bounded(member.objectIncarnation)) ||
        !/^[0-9a-f]{64}$/.test(member.localDigest)) continue
    const body = slot.parent[slot.field]
    const size = bodySize(body)
    if (size >= 1024) candidates.push({ member, body, size, key: '' })
  }
  const selected = candidates.sort((a, b) => b.size - a.size).slice(0, limit)
  if (selected.reduce((sum, part) => sum + part.size, 0) < 4096) return []
  await Promise.all(selected.map(async part => {
    part.key = await partKey(bundle.graphId, bundle.graphIncarnation, part.member)
  }))
  return selected
}

/** Restores only declared null fields in the fresh wire object. Each
 * reference is an index into this request's offer. Never interpret an
 * arbitrary path, take metadata from a prior pull, or change a prior body. */
export function assembleParts(
  graphId: string, life: string, offered: readonly Offered[], reply: unknown,
): SourceBundle {
  const wire = record(reply)
  if (!('transfer' in wire || 'partial' in wire || 'reused' in wire)) {
    return wire as unknown as SourceBundle
  }
  if (wire.transfer !== format || 'complete' in wire || 'manifest' in wire ||
      !Array.isArray(wire.reused) || !wire.reused.length || wire.reused.length > offered.length) invalid()
  const partial = record(wire.partial)
  const manifest = record(partial.manifest)
  if (partial.complete !== false || partial.provisional || partial.graphId !== graphId ||
      partial.graphIncarnation !== life || manifest.complete !== true || !Array.isArray(manifest.members)) invalid()
  const members = new Map<string, ObjectValue>()
  for (const row of manifest.members) {
    const member = record(row)
    if (typeof member.objectId !== 'string' || members.has(member.objectId)) invalid()
    members.set(member.objectId, member)
  }
  const locations = slots(partial)
  for (const index of wire.reused) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= offered.length) invalid()
    const { member: previous, body } = offered[index]
    const member = members.get(previous.objectId)
    const slot = locations.get(previous.objectId)
    if (!slot || slot.parent[slot.field] !== null || member?.durable !== true ||
        member.sourceKind !== previous.sourceKind || member.localDigest !== previous.localDigest ||
        (member.objectIncarnation ?? null) !== (previous.objectIncarnation ?? null)) invalid()
    slot.parent[slot.field] = typeof body === 'string' ? body : structuredClone(body)
    locations.delete(previous.objectId)
  }
  for (const slot of locations.values()) {
    if (slot.parent[slot.field] === null) invalid()
  }
  return { ...partial, complete: true } as unknown as SourceBundle
}
