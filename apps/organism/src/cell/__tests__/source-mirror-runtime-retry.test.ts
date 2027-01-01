import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import type { AuthProvider, RestClient } from '@shrubbery/nucleus'
import {
  createProvisionalSourceBundle,
  MemoryGraphLifecycleStorage,
  MemorySourceMirrorStorage,
  sourceOperationDigest,
  sourceMirrorKey,
  type GraphLifecycleStorage,
  type SourceMirrorStorage,
  type SourceOperation,
  type SourcePushResult,
  type SourceSyncToolCaller,
} from '@shrubbery/source'
import {
  DocumentActivationManager,
  MemoryDocumentActivationStorage,
} from '../document-activation.js'
import { SourceMirrorRuntime } from '../source-mirror-runtime.js'

class FixedAuth implements AuthProvider {
  token(): string { return 'offline-retry-token' }
  userId(): string { return 'offline-retry-user' }
  isAuthenticated(): boolean { return true }
  whenReady(): Promise<void> { return Promise.resolve() }
  onChange(): () => void { return () => {} }
}

function combinedStorage(): SourceMirrorStorage & GraphLifecycleStorage {
  const mirror = new MemorySourceMirrorStorage()
  const lifecycle = new MemoryGraphLifecycleStorage()
  return {
    readMirror: key => mirror.readMirror(key),
    commitMirror: record => mirror.commitMirror(record),
    putOutbox: record => mirror.putOutbox(record),
    listOutbox: key => mirror.listOutbox(key),
    putGraphLifecycleIntent: intent => lifecycle.putGraphLifecycleIntent(intent),
    listGraphLifecycleIntents: userId => lifecycle.listGraphLifecycleIntents(userId),
  }
}

