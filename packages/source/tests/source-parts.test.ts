import { describe, expect, it } from 'vitest'
import {
  createProvisionalSourceBundle, MemorySourceMirrorStorage, SourceMirrorManager,
  validateSourceBundle, type SourceBundle, type SourceManifestMember,
} from '../src/mirror/source-mirror.js'
import { assembleParts, offerParts, partKey } from '../src/mirror/source-parts.js'
import { McpSourceSyncTransport } from '../src/mirror/source-sync-transport.js'

const format = 'sophia.source-parts/1'
const graphId = 'quartos'
const graphIncarnation = '22222222-1234-4234-8234-765432109876'
const identity = { userId: 'alice', graphId, localKey: 'bob/quartos' }
const body = Buffer.from('The messenger stops. '.repeat(600)).toString('base64')
const owner = { owner: 'user:bob', generation: 1 }

async function complete(): Promise<SourceBundle> {
  const init = await createProvisionalSourceBundle({
    graphId, graphIncarnation, workspaceUpdateBase64: body, title: 'Quartos', now: 500,
  })
  const result = { ...init, provisional: false, sourceCapabilities: { knownSourceParts: 1 } }
  await validateSourceBundle(result, graphId, graphIncarnation)
  return result
}

function wire(bundle: SourceBundle) {
  return { transfer: format, reused: [0], partial: {
    ...structuredClone(bundle), complete: false, workspace: { ...bundle.workspace, updateBase64: null },
  } }
}

function setup(original: SourceBundle) {
  let selected = true
  let scope = { ...owner }
  const storage = new MemorySourceMirrorStorage()
  const requests: { args: Readonly<Record<string, unknown>>; scope: unknown }[] = []
  let reply: () => unknown = () => structuredClone(original)
  const transport = new McpSourceSyncTransport({
    async callTool(name, args, options) {
      expect(name).toBe('source_pull')
      requests.push({ args, scope: options?.authority })
      return reply()
    },
  })
  function open() {
    return new SourceMirrorManager({
      storage, identity, transport, authority: () => scope, stillSelected: () => selected,
    })
  }
  return {
    open, storage, requests,
    respond(fn: () => unknown) { reply = fn },
    change(why: string) {
      if (why === 'account') selected = false
      if (why === 'generation') scope = { ...scope, generation: 2 }
      if (why === 'owner') scope = { ...scope, owner: 'user:alice' }
    },
  }
}

function member(sourceKind: SourceManifestMember['sourceKind'], objectId: string, life: string | null = null): SourceManifestMember {
  return { sourceKind, objectId, objectIncarnation: life, localDigest: 'd'.repeat(64), sourceVersion: '1', durable: true }
}

