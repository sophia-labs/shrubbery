// @vitest-environment node
/** Settings' Services against a real gardend, on a scratch profile with small real services. */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createGraphAndSeedUxConfig, resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { SelfHostServices, type ServiceRow } from '../src/cell/self-host-services.js'
import { memberToken, writeSmallServices } from './support/small-services.js'

const work = mkdtempSync(join(tmpdir(), 'self-host-services.'))
const profileDir = join(work, 'profile')
const consent = join(profileDir, 'services', 'choreograph.grant.json')
let cell: GardendCell

const serve = async (): Promise<void> => {
  cell = await spawnGardend({ profileDir, readyTimeoutMs: 45_000, env: { GARDEN_SERVICES_DIR: join(work, 'services'), GARDEN_UI_DIR: join(work, 'ui') } })
}
const owner = (): SelfHostServices => new SelfHostServices({ origin: cell.apiUrl, token: cell.token })
const row = async (services: SelfHostServices, id: string): Promise<ServiceRow> => (await services.load()).rows.find(each => each.id === id)!
const becomes = (services: SelfHostServices, id: string, state: string) =>
  expect.poll(async () => (await row(services, id)).state, { timeout: 20_000, interval: 250 }).toBe(state)

beforeAll(async () => {
  writeSmallServices(join(work, 'services'))
  // gardend answers /self-host.json only where it serves a page.
  mkdirSync(join(work, 'ui'))
  writeFileSync(join(work, 'ui', 'index.html'), '<!doctype html><title>Sophia</title>')
  await serve()
  await createGraphAndSeedUxConfig(cell, 'orchard-notes', '')
}, 60_000)
afterAll(async () => { await cell?.kill(); rmSync(work, { recursive: true, force: true }) })

describe('the services of a self-host', () => {
  it('says what each is doing, and why one is not', async () => {
    const services = owner()
    await becomes(services, 'vehicle', 'running')
    await becomes(services, 'orchard', 'needs_owner')
    expect(await row(services, 'orchard')).toMatchObject({ on: true, detail: 'It needs a model key.' })
    expect(await row(services, 'choreograph')).toMatchObject({ state: 'stopped', on: false, detail: '' })
    const tides = await row(services, 'tides')
    expect(tides.state).toBe('unavailable')
    expect(tides.detail).toContain('Tides needs Node.js 99')
    expect(services.current()).toMatchObject({ control: 'owner', logs: true })
    const hello = (await services.log('vehicle')).find(line => line.line === 'hello from vehicle')
    expect(Math.abs(Date.now() - (hello?.at ?? 0)), 'written a moment ago').toBeLessThan(60_000)
  }, 60_000)

  it('asks before a service is given graphs, and gives none when told to go on without', async () => {
    const services = owner()
    const asked = await services.turnOn('choreograph')
    expect(asked).toMatchObject({ kind: 'grant', grant: 'compute' })
    expect(asked?.kind === 'grant' && asked.graphs.map(graph => graph.id)).toContain('orchard-notes')
    expect(await row(services, 'choreograph'), 'asking changes nothing').toMatchObject({ state: 'stopped', on: false })

    expect(await services.turnOn('choreograph', [])).toBeNull()
    await becomes(services, 'choreograph', 'running')
    expect(existsSync(consent)).toBe(false)
    expect(await services.turnOff('choreograph'), 'nothing to withdraw, so nothing to ask').toBeNull()
    expect(await row(services, 'choreograph')).toMatchObject({ state: 'stopped', on: false })
  }, 60_000)

  it('stays on, with its graphs, when gardend starts again; and is turned off only once the graphs were named', async () => {
    await owner().turnOn('choreograph', ['orchard-notes'])
    await becomes(owner(), 'choreograph', 'running')
    await cell.kill()
    await serve()
    const services = owner()
    await becomes(services, 'choreograph', 'running')
    expect(await row(services, 'choreograph')).toMatchObject({ on: true })

    expect(await services.turnOff('choreograph')).toEqual({ kind: 'withdraw', id: 'choreograph', graphs: ['orchard-notes'] })
    expect(await services.turnOff('choreograph', ['another-graph']), 'agreed to something else').toMatchObject({ kind: 'withdraw' })
    expect(await row(services, 'choreograph')).toMatchObject({ on: true })
    expect(existsSync(consent)).toBe(true)
    // Starting one again leaves its consent alone.
    await services.startAgain('choreograph')
    expect(existsSync(consent)).toBe(true)

    expect(await services.turnOff('choreograph', ['orchard-notes'])).toBeNull()
    expect(existsSync(consent)).toBe(false)
    await cell.kill()
    await serve()
    expect(await row(owner(), 'choreograph')).toMatchObject({ state: 'stopped', on: false })
  }, 90_000)

  it('a member reads the states and may change nothing', async () => {
    const services = new SelfHostServices({ origin: cell.apiUrl, token: memberToken(resolveGardendBin(), profileDir) })
    await becomes(services, 'vehicle', 'running')
    expect(services.current()).toMatchObject({ control: 'not_owner' })
    await expect(services.turnOff('vehicle')).rejects.toMatchObject({ code: 'not_owner' })
    expect(await row(services, 'vehicle')).toMatchObject({ state: 'running', on: true })
  }, 60_000)

  it('reads only while someone watches', async () => {
    let reads = 0
    const services = new SelfHostServices({ origin: cell.apiUrl, token: cell.token }, (...request) => { reads += 1; return fetch(...request) })
    const release = services.watch()
    await expect.poll(() => services.current()?.rows.length ?? 0, { timeout: 10_000 }).toBeGreaterThan(3)
    release()
    const before = reads
    await new Promise(resolve => setTimeout(resolve, 4_000))
    expect(reads).toBe(before)
  }, 30_000)
})