describe('SourceMirrorRuntime delivery retry', () => {
  it('searches recent room text without replacing the copy or giving up its offline fallback', async () => {
    const graphId = 'letters'
    const workspace = new Y.Doc()
    const initial = await createProvisionalSourceBundle({
      graphId, graphIncarnation: '11111111-1111-4111-8111-111111111111',
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const query = vi.fn().mockResolvedValueOnce({ boolean: true }).mockRejectedValue(new Error('offline'))
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(), caller: { callTool: async () => ({ ...initial, provisional: false }) },
      liveRest: { query } as unknown as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage: combinedStorage(),
    })
    await runtime.sync(graphId)
    const ask = 'ASK { <urn:journal> <urn:mentions> <urn:willow> }'
    expect(runtime.copyStanding(graphId)).toBe('current')
    expect(await runtime.rest.query(graphId, ask)).toMatchObject({ boolean: false })
    expect(query).not.toHaveBeenCalled()
    expect(await runtime.passages.query(graphId, ask)).toMatchObject({ boolean: true })
    expect(query).toHaveBeenCalledWith(graphId, ask)
    expect(runtime.copyStanding(graphId)).toBe('current')
    expect(await runtime.passages.query(graphId, ask)).toMatchObject({ boolean: false })
    expect(await runtime.passages.query(graphId, ask)).toMatchObject({ boolean: false })
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('offers only a non-provisional commit pulled under the current owner and generation', async () => {
    const graphId = 'letters'
    const workspace = new Y.Doc()
    const initial = await createProvisionalSourceBundle({
      graphId, graphIncarnation: '11111111-1111-4111-8111-111111111111',
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const storage = combinedStorage()
    const callTool = vi.fn(async () => ({ ...initial, provisional: false }))
    let authority: { owner: string, generation: number } | undefined
    const create = () => new SourceMirrorRuntime({
      auth: new FixedAuth(), caller: { callTool }, liveRest: {} as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage, authority: () => authority,
    })
    const first = create()
    await first.sync(graphId)
    authority = { owner: 'user:a', generation: 4 }
    const second = create()
    // An older commit without a gateway precondition remains in the mirror.
    expect(await second.savedProjection(graphId)).toBeUndefined()
    await second.sync(graphId)
    expect(callTool).toHaveBeenLastCalledWith('source_pull', { graphId, graphIncarnation: initial.graphIncarnation }, { authority })
    const reader = create()
    const saved = await reader.savedProjection(graphId)
    expect(saved).toMatchObject({
      committedAt: expect.any(Number), projection: initial.projectionSnapshot, pending: 0,
    })
    expect(saved!.listDocuments()).toEqual([])
    expect(await saved!.checkWriting()).toEqual([])
    authority = { owner: 'user:b', generation: 4 }
    expect(saved!.listDocuments()).toBeUndefined()
    expect(await saved!.checkWriting()).toBeUndefined()
    expect(await reader.savedProjection(graphId)).toBeUndefined()
    authority = { owner: 'user:a', generation: 5 }
    expect(await reader.savedProjection(graphId)).toBeUndefined()
    authority = undefined
    expect(await reader.savedProjection(graphId)).toBeUndefined()
    expect(callTool).toHaveBeenCalledTimes(2)
  })

  it('lists a clean Home without opening mirrors, pulling the authority or retrying', async () => {
    const storage = combinedStorage()
    const read = vi.spyOn(storage, 'readMirror')
    const outbox = vi.spyOn(storage, 'listOutbox')
    const callTool = vi.fn(async () => { throw new Error('no graph call from Home') })
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(), caller: { callTool }, liveRest: {} as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage, graphKey: id => 'another-owner/' + id,
    })
    await Promise.all(['a', 'b', 'c'].map(id => runtime.resumePending(id)))
    expect(outbox.mock.calls.map(([key]) => key)).toEqual(['a', 'b', 'c'].map(graphId =>
      sourceMirrorKey({ userId: 'offline-retry-user', graphId, localKey: 'another-owner/' + graphId })))
    expect(read).not.toHaveBeenCalled()
    expect(callTool).not.toHaveBeenCalled()
  })

  it('drops a delayed Home check across an account switch and ignores terminal receipts', async () => {
    const storage = combinedStorage()
    const auth = new FixedAuth()
    const runtime = new SourceMirrorRuntime({
      auth, caller: { async callTool() { throw new Error('no network') } }, liveRest: {} as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage,
    })
    const open = vi.spyOn(runtime, 'open')
    const check = vi.spyOn(storage, 'listOutbox')
    check.mockResolvedValueOnce([{ status: 'applied' }, { status: 'rejected-stale' }] as never)
    await runtime.resumePending('clean')
    check.mockResolvedValueOnce([{ status: 'pending' }] as never)
    const pending = runtime.resumePending('old')
    vi.spyOn(auth, 'userId').mockReturnValue('different-account')
    await pending
    expect(open).not.toHaveBeenCalled()
  })

  it('retains an incomplete non-fenced mirror and does not retry a permanent capacity refusal', async () => {
    let attempts = 0
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller: { async callTool() {
        attempts += 1
        throw Object.assign(new Error('Complete offline source mirror exceeds transfer capacity; online access unchanged'), { code: 'source_bundle_too_large' })
      } },
      liveRest: {} as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage: combinedStorage(),
    })
    const manager = await runtime.open('capacity-refusal')
    runtime.backgroundSync('capacity-refusal')
    await vi.waitFor(() => expect(manager.get().errorCode).toBe('source_bundle_too_large'))
    expect(manager.get()).toMatchObject({ complete: false, fenced: false, phase: 'error', pending: 0 })
    expect(manager.get().error).toContain('online access unchanged')
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(attempts).toBe(1)
    // An explicit new user/online action can retry; the automatic timer cannot.
    expect((runtime as unknown as { syncRetryTimers: Map<string, unknown> }).syncRetryTimers.size).toBe(0)
  })
  it('retries a transient source push until the durable intent has a receipt', async () => {
    const graphId = 'retry-graph'
    const graphIncarnation = '11111111-1111-4111-8111-111111111111'
    const operation: SourceOperation = {
      kind: 'graphMetadata',
      operationId: 'retry-operation',
      title: 'Retried title',
    }
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(
        Y.encodeStateAsUpdate(workspace),
      ).toString('base64'),
    })
    workspace.destroy()

    let pushAttempts = 0
    const caller: SourceSyncToolCaller = {
      async callTool(name, args) {
        if (name === 'source_pull') return bundle
        if (name !== 'source_push') throw new Error(`unexpected tool ${name}`)
        pushAttempts += 1
        if (pushAttempts === 1) throw new Error('transient 503 while cell wakes')
        const pushed = args.operations as readonly SourceOperation[]
        const receipts = await Promise.all(pushed.map(async item => ({
          operationId: item.operationId,
          digest: await sourceOperationDigest(item),
          acceptedRevision: 1,
          status: 'applied' as const,
          duplicate: false,
          outcome: { outcome: 'applied' },
        })))
        const result: SourcePushResult = {
          ok: true,
          graphId,
          graphIncarnation,
          revision: 1,
          receipts,
        }
        return result
      },
    }
    const unavailable = vi.fn(async () => {
      throw new Error('live REST is not used by this proof')
    })
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller,
      liveRest: {
        graphs: unavailable,
        query: unavailable,
        update: unavailable,
      } as unknown as RestClient,
      documentActivation: new DocumentActivationManager({
        storage: new MemoryDocumentActivationStorage(),
      }),
      storage: combinedStorage(),
    })
    const manager = await runtime.open(graphId)
    await manager.bootstrap(bundle)
    await manager.enqueue(operation)

    runtime.backgroundSync(graphId)

    await vi.waitFor(() => {
      expect(pushAttempts).toBe(2)
      expect(manager.get().pending).toBe(0)
      expect(manager.outboxRecords()).toEqual([
        expect.objectContaining({
          status: 'applied',
          attempts: 2,
          operation,
        }),
      ])
    }, { timeout: 2_000, interval: 25 })
  })

  it('delivers an intent queued while a sync is already under way, without waiting for another trigger', async () => {
    const graphId = 'queued-during-sync-graph'
    const graphIncarnation = '33333333-3333-4333-8333-333333333333'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()

    let releasePull!: () => void
    let holdPull: Promise<void> | null = new Promise<void>(resolve => { releasePull = resolve })
    let pullStarted!: () => void
    const pulling = new Promise<void>(resolve => { pullStarted = resolve })
    const pushed: string[] = []
    const caller: SourceSyncToolCaller = {
      async callTool(name, args) {
        if (name === 'source_pull') {
          if (holdPull) {
            pullStarted()
            const held = holdPull
            holdPull = null
            await held
          }
          return bundle
        }
        if (name !== 'source_push') throw new Error(`unexpected tool ${name}`)
        const operations = args.operations as readonly SourceOperation[]
        pushed.push(...operations.map(item => item.operationId))
        const receipts = await Promise.all(operations.map(async item => ({
          operationId: item.operationId,
          digest: await sourceOperationDigest(item),
          acceptedRevision: 1,
          status: 'applied' as const,
          duplicate: false,
          outcome: { outcome: 'applied' },
        })))
        const result: SourcePushResult = { ok: true, graphId, graphIncarnation, revision: 1, receipts }
        return result
      },
    }
    const unavailable = vi.fn(async () => { throw new Error('live REST is not used by this proof') })
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller,
      liveRest: { graphs: unavailable, query: unavailable, update: unavailable } as unknown as RestClient,
      documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }),
      storage: combinedStorage(),
    })
    const manager = await runtime.open(graphId)
    await manager.bootstrap(bundle)

    // A sync is under way (its flush found nothing to send; its pull is in flight) when a new intent is queued.
    runtime.backgroundSync(graphId)
    await pulling
    await manager.enqueue({ kind: 'graphMetadata', operationId: 'queued-during-sync', title: 'Queued while pulling' })
    runtime.backgroundSync(graphId)
    releasePull()

    await vi.waitFor(() => {
      expect(pushed).toEqual(['queued-during-sync'])
      expect(manager.get().pending).toBe(0)
    }, { timeout: 2_000, interval: 25 })
  })

  it('confirms an applied create to Document Activation even when the complete pull is refused', async () => {
    const graphId = 'too-large-graph'
    const graphIncarnation = '44444444-4444-4444-8444-444444444444'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const operation: SourceOperation = {
      kind: 'documentLifecycle',
      operationId: 'create-in-a-large-graph',
      action: 'create',
      documentId: 'doc-new',
      title: 'New',
      newDocumentIncarnation: '55555555-5555-4555-8555-555555555555',
    } as SourceOperation
    const caller: SourceSyncToolCaller = {
      async callTool(name, args) {
        if (name === 'source_pull') {
          throw Object.assign(new Error('Complete offline source mirror exceeds transfer capacity; online access unchanged'), { code: 'source_bundle_too_large' })
        }
        if (name !== 'source_push') throw new Error(`unexpected tool ${name}`)
        const operations = args.operations as readonly SourceOperation[]
        const receipts = await Promise.all(operations.map(async item => ({
          operationId: item.operationId,
          digest: await sourceOperationDigest(item),
          acceptedRevision: 1,
          status: 'applied' as const,
          duplicate: false,
          outcome: { outcome: 'applied' },
        })))
        const result: SourcePushResult = { ok: true, graphId, graphIncarnation, revision: 1, receipts }
        return result
      },
    }
    const unavailable = vi.fn(async () => { throw new Error('live REST is not used by this proof') })
    const documentActivation = new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() })
    const confirmed = vi.spyOn(documentActivation, 'confirmCreated')
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller,
      liveRest: { graphs: unavailable, query: unavailable, update: unavailable } as unknown as RestClient,
      documentActivation,
      storage: combinedStorage(),
    })
    const manager = await runtime.open(graphId)
    await manager.bootstrap(bundle)
    await manager.enqueue(operation)
    runtime.backgroundSync(graphId)

    await vi.waitFor(() => {
      expect(manager.get().errorCode).toBe('source_bundle_too_large')
      expect(confirmed).toHaveBeenCalledWith(
        { userId: 'offline-retry-user', graphId, documentId: 'doc-new' },
        '55555555-5555-4555-8555-555555555555',
      )
    }, { timeout: 2_000, interval: 25 })
  })

  it('after a reload, a create still waiting in the outbox is not pruned by a listing that does not carry it yet', async () => {
    const graphId = 'reload-before-delivery-graph'
    const graphIncarnation = '66666666-6666-4666-8666-666666666666'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const incarnation = '77777777-7777-4777-8777-777777777777'
    const storage = combinedStorage()
    const activationStorage = new MemoryDocumentActivationStorage()
    const offline: SourceSyncToolCaller = { async callTool() { throw new Error('offline') } }
    const unavailable = vi.fn(async () => { throw new Error('live REST is not used by this proof') })
    const liveRest = { graphs: unavailable, query: unavailable, update: unavailable } as unknown as RestClient

    // First page life: the note is created offline (queued, provisional copy cached), then the page reloads.
    const before = new DocumentActivationManager({ storage: activationStorage })
    const first = new SourceMirrorRuntime({ auth: new FixedAuth(), caller: offline, liveRest, documentActivation: before, storage })
    const firstManager = await first.open(graphId)
    await firstManager.bootstrap(bundle)
    await firstManager.enqueue({
      kind: 'documentLifecycle',
      operationId: 'create-before-reload',
      action: 'create',
      documentId: 'doc-offline',
      title: 'Offline',
      newDocumentIncarnation: incarnation,
    } as SourceOperation)
    const empty = new Y.Doc()
    await before.importMirrorDocument('offline-retry-user', graphId, { documentId: 'doc-offline', incarnation, update: Y.encodeStateAsUpdate(empty) })
    empty.destroy()

    // Second page life: same storage, fresh runtime and manager. A listing that predates the delivery arrives.
    const after = new DocumentActivationManager({ storage: activationStorage })
    const second = new SourceMirrorRuntime({ auth: new FixedAuth(), caller: offline, liveRest, documentActivation: after, storage })
    const scheduled = vi.spyOn(second, 'backgroundSync').mockImplementation(() => {})
    await second.resumePending(graphId)
    expect(scheduled).toHaveBeenCalledWith(graphId)
    await after.importCompleteMirror('offline-retry-user', graphId, [])

    expect(await activationStorage.get(JSON.stringify(['offline-retry-user', graphId, 'doc-offline']))).toBeDefined()
    expect(await after.recoveries({ userId: 'offline-retry-user', graphId, documentId: 'doc-offline' })).toEqual([])
  })

  it('a create the cell says can never succeed stops being re-sent, and the open note says it was replaced', async () => {
    const graphId = 'lost-create-graph'
    const graphIncarnation = '99999999-9999-4999-8999-999999999999'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const mine = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const theirs = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    let pushes = 0
    const caller: SourceSyncToolCaller = {
      async callTool(name, args) {
        if (name === 'source_pull') return bundle
        if (name !== 'source_push') throw new Error(`unexpected tool ${name}`)
        pushes += 1
        const operations = args.operations as readonly SourceOperation[]
        const receipts = await Promise.all(operations.map(async item => ({
          operationId: item.operationId,
          digest: await sourceOperationDigest(item),
          acceptedRevision: 1,
          status: 'accepted' as const,
          duplicate: pushes > 1,
          outcome: { outcome: 'accepted' },
          effectError: 'document incarnation conflict for doc-lost',
          effectErrorCode: 'stale_document_incarnation',
          effectRetryable: false,
        })))
        const result: SourcePushResult = { ok: false, graphId, graphIncarnation, revision: 1, receipts }
        return result
      },
    }
    const unavailable = vi.fn(async () => { throw new Error('live REST is not used by this proof') })
    const remote = new Y.Doc()
    remote.getText('body').insert(0, 'written under the other identity')
    const documentActivation = new DocumentActivationManager({
      storage: new MemoryDocumentActivationStorage(),
      fetchSnapshot: async () => ({ update: Y.encodeStateAsUpdate(remote), incarnation: theirs }),
      validationRetryMs: 25,
    })
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller,
      liveRest: { graphs: unavailable, query: unavailable, update: unavailable } as unknown as RestClient,
      documentActivation,
      storage: combinedStorage(),
    })
    const manager = await runtime.open(graphId)
    await manager.bootstrap(bundle)
    await manager.enqueue({
      kind: 'documentLifecycle', operationId: 'create-lost', action: 'create', documentId: 'doc-lost', title: 'Lost', newDocumentIncarnation: mine,
    } as SourceOperation)
    const empty = new Y.Doc()
    await documentActivation.importMirrorDocument('offline-retry-user', graphId, { documentId: 'doc-lost', incarnation: mine, update: Y.encodeStateAsUpdate(empty) })
    empty.destroy()
    const doc = new Y.Doc()
    const key = { userId: 'offline-retry-user', graphId, documentId: 'doc-lost' }
    const activation = documentActivation.activateVisible(key, doc, new Promise<void>(() => {}))
    await activation.whenEditable
    doc.getText('body').insert(0, 'typed before the create was settled')

    runtime.backgroundSync(graphId)
    await expect(activation.connectionPermit).resolves.toEqual({ status: 'conflict', reason: 'replaced' })
    expect(manager.outboxRecords()[0]).toMatchObject({ status: 'rejected-stale', errorCode: 'stale_document_incarnation' })
    expect(manager.get()).toMatchObject({ pending: 0, fenced: false })
    runtime.backgroundSync(graphId)
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(pushes).toBe(1)
    expect(await documentActivation.recoveries(key)).toHaveLength(1)

    activation.dispose()
    doc.destroy()
    remote.destroy()
  })

  it('when it opens, tells Document Activation the identity this client minted for each create the cell has seen', async () => {
    const graphId = 'own-identity-graph'
    const graphIncarnation = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(Y.encodeStateAsUpdate(workspace)).toString('base64'),
    })
    workspace.destroy()
    const storage = combinedStorage()
    const unavailable = vi.fn(async () => { throw new Error('live REST is not used by this proof') })
    const liveRest = { graphs: unavailable, query: unavailable, update: unavailable } as unknown as RestClient
    const stuck: SourceSyncToolCaller = {
      async callTool(name, args) {
        if (name === 'source_pull') return bundle
        const operations = args.operations as readonly SourceOperation[]
        const receipts = await Promise.all(operations.map(async item => ({
          operationId: item.operationId, digest: await sourceOperationDigest(item), acceptedRevision: 1,
          status: 'accepted' as const, duplicate: false, outcome: { outcome: 'accepted' }, effectError: 'fenced by a reader',
        })))
        const result: SourcePushResult = { ok: false, graphId, graphIncarnation, revision: 1, receipts }
        return result
      },
    }
    const first = new SourceMirrorRuntime({ auth: new FixedAuth(), caller: stuck, liveRest, documentActivation: new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() }), storage })
    const manager = await first.open(graphId)
    await manager.bootstrap(bundle)
    await manager.enqueue({
      kind: 'documentLifecycle', operationId: 'create-stuck', action: 'create', documentId: 'doc-stuck', title: 'Stuck',
      newDocumentIncarnation: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    } as SourceOperation)
    await manager.flush()
    expect(manager.outboxRecords()[0]).toMatchObject({ status: 'accepted' })

    const activation = new DocumentActivationManager({ storage: new MemoryDocumentActivationStorage() })
    const remembered = vi.spyOn(activation, 'rememberOwnIncarnation')
    const second = new SourceMirrorRuntime({ auth: new FixedAuth(), caller: stuck, liveRest, documentActivation: activation, storage })
    await second.open(graphId)
    expect(remembered).toHaveBeenCalledWith(
      { userId: 'offline-retry-user', graphId, documentId: 'doc-stuck' },
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    )
  })

  it('retries a transient first pull until proactive hydration is complete', async () => {
    const graphId = 'first-pull-retry-graph'
    const graphIncarnation = '22222222-2222-4222-8222-222222222222'
    const workspace = new Y.Doc()
    const bundle = await createProvisionalSourceBundle({
      graphId,
      graphIncarnation,
      workspaceUpdateBase64: Buffer.from(
        Y.encodeStateAsUpdate(workspace),
      ).toString('base64'),
    })
    workspace.destroy()

    let pullAttempts = 0
    const caller: SourceSyncToolCaller = {
      async callTool(name) {
        if (name !== 'source_pull') throw new Error(`unexpected tool ${name}`)
        pullAttempts += 1
        if (pullAttempts === 1) throw new Error('transient 503 while cell wakes')
        return bundle
      },
    }
    const unavailable = vi.fn(async () => {
      throw new Error('live REST is not used by this proof')
    })
    const runtime = new SourceMirrorRuntime({
      auth: new FixedAuth(),
      caller,
      liveRest: {
        graphs: unavailable,
        query: unavailable,
        update: unavailable,
      } as unknown as RestClient,
      documentActivation: new DocumentActivationManager({
        storage: new MemoryDocumentActivationStorage(),
      }),
      storage: combinedStorage(),
    })
    const manager = await runtime.open(graphId)
    expect(manager.get().complete).toBe(false)

    runtime.backgroundSync(graphId)

    await vi.waitFor(() => {
      expect(pullAttempts).toBe(2)
      expect(manager.get()).toMatchObject({
        phase: 'complete',
        complete: true,
        graphIncarnation,
      })
    }, { timeout: 2_000, interval: 25 })
  })
})
