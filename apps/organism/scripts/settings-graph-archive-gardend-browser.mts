/**
 * settings-graph-archive-gardend-browser.mts: Export graph and Import graph as a person uses them in Settings, in a
 * real browser on a real gardend, from another origin (as the packaged app reaches its engine). A graph is exported,
 * its archive is read back into a new graph, and every way either can be refused is shown in its row.
 *   GARDEN_BIN=<gardend with the graph archive> pnpm -C apps/organism test:settings-graph-archive
 *   GARDEN_BIN_BEFORE_ARCHIVE=<an older gardend>   also: what is said when the engine cannot make an archive
 *   SHOTS_DIR=<folder>                             also: a picture of every state
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { chromium, type Download, type Locator, type Page } from 'playwright'
import { createServer } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = process.env.SHOTS_DIR
const OLDER = process.env.GARDEN_BIN_BEFORE_ARCHIVE
const GRAPH = 'orchard'
const LONG = 'orchard-long'

let checks = 0
function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
  checks += 1
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}

interface Member { name: string; bytes: Uint8Array; header: Uint8Array }

/** The members of a graph archive (ustar, as gardend writes it). */
function unpack(archive: Uint8Array): Member[] {
  const tar = gunzipSync(archive)
  const members: Member[] = []
  const field = (at: number, length: number): string => strFromU8(tar.slice(at, at + length)).split('\0')[0]!.trim()
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const size = parseInt(field(at + 124, 12), 8)
    const prefix = field(at + 345, 155)
    members.push({
      name: prefix ? `${prefix}/${field(at, 100)}` : field(at, 100),
      header: tar.slice(at, at + 512),
      bytes: tar.slice(at + 512, at + 512 + size),
    })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return members
}

/** The archive again, with the bytes of one member changed. */
function repack(archive: Uint8Array, name: (member: string) => boolean, change: (bytes: Uint8Array) => Uint8Array): Buffer {
  let changed = 0
  const parts = unpack(archive).flatMap((member) => {
    if (!name(member.name)) return [member.header, padded(member.bytes)]
    changed += 1
    const bytes = change(member.bytes)
    const header = member.header.slice()
    header.set(strToU8(`${bytes.length.toString(8).padStart(11, '0')}\0`), 124)
    header.fill(0x20, 148, 156)
    header.set(strToU8(`${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `), 148)
    return [header, padded(bytes)]
  })
  assert(changed === 1, `one member was to be changed, ${changed} were`)
  return Buffer.from(gzipSync(Buffer.concat([...parts, new Uint8Array(1024)])))
}
const padded = (bytes: Uint8Array): Uint8Array => {
  const whole = new Uint8Array(Math.ceil(bytes.length / 512) * 512)
  whole.set(bytes)
  return whole
}

