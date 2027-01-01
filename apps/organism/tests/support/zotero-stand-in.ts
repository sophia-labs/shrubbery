/**
 * A Zotero to test against: an HTTP server that answers as Zotero's local API does (codes, headers and bodies as in
 * Zotero 9's own source), with an invented library. Sophia's service, the engine and the page are the real ones.
 *
 * The real service always asks 127.0.0.1:23119, where somebody's own Zotero may be running. So the engine is given a
 * service folder whose main.mjs runs the real service and hands it three things: a fetch that goes to this server in
 * place of that address, an `open` that is written down here, and whether Zotero.app is installed.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const REAL_SERVICE = resolve(dirname(fileURLToPath(import.meta.url)), '../../services/zotero')
const ZOTERO = 'http://127.0.0.1:23119'

interface Row {
  readonly key: string
  readonly parent?: string
  readonly data: Readonly<Record<string, unknown>>
  readonly meta?: Readonly<Record<string, unknown>>
}

/** Invented works by invented people. */
export const LIBRARY: readonly Row[] = [
  {
    key: 'TIDEPOOL',
    data: {
      itemType: 'journalArticle', title: 'Salt and patience in the <i>upper</i> marsh', date: '2019-04', DOI: '10.5555/marsh.2019.4',
      url: 'https://example.org/marsh', abstractNote: 'Eleven seasons of pore water, and what the plants made of it.',
      tags: [{ tag: 'Salt marsh' }, { tag: 'Zonation' }], extra: 'not for Sophia',
    },
    meta: { creatorSummary: 'Okonkwo and Lind', parsedDate: '2019-04-02' },
  },
  {
    key: 'TIDENOTE', parent: 'TIDEPOOL',
    data: {
      itemType: 'note',
      note: '<h1>On method</h1><p>Two wells per plot &amp; one spare.</p><img src="x" onerror="window.__zoteroNoteRan = true">'
        + '<script>window.__zoteroNoteRan = true</script><p>Ask about &#8220;drift&#8221;.</p>',
    },
  },
  { key: 'TIDEFILE', parent: 'TIDEPOOL', data: { itemType: 'attachment', contentType: 'application/pdf', title: 'Full text' } },
  {
    key: 'TIDEMARK', parent: 'TIDEFILE',
    data: {
      itemType: 'annotation', annotationType: 'highlight', annotationText: 'The pannes were saltiest in the driest week.',
      annotationComment: 'Compare transect 3', annotationPageLabel: '12', annotationColor: '#2ea8e5',
    },
  },
  {
    key: 'TIDEDRAW', parent: 'TIDEFILE',
    data: { itemType: 'annotation', annotationType: 'image', annotationPageLabel: '13', annotationColor: 'red;background:url(//example.org)' },
  },
  {
    key: 'FERNBOOK',
    data: { itemType: 'book', title: 'A Field Guide to Patient Ferns', date: '1987', tags: [] },
    meta: { creatorSummary: 'Quillfeather', parsedDate: '1987' },
  },
]

export type ZoteroMode = 'ok' | 'empty' | 'off' | 'old' | 'garbage' | 'huge' | 'slow'

export interface ZoteroStandIn {
  /** How it answers from now on. */
  mode: ZoteroMode
  /** Every request it got, as `METHOD path`, and the headers of the last. */
  readonly requests: string[]
  lastHeaders: IncomingMessage['headers']
  /** What the service asked macOS to open. */
  readonly opened: string[][]
  /** The items it holds; a test may take one out. */
  rows: readonly Row[]
  readonly port: number
  /** The folder for GARDEN_SERVICES_DIR: the real service, pointed here. */
  readonly servicesDir: string
  installed(yes: boolean): void
  start(): Promise<void>
  /** Zotero is closed: nothing listens on its port. */
  stop(): Promise<void>
  close(): Promise<void>
}

const listen = (server: Server, port: number): Promise<number> => new Promise((done, fail) => {
  server.once('error', fail).listen(port, '127.0.0.1', () => done((server.address() as AddressInfo).port))
})
const shut = (server: Server): Promise<void> => new Promise(done => {
  server.close(() => done())
  server.closeAllConnections()
})

