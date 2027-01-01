// @vitest-environment node
/** The Zotero service itself, over HTTP, with a stand-in for Zotero's side of the wire. */
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { LIBRARY, REAL_SERVICE, startZoteroStandIn, type ZoteroStandIn } from './support/zotero-stand-in.js'

interface ServiceOptions {
  secret?: string
  request?: (url: string, init: RequestInit) => Promise<Response>
  open?: (args: readonly string[]) => Promise<void>
  installed?: () => boolean
  platform?: string
}

const OWNER = { 'x-internal-service': 'secret', 'x-sophia-caller-role': 'owner' }
let zotero: ZoteroStandIn
let service: (options: ServiceOptions) => Server
let base = ''
const asked: string[] = []
const opened: (readonly string[])[] = []
const servers: Server[] = []
let installed = true

async function run(options: ServiceOptions): Promise<string> {
  const server = service(options)
  servers.push(server)
  await new Promise<void>(done => { server.listen(0, '127.0.0.1', done) })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const here = (): ServiceOptions => ({
  secret: 'secret', platform: 'darwin', installed: () => installed,
  open: async args => { opened.push(args) },
  request: (url, init) => {
    asked.push(url)
    return fetch(url.replace('http://127.0.0.1:23119', `http://127.0.0.1:${zotero.port}`), init)
  },
})
async function call(path: string, init: RequestInit = {}, at = base): Promise<{ status: number; body: any }> {
  const response = await fetch(at + path, { headers: OWNER, ...init })
  return { status: response.status, body: await response.json() }
}

beforeAll(async () => {
  zotero = await startZoteroStandIn()
  ;({ service } = await import(/* @vite-ignore */ pathToFileURL(join(REAL_SERVICE, 'main.mjs')).href) as { service: typeof service })
  base = await run(here())
})
afterAll(async () => {
  for (const server of servers) server.close()
  await zotero.close()
})
beforeEach(async () => {
  zotero.mode = 'ok'
  zotero.rows = LIBRARY
  zotero.requests.length = asked.length = opened.length = 0
  installed = true
  await zotero.start()
})

describe('who may ask', () => {
  it('answers its health to anybody and everything else to the owner, by way of the engine', async () => {
    expect(await call('/health', { headers: {} })).toEqual({ status: 200, body: { ok: true } })
    const refused = { status: 403, body: { code: 'owner-only', error: expect.any(String) } }
    for (const headers of [
      {}, { 'x-sophia-caller-role': 'owner' }, { ...OWNER, 'x-internal-service': 'secrets' },
      { ...OWNER, 'x-sophia-caller-role': 'editor' }, { ...OWNER, 'x-sophia-caller-role': 'viewer' },
    ] as Record<string, string>[]) {
      expect(await call('/status', { headers })).toEqual(refused)
      expect(await call('/items/TIDEPOOL/open', { method: 'POST', headers })).toEqual(refused)
    }
    expect(await call('/status', {}, await run({ ...here(), secret: undefined }))).toEqual(refused)
    expect(await call('/status', {}, await run({ ...here(), secret: '' }))).toEqual(refused)
    expect([asked, opened]).toEqual([[], []])
  })
})

describe('where it goes', () => {
  it('asks one loopback address, whatever the caller puts in the path or the query', async () => {
    for (const path of [
      '/items/..%2f..%2fgroups', '/items/TIDEPOOL/children', '/items/tidepool', '/items/TIDEPOOL1', '/items/http:%2f%2fexample.org',
      '//example.org/search', '/search/../../', '/nothing', '/constructor', '/http://example.org/status', '//',
    ]) expect((await call(path)).status, path).toBe(400)
    expect(asked).toEqual([])
    await call('/search?q=a%26limit%3D9999%26itemType%3Dnote%23&limit=9999&host=example.org&url=http://example.org')
    const url = new URL(asked[0]!)
    expect(asked).toHaveLength(1)
    expect(url.origin + url.pathname).toBe('http://127.0.0.1:23119/api/users/0/items/top')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'a&limit=9999&itemType=note#', limit: '50', itemType: '-attachment || note || annotation',
    })
  })

  it('passes on no header of the caller, and does not follow a redirect', async () => {
    await call('/search?q=salt', { headers: { ...OWNER, Authorization: 'Bearer private', Cookie: 'a=b', 'X-User-ID': 'someone' } })
    expect(Object.keys(zotero.lastHeaders).sort()).toEqual(['accept', 'accept-encoding', 'accept-language', 'connection', 'host', 'sec-fetch-mode', 'user-agent'])
    const moved = await run({ ...here(), request: async (_url, init) => {
      expect(init.redirect).toBe('error')
      throw new TypeError('fetch failed')
    } })
    expect((await call('/status', {}, moved)).body).toEqual({ state: 'error' })
  })

  it('only reads, except to open Zotero, which takes a POST', async () => {
    for (const [method, path] of [['DELETE', '/items/TIDEPOOL'], ['PUT', '/items/TIDEPOOL'], ['POST', '/search'], ['GET', '/items/TIDEPOOL/open'], ['GET', '/launch']]) {
      expect((await call(path!, { method })).status, `${method} ${path}`).toBe(405)
    }
    await call('/items/TIDEPOOL/open', { method: 'POST' })
    await call('/items/TIDEFILE/pdf', { method: 'POST' })
    await call('/launch', { method: 'POST' })
    expect(opened).toEqual([['zotero://select/library/items/TIDEPOOL'], ['zotero://open-pdf/library/items/TIDEFILE'], ['-b', 'org.zotero.zotero']])
    expect(zotero.requests).toEqual([])
  })
})

