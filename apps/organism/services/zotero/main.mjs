/**
 * Zotero for Sophia: a read-only window on the Zotero running on this computer.
 *
 * gardend starts this process, checks the caller and forwards `/services/zotero/*` here. Every read goes to one fixed
 * loopback address; nothing a caller sends can change the host, and no Sophia header goes with it. What comes back is
 * somebody else's text: it is bounded, cleaned and sent on as plain strings.
 */
import { execFile } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const ITEMS = 'http://127.0.0.1:23119/api/users/0/items/'
const BUNDLE_ID = 'org.zotero.zotero'
const SOURCES = '-attachment || note || annotation'
const KEY = /^[A-Z0-9]{8}$/
const KINDS = new Set(['highlight', 'underline', 'note', 'image', 'ink', 'text'])
const READABLE = new Set(['application/pdf', 'application/epub+zip', 'text/html'])

const DEADLINE_MS = 20_000
const MAX_BODY = 8 * 1024 * 1024
const MAX_CHILDREN = 2_000
const MAX_TITLE = 1_000
const MAX_TEXT = 20_000

/** What can go wrong, by the code the app reads: the HTTP status and a sentence for whoever reads the raw answer. */
const REFUSALS = {
  'not-installed': [503, 'Zotero is not in the Applications folder.'],
  'not-running': [503, 'Zotero is not running.'],
  'api-off': [503, 'Zotero does not let other applications on this computer read it (Zotero Settings, Advanced).'],
  'too-old': [503, 'This Zotero has no local API: it needs Zotero 7 or newer.'],
  error: [502, 'Zotero gave an answer that could not be read.'],
  'not-found': [404, 'This item is not in My Library.'],
  'too-large': [413, 'Zotero answered with more than can be shown.'],
  'too-slow': [504, 'Zotero took too long to answer.'],
  'owner-only': [403, 'Zotero is open only to the owner of this Sophia.'],
  'bad-request': [400, 'That is not a request this service knows.'],
  'not-allowed': [405, 'That method is not allowed here.'],
  'needs-mac': [501, 'Zotero can be opened from here only on a Mac.'],
  'open-failed': [502, 'Zotero could not be opened.'],
}

class Refusal extends Error {
  constructor(code) {
    super(REFUSALS[code][1])
    this.code = code
    this.status = REFUSALS[code][0]
  }
}

/** One untrusted string: no control or direction-override characters, at most `max` of them. */
function clean(value, max = MAX_TITLE) {
  if (typeof value !== 'string') return undefined
  const text = value.slice(0, max * 2).toWellFormed()
    // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  const points = Array.from(text)
  const cut = points.length > max ? points.slice(0, max).join('').trimEnd() + '…' : text
  return cut || undefined
}

/** Zotero keeps a few tags in titles ("<i>Homo sapiens</i>"); they are not part of the words. */
const title = value => clean(typeof value === 'string' ? value.slice(0, MAX_TITLE * 4).replace(/<\/?(?:i|b|sub|sup|sc|span)(?: [^<>]*)?>/gi, '') : value)

const webAddress = value => /^https?:\/\/\S+$/i.test(value ?? '') ? clean(value, 2_000) : undefined

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** The words of a Zotero note. Its HTML never leaves this process. */
function noteText(html) {
  if (typeof html !== 'string') return undefined
  // Each pattern runs once over the text, whatever is in it: no run of characters is tried again from its middle.
  return clean(html.slice(0, MAX_TEXT * 10)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<\/?(?:p|div|li|br|h[1-6]|blockquote|pre|tr|ul|ol|table|hr)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (whole, decimal, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()]
      const code = Number.parseInt(decimal ?? hex, decimal ? 10 : 16)
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole
    })
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n'), MAX_TEXT)
}

const yearOf = row => /\d{4}/.exec(row.meta?.parsedDate || row.data.date || '')?.[0]