export async function startZoteroStandIn(): Promise<ZoteroStandIn> {
  const servicesDir = mkdtempSync(join(tmpdir(), 'zotero-stand-in.'))
  const folder = join(servicesDir, 'zotero')
  const installedFlag = join(servicesDir, 'installed')

  const answer = (req: IncomingMessage, res: ServerResponse) => {
    zotero.requests.push(`${req.method} ${req.url}`)
    zotero.lastHeaders = req.headers
    const url = new URL(req.url ?? '/', ZOTERO)
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'X-Zotero-Version': '9.0.4', 'X-Zotero-Connector-API-Version': '3', 'Content-Type': 'application/json', ...headers }).end(body)
    }
    if (zotero.mode === 'old') return send(404, 'No endpoint found\n')
    if (zotero.mode === 'off') return send(403, 'Local API is not enabled')
    if (zotero.mode === 'garbage') return send(200, '<html>')
    if (zotero.mode === 'huge') return send(200, `[${' '.repeat(9 * 1024 * 1024)}]`)
    if (zotero.mode === 'slow') return
    const path = /^\/api\/users\/0\/items\/(top|[A-Z0-9]{8})(\/children)?$/.exec(url.pathname)
    if (req.method !== 'GET' || !path) return send(404, 'No endpoint found\n')
    const list = (rows: readonly Row[]) => {
      const start = Number(url.searchParams.get('start') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? rows.length)
      send(200, JSON.stringify(rows.slice(start, start + limit)), { 'Total-Results': String(rows.length) })
    }
    const [, key, children] = path
    if (key === 'top') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const rows = zotero.mode === 'empty' ? [] : zotero.rows.filter(row => !row.parent)
      return list(rows.filter(row => JSON.stringify([row.data.title, row.data.date, row.meta]).toLowerCase().includes(q)))
    }
    if (children) return list(zotero.rows.filter(row => row.parent === key))
    const row = zotero.rows.find(candidate => candidate.key === key)
    return row ? send(200, JSON.stringify(row)) : send(404, 'Not found')
  }

  let server: Server | null = null
  const desk = createServer((req, res) => {
    const args = new URL(req.url ?? '/', ZOTERO).searchParams.getAll('arg')
    zotero.opened.push(args)
    void (args.includes('-b') ? zotero.start() : Promise.resolve()).then(() => res.end())
  })
  const deskPort = await listen(desk, 0)
  const zotero: ZoteroStandIn & { port: number } = {
    mode: 'ok', requests: [], lastHeaders: {}, opened: [], rows: LIBRARY, port: 0, servicesDir,
    installed(yes) {
      if (yes) writeFileSync(installedFlag, '')
      else rmSync(installedFlag, { force: true })
    },
    async start() {
      if (server) return
      server = createServer(answer)
      zotero.port = await listen(server, zotero.port)
    },
    async stop() {
      const running = server
      server = null
      if (running) await shut(running)
    },
    async close() {
      await zotero.stop()
      await shut(desk)
      rmSync(servicesDir, { recursive: true, force: true })
    },
  }
  zotero.installed(true)
  await zotero.start()

  mkdirSync(folder)
  copyFileSync(join(REAL_SERVICE, 'service.json'), join(folder, 'service.json'))
  writeFileSync(join(folder, 'main.mjs'), `
import { existsSync } from 'node:fs'
import { service } from ${JSON.stringify(pathToFileURL(join(REAL_SERVICE, 'main.mjs')).href)}
service({
  secret: process.env.MNEMOSYNE_INTERNAL_SERVICE_SECRET,
  platform: 'darwin',
  request: (url, init) => {
    if (!url.startsWith('${ZOTERO}/')) throw new Error('asked elsewhere: ' + url)
    return fetch(url.replace('${ZOTERO}', 'http://127.0.0.1:${zotero.port}'), init)
  },
  open: async args => { await fetch('http://127.0.0.1:${deskPort}/?' + new URLSearchParams(args.map(arg => ['arg', arg]))) },
  installed: () => existsSync(${JSON.stringify(installedFlag)}),
}).listen(Number(process.env.PORT), '127.0.0.1')
`)
  return zotero
}