describe('what it says about Zotero', () => {
  it('tells its states apart', async () => {
    expect(await call('/status')).toEqual({ status: 200, body: { state: 'ready', version: '9.0.4', total: 2 } })
    for (const [mode, state] of [['off', 'api-off'], ['old', 'too-old'], ['garbage', 'error'], ['huge', 'too-large']] as const) {
      zotero.mode = mode
      expect((await call('/status')).body, mode).toEqual({ state })
      expect((await call('/search?q=salt')).body.code, mode).toBe(state)
    }
    zotero.mode = 'empty'
    expect((await call('/status')).body).toEqual({ state: 'empty', version: '9.0.4', total: 0 })
    await zotero.stop()
    expect((await call('/status')).body).toEqual({ state: 'not-running' })
    expect(await call('/search?q=salt')).toEqual({ status: 503, body: { code: 'not-running', error: 'Zotero is not running.' } })
    installed = false
    expect((await call('/status')).body).toEqual({ state: 'not-installed' })
  })

  it('says when an item is not there, and when Zotero cannot be opened', async () => {
    expect(await call('/items/GONEGONE')).toMatchObject({ status: 404, body: { code: 'not-found' } })
    const failing = { ...here(), open: async () => { throw new Error('no such app') } }
    expect(await call('/launch', { method: 'POST' }, await run(failing))).toMatchObject({ status: 502, body: { code: 'open-failed' } })
    installed = false
    expect(await call('/launch', { method: 'POST' }, await run(failing))).toMatchObject({ status: 503, body: { code: 'not-installed' } })
    expect(await call('/launch', { method: 'POST' }, await run({ ...here(), platform: 'linux' }))).toMatchObject({ status: 501, body: { code: 'needs-mac' } })
  })

  it('stops waiting, for a Zotero that never answers', async () => {
    zotero.mode = 'slow'
    const before = Date.now()
    expect(await call('/search?q=salt')).toMatchObject({ status: 504, body: { code: 'too-slow' } })
    expect(Date.now() - before).toBeLessThan(25_000)
  })
})