const client = (cell: GardendCell): LoopbackMcpClient => new LoopbackMcpClient({
  mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1',
})
async function tool(mcp: LoopbackMcpClient, name: string, args: Record<string, unknown>): Promise<void> {
  const result = await mcp.toolsCall(name, args) as { isError?: boolean }
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(result)}`)
}
const titles = async (mcp: LoopbackMcpClient, graph: string): Promise<string[]> => {
  const result = await mcp.toolsCall('get_workspace', { graph_id: graph, depth: 5 }) as { structuredContent?: { documents?: { title?: string }[] } }
  return (result.structuredContent?.documents ?? []).map((document) => document.title ?? '').sort()
}
async function graphs(cell: GardendCell): Promise<string[]> {
  const answer = await fetch(`${cell.apiUrl}/graphs/catalog`, { headers: { Authorization: `Bearer ${cell.token}` } })
  const body = await answer.json() as { graphs?: { graph_id?: string; id?: string }[] } | { graph_id?: string; id?: string }[]
  return (Array.isArray(body) ? body : body.graphs ?? []).map((graph) => graph.graph_id ?? graph.id ?? '').sort()
}

const vite = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' })
await vite.listen()
const address = vite.httpServer!.address()
const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
const browser = await chromium.launch()
const cells: GardendCell[] = []
const errors: string[] = []
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

/** Graph Ops of `graph` on `cell`. `answers` are what the reader types when asked, in order. */
async function open(cell: GardendCell, graph: string, answers: string[]): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('dialog', (dialog) => void dialog.accept(answers.shift() ?? ''))
  await page.goto(`${origin}/settings-graph-archive-harness.html?${new URLSearchParams({ api: cell.apiUrl, token: cell.token, graph })}`)
  await row(page, 'export-graph').waitFor({ timeout: 90_000 })
  return page
}
const row = (page: Page, action: string): Locator => page.locator(`mn-settings-page article[data-action-id="${action}"]`)
const report = (page: Page, action: string, job = action): Locator => row(page, action).locator(`[data-job-id="${job}"]`)
const press = (page: Page, name: string): Promise<void> => page.locator('mn-settings-page').getByRole('button', { name, exact: true }).click()
async function ended(page: Page, status: 'succeeded' | 'failed', action: string, job = action): Promise<Locator> {
  const said = report(page, action, job)
  await said.and(page.locator(':is([data-status="succeeded"], [data-status="failed"])')).waitFor({ timeout: 60_000 })
  equal(await said.getAttribute('data-status'), status, `${job} ended otherwise: ${await said.innerText()}`)
  return said
}
const detail = (said: Locator): Promise<string> => said.locator('.row-description').innerText()
const notes = (said: Locator): Promise<string[]> => said.locator('.job-note').allInnerTexts()
async function choose(page: Page, name: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Import graph')
  await (await chooser).setFiles({ name, mimeType: 'application/gzip', buffer })
}
const bytesOf = async (download: Download): Promise<Buffer> => readFileSync(await download.path())

/** The state as it stands, in Sophia at both widths and themes and in Garden. */
async function shoot(page: Page, state: string): Promise<void> {
  const settings = page.locator('mn-settings-page')
  for (const [skin, theme, width] of [
    ['emporium', 'light', 1440], ['emporium', 'light', 640], ['emporium', 'dark', 1440], ['emporium', 'dark', 640],
    ['garden', 'light', 1440],
  ] as const) {
    await page.setViewportSize({ width, height: SHOTS ? 1500 : 900 })
    await page.evaluate(([s, t]) => (window as unknown as { __look(skin: string, theme: string): void }).__look(s, t), [skin, theme] as const)
    await page.waitForTimeout(80)
    const [wide, inside] = await settings.evaluate((element) => {
      const main = element.shadowRoot!.querySelector('main')!
      return [main.scrollWidth, main.clientWidth]
    })
    assert(wide! <= inside! + 1, `${state} overflows in ${skin} ${theme} at ${width}: ${wide} in ${inside}`)
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${state}-${skin === 'emporium' ? 'sophia' : skin}-${theme}-${width}.png`) })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => (window as unknown as { __look(skin: string, theme: string): void }).__look('emporium', 'light'))
}