function metadata(row) {
  return {
    key: row.key,
    data: {
      title: title(row.data.title),
      itemType: clean(row.data.itemType, 60),
      date: clean(row.data.date, 100),
      abstractNote: clean(row.data.abstractNote, MAX_TEXT),
      DOI: clean(row.data.DOI, 300),
      url: webAddress(row.data.url),
      tags: (Array.isArray(row.data.tags) ? row.data.tags : []).slice(0, 100).map(entry => clean(entry?.tag, 200)).filter(Boolean),
    },
    meta: { parsedDate: clean(row.meta?.parsedDate, 100), creatorSummary: clean(row.meta?.creatorSummary, 300) },
  }
}

function summary(row) {
  const name = title(row.data.title)
  const creatorSummary = clean(row.meta?.creatorSummary, 300)
  const year = yearOf(row)
  return {
    key: row.key, title: name, itemType: clean(row.data.itemType, 60), creatorSummary, year,
    citation: creatorSummary ? creatorSummary + (year ? ` (${year})` : '') : name,
  }
}

function passage({ key, data }) {
  if (data.itemType === 'note') {
    const text = noteText(data.note)
    return text ? { key, kind: 'note', text } : null
  }
  if (data.itemType !== 'annotation') return null
  return {
    key,
    kind: KINDS.has(data.annotationType) ? data.annotationType : 'annotation',
    text: clean(data.annotationText, MAX_TEXT),
    comment: noteText(data.annotationComment),
    page: clean(data.annotationPageLabel, 40),
    color: /^#[0-9a-f]{6}$/i.test(data.annotationColor ?? '') ? data.annotationColor : undefined,
  }
}

const isRow = row => KEY.test(row?.key ?? '') && row.data !== null && typeof row.data === 'object'

