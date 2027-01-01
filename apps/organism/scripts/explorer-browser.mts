/** End-to-end Explorer contract. Use an isolated real cell, plus a second page
 * which must never touch the cell, forward credentials, or upload an import. */
import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileSync, readFileSync } from 'node:fs'
import { chromium, webkit, type Page, type Browser } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { sampleAndExport } from './explorer-sample.mts'
import { spawnGardend } from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE ?? 'chromium'
if (engine !== 'chromium' && engine !== 'webkit') throw Error('Unknown browser engine')
const graphId = 'letters-study'
const cell = await spawnGardend({ readyTimeoutMs: 45_000 })
let server: ViteDevServer | undefined
let browser: Browser | undefined
const errors: string[] = []
const action = (page: Page, act: string) => page.locator(`button[data-act="${act}"]:visible`).first().click()
async function turnPages(page: Page, local: boolean) {
  const values = Array.from({ length: 201 }, (_, i) => i).join(' ')
  const projection = local ? '?n (UUID() AS ?id)' : '?n'
  await page.locator('#query').fill('SELECT ' + projection + ' WHERE { VALUES ?n { ' + values + ' } } ORDER BY ?n')
  await action(page, 'run')
  const rows = page.locator('#results tbody tr')
  const range = page.locator('#pageRange')
  await range.filter({ hasText: 'Rows 1–100' }).waitFor()
  assert.equal(await rows.count(), 100)
  const first = await rows.first().innerText()
  const next = page.locator('button[data-act=answerPage][data-id="1"]')
  const previous = page.locator('button[data-act=answerPage][data-id="-1"]')
  await next.click()
  await range.filter({ hasText: 'Rows 101–200' }).waitFor()
  await next.click()
  await range.filter({ hasText: 'Rows 201–201 of 201' }).waitFor()
  assert.equal(await rows.count(), 1)
  assert.equal(await next.count(), 0)
  await previous.click()
  await range.filter({ hasText: 'Rows 101–200' }).waitFor()
  await previous.click()
  await range.filter({ hasText: 'Rows 1–100' }).waitFor()
  assert.equal(await rows.first().innerText(), first)
  assert.equal(await page.locator('[data-act=jupyter]').count(), 0)
}
const ensurePage = (p: Page) => {
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(45_000)
  p.setDefaultNavigationTimeout(90_000)
}
try {
  const mcp = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl,
    healthUrl: cell.apiUrl + '/health',
    token: cell.token,
    origin: 'http://127.0.0.1',
  })
  const invoke = async (name: string, args: Record<string, unknown>) => {
    const result = await mcp.toolsCall(name, args)
    assert(!result.isError, name + ' failed')
  }
  await invoke('create_graph', { graph_id: graphId, title: 'Letters study' })
  await invoke('create_document', { graphId, documentId: 'notes', title: 'Source notes' })
  await invoke('write_document', { graphId, documentId: 'notes', content: '<p>Look for the watermark.</p>' })
  for (const id of ['one', 'two']) {
    const data =
      [
        '<urn:example:archive> <http://www.w3.org/2000/01/rdf-schema#label> "Archive register" .',
        '<urn:example:archive> <urn:example:holds> <urn:example:' + id + '> .',
        '<urn:example:' + id + '> <http://www.w3.org/2000/01/rdf-schema#label> "Letter ' + id + '" .',
        '<urn:example:' + id + '> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <urn:example:Letter> .',
      ].join('\n') + '\n'
    await invoke('rdf_load', { graphId, format: 'ntriples', data, targetGraphIri: 'urn:example:register:' + id })
  }
  await invoke('sparql_update', {
    graphId,
    // A graph-less INSERT DATA alone is a convenience for Garden's
    // named user graph. A mixed dataset retains both source scopes.
    update: 'INSERT DATA { <urn:unnamed> <urn:mark> "Only in the default graph" . GRAPH <urn:example:register:one> { <urn:check> <urn:mark> "Named only" } }',
  })
  // This harness never writes or replaces a running developer's loopback file.
  process.env.GARDEND_LOOPBACK_MANIFEST = resolve(cell.profileDir, 'explorer-test.json')
  writeFileSync(process.env.GARDEND_LOOPBACK_MANIFEST, JSON.stringify({ ...cell.manifest, graphId }), {
    mode: 0o600,
  })
  server = await createServer({
    root,
    configFile: resolve(root, 'vite.config.ts'),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    logLevel: 'error',
  })
  await server.listen()
  const address = server.httpServer?.address()
  assert(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  browser = await (engine === 'webkit' ? webkit : chromium).launch()
  const live = await browser.newPage({ viewport: { width: 1260, height: 880 } })
  ensurePage(live)
  await live.goto(base + '/explorer?graph=' + graphId, { waitUntil: 'domcontentloaded' })
  await live.locator('#documents:visible').waitFor()
  await live.locator('#buckets .bucket').first().waitFor()
  await live.locator('button[data-kind=graphs]').click()
  await live.locator('#countGraphs').click()
  await live.locator('#graphCounts .caption').filter({ hasText: 'statements in selection' }).waitFor()
  const counts = await live.locator('#buckets .bucket b').allTextContents()
  assert(counts.length > 0)
  assert(counts.every((n, j) => j === 0 || Number(counts[j - 1].replaceAll(',', '')) >= Number(n.replaceAll(',', ''))))
  await live.locator('#scopes summary').click()
  await live.locator('#defaultGraph').click()
  await live.locator('#main').filter({ hasText: 'Only in the default graph' }).waitFor()
  assert(!(await live.locator('#main').innerText()).includes('Archive register'))
  // Same question, two scopes. The default graph has no named statements.
  await live.locator('button[data-act=view][data-id=query]').first().click()
  const anyNamed = 'ASK { GRAPH <urn:example:register:one> { ?s ?p ?o } }'
  // The nonempty literal is longer than the 15-byte inline representation.
  const privateDraft = 'ASK { <urn:unnamed> <urn:mark> ?title FILTER(?title) } # private draft'
  await live.locator('#query').fill(anyNamed)
  const sent: string[] = []
  live.on('request', request => {
    const body = request.postData()
    if (body && (body.includes('private draft') || body.includes(anyNamed))) sent.push(body)
  })
  const target = (id: string) => live.locator('button[data-act=queryTarget][data-id=' + id + ']').click()
  await target('loaded')
  assert.equal(await live.locator('#query').inputValue(), anyNamed)
  await action(live, 'run')
  await live.locator('#results strong').filter({ hasText: 'false' }).waitFor()
  await live.locator('#query').fill(privateDraft)
  await action(live, 'run')
  await live.locator('#results strong').filter({ hasText: 'true' }).waitFor()
  const [loaded] = await Promise.all([live.waitForEvent('download'), action(live, 'saveSelection')])
  const exported = readFileSync((await loaded.path())!, 'utf8')
  assert.match(exported, /^# Sophia \| Loaded selection/)
  assert(exported.includes('Only in the default graph'))
  assert(!exported.includes('Archive register') && !exported.includes('private draft'))
  await target('live')
  assert.equal(await live.locator('#query').inputValue(), anyNamed)
  assert.equal(sent.length, 0)
  await action(live, 'run')
  await live.locator('#results strong').filter({ hasText: 'true' }).waitFor()
  assert.equal(sent.length, 1)
  await target('loaded')
  assert.equal(await live.locator('#query').inputValue(), privateDraft)
  await action(live, 'home')
  await live.locator('#documents').click()
  const docs = live.locator('.documentShelf')
  await docs.locator('input').fill('watermark')
  await docs.locator('input').press('Enter')
  await docs.locator('.pages article p').filter({ hasText: 'watermark' }).first().waitFor()
  await docs.locator('#closePages').click()
  const search = live.locator('.entry-actions input')
  await search.fill('Archive register')
  await search.press('Enter')
  await live.locator('.matches .hit').filter({ hasText: 'Archive register' }).first().click()
  await live.locator('#main h1').filter({ hasText: 'Archive register' }).waitFor()
  await action(live, 'back')
  await live.locator('#dismiss').click()
  await live.locator('#trace').click()
  for (const [side, name] of [
    ['start', 'Letter one'],
    ['end', 'Letter two'],
  ]) {
    const field = live.locator(`input[data-point="${side}"]`)
    await field.fill(name)
    await field.press('Enter')
  }
  await live.locator('.route-card').first().waitFor()
  assert.equal(await live.locator('.route-card').count(), 1)
  assert.match(await live.locator('.walk').innerText(), /Archive register/)
  await action(live, 'keepRoute')
  assert.match((await live.locator('.notebook pre').first().textContent()) ?? '', /register:two/)
  assert.equal(await live.locator('[data-act=sendNote]').count(), 0)
  await action(live, 'checkEvidence')
  await live.locator('.evidence-report strong').filter({ hasText: '2 of 2 statements found' }).waitFor()
  const reifies = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies'
  const stated = '<urn:example:one> <urn:example:date> "1857"'
  const loadRecord = (which: string, data: string) =>
    invoke('rdf_load', { graphId, format: 'ntriples', data, targetGraphIri: 'urn:example:register:' + which })
  await loadRecord('one', '<urn:example:record> <' + reifies + '> <<( ' + stated + ' )>> .\n')
  await loadRecord('two', stated + ' .\n')
  await live.reload({ waitUntil: 'domcontentloaded' })
  await live.locator('#browse:enabled').click()
  await live.locator('.claimIntro [data-act=reports]').click()
  await live.locator('.claimItem').filter({ hasText: 'Only elsewhere' }).click()
  await action(live, 'testReport')
  assert.match(await live.locator('#query').inputValue(), /GRAPH <urn:example:register:one>/)
  await action(live, 'run')
  await live.locator('#results strong').filter({ hasText: 'false' }).waitFor()
  await live.locator('.report-templates summary').click()
  await live.locator('[data-act=example][data-id=tripleSources]').click()
  assert.equal(await live.locator('#results tbody tr').count(), 0)
  await action(live, 'run')
  const record = live.locator('#results tbody tr').filter({ has: live.locator('[title="urn:example:record"]') })
  await record.waitFor()
  assert.equal(await record.count(), 1)
  assert.deepEqual(await record.locator('[data-act=graph]').evaluateAll((items) => items.map((i) => i.getAttribute('title'))),
    ['urn:example:register:one', 'urn:example:register:two'])
  await turnPages(live, false)
  await live.close()
  await sampleAndExport(browser, base, ensurePage)
  console.log(engine, 'live documents, name lookup, path, receipts and graph-local ASK passed')

  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
  ensurePage(guest)
  const unexpected: string[] = []
  guest.on('request', (r) => {
    const u = new URL(r.url())
    if (['blob:', 'data:'].includes(u.protocol)) return
    if (r.method() !== 'GET' || u.origin !== base || /^\/(cell|mcp|auth|me)(\/|$)/.test(u.pathname))
      unexpected.push(r.method() + ' ' + u.pathname)
  })
  await guest.goto(base + '/try/?example=odyssey', { waitUntil: 'domcontentloaded' })
  const credits = guest.locator('.edition-fields')
  await credits.waitFor()
  assert.match(await credits.innerText(), /Robert Fitzgerald/)
  assert.match(await credits.innerText(), /Robert Fagles/)
  const [records] = await Promise.all([guest.waitForEvent('download'), action(guest, 'downloadEditions')])
  await action(guest, 'keepPair')
  await guest.locator('.notebook button[data-act=close]').first().click()
  await action(guest, 'home')
  await guest.locator('#file').setInputFiles({
    name: records.suggestedFilename(),
    mimeType: 'application/json',
    buffer: readFileSync((await records.path())!),
  })
  await guest.locator('.shelf').waitFor()
  await action(guest, 'notebook')
  await action(guest, 'checkEvidence')
  await guest.locator('[data-inspect=matches]').waitFor()
  assert.match(await guest.locator('.evidence-report strong').innerText(), /^([1-9]\d*) of \1 statements found/)

  await guest.goto(base + '/try/?example=hamlet&graph=' + graphId, { waitUntil: 'domcontentloaded' })
  await guest.locator('.reading mark').first().waitFor()
  assert.equal(await guest.locator('.reading').count(), 2)
  await action(guest, 'keepPair')
  const dialog = guest.locator('.notebook')
  assert.equal(await dialog.locator('[data-act=sendNote]').count(), 0)
  await dialog.locator('.memo').fill('Check line numbering.')
  await action(guest, 'shareNotes')
  assert.doesNotMatch(await dialog.locator('.preview').innerText(), /Check line numbering/)
  const [copy] = await Promise.all([guest.waitForEvent('download'), action(guest, 'downloadCopy')])
  const selected = readFileSync((await copy.path())!).toString()
  assert.equal(JSON.parse(selected).entries[0].note, '')
  assert.equal(JSON.parse(selected).entries[0].references.length, 2)
  await dialog.locator('.include-notes input').check()
  assert.match(await dialog.locator('.preview').innerText(), /Check line numbering/)
  await action(guest, 'return')
  assert.equal(await dialog.locator('.memo').inputValue(), 'Check line numbering.')
  const [download] = await Promise.all([guest.waitForEvent('download'), action(guest, 'saveNotes')])
  const file = await download.path()
  assert(file)
  const saved = readFileSync(file)
  assert.equal(JSON.parse(saved.toString()).entries[0].references.length, 2)
  await action(guest, 'checkEvidence')
  await guest.locator('[data-inspect=matches]').click()
  await guest.locator('#viewHeading').filter({ hasText: 'Matching statements' }).waitFor()
  assert.equal(await guest.locator('#main .triple:not(.heading)').count(), 26)
  await action(guest, 'back')
  await guest.locator('.reading mark').first().waitFor()
  await action(guest, 'passages')
  const texts = guest.locator('.transcriptions textarea')
  const pair = ['She told them the news.', 'She told the news.']
  for (const [i, text] of pair.entries()) await texts.nth(i).fill(text)
  await guest.locator('.transcriptions button[type=submit]').click()
  await guest.locator('.variants summary').click()
  assert.equal(await guest.locator('.variants em').innerText(), 'no text here')
  assert.deepEqual(await guest.locator('.reading blockquote').allTextContents(), pair)
  await action(guest, 'passages')
  assert.equal(await texts.last().inputValue(), pair[1])
  await guest.keyboard.press('Escape')
  await guest.locator('dialog.transcriptions').waitFor({ state: 'hidden' })
  assert.equal(await guest.locator('#notebook').innerText(), 'Notebook (1)')
  await guest.goto(base + '/try/?example=letters&mentions=1', { waitUntil: 'domcontentloaded' })
  await guest.locator('.route-card').first().waitFor()
  assert.equal(await guest.locator('.route-card').count(), 1)
  await action(guest, 'mailScope')
  assert.equal(await guest.locator('.route-card').count(), 3)
  await action(guest, 'drawRoute')
  await guest.locator('#cy canvas').first().waitFor()
  await action(guest, 'home')
  const [picker] = await Promise.all([
    guest.waitForEvent('filechooser'),
    guest.locator('#restoreNotebook').click(),
  ])
  await picker.setFiles({ name: 'Research.sophia.json', mimeType: 'application/json', buffer: saved })
  assert.equal(await dialog.locator('.memo').first().inputValue(), 'Check line numbering.')
  await action(guest, 'openEvidence')
  await guest.locator('.partial').filter({ hasText: 'one finding' }).waitFor()
  await action(guest, 'home')
  assert.equal(await guest.locator('#resumeHeading').innerText(), '1 finding in this tab')
  await guest.locator('#file').setInputFiles([
    { name: 'A.csv', mimeType: 'text/csv', buffer: Buffer.from('title,passage,year\nExample,first reading,1901') },
    {
      name: 'B.json',
      mimeType: 'application/json',
      buffer: Buffer.from('[{"title":"Example","abstract":"second reading","type":"book"}]'),
    },
  ])
  await guest.locator('.shelf').waitFor()
  assert.match(await guest.locator('.shelf').innerText(), /Example/)
  await action(guest, 'keepSource')
  await action(guest, 'notebook')
  const checks = dialog.locator('[data-act=checkEvidence]')
  assert.equal(await checks.count(), 2)
  await checks.evaluateAll((buttons) => buttons.forEach((b) => (b as HTMLButtonElement).click()))
  await dialog.locator('.evidence-report strong').nth(1).waitFor()
  assert.equal(await dialog.locator('.evidence-report strong').count(), 2)
  assert.equal(await dialog.locator('[data-inspect=matches]').count(), 1)
  await dialog.locator('button[data-act=close]').first().click()
  await action(guest, 'home')
  await guest.locator('#file').setInputFiles(resolve(root, 'src/explorer/examples/dependencies.trig'))
  await guest.locator('#relfilter').waitFor()
  assert.match((await guest.locator('#scope').textContent()) ?? '', /29 statements/)
  await guest.locator('[data-act=view][data-id=query]:visible').first().click()
  const statement = 'SELECT ?g WHERE { GRAPH ?g { ?s ?p ?o } } ORDER BY ?g LIMIT 2'
  await guest.locator('#query').fill(statement)
  await action(guest, 'run')
  await guest.locator('#results table').waitFor()
  assert.equal(await guest.locator('#results tbody tr').count(), 2)
  const booleanQuery = 'ASK { GRAPH ?g { ?s <urn:example:dependsOn> ?o } }'
  await guest.locator('#query').fill(booleanQuery)
  await guest.locator('#queryEdited').waitFor()
  await action(guest, 'keepAnswer')
  assert.equal(await dialog.locator('[data-act=saveAnswer]').count(), 1)
  assert((await dialog.textContent())?.includes(statement))
  await dialog.locator('button[data-act=close]').first().click()
  await action(guest, 'run')
  await guest.locator('#results strong').filter({ hasText: 'true' }).waitFor()
  await turnPages(guest, true)
  await guest.goto(base + '/try/?example=claims', { waitUntil: 'domcontentloaded' })
  await guest.locator('.claimList').waitFor()
  assert.equal(await guest.locator('.claimItem').count(), 3)
  const [nquads] = await Promise.all([guest.waitForEvent('download'), action(guest, 'saveData')])
  assert.equal(
    readFileSync((await nquads.path())!, 'utf8'),
    readFileSync(resolve(root, 'src/explorer/examples/letter.nq'), 'utf8'),
  )
  await action(guest, 'compareReport')
  const comparison = guest.locator('.valueSources')
  await comparison.waitFor()
  assert.equal(await comparison.locator('.readingLine').count(), 2)
  assert.equal(await comparison.locator('.described .readingSource').count(), 3)
  assert.equal(await comparison.locator('.asserted .readingSource').count(), 1)
  assert.equal(await comparison.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true)
  const proofs = process.env.SHRUBBERY_EXPLORER_SCREENSHOTS
  if (proofs) {
    await guest.screenshot({ path: resolve(proofs, engine + '-values-phone.png') })
    await guest.setViewportSize({ width: 1260, height: 880 })
    await guest.screenshot({ path: resolve(proofs, engine + '-values.png') })
    await guest.setViewportSize({ width: 390, height: 844 })
  }
  await comparison.locator('.asserted .readingSource').click()
  const statementDialog = guest.locator('#dialog')
  await statementDialog.locator('pre').filter({ hasText: '5 September 1857' }).waitFor()
  await statementDialog.locator('[data-act=compareStatement]').click()
  await comparison.waitFor()
  await action(guest, 'queryDescriptions')
  assert.match(await guest.locator('#query').inputValue(), /OPTIONAL/)
  await action(guest, 'run')
  await guest.locator('#results tbody tr').filter({ hasText: 'October 1857' }).waitFor()
  assert.equal(await guest.locator('#results tbody tr').count(), 3)
  await action(guest, 'back')
  await comparison.waitFor()
  await action(guest, 'queryComparison')
  assert.match(await guest.locator('#query').inputValue(), /GRAPH \?assertedIn/)
  await action(guest, 'run')
  await guest.locator('#results tbody tr').filter({ hasText: '5 September 1857' }).waitFor()
  assert.equal(await guest.locator('#results tbody tr').count(), 1)
  await action(guest, 'back')
  await comparison.waitFor()
  await comparison.locator('.described .readingSource').first().click()
  await action(guest, 'reports')
  for (const [status, answer] of [
    ['Only elsewhere', 'false'],
    ['Asserted here', 'true'],
    ['No match', 'false'],
  ]) {
    await guest.locator('.claimItem').filter({ hasText: status }).click()
    await action(guest, 'testReport')
    assert.match(await guest.locator('#query').inputValue(), /^ASK WHERE/)
    assert.equal(await guest.locator('#results strong').count(), 0)
    await action(guest, 'run')
    await guest.locator('#results strong').filter({ hasText: answer }).waitFor()
    await action(guest, 'back')
    await action(guest, 'reports')
  }
  await action(guest, 'home')
  await guest.locator('#file').setInputFiles(resolve(root, 'src/explorer/examples/letter.nq'))
  await guest.locator('.claimIntro').filter({ hasText: '1 of 3' }).waitFor()
  const number = (s: string, n: string) =>
    '<urn:' + s + '> <urn:leaf> "' + n + '"^^<http://www.w3.org/2001/XMLSchema#integer> <urn:register> .\n'
  const openNumbers = async (source: string) => {
    await action(guest, 'home')
    await guest.locator('#file').setInputFiles({
      name: 'leaves.nq', mimeType: 'application/n-quads', buffer: Buffer.from(source),
    })
    await guest.locator('#scope').filter({ hasText: source.trim().split('\n').length + ' statements' }).waitFor({ state: 'attached' })
    await guest.locator('[data-act=view][data-id=query]:visible').first().click()
    await guest.locator('#query').fill('SELECT ?leaf { GRAPH ?g { <urn:a> <urn:leaf> ?leaf } }')
  }
  await openNumbers(number('a', '001') + number('a', '1'))
  await guest.locator('#formCheck').filter({ hasText: '"001"^^xsd:integer' }).waitFor()
  await action(guest, 'run')
  await guest.locator('#results').filter({ hasText: 'Query stopped' }).waitFor()
  await action(guest, 'indexForms')
  const [affected] = await Promise.all([guest.waitForEvent('download'), action(guest, 'saveForms')])
  assert.equal(readFileSync((await affected.path())!, 'utf8'), number('a', '001'))
  await openNumbers(number('a', '001') + Array.from({ length: 520 }, (_, i) => number('s' + i, String(i))).join(''))
  await action(guest, 'checkForms')
  await guest.locator('#formCheck [data-act=indexForms]').waitFor()
  await action(guest, 'run')
  assert.match(await guest.locator('#results tbody tr td').first().innerText(), /^1\s/)
  await action(guest, 'keepAnswer')
  await guest.locator('.notebook').getByText(/changed literal spellings in 1 statement/).first().waitFor()
  assert.deepEqual(unexpected, [])
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'guest comparison, save and reopen, letter paths, claim checks, local CSV + CSL and RDF passed',
  )
} finally {
  await browser?.close()
  await server?.close()
  await cell.kill()
}
