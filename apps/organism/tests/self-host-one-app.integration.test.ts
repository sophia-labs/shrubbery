// @vitest-environment node
/** What came over from the old Garden desktop app, as the page asks a real gardend for it, on a scratch profile. */
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { EngineImageGeneration } from '../src/cell/image-generation-service.js'
import { SelfHostControl } from '../src/cell/self-host-control.js'
import { SelfHostModelKeys } from '../src/cell/self-host-model-keys.js'
import { selfHostOldChats } from '../src/cell/self-host-old-chats.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { OLD_APP_KEY, OLD_CHAT_TITLE, oldAppEnv, writeOldApp } from './support/old-app.js'
import { memberToken } from './support/small-services.js'

const KEY = 'sk-fake-typed-in-settings'
const PICTURE = 'data:image/png;base64,QUJD'
const work = mkdtempSync(join(tmpdir(), 'one-app.'))
const profileDir = join(work, 'profile')
let cell: GardendCell
let model: Server
let oldChat = ''
/** What reached the address where the image model would be. */
const asked: { authorization?: string; prompt: string }[] = []

const owner = () => ({ origin: cell.apiUrl, token: cell.token, visitor: null })
const member = () => ({ origin: cell.apiUrl, token: memberToken(resolveGardendBin(), profileDir), visitor: null })

beforeAll(async () => {
  model = createServer((request, response) => {
    let body = ''
    request.on('data', chunk => { body += chunk })
    request.on('end', () => {
      asked.push({ authorization: request.headers.authorization, prompt: JSON.parse(body).messages[0].content[0].text })
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,REVG' } }] } }] }))
    })
  })
  await new Promise<void>(ready => model.listen(0, '127.0.0.1', ready))
  oldChat = writeOldApp(join(work, 'old-app'))
  cell = await spawnGardend({ profileDir, readyTimeoutMs: 45_000, env: { ...oldAppEnv(join(work, 'old-app')), GARDEN_OPENROUTER_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}` } })
}, 60_000)
afterAll(async () => { await cell?.kill(); model?.close(); rmSync(work, { recursive: true, force: true }) })

it('a key is set, replaced, copied from the old app and removed, and never said', async () => {
  const said: string[] = []
  const keys = new SelfHostModelKeys(owner(), async (input, init) => {
    const response = await fetch(input, init)
    said.push(await response.clone().text())
    return response
  })
  expect(await keys.load()).toEqual([{ provider: 'openrouter', source: null, inOldApp: true }])
  expect(await keys.copyFromOldApp('openrouter')).toEqual([{ provider: 'openrouter', source: 'settings', inOldApp: true }])
  const file = join(profileDir, 'services.env')
  expect(readFileSync(file, 'utf8')).toContain(OLD_APP_KEY)
  await keys.save('openrouter', KEY)
  expect(readFileSync(file, 'utf8')).toContain(KEY)
  expect(readFileSync(file, 'utf8')).not.toContain(OLD_APP_KEY)
  await expect(keys.save('openrouter', 'two\nlines')).rejects.toMatchObject({ code: 'invalid_key' })
  expect((await keys.remove('openrouter'))[0].source).toBeNull()
  expect(readFileSync(join(work, 'old-app', 'provider-keys.json'), 'utf8')).toContain(OLD_APP_KEY)
  expect(said.length).toBe(5)
  expect(said.join('\n')).not.toMatch(/sk-fake/)
  await expect(new SelfHostModelKeys(member()).load()).rejects.toMatchObject({ code: 'not_owner' })
}, 60_000)

it('the engine redraws a picture with its key, which the page never holds', async () => {
  const ask = { imageDataUrl: PICTURE, prompt: 'make it evening' }
  const pictures = new EngineImageGeneration(owner)
  await expect(pictures.generateEdit(ask)).rejects.toThrow('The owner of this Sophia can add one in Settings, Model keys.')
  expect(asked).toEqual([])
  await new SelfHostModelKeys(owner()).save('openrouter', KEY)
  expect(await pictures.generateEdit(ask)).toBe('data:image/png;base64,REVG')
  expect(asked).toEqual([{ authorization: `Bearer ${KEY}`, prompt: 'make it evening' }])
  await expect(new EngineImageGeneration(() => null).generateEdit(ask)).rejects.toThrow('on your own computer')
}, 60_000)

it('the chats of the old app are read, by their owner alone, and left as they are', async () => {
  const before = readFileSync(oldChat)
  const archive = selfHostOldChats(owner())!
  const { items } = await archive.list()
  expect(items.map(item => item.revision.title)).toEqual([OLD_CHAT_TITLE])
  const [revision] = await archive.revisions(items[0].conversationId)
  const page = await archive.messages(items[0].conversationId, revision.revisionId)
  expect(page.messages[0].parts[0].content).toBe(OLD_CHAT_TITLE)
  expect(JSON.stringify(page.messages)).toContain('pick them in October')
  expect(page.messages.find(message => message.role === 'assistant')?.voice?.modelId).toBe('example/orchard-1')
  expect((await selfHostOldChats(member())!.list()).items, 'a member is told of none').toEqual([])
  expect(readFileSync(oldChat).equals(before)).toBe(true)
}, 60_000)

it('the example graph is made once, when asked', async () => {
  expect(existsSync(join(profileDir, 'graphs', 'onboarding'))).toBe(false)
  const engine = new SelfHostControl(owner())
  expect(await engine.tool('create_example_graph', {}, 60_000)).toMatchObject({ graphId: 'onboarding' })
  await expect(engine.tool('create_example_graph', {}, 60_000)).rejects.toMatchObject({ code: 'graph_exists' })
}, 90_000)
