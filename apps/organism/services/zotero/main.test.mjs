import { test } from 'node:test'
import assert from 'node:assert/strict'
import { service } from './main.mjs'

const headers = { 'x-internal-service': 'test', 'x-sophia-caller-role': 'owner' }
async function lab(t, request) {
  const opened = []
  const server = service({ secret: 'test', request, open: async url => opened.push(url) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const call = (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, { headers, ...options })
  return { call, opened }
}

test('the proxy has to authenticate a local owner and reject unrecognized requests', async t => {
  const { call } = await lab(t, () => assert.fail('unexpected call'))
  assert.equal((await call('/search', { headers: {} })).status, 403)
  assert.equal((await call('/search', { headers: { ...headers, 'x-sophia-caller-role': 'editor' } })).status, 403)
  assert.equal((await call('/items/invalid')).status, 404)
  assert.equal((await call('/items/ITEM1234', { method: 'DELETE' })).status, 405)
  assert.equal((await call('/items/ITEM1234/open')).status, 405)
})

test('returns bibliographic search results only, strictly from My Library', async t => {
  let query, options
  const { call } = await lab(t, async (url, init) => {
    query = new URL(url)
    options = init
    return Response.json([{ key: 'ITEM1234', data: { title: 'Work', date: 'Mar 1997', extra: 'private' }, meta: { creatorSummary: 'A. W.' } }])
  })
  const results = await (await call('/search?q=job%20%26%20work&limit=200')).json()
  assert.equal(query.origin + query.pathname, 'http://127.0.0.1:23119/api/users/0/items/top')
  assert.equal(query.searchParams.get('limit'), '50')
  assert.equal(query.searchParams.get('q'), 'job & work')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(options.headers, { Accept: 'application/json' })
  assert.deepEqual(results, [{ key: 'ITEM1234', title: 'Work', creatorSummary: 'A. W.', year: '1997', citation: 'A. W. (1997)' }])
})

test('reads child notes and paginated PDF highlights with page, comment and color', async t => {
  const note = { key: 'NOTE1234', data: { itemType: 'note', note: '<p>A &amp; B</p>' } }
  const pdf = { key: 'FILE1234', data: { itemType: 'attachment', contentType: 'application/pdf', title: 'Manuscript' } }
  const highlight = { key: 'MARK1234', data: { itemType: 'annotation', annotationType: 'highlight', annotationText: 'Test', annotationComment: 'Comment', annotationPageLabel: 'iii', annotationColor: '#ffd400' } }
  const { call, opened } = await lab(t, async url => {
    if (url.includes('ITEM1234/children')) return Response.json([note, pdf])
    if (url.includes('FILE1234/children')) return Response.json(url.endsWith('start=0') ? Array(100).fill(highlight) : [highlight])
    throw Error()
  })
  const { notes, pdfs } = await (await call('/items/ITEM1234/annotations')).json()
  assert.equal(notes.length, 102)
  assert.equal(notes[0].text, 'A & B')
  assert.deepEqual(notes.at(-1), { key: 'MARK1234', kind: 'highlight', text: 'Test', comment: 'Comment', page: 'iii', color: '#ffd400' })
  assert.deepEqual(pdfs, [{ key: 'FILE1234', title: 'Manuscript' }])
  if (process.platform === 'darwin') {
    await call('/items/FILE1234/pdf', { method: 'POST' })
    assert.deepEqual(opened, ['zotero://open-pdf/library/items/FILE1234'])
  }
})

test('reports offline and missing library items separately', async t => {
  const { call } = await lab(t, async url => {
    if (url.endsWith('ITEM1234')) return new Response('', { status: 404 })
    throw Error()
  })
  assert.equal((await call('/items/ITEM1234')).status, 404)
  const offline = await call('/search?q=example')
  assert.equal(offline.status, 503)
  assert.match(await offline.text(), /Open Zotero/)
})