async function bounded(response) {
  const chunks = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.length
    if (size > MAX_BODY) throw new Refusal('too-large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const digest = value => createHash('sha256').update(String(value ?? '')).digest()

function zoteroInstalled() {
  if (process.platform !== 'darwin') return true
  return ['/Applications', join(homedir(), 'Applications')].some(folder => existsSync(join(folder, 'Zotero.app')))
}

/**
 * The HTTP server. The three things it does to the computer can be given to it, so that a test can stand where Zotero
 * and macOS stand: `request` reads from Zotero, `open` runs /usr/bin/open, `installed` looks for Zotero.app.
 */
export function service({
  secret,
  request = fetch,
  open = args => promisify(execFile)('/usr/bin/open', args, { timeout: 10_000 }),
  installed = zoteroInstalled,
  platform = process.platform,
}) {
  async function get(path, signal) {
    let response
    try {
      response = await request(ITEMS + path, { redirect: 'error', signal, headers: { Accept: 'application/json' } })
    } catch (error) {
      if (signal.aborted) throw new Refusal('too-slow')
      if (error?.cause?.code !== 'ECONNREFUSED') throw new Refusal('error')
      throw new Refusal(installed() ? 'not-running' : 'not-installed')
    }
    try {
      const body = await bounded(response)
      if (response.status === 403) throw new Refusal('api-off')
      if (response.status === 404) throw new Refusal(/^No endpoint found/.test(body) ? 'too-old' : 'not-found')
      if (!response.ok) throw new Refusal('error')
      return { value: JSON.parse(body), headers: response.headers }
    } catch (error) {
      if (error instanceof Refusal) throw error
      throw new Refusal(signal.aborted ? 'too-slow' : 'error')
    }
  }

  async function list(path, signal) {
    const { value, headers } = await get(path, signal)
    if (!Array.isArray(value)) throw new Refusal('error')
    return { rows: value.filter(isRow), read: value.length, headers }
  }

  async function item(key, signal) {
    const { value } = await get(key, signal)
    if (!isRow(value) || value.key !== key) throw new Refusal('error')
    return metadata(value)
  }

  async function status(signal) {
    try {
      const { read, headers } = await list('top?' + new URLSearchParams({ limit: 1, itemType: SOURCES }), signal)
      const total = Number.parseInt(headers.get('Total-Results') ?? '', 10)
      return {
        state: read ? 'ready' : 'empty',
        version: clean(headers.get('X-Zotero-Version'), 40),
        total: Number.isFinite(total) ? total : undefined,
      }
    } catch (error) {
      if (error instanceof Refusal) return { state: error.code }
      throw error
    }
  }

  async function search(params, signal) {
    const q = (params.get('q') ?? '').trim()
    if (q.length > 512) throw new Refusal('bad-request')
    const limit = Math.max(1, Math.min(50, Number.parseInt(params.get('limit') ?? '', 10) || 20))
    const { rows } = await list('top?' + new URLSearchParams({ q, limit, itemType: SOURCES }), signal)
    return rows.map(summary).filter(row => row.title)
  }

  async function passages(key, signal) {
    let budget = MAX_CHILDREN
    const children = async parent => {
      const found = []
      for (let start = 0; ; start += 100) {
        const { rows, read } = await list(`${parent}/children?limit=100&start=${start}`, signal)
        budget -= read
        if (budget < 0) throw new Refusal('too-large')
        found.push(...rows)
        if (read < 100) return found
      }
    }
    const rows = await children(key)
    const notes = rows.map(passage).filter(Boolean)
    const pdfs = []
    for (const { key: child, data } of rows) {
      if (data.itemType !== 'attachment') continue
      if (data.contentType === 'application/pdf') pdfs.push({ key: child, title: title(data.title) ?? 'PDF' })
      if (READABLE.has(data.contentType)) notes.push(...(await children(child)).map(passage).filter(Boolean))
    }
    return { notes, pdfs }
  }

  async function show(args) {
    if (platform !== 'darwin') throw new Refusal('needs-mac')
    try {
      await open(args)
    } catch {
      throw new Refusal(installed() ? 'open-failed' : 'not-installed')
    }
    return { ok: true }
  }

  async function answer(req, signal) {
    const url = /^\/(?!\/)/.test(req.url) ? URL.parse(req.url, 'http://localhost') : null
    if (!url) throw new Refusal('bad-request')
    const [, key, action] = /^\/items\/([A-Z0-9]{8})(?:\/(annotations|open|pdf))?$/.exec(url.pathname) ?? []
    const path = key ? `/items/KEY${action ? '/' + action : ''}` : url.pathname
    const routes = {
      '/status': ['GET', () => status(signal)],
      '/search': ['GET', () => search(url.searchParams, signal)],
      '/launch': ['POST', () => show(['-b', BUNDLE_ID])],
      '/items/KEY': ['GET', () => item(key, signal)],
      '/items/KEY/annotations': ['GET', () => passages(key, signal)],
      '/items/KEY/open': ['POST', () => show([`zotero://select/library/items/${key}`])],
      '/items/KEY/pdf': ['POST', () => show([`zotero://open-pdf/library/items/${key}`])],
    }
    if (!Object.hasOwn(routes, path)) throw new Refusal('bad-request')
    const [method, run] = routes[path]
    if (req.method !== method) throw new Refusal('not-allowed')
    return run()
  }

  return createServer(async (req, res) => {
    const send = (code, value) => {
      res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(value))
    }
    if (req.url === '/health') return send(200, { ok: true })
    try {
      const trusted = Boolean(secret) && timingSafeEqual(digest(req.headers['x-internal-service']), digest(secret))
      if (!trusted || req.headers['x-sophia-caller-role'] !== 'owner') throw new Refusal('owner-only')
      const gone = new AbortController()
      res.once('close', () => gone.abort())
      send(200, await answer(req, AbortSignal.any([gone.signal, AbortSignal.timeout(DEADLINE_MS)])))
    } catch (error) {
      const refusal = error instanceof Refusal ? error : new Refusal('error')
      send(refusal.status, { code: refusal.code, error: refusal.message })
    }
  })
}

if (import.meta.main) {
  service({ secret: process.env.MNEMOSYNE_INTERNAL_SERVICE_SECRET }).listen(Number(process.env.PORT), '127.0.0.1')
}