describe('known source parts', () => {
  it('agrees with the native wire key including quotation marks, line endings and multibyte characters', async () => {
    const source = member('ydoc', 'document:早期 "part"\n', 'doc:1')
    expect(await partKey(graphId, 'G:1', source)).toBe('2239671f2e641f09c749e4ea3dad17df2fceffae123b7f57325f9646a0f653fb')
    expect(await partKey(graphId, 'G:2', source)).toBe('090c3b1a00464354402dd2362d6dd53c9bad9bd7aac52ec586320f88c42a6563')
  })

  it('offers only on the second bound pull, across a browser restart, and validates a complete result', async () => {
    const original = await complete()
    const app = setup(original)
    const first = app.open()
    await first.pull()
    expect(app.requests[0]).toEqual({ args: { graphId }, scope: owner })
    const reader = app.open()
    await reader.open()
    const next = { ...original, sourceCapabilities: { ...original.sourceCapabilities, next: 7 } }
    app.respond(() => wire(next))
    const received = await reader.pull()
    expect(app.requests[1]).toEqual({
      scope: owner, args: { graphId, graphIncarnation, knownSourceParts: (await offerParts(original)).map(x => x.key) },
    })
    expect(received).toEqual(next)
    expect(await app.storage.readMirror(reader.key)).toMatchObject({ authority: owner, bundle: next })
    expect(first.bundle()).toEqual(original)
    // An older engine receiving an offer can also send a normal answer.
    app.respond(() => structuredClone(original))
    expect(await reader.pull()).toEqual(original)
    expect(app.requests).toHaveLength(3)
  })

  it.each(['owner', 'generation', 'account'])('fails closed if the %s changes in flight', async why => {
    const b = await complete()
    const app = setup(b)
    const manager = app.open()
    await manager.pull()
    const before = await app.storage.readMirror(manager.key)
    app.respond(() => { app.change(why); return wire(b) })
    await expect(manager.pull()).rejects.toThrow(/workspace changed/)
    expect(await app.storage.readMirror(manager.key)).toBe(before)
    expect(app.requests).toHaveLength(2)
  })

  it('rechecks the account after reconstruction and before the storage transaction', async () => {
    const b = await complete()
    const app = setup(b)
    const manager = app.open()
    await manager.pull()
    const before = await app.storage.readMirror(manager.key)
    app.respond(() => {
      const reply = wire(b)
      // Lose the account as validation reads the reconstructed schema.
      Object.defineProperty(reply.partial, 'schemaVersion', {
        enumerable: true,
        get() { app.change('account'); return b.schemaVersion },
      })
      return reply
    })
    await expect(manager.pull()).rejects.toThrow(/workspace changed/)
    expect(await app.storage.readMirror(manager.key)).toBe(before)
    expect(app.requests).toHaveLength(2)
  })

  it.each(['owner', 'generation'])('sends no digest for an earlier %s', async why => {
    const app = setup(await complete())
    const manager = app.open()
    await manager.pull()
    app.change(why)
    app.respond(() => { throw new Error('unavailable') })
    await expect(manager.pull()).rejects.toThrow()
    expect(app.requests).toHaveLength(2)
    expect(app.requests[1].args).not.toHaveProperty('knownSourceParts')
  })

  it('leaves the last good commit intact on failed validation, storage pressure and revocation', async () => {
    const b = await complete()
    const app = setup(b)
    const manager = app.open()
    await manager.pull()
    const before = await app.storage.readMirror(manager.key)
    app.respond(() => {
      const result = wire(b)
      result.partial.manifest = { ...b.manifest, sourceManifestHash: '0'.repeat(64) }
      return result
    })
    await expect(manager.pull()).rejects.toThrow(/manifest/)
    app.storage.failNextMirrorCommit = new Error('quota')
    app.respond(() => wire(b))
    await expect(manager.pull()).rejects.toThrow(/quota/)
    app.respond(() => { throw new Error('forbidden') })
    await expect(manager.pull()).rejects.toThrow(/forbidden/)
    expect(app.requests).toHaveLength(4)
    expect(await app.storage.readMirror(manager.key)).toBe(before)
    expect(manager.bundle()).toEqual(b)
  })

  it('ignores small, provisional and legacy offers', async () => {
    const b = await complete()
    expect(await offerParts({ ...b, provisional: true })).toEqual([])
    expect(await offerParts({ ...b, workspace: { ...b.workspace, updateBase64: 'eA==' } })).toEqual([])
    const app = setup({ ...b, sourceCapabilities: {} })
    const manager = app.open()
    await manager.pull()
    await manager.pull()
    expect(app.requests[1].args).toEqual({ graphId, graphIncarnation })
  })

  it('rejects missing declarations, mixed formats and unoffered bodies before validation', async () => {
    const b = await complete()
    const good = wire(b)
    const offered = await offerParts(b)
    for (const bad of [
      { ...good, transfer: 'future' }, { ...good, complete: true }, { ...good, partial: b },
      { ...good, partial: { ...good.partial, graphId: 'other' } },
      { ...good, partial: { ...good.partial, graphIncarnation: 'other' } },
      { ...good, partial: { ...good.partial, workspace: b.workspace } },
      { ...good, partial: { ...good.partial, semanticCorpus: null } },
      ...[[], ['0'], [-1], [1], [0, 0], [false], [null]].map(reused => ({ ...good, reused })),
    ]) {
      expect(() => assembleParts(graphId, graphIncarnation, offered, structuredClone(bad))).toThrow()
    }
    const member = good.partial.manifest.members.find(item => item.objectId === 'workspace')!
    for (const patch of [{ localDigest: 'a'.repeat(64) }, { durable: false }, { objectIncarnation: 'new' }]) {
      const bad = structuredClone(good)
      Object.assign(bad.partial.manifest.members.find(item => item.objectId === member.objectId)!, patch)
      expect(() => assembleParts(graphId, graphIncarnation, offered, bad)).toThrow()
    }
    expect(() => assembleParts(graphId, graphIncarnation, [], good)).toThrow()
  })

  it('can reuse ordered bodies after the document list changes without restoring stale metadata', async () => {
    const b = await complete()
    const docs = ['A', 'B'].map(documentId => ({
      documentId, documentIncarnation: 'alive', revision: 1,
      updateBase64: documentId.repeat(2048), digest: 'd'.repeat(64),
    }))
    const history = { documentId: 'A', historyId: 'h', snapshotId: 's', meta: {}, payload: { note: body } }
    const members = [
      ...b.manifest.members, ...docs.map(row => member('ydoc', 'document:' + row.documentId, 'alive')),
      member('event-log', 'document-history:h'), member('current-state', 'resource:r'),
    ]
    const input = {
      ...b, documents: docs, documentHistory: [history], manifest: { ...b.manifest, members },
      resources: [{ resourceId: 'r', dataBase64: body }],
      projectionSnapshot: { ...b.projectionSnapshot, data: body },
      legacyBaseline: { ...b.legacyBaseline, rdfSnapshot: { ...b.legacyBaseline.rdfSnapshot, data: body } },
      semanticCorpus: [{ content: body }],
    } as unknown as SourceBundle
    const offers = await offerParts(input)
    expect(offers).toHaveLength(8)
    const partial = {
      ...structuredClone(input), complete: false,
      semanticCorpus: null, documentHistory: [{ ...history, payload: null }],
      resources: [{ resourceId: 'r', filename: 'new.png', dataBase64: null }],
      workspace: { ...input.workspace, updateBase64: null },
      legacyBaseline: { rdfSnapshot: { data: null } },
      projectionSnapshot: { ...input.projectionSnapshot, data: null, sourceRevision: 90 },
      documents: docs.slice().reverse().map(doc => ({ ...doc, revision: 99, updateBase64: null })),
    }
    const actual = assembleParts(graphId, graphIncarnation, offers, { transfer: format, reused: offers.map((_, i) => i).reverse(), partial })
    expect(actual.documents.map(row => [row.documentId, row.revision, row.updateBase64[0]])).toEqual([['B', 99, 'B'], ['A', 99, 'A']])
    expect(actual.resources?.[0]).toMatchObject({ filename: 'new.png', dataBase64: body })
    expect(actual.projectionSnapshot).toMatchObject({ data: body, sourceRevision: 90 })
    expect(actual.documentHistory?.[0].payload).toEqual(history.payload)
    expect(actual.documentHistory?.[0].payload).not.toBe(history.payload)
    expect(actual.semanticCorpus).toEqual(input.semanticCorpus)
    expect(input.documents[0].revision).toBe(1)
  })

  it('offers at most 256 parts and prioritizes the largest body', async () => {
    const b = await complete()
    const docs = Array.from({ length: 300 }, (_, i) => ({
      documentId: String(i), documentIncarnation: 'same', revision: 1,
      updateBase64: 'a'.repeat(1024 + i), digest: 'd'.repeat(64),
    }))
    const members = [...b.manifest.members, ...docs.map(row => member('ydoc', 'document:' + row.documentId, 'same'))]
    const offered = await offerParts({ ...b, documents: docs, manifest: { ...b.manifest, members } })
    expect(offered).toHaveLength(256)
    expect(offered[0].member.objectId).toBe('workspace')
    expect(offered[1].member.objectId).toBe('document:299')
    expect(new Set(offered.map(entry => entry.key)).size).toBe(256)
  })
})
