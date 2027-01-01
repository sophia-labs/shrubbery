import { describe, expect, it, vi } from 'vitest'
import type { RestClient } from '@shrubbery/nucleus'
import { readRoomSet } from '../room-graph-set.js'
import { GatewayHttpError } from '../gateway-http-error.js'
import {
  MemoryRoomMirrorStorage, RoomMirror, mcpRoomMirrorDumper, roomGraphIris,
} from '../room-mirror.js'

const graph = 'study'
const names = roomGraphIris(graph)
const tag = 'a'.repeat(64)
const statement = (value: string) => '<urn:note> <urn:stage> "' + value + '" .\n'
function body(value: string, graphSetTag = tag) {
  return {
    mediaType: 'application/n-triples', graphSetTag,
    graphs: names.map((sourceGraphIri, i) => ({
      sourceGraphIri, tripleCount: i === 0 ? 1 : 0, data: i === 0 ? statement(value) : '',
    })),
  }
}

function fixture() {
  const requests: { args: Readonly<Record<string, unknown>>; background: boolean }[] = []
  const replies: unknown[] = []
  const writes: Parameters<MemoryRoomMirrorStorage['write']>[] = []
  class Store extends MemoryRoomMirrorStorage {
    override async write(...args: Parameters<MemoryRoomMirrorStorage['write']>) {
      await super.write(...args)
      writes.push(args)
    }
  }
  const storage = new Store()
  const changes: string[] = []
  let owner = 'a'
  const mirror = new RoomMirror({
    dumper: mcpRoomMirrorDumper({
      async callTool(name, args, options) {
        expect(name).toBe('rdf_dump')
        requests.push({ args, background: options?.background === true })
        const next = replies.shift()
        if (next instanceof Error) throw next
        if (next === undefined) throw new Error('Unplanned request')
        return next
      },
    }),
    graphKey: id => owner + ':' + id,
    liveRest: { query: async () => { throw new Error('Unexpected live read') } } as unknown as RestClient,
    userId: () => 'viewer', onChange: id => { changes.push(id) }, storage, pollMs: 0,
  })
  async function status() {
    const value = await mirror.queryService(graph)!.run(graph,
      'SELECT ?stage WHERE { GRAPH <' + names[0] + '> { <urn:note> <urn:stage> ?stage } }')
    if (value.resultKind !== 'bindings') throw new Error('No bindings')
    return value.rows[0]?.stage?.value
  }
  return {
    requests, replies, writes, mirror, status, changes,
    poll: () => mirror.sync(graph, undefined, { quiet: true, background: true }),
    switchOwner: () => { owner = 'b' },
  }
}

