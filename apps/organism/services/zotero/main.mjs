// The host authenticates the caller. No Sophia headers or credentials go to Zotero.
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const KEY = /^[A-Z0-9]{8}$/
const help = 'Open Zotero and enable “Allow other applications on this computer to communicate with Zotero” in Advanced settings, then retry.'
const pick = (o, keys) => Object.fromEntries(keys.filter(k => typeof o[k] === 'string').map(k => [k, o[k]]))
const fail = (status, message) => Object.assign(new Error(message), { status })

function metadata({ key, data, meta }) {
  return { key, data: { ...pick(data, ['title', 'itemType', 'date', 'abstractNote', 'DOI', 'url']),
    tags: (data.tags ?? []).map(t => t.tag).filter(Boolean) },
    meta: pick(meta ?? {}, ['parsedDate', 'creatorSummary']) }
}

function summary({ key, data, meta }) {
  const year = (meta?.parsedDate || data.date || '').match(/\d{4}/)?.[0]
  const creatorSummary = meta?.creatorSummary
  return { key, title: data.title, itemType: data.itemType, creatorSummary, year,
    citation: creatorSummary ? creatorSummary + (year ? ' (' + year + ')' : '') : data.title }
}

function annotation({ key, data }) {
  if (data.itemType === 'note') {
    // Plain text only, including when a note is promoted to the editor.
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
    const text = (data.note || '').replace(/<\/?(?:p|div|li|br)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e) => entities[e])
      .replace(/\n+/g, '\n').trim()
    return text ? { key, kind: 'note', text } : null
  }
  if (data.itemType === 'annotation') {
    return { key, kind: data.annotationType, text: data.annotationText, comment: data.annotationComment,
      page: data.annotationPageLabel, color: data.annotationColor }
  }
  return null
}

export function service({ secret, request = fetch, open = url => promisify(execFile)('/usr/bin/open', [url]) }) {
  async function get(path) {
    const response = await request('http://127.0.0.1:23119/api/users/0/items/' + path, {
      redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' },
    })
    if (response.status === 404) throw fail(404, 'Zotero could not find this item in My Library.')
    if (!response.ok) throw fail(503, help)
    return response.json()
  }
  async function children(key) {
    const items = []
    for (let start = 0; start < 10000; start += 100) {
      const rows = await get(key + '/children?limit=100&start=' + start)
      items.push(...rows)
      if (rows.length < 100) return items
    }
    throw fail(413, 'Too many child items to display. Open this item in Zotero.')
  }
  return createServer(async (req, res) => {
    const send = (code, value) => {
      res.writeHead(code, { 'Content-Type': typeof value === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      res.end(typeof value === 'string' ? value : JSON.stringify(value))
    }
    if (req.url === '/health') return send(200, { ok: true })
    if (!secret || req.headers['x-internal-service'] !== secret || req.headers['x-sophia-caller-role'] !== 'owner') {
      return send(403, 'Zotero is available to the local owner only.')
    }
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      if (req.method === 'GET' && pathname === '/search') {
        const q = (searchParams.get('q') || '').trim()
        if (q.length > 512) return send(400, 'Use a shorter search.')
        const limit = Math.max(1, Math.min(50, Number.parseInt(searchParams.get('limit'), 10) || 20))
        const query = new URLSearchParams({ q, limit, itemType: '-attachment || note || annotation' })
        const rows = await get('top?' + query)
        return send(200, rows.filter(r => KEY.test(r.key) && r.data.title).map(summary))
      }
      const match = /^\/items\/([A-Z0-9]{8})(?:\/(annotations|open|pdf))?$/.exec(pathname)
      if (!match) return send(404, 'Unknown Zotero request.')
      const [, key, action] = match
      if (req.method === 'POST' && (action === 'open' || action === 'pdf')) {
        if (process.platform !== 'darwin') return send(501, 'Opening Zotero requires macOS.')
        const verb = action === 'pdf' ? 'open-pdf' : 'select'
        await open('zotero://' + verb + '/library/items/' + key)
        return send(200, { ok: true })
      }
      if (req.method !== 'GET') return send(405, 'Read only.')
      if (!action) return send(200, metadata(await get(key)))
      if (action !== 'annotations') return send(405, 'Use POST to open Zotero.')
      const rows = await children(key)
      const notes = rows.map(annotation).filter(Boolean)
      const pdfs = []
      for (const { key: child, data } of rows) {
        if (data.itemType !== 'attachment' || !KEY.test(child)) continue
        if (data.contentType === 'application/pdf') pdfs.push({ key: child, title: data.title || 'PDF' })
        if (['application/pdf', 'application/epub+zip', 'text/html'].includes(data.contentType)) {
          notes.push(...(await children(child)).map(annotation).filter(Boolean))
        }
      }
      return send(200, { notes, pdfs })
    } catch (e) {
      return send(e.status || 503, e.status ? e.message : help)
    }
  })
}

if (import.meta.main) {
  service({ secret: process.env.MNEMOSYNE_INTERNAL_SERVICE_SECRET }).listen(Number(process.env.PORT), '127.0.0.1')
}
