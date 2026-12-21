// Exercise both completed artifacts. No service, account or saved browser
// state is required. Only files actually present in dist/try may load.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium, webkit } from 'playwright'

const dist = fileURLToPath(new URL('../../dist/', import.meta.url))
const origin = 'https://reader.invalid'
const html = await readFile(resolve(dist, 'try/index.html'), 'utf8')
const policy = (await readFile(resolve(dist, '_headers'), 'utf8'))
  .split('/try/*\n')[1].match(/^  Content-Security-Policy: (.*)$/m)?.[1]
assert.match(policy, /'wasm-unsafe-eval'/)
assert.match(policy, /worker-src 'self'/)
const copies = unzipSync(await readFile(resolve(dist, 'Sophia-reader.zip')))
assert.deepEqual(Object.keys(copies).sort(), ['NOTICE.txt', 'Read me.txt', 'Sophia.html'])
assert.deepEqual(Buffer.from(copies['NOTICE.txt']), await readFile(resolve(dist, 'try/NOTICE.txt')))
const assets = new Set((await readdir(resolve(dist, 'try/assets'))).map(name => '/try/assets/' + name))
// Both editions must answer with the same code. A working fallback build
// can otherwise pass the scenarios even when the release calls for Gardend.
const modules = [...assets].filter(file => file.endsWith('.wasm'))
assert.equal(modules.length, 1, 'Expected a single reader engine')
const wasm = await readFile(resolve(dist, '.' + modules[0]))
const offlineFile = Buffer.from(copies['Sophia.html']).toString('utf8')
const marker = 'data:application/wasm;base64,'
assert.ok(offlineFile.includes(marker + wasm.toString('base64')), 'The embedded reader engine differs from the site')
assert.equal(offlineFile.indexOf(marker), offlineFile.lastIndexOf(marker), 'Duplicate embedded reader engine')
if (process.env.GARDEND_BROWSER_DIR) {
  const input = resolve(process.env.GARDEND_BROWSER_DIR)
  assert.ok(wasm.equals(await readFile(resolve(input, 'gardend_browser_bg.wasm'))), 'Rebuild with GARDEND_BROWSER_DIR set')
  const notice = (await readFile(resolve(input, 'NOTICE.txt'), 'utf8')).trim()
  assert.ok(notice && Buffer.from(copies['NOTICE.txt']).includes(notice), 'Check the Gardend notices')
}
console.log(modules[0], wasm.length, 'bytes in each reader')
const engine = process.argv.includes('--webkit') ? webkit : chromium
const temp = await mkdtemp(resolve(tmpdir(), 'reader-check-'))
const path = resolve(temp, 'Sophia.html')
const local = pathToFileURL(path).href
let browser
try {
  await writeFile(path, copies['Sophia.html'])
  browser = await engine.launch()
  const notebook = await compare(false)
  const offline = await compare(true)
  assert.deepEqual(offline.entries[0].quads, notebook.entries[0].quads)
  assert.deepEqual(offline.entries[0].references, notebook.entries[0].references)
  await reopen(notebook)
  console.log(engine.name(), 'static and offline results agree, saved evidence reopens offline')
} finally {
  await browser?.close()
  await rm(temp, { recursive: true, force: true })
}

async function session(file, use) {
  const blocked = []
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' })
  try {
    // WebKit rejects even the initial file: navigation in offline mode.
    // Every HTTP request and every socket still hits these fail-closed routes.
    if (file && engine === chromium) await context.setOffline(true)
    await context.routeWebSocket('**/*', socket => {
      blocked.push(socket.url())
      void socket.close()
    })
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (file && (url.href.split('?')[0] === local || ['data:', 'blob:'].includes(url.protocol))) {
        return route.continue()
      }
      if (!file && request.method() === 'GET' && url.origin === origin) {
        if (url.pathname === '/try/') return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8',
          headers: { 'Content-Security-Policy': policy, 'Referrer-Policy': 'no-referrer' } })
        if (assets.has(url.pathname) && !url.search) return route.fulfill({
          path: resolve(dist, '.' + url.pathname),
          contentType: url.pathname.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
        })
      }
      blocked.push(request.url())
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(60000)
    page.on('pageerror', error => blocked.push(String(error)))
    const act = action => page.locator('button[data-act="' + action + '"]:visible').first().click()
    async function download(action) {
      const [file] = await Promise.all([page.waitForEvent('download'), act(action)])
      return readFile(await file.path(), 'utf8')
    }
    const result = await use(page, file ? local : origin + '/try/', act, download)
    assert.deepEqual(blocked, [])
    return result
  } finally {
    await context.close()
  }
}

