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
  if (process.env.GARDEND_BROWSER_DIR) {
    await sharedEvidence(false)
    await sharedEvidence(true)
  }
  console.log(engine.name(), 'static and offline results agree, saved evidence reopens offline')
} finally {
  await browser?.close()
  await rm(temp, { recursive: true, force: true })
}

async function session(file, use) {
  const blocked = []
  const engines = []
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
        if (url.pathname.endsWith('.wasm')) engines.push(url.pathname)
        if (assets.has(url.pathname) && !url.search) return route.fulfill({
          path: resolve(dist, '.' + url.pathname),
          contentType: url.pathname.endsWith('.wasm') ? 'application/wasm'
            : url.pathname.endsWith('.webp') ? 'image/webp' : 'text/javascript',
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
    if (!file && process.env.GARDEND_BROWSER_DIR)
      assert.deepEqual(engines, modules, 'Fetch the engine once across separate workers')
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
      cells.map(cell => cell.querySelector('div')?.firstChild?.nodeValue?.trim())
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
    const target = page.locator('#pageNumber')
    await target.fill('3')
    assert.deepEqual(await turn('Go', '201–204'), last)
    await target.fill('1')
    await target.press('Enter')
    await page.locator('#pageRange').filter({ hasText: '1–100 of 204' }).waitFor()
    assert.deepEqual(await page.locator('#results tbody td').allTextContents(), first)
    await page.setViewportSize({ width: 320, height: 780 })
    await page.locator('#query').fill('SELECT ?leaf ?s ?p ?o WHERE { GRAPH ?leaf { ?s ?p ?o } }')
    await act('run')
    const choice = page.getByRole('checkbox', { name: 'Compare in columns' })
    await choice.waitFor()
    const actions = page.locator('#results .answer-actions button')
    const boxes = await actions.evaluateAll(list => list.map(el => el.getBoundingClientRect().toJSON()))
    assert.equal(boxes.length, 2)
    assert.ok(boxes[1].top - boxes[0].bottom >= 8 || boxes[1].left - boxes[0].right >= 8,
      'On a phone, keep the graph and notebook actions separate')
    const bindings = page.locator('#results .bindings')
    const width = () => bindings.evaluate(el => el.scrollWidth - el.clientWidth)
    const sample = page.locator('#results tbody tr').first()
    const terms = await sample.locator('td').allTextContents()
    assert.equal(terms.length, 4)
    assert.equal(await width(), 0)
    assert.equal(await sample.locator('td').last().getAttribute('data-var'), '?o')
    const layout = () => sample.locator('td').evaluateAll(cells => cells.map(cell => getComputedStyle(cell).display))
    assert.deepEqual(await layout(), Array(4).fill('grid'))
    await choice.check()
    assert.deepEqual(await layout(), Array(4).fill('table-cell'))
    assert.deepEqual(await sample.locator('td').allTextContents(), terms)
    await choice.uncheck()
    assert.deepEqual(await layout(), Array(4).fill('grid'))
    assert.equal(await width(), 0)
    await page.setViewportSize({ width: 1280, height: 800 })
    if (process.env.GARDEND_BROWSER_DIR) {
      // The immediate condition can see ?left. Its nested counterpart cannot.
      for (const [body, match] of [['{ VALUES ?v { 1 } FILTER (?left = 1) }', 'false'],
                                   ['VALUES ?v { 1 } FILTER (?left = 1)', 'true']]) {
        await page.locator('#query').fill(
          'SELECT (BOUND(?v) AS ?bound) WHERE { VALUES ?left { 1 } OPTIONAL { ' + body + ' } }')
        await act('run')
        await page.locator('#results tbody td').filter({ hasText: match }).waitFor()
      }
    }
    return copy
  })
}