describe('one snapshot per room', () => {
  it('confirms an unchanged view in one call without another write or a render', async () => {
    const { requests, replies, writes, mirror, status, poll, changes } = fixture()
    replies.push(body('old'), { unchanged: true, graphSetTag: tag }, body('new', 'b'.repeat(64)))
    await mirror.ensureOpen(graph)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toEqual({
      args: { graphId: graph, sourceGraphIri: names[0], alsoGraphIris: names.slice(1), format: 'application/n-triples' },
      background: false,
    })
    expect(writes).toHaveLength(names.length)
    expect(await status()).toBe('old')
    const announcements = changes.length
    await poll()
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ args: { ifGraphSetTag: tag }, background: true })
    expect(writes).toHaveLength(names.length)
    expect(changes).toHaveLength(announcements)
    await poll()
    expect(requests).toHaveLength(3)
    expect(await status()).toBe('new')
  })

  it('reuses only the first member on a legacy reply and does all the reads on an explicit split', async () => {
    const { requests, replies, mirror, status, poll } = fixture()
    const singles = (text: string) => names.map((_, i) => ({ data: i === 0 ? statement(text) : '' }))
    replies.push(...singles('old'), { splitRequired: true }, ...singles('split'))
    await mirror.ensureOpen(graph)
    expect(requests.map(r => r.args.sourceGraphIri)).toEqual(names)
    expect(await status()).toBe('old')
    await poll()
    expect(requests.slice(names.length).map(r => r.args.sourceGraphIri)).toEqual([names[0], ...names])
    expect(requests.slice(names.length).every(r => r.background)).toBe(true)
    expect(requests.every(r => !('ifGraphSetTag' in r.args))).toBe(true)
    expect(await status()).toBe('split')
  })

  it('never fans out when asleep, denied or missing part of a reply', async () => {
    const { requests, replies, writes, mirror, status, poll } = fixture()
    const invalid = body('wrong')
    invalid.graphs.pop()
    replies.push(body('initial'), new GatewayHttpError('POST', '/mcp', 503, '{"code":"graph_asleep"}'),
      new GatewayHttpError('POST', '/mcp', 403, '{}'), invalid)
    await mirror.ensureOpen(graph)
    await poll()
    expect(mirror.state(graph).error).toBeNull()
    await poll()
    expect(mirror.state(graph).error).toContain('403')
    await poll()
    expect(mirror.state(graph).error).toContain('Incomplete')
    expect(requests).toHaveLength(4)
    expect(writes).toHaveLength(names.length)
    expect(await status()).toBe('initial')
  })

  it('does not let an earlier unchanged poll swallow an explicit write', async () => {
    const { requests, replies, mirror, poll, status } = fixture()
    let release!: (v: unknown) => void
    const pending = new Promise(resolve => { release = resolve })
    replies.push(body('initial'), pending, { data: statement('edited') }, body('after'))
    await mirror.ensureOpen(graph)
    const during = poll()
    await vi.waitFor(() => expect(requests.length).toBe(2))
    const next = mirror.touched(graph, names[0]!)
    release({ unchanged: true, graphSetTag: tag })
    await during
    expect(await next).toBe(true)
    expect(requests).toHaveLength(3)
    expect(requests[2]!.background).toBe(false)
    expect(await status()).toBe('edited')
    await poll()
    expect(requests[3]!.args.ifGraphSetTag).toBeUndefined()
    expect(await status()).toBe('after')
  })

  it('drops a response and a queued read if owner scope changes in flight', async () => {
    const { requests, replies, mirror, poll, switchOwner, writes } = fixture()
    let release!: (v: unknown) => void
    replies.push(body('initial'), new Promise(resolve => { release = resolve }))
    await mirror.ensureOpen(graph)
    const pending = poll()
    await vi.waitFor(() => expect(requests.length).toBe(2))
    const next = mirror.touched(graph, names[0]!)
    switchOwner()
    release(body('wrong', 'c'.repeat(64)))
    await pending
    expect(await next).toBe(false)
    expect(writes).toHaveLength(names.length)
    expect(requests).toHaveLength(2)
    replies.push(body('new'))
    await poll()
    expect(requests[2]!.args.ifGraphSetTag).toBeUndefined()
  })

  it('binds validators to live records, never restored fragments', async () => {
    const { requests, replies, mirror } = fixture()
    replies.push(body('initial'), body('next'))
    await mirror.ensureOpen(graph)
    mirror.close(graph)
    await mirror.ensureOpen(graph)
    expect(requests).toHaveLength(2)
    expect(requests[1]!.args.ifGraphSetTag).toBeUndefined()
  })

  it('checks names, order, media type, tag and record boundaries', async () => {
    const ref = body('first')
    const changed = (patch: object) => ({ ...ref, graphs: [{ ...ref.graphs[0], ...patch }, ...ref.graphs.slice(1)] })
    for (const invalid of [
      null, {}, { unchanged: true, graphSetTag: tag }, { ...ref, data: '' },
      { ...ref, unchanged: true }, { ...ref, graphs: [...ref.graphs].reverse() },
      { ...ref, mediaType: 'text/turtle' }, { ...ref, graphSetTag: 'bogus' },
      changed({ sourceGraphIri: names[1] }), changed({ tripleCount: 0 }), changed({ data: 'unfinished' }),
    ]) {
      await expect(readRoomSet(async () => invalid, graph, names, undefined)).rejects.toThrow('Incomplete')
    }
    await expect(readRoomSet(async () => JSON.stringify(ref), graph, names, undefined)).resolves.toMatchObject({ kind: 'fresh' })
    await expect(readRoomSet(async () => ({ unchanged: true, graphSetTag: 'd'.repeat(64) }), graph, names, tag)).rejects.toThrow()
  })
})