async function compare(file) {
  return session(file, async (page, url, act, download) => {
    await page.goto(url + '?example=nietzsche')
    await page.locator('.claimList').waitFor()
    assert.equal(await page.locator('.claimItem').count(), 4)
    const data = await download('saveData')
    assert.equal(data.trim().split('\n').length, 34)
    await act('compareReport')
    await page.locator('.valueSources').waitFor()
    assert.equal(await page.locator('.valueSources .readingLine').count(), 2)
    await act('keepComparison')
    await act('shareNotes')
    const copy = JSON.parse(await download('downloadCopy'))
    assert.equal(copy.entries[0].quads.length, 18)
    assert.equal(copy.entries[0].references.length, 4)
    await page.keyboard.press('Escape')
    await act('queryComparison')
    await act('run')
    await page.locator('#results tbody tr').first().waitFor()
    assert.equal(await page.locator('#results tbody tr').count(), 4)
    // These plain strings straddle the storage cutoff. A filter on their
    // effective boolean value must retain both nonempty titles.
    await page.locator('#query').fill(
      'SELECT ?title WHERE { VALUES ?title { "" "Music" "The Birth of Tragedy" } FILTER(?title) } ORDER BY ?title',
    )
    await act('run')
    await page.locator('#results tbody td').filter({ hasText: 'Music' }).waitFor()
    const titles = await page.locator('#results tbody td').evaluateAll(cells =>
      cells.map(cell => cell.firstChild?.nodeValue?.trim())
    )
    assert.deepEqual(titles, ['Music', 'The Birth of Tragedy'])
    // A second execution would mint new identifiers. Visit a short final page
    // and walk back in the same observation, both at /try/ and in the ZIP.
    await page.locator('#query').fill(
      'SELECT (UUID() AS ?ticket) WHERE { GRAPH ?g { ?s ?p ?o } VALUES ?n {1 2 3 4 5 6} }',
    )
    const turn = async (action, range) => {
      if (action === 'run') await act('run')
      else await page.getByRole('button', { name: action, exact: true }).click()
      try {
        await page.locator('#pageRange').filter({ hasText: range + ' of 204' }).waitFor()
      } catch (error) {
        const observed = (await page.locator('#results').innerText()).slice(0, 300)
        throw new Error('Expected ' + range + ' on ' + url + ', received ' + observed, { cause: error })
      }
      return page.locator('#results tbody td').allTextContents()
    }
    const first = await turn('run', '1–100')
    const middle = await turn('Next page', '101–200')
    const last = await turn('Next page', '201–204')
    assert.equal(last.length, 4)
    const identifiers = new Set([...first, ...middle, ...last])
    assert.equal(identifiers.size, 204)
    for (const id of identifiers) assert.match(id, /^urn:uuid:/)
    assert.deepEqual(await turn('Previous page', '101–200'), middle)
    assert.deepEqual(await turn('Previous page', '1–100'), first)
    return copy
  })
}

async function reopen(notebook) {
  await session(true, async (page, url, _act, download) => {
    await page.goto(url)
    await page.locator('#homeNotebook').click()
    await page.locator('#notesFile').setInputFiles({
      name: 'Research.sophia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(notebook)),
    })
    await page.locator('.memo').first().fill('Which title survives?')
    const saved = JSON.parse(await download('saveNotes'))
    assert.equal(saved.entries[0].note, 'Which title survives?')
    assert.deepEqual(saved.entries[0].quads, notebook.entries[0].quads)
    assert.deepEqual(saved.entries[0].references, notebook.entries[0].references)
  })
}