// The print is drawn once for each theme. The page shows the one of its theme,
// on a desk and on a phone, and a hosted reader fetches no other.
async function folio(page, file) {
  const fetched = []
  page.on('request', request => fetched.push(new URL(request.url()).pathname))
  for (const theme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: theme })
    fetched.length = 0
    await page.reload({ waitUntil: 'networkidle' })
    const [shown, other] = theme === 'light' ? ['day', 'night'] : ['night', 'day']
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 })
      const prints = await page.locator('img.folio').evaluateAll(images => Promise.all(images.map(async image => {
        const visible = image.checkVisibility()
        if (visible) await image.decode()
        return { visible, day: image.classList.contains('folio-day'), night: image.classList.contains('folio-night'),
          size: visible ? [image.naturalWidth, image.naturalHeight] : null, embedded: image.src.startsWith('data:image/webp;') }
      })))
      const at = theme + ' at ' + width
      assert.equal(prints.length, 2, 'A print for each theme, ' + at)
      const seen = prints.filter(print => print.visible)
      assert.equal(seen.length, 1, 'One print shows, ' + at)
      assert.ok(seen[0][shown] && !seen[0][other], 'The ' + shown + ' print shows, ' + at)
      assert.deepEqual(seen[0].size, [320, 125])
      for (const print of prints) assert.equal(print.embedded, file, 'Only the standalone reader embeds the print')
    }
    if (!file) {
      // WebKit asks for the same file again when the page is resized.
      const prints = [...new Set(fetched.filter(name => name.endsWith('.webp')))]
      assert.equal(prints.length, 1, theme + ' fetches one print: ' + prints)
      assert.equal(prints[0].includes('thread-night'), theme === 'dark', theme + ' fetches ' + prints)
    }
  }
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.reload()
}

// One statement in four sources. Merging the sources, listing their
// assertions and repeating one pattern have three different answers.
async function sharedEvidence(file) {
  await session(file, async (page, url, act) => {
    await page.goto(url)
    await folio(page, file)
    const names = ['a', 'b', 'c', 'd'].map(x => '<urn:source:' + x + '>')
    const shared = '<urn:play> <urn:hasRole> <urn:messenger>'
    const text = names.map(name => shared + ' ' + name + ' .').join('\n')
    await page.locator('#file').setInputFiles({
      name: 'four.nq', mimeType: 'application/n-quads', buffer: Buffer.from(text),
    })
    await page.locator('#relfilter').waitFor()
    await page.locator('[data-act="view"][data-id="query"]:visible').first().click()
    const sources = names.map(name => 'FROM ' + name).join(' ')
    const triple = '?s ?p ?o'
    for (const [from, body, count] of [
      [sources, triple, 1],
      ['', 'GRAPH ?g { ' + triple + ' }', 4],
      [sources, '{ ' + triple + ' } UNION { ' + triple + ' }', 2],
    ]) {
      await page.locator('#query').fill('SELECT ?s ?p ?o ' + from + ' WHERE { ' + body + ' }')
      await act('run')
      const table = page.locator('#results tbody')
      await table.waitFor()
      assert.equal(await table.locator('tr').count(), count, body)
    }
    // A new file reuses the code but must import into an empty index.
    // Neither equal numeric values nor a citation can erase the spelling.
    await act('home')
    const leaf = n => '<urn:copy> <urn:leaf> "' + n + '"^^<http://www.w3.org/2001/XMLSchema#integer>'
    const source = [leaf('001'), leaf('1'), '<urn:r> <urn:quotes> <<( ' + leaf('001') + ' )>>']
      .map(term => term + ' <urn:register> .').join('\n')
    await page.locator('#file').setInputFiles({
      name: 'register.nq', mimeType: 'application/n-quads', buffer: Buffer.from(source),
    })
    await page.locator('#scope').filter({ hasText: '3 statements' }).waitFor({ state: 'attached' })
    await page.locator('[data-act="view"][data-id="query"]:visible').first().click()
    for (const [body, labels] of [
      ['<urn:copy> <urn:leaf> ?n FILTER (?n = 1)', ['001', '1']],
      ['?r <urn:quotes> <<( ?s ?p ?n )>>', ['001']],
      ['?s <urn:leaf> ?n FILTER (sameTerm(?n, 1))', ['1']],
    ]) {
      await page.locator('#query').fill('SELECT (STR(?n) AS ?label) { GRAPH ?g { ' + body + ' } }')
      await act('run')
      await page.locator('#results tbody').waitFor()
      const cells = await page.locator('#results tbody td').allInnerTexts()
      assert.deepEqual(cells.map(x => x.trim().split(/\s+/)[0]).sort(), labels, body)
    }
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