try {
  const cell = await spawnGardend()
  cells.push(cell)
  const mcp = client(cell)
  await tool(mcp, 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
  for (const [id, title, content] of [
    ['apple', 'Apple', 'The Bramley stands in row three.'], ['quince', 'Quince', 'It ripens in October.'], ['medlar', 'Medlar', 'Eaten when bletted.'],
  ]) await tool(mcp, 'write_document', { graph_id: GRAPH, document_id: id, title, content })
  for (const content of ['The Egremont Russet keeps until March.', 'The Worcester Pearmain is first to ripen.', 'The Bramley was grafted in 1956.']) {
    await tool(mcp, 'remember', { graph_id: GRAPH, content, block_ids: ['b-row-three'] })
  }
  // The list of an archived memory is a document whose text is in its record and in no Y.Doc: no archive carries it.
  await tool(mcp, 'archive_memories', { graph_id: GRAPH, keep: 2 })

  const answers: string[] = []
  const page = await open(cell, GRAPH, answers)

  // Idle: each row says what it is for.
  equal(await row(page, 'export-graph').locator('.card-copy').innerText(),
    'Downloads this graph’s documents, statements and memories as one archive (.tar.gz) that can be read back by Import graph; attached files and images are not included.', 'Export graph')
  equal(await row(page, 'export-graph').locator('.card-secondary-copy').innerText(), 'Statements only, as a TriG file for other tools.', 'Export statements')
  equal(await row(page, 'import-graph').locator('.card-copy').innerText(), 'Makes a new graph from an archive (.tar.gz) that Export graph made.', 'Import graph')
  await shoot(page, '01-idle')

  // Exporting: the engine's answer is held back, not made up.
  let release = (): void => undefined
  const held = new Promise<void>((free) => { release = free })
  await page.route('**/export', async (route) => { await held; await route.continue() })
  const answered = page.waitForResponse((response) => response.url().endsWith('/export') && response.request().method() === 'POST')
  const downloading = page.waitForEvent('download')
  await press(page, 'Export graph')
  await report(page, 'export-graph').and(page.locator('[data-status="running"]')).waitFor()
  await shoot(page, '02-exporting')
  release()

  // Exported: what is in the archive, and what is not.
  const download = await downloading
  const headers = (await answered).headers()
  await page.unroute('**/export')
  const archive = await bytesOf(download)
  const manifest = JSON.parse(strFromU8(unpack(archive)[0]!.bytes)) as { document_count: number; rdf_triple_count: number; carried: { memories: number }; left_out: { documents_without_ydoc: { count: number } } }
  let said = await ended(page, 'succeeded', 'export-graph')
  equal(download.suggestedFilename(), 'orchard.tar.gz', 'the file')
  equal([headers['x-sophia-archive-documents'], headers['x-sophia-archive-statements'], headers['x-sophia-archive-documents-left-out']],
    [String(manifest.document_count), String(manifest.rdf_triple_count), '1'], 'the headers and the manifest')
  equal([manifest.document_count, manifest.carried.memories, manifest.left_out.documents_without_ydoc.count], [3, 2, 1], 'the archive')
  equal(await detail(said), `Saved orchard.tar.gz.\nDocuments: 3 · Statements: ${manifest.rdf_triple_count} · Memories: 2`, 'the export')
  equal(await notes(said), ['Left out of the archive: 1 document whose text is kept only in its record, not as an editable page. Lists of archived memories are kept this way. It is still in this graph.'], 'what was left out')
  await shoot(page, '03-left-out')
  const readable = await page.evaluate(async ([url, token]) => {
    const answer = await fetch(url!, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })
    await answer.arrayBuffer()
    return answer.headers.get('x-sophia-archive-documents-left-out')
  }, [`${cell.apiUrl}/graphs/${GRAPH}/export`, cell.token] as const)
  console.log(`documents-left-out, read by a page of another origin: ${readable === null ? 'not readable (the manifest was)' : readable}`)

  // Imported: the same counts in a new graph, with the engine's note and its warning.
  answers.push('orchard-copy', 'Orchard copy')
  await choose(page, download.suggestedFilename(), archive)
  said = await ended(page, 'succeeded', 'import-graph')
  equal(await detail(said), 'Graph archive imported as orchard-copy.\nDocuments: 3 · Memories: 2', 'the counts of the import are those of the export')
  const again = await fetch(`${cell.apiUrl}/graphs/orchard-copy/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })
  const copy = JSON.parse(strFromU8(unpack(new Uint8Array(await again.arrayBuffer()))[0]!.bytes)) as typeof manifest
  equal([copy.document_count, copy.rdf_triple_count, copy.carried.memories], [manifest.document_count, manifest.rdf_triple_count, manifest.carried.memories],
    'the copy, exported again, holds what the first archive held')
  equal(await notes(said), ["2 memories of this graph came from the imported file: recall returns what the file's author wrote, as the graph's own."], 'the note on memories')
  const one = await said.locator('.job-warnings li').allInnerTexts()
  assert(one.length === 1 && one[0]!.startsWith('The archive was made without 1 document of its graph'), `the warning: ${one.join('\n')}`)
  assert(await said.locator('details').count() === 0, 'one warning is not folded')
  assert((await graphs(cell)).includes('orchard-copy'), 'the new graph is in the catalogue')
  equal((await titles(mcp, 'orchard-copy')).filter((title) => ['Apple', 'Medlar', 'Quince'].includes(title)), ['Apple', 'Medlar', 'Quince'], 'its documents')
  await shoot(page, '04-imported')

  // Many warnings: every one is there, past five folded. Memory rows that lack a field are ones the engine warns of.
  const rows = repack(archive, (name) => name === 'graph.nq', (bytes) => {
    const text = strFromU8(bytes)
    const subject = /<([^>]*:memory:\d+)>/.exec(text)![1]!
    const broken = text.split('\n').filter((line) => line.startsWith(`<${subject}> `) && !/blockId/.test(line))
    return strToU8(text + [101, 102, 103, 104, 105, 106].flatMap((number) =>
      broken.map((line) => `${line.replace(subject, subject.replace(/\d+$/, String(number)))}\n`)).join(''))
  })
  answers.push('orchard-warned', '')
  await choose(page, 'orchard.tar.gz', rows)
  said = await ended(page, 'succeeded', 'import-graph')
  equal(await said.locator('.job-warnings-title').innerText(), '8 warnings', 'how many warnings')
  equal(await said.locator('.job-report > .job-warnings li').count(), 5, 'warnings shown')
  equal(await said.locator('summary').innerText(), '3 more warnings', 'the fold')
  assert(!await said.locator('details li').first().isVisible(), 'the rest are folded')
  await shoot(page, '05-imported-many-warnings')
  await said.locator('summary').click()
  equal(await said.locator('details li').evaluateAll((items) => items.filter((item) => item.checkVisibility()).length), 3, 'the rest, opened')
  await shoot(page, '06-imported-warnings-open')

  // Refused: the engine's own words and nothing else, and no graph.
  answers.push('orchard-refused', '')
  await choose(page, 'orchard.tar.gz', repack(archive, (name) => name.endsWith('/quince.yjs'), () => strToU8('not a y.doc at all')))
  said = await ended(page, 'failed', 'import-graph')
  const refusal = await detail(said)
  assert(refusal.includes('document quince') && refusal.endsWith('Nothing was imported.') && !refusal.includes('\n'), `the refusal: ${refusal}`)
  assert(!(await graphs(cell)).includes('orchard-refused'), 'a refused import leaves no graph')
  await shoot(page, '07-import-refused')

  // The statements for other tools, as before.
  const trig = page.waitForEvent('download')
  await press(page, 'Export statements (TriG)')
  await ended(page, 'succeeded', 'export-graph', 'export-graph-statements')
  equal((await trig).suggestedFilename(), 'orchard.trig', 'the TriG file')
  assert((await bytesOf(await trig)).toString('utf8').includes('Bramley'), 'the TriG file holds the statements')
  await shoot(page, '08-statements')

  // 409: another export of the graph is being made. Exports asked for by hand keep the engine busy until one meets it.
  let busy = true
  const others = Array.from({ length: 4 }, async () => {
    while (busy) await (await fetch(`${cell.apiUrl}/graphs/${GRAPH}/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })).arrayBuffer()
  })
  let conflict = ''
  try {
    for (let attempt = 0; attempt < 60 && !conflict; attempt += 1) {
      const status = page.waitForResponse((response) => response.url().endsWith('/export') && response.request().method() === 'POST')
      await press(page, 'Export graph')
      const code = (await status).status()
      await report(page, 'export-graph').and(page.locator(`[data-status="${code === 409 ? 'failed' : 'succeeded'}"]`)).waitFor()
      if (code === 409) conflict = await detail(report(page, 'export-graph'))
    }
  } finally {
    busy = false
    await Promise.all(others)
  }
  equal(conflict, 'An archive of graph orchard is being exported. Wait for it to finish, then export again.', '409')
  await shoot(page, '09-export-409')

  // 422: a document no archive can carry.
  await tool(mcp, 'create_graph', { graph_id: LONG, title: 'Orchard, long' })
  await tool(mcp, 'write_document', { graph_id: LONG, document_id: `pear-${'a'.repeat(110)}`, title: 'Pear', content: 'A long name.' })
  const long = await open(cell, LONG, [])
  await press(long, 'Export graph')
  said = await ended(long, 'failed', 'export-graph')
  assert(/^Document pear-a+ has an id of 115 characters.*Nothing was exported\.$/.test(await detail(said)), `422: ${await detail(said)}`)
  await shoot(long, '10-export-422')

  // An engine from before the archive.
  if (OLDER) {
    const older = await spawnGardend({ bin: OLDER })
    cells.push(older)
    await tool(client(older), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
    const old = await open(older, GRAPH, [])
    let saved = 0
    old.on('download', () => { saved += 1 })
    await press(old, 'Export graph')
    said = await ended(old, 'failed', 'export-graph')
    equal(await detail(said), 'This version of the Garden engine cannot make a graph archive, so nothing was downloaded. Export statements (TriG) still works.', 'an older engine')
    equal(saved, 0, 'nothing is saved under the name of an archive')
    assert(await old.getByRole('button', { name: 'Export graph', exact: true }).isEnabled(), 'the button stays')
    await shoot(old, '11-older-engine')
    const still = old.waitForEvent('download')
    await press(old, 'Export statements (TriG)')
    equal((await still).suggestedFilename(), 'orchard.trig', 'TriG on an older engine')
  } else console.log('GARDEN_BIN_BEFORE_ARCHIVE is not set: the older engine was not checked')

  equal(errors, [], 'page errors')
  console.log(`settings graph archive: ok, ${checks} checks`)
} finally {
  await browser.close()
  await vite.close()
  for (const cell of cells) await cell.kill()
}