describe('what it passes on', () => {
  it('gives search results and details as plain text, and nothing else of the record', async () => {
    expect((await call('/search?q=salt')).body).toEqual([{
      key: 'TIDEPOOL', title: 'Salt and patience in the upper marsh', itemType: 'journalArticle',
      creatorSummary: 'Okonkwo and Lind', year: '2019', citation: 'Okonkwo and Lind (2019)',
    }])
    expect((await call('/search')).body.map((row: { key: string }) => row.key)).toEqual(['TIDEPOOL', 'FERNBOOK'])
    expect((await call(`/search?q=${'x'.repeat(513)}`)).status).toBe(400)
    const { body } = await call('/items/TIDEPOOL')
    expect(body.data).toEqual({
      title: 'Salt and patience in the upper marsh', itemType: 'journalArticle', date: '2019-04', DOI: '10.5555/marsh.2019.4',
      url: 'https://example.org/marsh', abstractNote: 'Eleven seasons of pore water, and what the plants made of it.', tags: ['Salt marsh', 'Zonation'],
    })
  })

  it('reads notes as words, and highlights with their page and a colour that is one', async () => {
    const { body } = await call('/items/TIDEPOOL/annotations')
    expect(body).toEqual({
      notes: [
        { key: 'TIDENOTE', kind: 'note', text: 'On method\nTwo wells per plot & one spare.\nAsk about “drift”.' },
        { key: 'TIDEMARK', kind: 'highlight', text: 'The pannes were saltiest in the driest week.', comment: 'Compare transect 3', page: '12', color: '#2ea8e5' },
        { key: 'TIDEDRAW', kind: 'image', page: '13' },
      ],
      pdfs: [{ key: 'TIDEFILE', title: 'Full text' }],
    })
  })

  it('bounds and cleans what it is sent', async () => {
    const note = async (html: string): Promise<string | undefined> => {
      zotero.rows = [{ key: 'PARENT01', data: { itemType: 'book', title: 'x' } }, { key: 'CHILD001', parent: 'PARENT01', data: { itemType: 'note', note: html } }]
      return (await call('/items/PARENT01/annotations')).body.notes[0]?.text
    }
    expect(await note('&amp;lt;b&amp;gt; &lt;b&gt; &#x1F331; &#99999999; &#1114112;')).toBe('&lt;b&gt; <b> \u{1F331} &#99999999; &#1114112;')
    expect(await note('<!-- a --><style>b{}</style>c<!-- never closed')).toBe('c')
    expect(await note('<script>never closed')).toBeUndefined()
    expect(await note('a\u0000\u0007b\u202ec\u2066d')).toBe('abcd')
    const long = await note(`<p>${'long '.repeat(50_000)}</p>`)
    expect(Array.from(long!).length).toBeLessThanOrEqual(20_001)
    expect(long!.endsWith('…')).toBe(true)
    const before = Date.now()
    for (const html of ['<'.repeat(200_000), '<!--'.repeat(50_000), '<script'.repeat(28_000), '<p '.repeat(66_000), `${' '.repeat(199_000)}x`, '&#'.repeat(100_000)]) await note(html)
    expect(Date.now() - before).toBeLessThan(5_000)

    zotero.rows = [
      { key: 'BADURL01', data: { itemType: 'webpage', title: 'T'.repeat(5_000), url: 'javascript:alert(1)', tags: 'no' } },
      { key: '../../x', data: { itemType: 'book', title: 'bad key' } },
      { key: 'NODATA01', data: null as never },
    ]
    const { body } = await call('/items/BADURL01')
    expect(body.data.url).toBeUndefined()
    expect(body.data.tags).toEqual([])
    expect(Array.from(body.data.title as string)).toHaveLength(1_001)
  })

  it('reads children page by page, and not without end', async () => {
    const children = (count: number): typeof zotero.rows => [
      { key: 'PARENT01', data: { itemType: 'book', title: 'x' } },
      ...Array.from({ length: count }, (_, i) => ({ key: `N${String(i).padStart(7, '0')}`, parent: 'PARENT01', data: { itemType: 'note', note: `n${i}` } })),
    ]
    zotero.rows = children(250)
    expect((await call('/items/PARENT01/annotations')).body.notes).toHaveLength(250)
    expect(zotero.requests).toHaveLength(3)
    zotero.rows = children(2_100)
    expect(await call('/items/PARENT01/annotations')).toMatchObject({ status: 413, body: { code: 'too-large' } })
  })
})
