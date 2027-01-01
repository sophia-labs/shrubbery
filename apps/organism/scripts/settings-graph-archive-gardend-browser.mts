/**
 * settings-graph-archive-gardend-browser.mts: Export graph and Import graph as a person uses them in Settings, in a
 * real browser on a real gardend, from another origin (as the packaged app reaches its engine). A graph is exported,
 * its archive is read back into a new graph, and every way either can be refused is shown in its row.
 *   GARDEN_BIN=<gardend with the graph archive> pnpm -C apps/organism test:settings-graph-archive
 *   GARDEN_BIN_BEFORE_ARCHIVE=<an older gardend>   also: what is said when the engine cannot make an archive
 *   --require-old                                  fail when that older engine is not given
 *   --wait-queue-limit                             also: an import the engine stops waiting for, after its own ten minutes
 *   SHOTS_DIR=<folder>                             also: a picture of every state
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createSocketServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import { chromium, type BrowserContext, type Download, type Locator, type Page } from 'playwright'
import { createServer } from 'vite'
import { GRAPH_FILES, RESERVED_GRAPHS } from '../src/cell/graph-archive-left-out.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SHOTS = process.env.SHOTS_DIR
const OLDER = process.env.GARDEN_BIN_BEFORE_ARCHIVE
const GRAPH = 'orchard'
const LONG = 'orchard-long'
const REQUIRE_OLD = process.argv.includes('--require-old')
const WAIT = process.argv.includes('--wait-queue-limit')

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
async function tool(mcp: LoopbackMcpClient, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await mcp.toolsCall(name, args) as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] }
  if (result.isError || result.structuredContent?.ok === false) throw new Error(`${name}: ${JSON.stringify(result)}`)
  if (result.structuredContent) return result.structuredContent
  try { return JSON.parse(result.content?.[0]?.text ?? '{}') as Record<string, unknown> } catch { return {} }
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
const profiles: string[] = []
const errors: string[] = []
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

/** What the reader was offered when asked. */
const offered: string[] = []
const TAKE = null
/** Graph Ops of `graph` on `cell`. `answers` are what the reader types when asked, in order; `TAKE` takes what is offered. */
async function open(cell: GardendCell, graph: string, answers: (string | null)[], extra: Record<string, string> = {}, context?: BrowserContext): Promise<Page> {
  const page = await (context ?? await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('dialog', (dialog) => {
    offered.push(dialog.defaultValue())
    void dialog.accept((answers.length ? answers.shift() : '') ?? dialog.defaultValue())
  })
  await page.goto(`${origin}/settings-graph-archive-harness.html?${new URLSearchParams({ api: cell.apiUrl, token: cell.token, graph, ...extra })}`)
  // A page that breaks says how at once, not that its first row did not come.
  let broke = (_: Error): void => undefined
  const broken = new Promise<never>((_, reject) => { broke = reject })
  page.on('pageerror', broke)
  await Promise.race([row(page, 'export-graph').waitFor({ timeout: 90_000 }), broken, page.waitForFunction(() => {
    const settings = document.querySelector('mn-settings-page')
    return settings?.status === 'error' && settings.error
  }, undefined, { timeout: 90_000 }).then(async (error) => { throw new Error(`Settings did not load: ${await error.jsonValue()}`) })])
  page.off('pageerror', broke)
  broken.catch(() => undefined)
  return page
}
const row = (page: Page, action: string): Locator => page.locator(`mn-settings-page article[data-action-id="${action}"]`)
const report = (page: Page, action: string, job = action): Locator => row(page, action).locator(`[data-job-id="${job}"]`)
async function press(page: Page, name: string): Promise<void> {
  // A report from before must not pass for the one this command makes.
  await page.locator('mn-settings-page .inline-job').evaluateAll((jobs) => jobs.forEach((job) => job.setAttribute('data-status', 'before')))
  await page.locator('mn-settings-page').getByRole('button', { name, exact: true }).click()
}
async function ended(page: Page, status: 'succeeded' | 'failed' | 'unknown', action: string, job = action): Promise<Locator> {
  const said = report(page, action, job)
  await said.and(page.locator(':is([data-status="succeeded"], [data-status="failed"], [data-status="unknown"])')).waitFor({ timeout: 90_000 })
  equal(await said.getAttribute('data-status'), status, `${job} ended otherwise: ${await said.innerText()}`)
  return said
}
const detail = (said: Locator): Promise<string> => said.locator('.row-description').innerText()
/** What stands under the fold: the engine's own words. */
const engine = (said: Locator): Promise<string> => said.locator('details').evaluate((fold) => [...fold.querySelectorAll('.job-engine-text, li')].map((item) => item.textContent).join('\n'))
const losses = (said: Locator): Promise<string[]> => said.locator('.job-loss').allInnerTexts()
const state = async (said: Locator): Promise<string> => (await said.locator('.job-state').innerText()).trim()
const notes = (said: Locator): Promise<string[]> => said.locator('.job-note').allInnerTexts()
async function choose(page: Page, name: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  await press(page, 'Import graph')
  await (await chooser).setFiles({ name, mimeType: 'application/gzip', buffer })
}
/** `graphs/{graph}/{path}` in the profile of `cell`. */
const inside = (dir: string, graph: string, ...path: string[]): string => join(dir, 'graphs', graph, ...path)
/** A folder where the engine must write the file of the document quince: it cannot, and tries again. */
const obstruct = (dir: string, graph: string): string => {
  mkdirSync(inside(dir, graph, 'ydocs', 'documents', 'quince', 'update-v1.bin', 'in-the-way'), { recursive: true })
  return inside(dir, graph, 'ydocs', 'documents', 'quince', 'update-v1.bin')
}
const bytesOf = async (download: Download): Promise<Buffer> => readFileSync(await download.path())

/** The state as it stands, in Sophia at both widths and themes and in Garden. */
async function shoot(page: Page, state: string): Promise<void> {
  const settings = page.locator('mn-settings-page')
  for (const [skin, theme, width] of [
    ['emporium', 'light', 1440], ['emporium', 'light', 640], ['emporium', 'light', 390],
    ['emporium', 'dark', 1440], ['emporium', 'dark', 640], ['emporium', 'dark', 390],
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

  // Where each pack of this engine files its records, by the engine's own list. What is filed there is told of by its name.
  await tool(mcp, 'create_graph', { graph_id: 'registry', title: 'Registry' })
  const sinks = [...new Set([...JSON.stringify(await tool(mcp, 'source_pull', { graphId: 'registry' })).matchAll(/"storeTarget":"(projection:[^"]+)"/g)].map((found) => found[1]!))]
  assert(sinks.includes('projection:bookmark') && sinks.length > 10, `the engine’s packs: ${sinks.join(', ')}`)

  // Begun now, for it takes ten minutes: an import that cannot end, on an engine that does not give up trying.
  let patient: Page | null = null
  if (WAIT) {
    const patience = await spawnGardend({ env: { GARDEN_CRDT_MAX_RETRIES: '100000' } })
    cells.push(patience)
    await tool(client(patience), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
    obstruct(patience.profileDir, 'orchard-stuck')
    const made = await fetch(`${cell.apiUrl}/graphs/${GRAPH}/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })
    patient = await open(patience, GRAPH, ['orchard-stuck', ''])
    await choose(patient, 'orchard.tar.gz', Buffer.from(await made.arrayBuffer()))
    await report(patient, 'import-graph').and(patient.locator(':is([data-status="running"], [data-status="queued"])')).waitFor()
  }

  const answers: (string | null)[] = []
  const page = await open(cell, GRAPH, answers)
  const COMMANDS = ['Duplicate graph', 'Export graph', 'Export statements (TriG)', 'Import graph']
  const able = async (on: Page): Promise<string[]> => {
    const enabled = await Promise.all(COMMANDS.map((name) => on.getByRole('button', { name, exact: true }).isEnabled()))
    return COMMANDS.filter((_, index) => enabled[index])
  }
  const LEFT = 'Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, records filed through the Emporium, and agents’ own memories and sessions.'

  // Idle: each row says what it is for.
  equal(await row(page, 'export-graph').locator('.card-copy').innerText(),
    `Downloads this graph’s documents, statements and current memories as one archive (.tar.gz) that Import graph can read. ${LEFT}`, 'Export graph')
  equal(await row(page, 'export-graph').locator('.card-secondary-copy').innerText(),
    'Statements only, as a TriG file for other tools. It also holds the engine’s projections and filed records, which the archive does not.', 'Export statements')
  equal(await row(page, 'import-graph').locator('.card-copy').innerText(), 'Makes a new graph from an archive (.tar.gz) that Export graph made.', 'Import graph')
  equal(await able(page), COMMANDS, 'every command can be given')
  await shoot(page, '01-idle')

  // Exporting, asked for twice at once: one export, and no other command until it ends. The engine's answer is held back, not made up.
  let release = (): void => undefined
  let held = new Promise<void>((free) => { release = free })
  let asked = 0
  let saved = 0
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/export')) asked += 1 })
  page.on('download', () => { saved += 1 })
  await page.route('**/export', async (route) => { await held; await route.continue() })
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export graph', exact: true }).dblclick()
  await report(page, 'export-graph').and(page.locator('[data-status="running"]')).waitFor()
  equal(await able(page), [], 'no command while one works')
  equal(await report(page, 'export-graph').getByRole('progressbar').count(), 0, 'no bar where the engine gives no progress')
  await shoot(page, '02-exporting-busy')
  release()

  // Exported: what is in the archive, and what is not.
  const download = await downloading
  await page.unroute('**/export')
  const archive = await bytesOf(download)
  if (SHOTS) writeFileSync(join(SHOTS, 'orchard.tar.gz'), archive)
  interface Manifest {
    document_count: number
    rdf_triple_count: number
    carried: { memories: number }
    left_out: { document_history: { documents: number }; documents_without_ydoc: { count: number }; memory_archives: { memories: number }; reserved_graphs: Record<string, { statements: number }>; other_graph_files: string[] } & Record<string, unknown>
  }
  const readManifest = (bytes: Uint8Array): Manifest => JSON.parse(strFromU8(unpack(bytes)[0]!.bytes)) as Manifest
  /** The manifest of an archive. A name in it that Settings does not know has to be sorted in graph-archive-left-out.ts. */
  const manifestOf = (bytes: Uint8Array): Manifest => {
    const read = readManifest(bytes)
    const graphNames = Object.entries(read.left_out.reserved_graphs).filter(([, graph]) => graph.statements > 0).map(([name]) => name)
    equal(graphNames.filter((name) => !Object.hasOwn(RESERVED_GRAPHS, name) && !sinks.includes(name)), [], 'reserved graphs Settings does not know')
    equal(read.left_out.other_graph_files.filter((name) => !Object.hasOwn(GRAPH_FILES, name)), [], 'files of a graph Settings does not know')
    return read
  }
  const manifest = manifestOf(archive)
  console.log(`left_out: ${JSON.stringify(manifest.left_out)}`)
  let said = await ended(page, 'succeeded', 'export-graph')
  equal([asked, saved], [1, 1], 'one export of two clicks')
  assert(/^orchard-\d{4}-\d\d-\d\d\.tar\.gz$/.test(download.suggestedFilename()), `the file: ${download.suggestedFilename()}`)
  equal([manifest.document_count, manifest.carried.memories, manifest.left_out.documents_without_ydoc.count, manifest.left_out.memory_archives.memories], [3, 2, 1, 1], 'the archive')
  const size = `${(archive.length / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  equal(await detail(said), `Download started: ${download.suggestedFilename()} (${size}).\nDocuments: 3 · Statements: ${manifest.rdf_triple_count} · Memories: 2`, 'the export')
  equal(await losses(said), [
    // The archived memory is still in the projection, and nothing there tells it from a filed one.
    'Records filed as memories through the Emporium, if there are any, are not in the archive.',
    'Left out of the archive: 1 document whose text is kept only in its record, not as an editable page. Songs and lists of archived memories are kept this way. It is still in this graph.',
    '1 archived memory is not in the archive.',
  ], 'what is lost; what an import makes again is not worth a word')
  equal(await notes(said), [
    'Memories keep their text, not their sources, kind, tags or what they replaced.',
    'The version history of 3 documents is not in the archive.',
  ], 'the rest')
  equal(await state(said), 'Complete, with parts left out', 'not a plain Complete')
  equal(await said.locator('.row-title').count(), 0, 'the report does not name its own row again')
  equal(await said.getByRole('progressbar').count(), 0, 'a finished export has no bar')
  equal(await said.evaluate((job) => job.parentElement!.getAttribute('role')), 'status', 'it is announced')
  equal(await able(page), COMMANDS, 'the commands are back')
  equal(await page.locator('mn-settings-page').evaluate((settings) => {
    const focused = settings.shadowRoot!.activeElement ?? document.activeElement
    return focused?.closest('[data-action-id]')?.getAttribute('data-action-id') ?? focused?.outerHTML.slice(0, 120)
  }), 'export-graph', 'the focus is back on the command')
  await shoot(page, '03-exported')

  // A graph with more to leave out: each kind is named. A record filed through the Emporium is one nothing makes again.
  const FULL = 'orchard-full'
  await tool(mcp, 'create_graph', { graph_id: FULL, title: 'Orchard, full' })
  for (const id of ['plum', 'sloe']) await tool(mcp, 'write_document', { graph_id: FULL, document_id: id, title: id, content: `The ${id}.` })
  await tool(mcp, 'create_restore_point', { graph_id: FULL, label: 'before' })
  const binned = await fetch(`${cell.apiUrl}/navigation/${FULL}/documents/sloe`, { method: 'DELETE', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' } })
  assert(binned.ok, `sloe to the Trash: ${binned.status}`)
  await tool(mcp, 'emporium_write', { graphId: FULL, vocab: 'emporium-bookmark', records: [{ kind: 'Bookmark', localId: 'b1', url: 'https://example.test/pears', title: 'Pears of Kent', note: 'my own note' }] })
  await tool(mcp, 'remember', { graph_id: FULL, content: 'The plum fruits in August.', block_ids: ['b-plum'] })
  await tool(mcp, 'remember', { graph_id: FULL, content: 'Only the keeper saw the hornets.', block_ids: ['b-hornets'], observer_agent_id: 'agent-0123456789abcdef' })
  // The engine counts what stands in these folders, and the queue's records that have no statements: put there by hand.
  for (const folder of ['artifacts', 'images']) {
    mkdirSync(inside(cell.profileDir, FULL, folder), { recursive: true })
    writeFileSync(inside(cell.profileDir, FULL, folder, 'plum.png'), 'x')
  }
  const queue = inside(cell.profileDir, FULL, 'memory', 'memory-queue.json')
  const queued = JSON.parse(readFileSync(queue, 'utf8')) as { memories: Record<string, unknown>; nextNumber: number }
  queued.memories['99'] = { number: 99, blockId: 'memory-99', content: 'A memory with no statements.', createdAt: '1798244894054', lastActive: '1798244894054' }
  queued.nextNumber = 100
  writeFileSync(queue, JSON.stringify(queued))
  const full = await open(cell, FULL, [TAKE, ''])
  const fullDownload = full.waitForEvent('download')
  await press(full, 'Export graph')
  said = await ended(full, 'succeeded', 'export-graph')
  const fullArchive = await bytesOf(await fullDownload)
  const left = manifestOf(fullArchive).left_out
  console.log(`orchard-full: ${JSON.stringify(left)}`)
  const [filed, agents] = ['projection:bookmark', 'projection:memory:agent'].map((name) => left.reserved_graphs[name]!.statements)
  assert(filed! > 1 && agents! > 1, 'the bookmark and the agent’s memory are among what the engine left out')
  assert(left.other_graph_files.includes('emporium'), 'the folder of the journal is left out too')
  equal(await losses(said), [
    `${filed} statements of records filed in this graph (bookmark) are not in the archive, and importing does not bring them back.`,
    `${agents} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.`,
    'Left out of the archive: 2 attached files and images. They are still in this graph.',
    '1 memory could not be put in the archive.',
  ], 'every loss')
  equal(await notes(said), [
    'Memories keep their text, not their sources, kind, tags or what they replaced.',
    'Titles of documents in the Trash are in the archive; their contents are not.',
    '1 restore point is not in the archive.',
    'The version history of 2 documents is not in the archive.',
  ], 'every note')
  equal(await state(said), 'Complete, with parts left out', 'not a plain Complete')
  await shoot(full, '04-exported-more-left-out')

  // It is so: the bookmark is in the TriG file, as its row says, and neither in the archive nor in a copy made from it.
  assert(!unpack(fullArchive).some((member) => strFromU8(member.bytes, true).includes('Pears of Kent')), 'the bookmark is not in the archive')
  const fullTrig = full.waitForEvent('download')
  await press(full, 'Export statements (TriG)')
  await ended(full, 'succeeded', 'export-graph', 'export-graph-statements')
  assert((await bytesOf(await fullTrig)).toString('utf8').includes('Pears of Kent'), 'the bookmark is in the TriG file')
  await choose(full, 'orchard-full.tar.gz', fullArchive)
  said = await ended(full, 'succeeded', 'import-graph')
  equal([await state(said), await losses(said)], ['Complete, with parts left out', [
    `This archive was made without ${filed} statements of records filed in its graph (bookmark).`,
    `${agents} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.`,
    'This archive was made without 2 attached files and images.',
    '1 memory could not be put in the archive.',
  ]], 'the one who imports is told what the archive lacks')
  equal(await notes(said), ['1 memory came from the file. Recall gives what its author wrote as this graph’s own.',
    'Records filed as memories through the Emporium, if there are any, are not in the archive.'], 'what the archive alone cannot tell')
  await shoot(full, '24-imported-with-losses')
  const bookmarks = async (graph: string): Promise<boolean> => JSON.stringify(await mcp.toolsCall('sparql_query', {
    graphId: graph, query: 'SELECT ?t WHERE { GRAPH ?g { ?s <http://mnemosyne.dev/bookmark#title> ?t } }',
  })).includes('Pears of Kent')
  equal([await bookmarks(FULL), await bookmarks('orchard-full-copy')], [true, false], 'importing does not bring the bookmark back')

  // A graph with nothing to lose is plainly complete, boards and all; restore points that cannot be counted are still told of.
  const PLAIN = 'orchard-plain'
  await tool(mcp, 'create_graph', { graph_id: PLAIN, title: 'Orchard, plain' })
  await tool(mcp, 'write_document', { graph_id: PLAIN, document_id: 'pear', title: 'Pear', content: 'The pear.' })
  await tool(mcp, 'whiteboard_create', { graphId: PLAIN, title: 'Plan of the rows' })
  // The engine's own bookkeeping of a read by the offline mirror, and of a document made once.
  await tool(mcp, 'source_pull', { graphId: PLAIN })
  await tool(mcp, 'create_document_once', { graph_id: PLAIN, document_id: 'once', title: 'Once', order: 1, tiptapJson: { type: 'doc', content: [{ type: 'paragraph', attrs: { 'data-block-id': 'b-once' }, content: [{ type: 'text', text: 'Made once.' }] }] } })
  mkdirSync(inside(cell.profileDir, PLAIN, 'pending-uploads'), { recursive: true })
  // A passage that points into a PDF: its statements are derived from the document.
  const anchor = JSON.stringify({ version: 1, source: { sha256: '9518a533f83a3e96b86ab3b7fd14e4c6f56484709284a4b0f62af27aa668a7fb', byteLength: 1832, artifactId: 'artifact-fixture', revisionId: 'rev-1' }, textSha256: createHash('sha256').update('A leaf.').digest('hex'), relation: 'derived-from', precision: 'block', extraction: { approach: 'pdf.fast-text', version: 'fixture-v1' }, targets: [{ pageIndex: 1, space: 'pdf-user-space', viewBox: [-10, 20, 590, 820], userUnit: 2, rotation: 90, rects: [[20, 30, 80, 42]] }] })
  await tool(mcp, 'write_document', { graph_id: PLAIN, document_id: 'leaf', title: 'Leaf', content: `<paragraph data-block-id="b-leaf" data-pdf-anchor="${anchor.replaceAll('"', '&quot;')}">A leaf.</paragraph>` })
  mkdirSync(inside(cell.profileDir, PLAIN, 'restore-points'), { recursive: true })
  writeFileSync(inside(cell.profileDir, PLAIN, 'restore-points', 'index.json'), 'not an index')
  const plain = await open(cell, PLAIN, [TAKE, ''])
  const plainDownload = plain.waitForEvent('download')
  await press(plain, 'Export graph')
  said = await ended(plain, 'succeeded', 'export-graph')
  const plainArchive = await bytesOf(await plainDownload)
  const plainLeft = manifestOf(plainArchive).left_out
  console.log(`orchard-plain: ${JSON.stringify(plainLeft)}`)
  const derived = ['projection:whiteboard', 'projection:pdf-source'].map((name) => plainLeft.reserved_graphs[name]?.statements ?? 0)
  assert(derived.every((count) => count > 0), 'the statements of the board and of the PDF anchor are left out')
  equal(['document-create-once', 'pending-uploads', 'source-sync'].filter((name) => !plainLeft.other_graph_files.includes(name)), [], 'so are the engine’s ledgers')
  equal([await state(said), await losses(said), await notes(said)], ['Complete', [], [
    'Restore points are not in the archive; the engine could not count them.',
    'The version history of 4 documents is not in the archive.',
  ]], 'nothing lost')
  await shoot(plain, '19-exported-whole')
  await choose(plain, 'orchard-plain.tar.gz', plainArchive)
  said = await ended(plain, 'succeeded', 'import-graph')
  equal([await state(said), await losses(said), await notes(said)], ['Complete', [], []], 'nothing lost to the one who imports')
  const exported = async (graph: string): Promise<Buffer> => {
    const answer = await fetch(`${cell.apiUrl}/graphs/${graph}/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })
    assert(answer.ok, `the archive of ${graph}: ${answer.status}`)
    return Buffer.from(await answer.arrayBuffer())
  }
  const plainCopy = manifestOf(await exported('orchard-plain-copy')).left_out.reserved_graphs
  equal(['projection:whiteboard', 'projection:pdf-source'].map((name) => plainCopy[name]?.statements), derived, 'an import makes the board’s and the anchor’s statements again')

  // Records filed as memories: with nothing remembered beside them, with something, and with some of that archived.
  const FILED = 'orchard-filed'
  const claim = (content: string, more = {}) => ({ content, kind: 'ClaimMemory', scope: 'agent', contentOrientation: 'knowledge', visibility: 'private', status: 'active', clientRef: 'r1', sourceRefs: [{ sourceKind: 'DocumentBlock', blockId: 'b1', documentId: 'fig' }], ...more })
  const file = async (graph: string, content: string, more = {}): Promise<string> =>
    ((await tool(mcp, 'emporium_write', { graphId: graph, vocab: 'sophia-memory-core', publish: true, records: [claim(content, more)] })).results as { subject: string }[])[0]!.subject
  await tool(mcp, 'create_graph', { graph_id: FILED, title: 'Orchard, filed' })
  await tool(mcp, 'write_document', { graph_id: FILED, document_id: 'fig', title: 'Fig', content: 'The fig.' })
  await file(FILED, 'The fig was filed.')
  const filing = await open(cell, FILED, [TAKE, ''])
  const exportOf = async (on: Page): Promise<Buffer> => {
    const file = on.waitForEvent('download')
    await press(on, 'Export graph')
    said = await ended(on, 'succeeded', 'export-graph')
    return bytesOf(await file)
  }
  const alone = manifestOf(await exportOf(filing)).left_out.reserved_graphs['projection:memory']!.statements
  equal([await state(said), await losses(said)], ['Complete, with parts left out',
    [`${alone} statements of records filed in this graph (memory) are not in the archive, and importing does not bring them back.`]], 'a filed memory alone')
  await tool(mcp, 'remember', { graph_id: FILED, content: 'The fig was remembered.', block_ids: ['b-fig'] })
  const both = await exportOf(filing)
  manifestOf(both)
  equal([await state(said), await losses(said)], ['Complete, with parts left out',
    ['1 record filed as a memory through the Emporium is not in the archive, and importing does not bring it back.']], 'a filed memory beside a remembered one')
  await shoot(filing, '25-exported-filed-memory')
  await choose(filing, 'orchard-filed.tar.gz', both)
  await ended(filing, 'succeeded', 'import-graph')
  const anywhere = async (graph: string, words: string): Promise<boolean> => JSON.stringify(await mcp.toolsCall('sparql_query', {
    graphId: graph, query: `SELECT ?o WHERE { { ?s ?p ?o } UNION { GRAPH ?g { ?s ?p ?o } } FILTER(CONTAINS(STR(?o), "${words}")) }`,
  })).includes(words)
  const everywhere = async (words: string): Promise<boolean[]> => [await anywhere(FILED, words), await anywhere('orchard-filed-copy', words)]
  equal([await everywhere('The fig was filed.'), await everywhere('The fig was remembered.')], [[true, false], [true, true]], 'and it is so')
  // The engine does not say how many: it is not kept from the reader.
  await filing.route('**/api/sparql/query', (route) => route.abort())
  await exportOf(filing)
  equal(await losses(said), ['Records filed as memories through the Emporium, if there are any, are not in the archive.'], 'filed memories that cannot be counted')
  await filing.unroute('**/api/sparql/query')
  await tool(mcp, 'remember', { graph_id: FILED, content: 'The fig ripened.', block_ids: ['b-fig'] })
  await tool(mcp, 'archive_memories', { graph_id: FILED, keep: 1 })
  manifestOf(await exportOf(filing))
  equal((await losses(said)).filter((loss) => /memor/.test(loss) && !/lists of/.test(loss)),
    ['Records filed as memories through the Emporium, if there are any, are not in the archive.', '1 archived memory is not in the archive.'], 'filed memories beside archived ones')

  // Everything else the engine leaves out: each is called what it is, and none of it a filed record.
  const ALL = 'orchard-all'
  await tool(mcp, 'create_graph', { graph_id: ALL, title: 'Orchard, all' })
  await tool(mcp, 'write_document', { graph_id: ALL, document_id: 'fig', title: 'Fig', content: '<paragraph data-block-id="b-fig">The fig.</paragraph>' })
  await tool(mcp, 'value', { graph_id: ALL, document_id: 'fig', block_id: 'b-fig', importance: 3, valence: 1 })
  const incarnation = (await tool(mcp, 'source_pull', { graphId: ALL })).graphIncarnation as string
  const push = async (operation: Record<string, unknown>): Promise<void> => { await tool(mcp, 'source_push', { graphId: ALL, graphIncarnation: incarnation, operations: [{ kind: 'currentState', baseVersion: 'root', ...operation }] }) }
  for (const title of ['Figs of Smyrna', 'Figs of Izmir']) {
    await push({ operationId: title.replaceAll(' ', '-'), vocab: 'emporium-bookmark', class: 'Bookmark', objectId: 'b1', record: { kind: 'Bookmark', localId: 'b1', url: 'https://example.test/figs', title } })
  }
  const owner = 'user:local'
  const viewId = `fv-${createHash('sha256').update([owner, ALL, incarnation, 'root', 'files-default', 'shared'].map(encodeURIComponent).join('/')).digest('hex')}`
  await push({ operationId: 'view', vocab: 'garden-file-views', class: 'FolderView', objectId: viewId, record: { kind: 'FolderView', localId: viewId, schemaVersion: 1, ownerId: owner, graphId: ALL, graphIncarnation: incarnation, folderKey: 'root', viewId: 'files-default', audienceKind: 'shared', presentation: 'canvas', sort: 'name', direction: 'asc', iconSize: 'medium', snapToGrid: true } })
  await tool(mcp, 'create_artifact_text', { graph_id: ALL, graph_incarnation: incarnation, artifact_id: 'file-fig', filename: 'fig.txt', mime_type: 'text/plain', text: 'fig', operation_id: 'fig-1' })
  // Two that both take the place of one: the engine writes down that they contend.
  const current = { isCurrent: true, validFrom: Date.now() }
  const head = await file(ALL, 'The fig is a fruit.', current)
  for (const content of ['The fig is a flower.', 'The fig is many flowers.']) await file(ALL, content, { ...current, supersedes: head })
  console.log(`sweep: ${JSON.stringify(await tool(mcp, 'emporium_sweep', { graph_id: ALL }))}`)
  // Last: this engine cannot file a source client's record in a graph that has a song.
  await tool(mcp, 'sing', { graph_id: ALL, verse: 'The fig has no flower.' })
  // What the engine kept of a graph that was moved: put there by hand.
  mkdirSync(inside(cell.profileDir, ALL, '.migration', 'preservation-v2'), { recursive: true })
  const all = await open(cell, ALL, [TAKE, ''])
  const allArchive = await exportOf(all)
  const allLeft = manifestOf(allArchive).left_out
  console.log(`orchard-all: ${JSON.stringify(allLeft)}`)
  const count = (...names: string[]): number => names.reduce((sum, name) => sum + (allLeft.reserved_graphs[name]?.statements ?? 0), 0)
  for (const name of ['projection:sync-conflicts', 'projection:violations', 'projection:salience', 'projection:song']) assert(count(name) > 0, `${name} is left out`)
  equal(['.migration', 'artifact-text-operations', 'file-views', 'narrative', 'source-sync', 'values'].filter((name) => !allLeft.other_graph_files.includes(name)), [], 'so are these')
  equal(await losses(said), [
    `${count('projection:bookmark', 'projection:memory')} statements of records filed in this graph (bookmark, memory) are not in the archive, and importing does not bring them back.`,
    `${count('projection:salience', 'projection:song')} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.`,
    `${count('projection:sync-conflicts')} statements about conflicting edits to filed records are not in the archive.`,
    'Left out of the archive: 1 document whose text is kept only in its record, not as an editable page. Songs and lists of archived memories are kept this way. It is still in this graph.',
    'Left out of the archive: 1 attached file or image. It is still in this graph.',
    'How folders are laid out in Files is not in the archive.',
  ], 'every loss by its name')
  equal(await notes(said), [
    'The version history of 1 document is not in the archive.',
    'What the engine kept from before this graph was moved here is not in the archive.',
    'The engine’s notes on records that broke a rule are not in the archive.',
  ], 'and the rest')
  await shoot(all, '26-exported-every-kind')
  await choose(all, 'orchard-all.tar.gz', allArchive)
  said = await ended(all, 'succeeded', 'import-graph')
  equal([await losses(said), await notes(said)], [[
    `This archive was made without ${count('projection:bookmark', 'projection:memory')} statements of records filed in its graph (bookmark, memory).`,
    `${count('projection:salience', 'projection:song')} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.`,
    `${count('projection:sync-conflicts')} statements about conflicting edits to filed records are not in the archive.`,
    'This archive was made without 1 document whose text was kept only in its record, not as an editable page. Songs and lists of archived memories are kept this way.',
    'This archive was made without 1 attached file or image.',
    'How folders are laid out in Files is not in the archive.',
  ], []], 'the same to the one who imports')
  const allCopy = manifestOf(await exported('orchard-all-copy')).left_out
  equal([Object.entries(allCopy.reserved_graphs).filter(([name, graph]) => graph.statements > 0 && RESERVED_GRAPHS[name] !== 'again').map(([name]) => name),
    allCopy.other_graph_files.filter((name) => GRAPH_FILES[name] !== 'working')], [[], []], 'and none of it is in the copy')
  // A name Settings does not know is told, though nobody can say yet what it is.
  mkdirSync(inside(cell.profileDir, ALL, 'grafts'), { recursive: true })
  await exportOf(all)
  equal((await losses(said)).at(-1), 'The archive also leaves out these engine folders: grafts.', 'a folder nobody has sorted')

  // Importing, with the id that is offered. Meanwhile no other operation can write on its report, and leaving Settings loses nothing.
  held = new Promise<void>((free) => { release = free })
  await page.route('**/graphs/jobs/**', async (route) => { await held; await route.continue() })
  offered.length = 0
  answers.push(TAKE, 'Orchard copy')
  await choose(page, download.suggestedFilename(), archive)
  await report(page, 'import-graph').and(page.locator('[data-status="running"]')).getByText('orchard-copy').waitFor()
  equal(offered, ['orchard-copy', ''], 'an id that is free is offered')
  await page.locator('mn-settings-page').evaluate((settings) => {
    settings.dispatchEvent(new CustomEvent('mn-settings-action', { detail: { sectionId: 'graph-ops', actionId: 'export-graph' }, bubbles: true, composed: true }))
  })
  await page.waitForTimeout(300)
  equal([asked, await report(page, 'export-graph').count()], [1, 0], 'an export asked for past the disabled button does not start')
  await shoot(page, '05-importing-busy')
  await page.evaluate(() => (window as unknown as { __leave(): void }).__leave())
  equal(await page.locator('mn-settings-page').count(), 0, 'Settings is left')
  // Nothing is written down for a new controller to take up: the report that comes back is the first one's own.
  await page.evaluate(() => sessionStorage.clear())
  await page.evaluate(() => (window as unknown as { __visit(): Promise<void> }).__visit())
  await report(page, 'import-graph').and(page.locator('[data-status="running"]')).waitFor()
  release()
  said = await ended(page, 'succeeded', 'import-graph')
  await page.unroute('**/graphs/jobs/**')
  equal(await detail(said), 'Graph archive imported as orchard-copy.\nDocuments: 3 · Memories: 2', 'the counts of the import are those of the export')
  equal(await notes(said), ['2 memories came from the file. Recall gives what its author wrote as this graph’s own.',
    'Records filed as memories through the Emporium, if there are any, are not in the archive.'], 'the notes on memories')
  equal(await losses(said), ['This archive was made without 1 document whose text was kept only in its record, not as an editable page. Songs and lists of archived memories are kept this way.',
    '1 archived memory is not in the archive.'], 'what the archive lacks, after Settings was left and opened again')
  equal(await said.locator('.job-warnings-title').innerText(), '1 warning', 'the warning')
  equal(await said.locator('summary').innerText(), 'Details from the engine', 'the fold')
  assert(!await said.locator('details li').first().isVisible(), 'the engine’s words are folded')
  assert((await engine(said)).startsWith('The archive was made without 1 document of its graph'), 'the engine’s words')
  equal([await said.locator('a').innerText(), await said.locator('a').getAttribute('href')], ['Open orchard-copy', '/g/orchard-copy'], 'the way to the new graph')
  await shoot(page, '06-imported')

  // The copy holds what the graph held: the text of its documents, its statements and its memories, not only as many.
  const textOf = async (graph: string, id: string): Promise<string> => JSON.stringify(((await mcp.toolsCall('read_document', { graph_id: graph, document_id: id })) as { content: { text: string }[] }).content)
  for (const [id, words] of [['apple', 'The Bramley stands in row three.'], ['quince', 'It ripens in October.'], ['medlar', 'Eaten when bletted.']] as const) {
    assert((await textOf('orchard-copy', id)).includes(words), `${id} in the copy: ${await textOf('orchard-copy', id)}`)
  }
  const again = await fetch(`${cell.apiUrl}/graphs/orchard-copy/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })
  const copied = new Uint8Array(await again.arrayBuffer())
  const statements = (bytes: Uint8Array): string[] => strFromU8(unpack(bytes).find((member) => member.name === 'graph.nq')!.bytes)
    .replaceAll(':graph:orchard-copy', ':graph:orchard').replaceAll('"orchard-copy"', '"orchard"').split('\n').filter(Boolean).sort()
  equal(statements(copied), statements(archive), 'the statements of the copy')
  equal(statements(copied).filter((line) => /Egremont|Worcester|Bramley was grafted/.test(line)).length, 2, 'the two memories, by their text')
  equal((await titles(mcp, 'orchard-copy')).filter((title) => ['Apple', 'Medlar', 'Quince'].includes(title)), ['Apple', 'Medlar', 'Quince'], 'its documents')

  // The same file again: the next free id is offered. An id that is taken is refused, and nothing is sent.
  let sent = 0
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/graphs/import')) sent += 1 })
  offered.length = 0
  answers.push(GRAPH)
  await choose(page, download.suggestedFilename().replace('.tar.gz', ' (1).tar.gz'), archive)
  said = await ended(page, 'failed', 'import-graph')
  equal([offered, sent], [['orchard-copy-2'], 0], 'the next free id is offered, and the taken one is not sent')
  equal(await detail(said), 'A graph named orchard already exists. Nothing was imported.', 'an id that is taken')
  equal(await said.evaluate((job) => job.parentElement!.getAttribute('role')), 'alert', 'a failure is announced at once')
  await shoot(page, '07-id-taken')

  // Many warnings: how many is said, and every one is under the fold. Memory rows that lack a field are ones the engine warns of.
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
  await said.locator('summary').click()
  equal(await said.locator('details li').evaluateAll((items) => items.filter((item) => item.checkVisibility()).length), 8, 'the fold, opened')
  await shoot(page, '08-imported-warnings-open')

  // An archive the engine will not take: at the end of the job, and in its answer to the upload. No graph either way.
  answers.push('orchard-refused', '')
  await choose(page, 'orchard.tar.gz', repack(archive, (name) => name.endsWith('/quince.yjs'), () => strToU8('not a y.doc at all')))
  said = await ended(page, 'failed', 'import-graph')
  equal(await detail(said), 'The import failed. Nothing was imported: there is no graph named orchard-refused.', 'a document that is not one')
  assert((await engine(said)).includes('document quince'), `the engine’s words: ${await engine(said)}`)
  answers.push('orchard-refused', '')
  await choose(page, 'orchard.tar.gz', Buffer.from('a letter, not an archive'))
  said = await ended(page, 'failed', 'import-graph')
  console.log(`not an archive: ${await detail(said)} | ${await engine(said)}`)
  assert(/Nothing was imported/.test(await detail(said)) && !/Not known/.test(await detail(said)), 'a file that is no archive')
  assert(!(await graphs(cell)).includes('orchard-refused'), 'a refused import leaves no graph')
  await shoot(page, '09-import-refused')

  // A report that was read is not told again at the next visit.
  await page.evaluate(() => (window as unknown as { __leave(): void }).__leave())
  await page.evaluate(() => (window as unknown as { __visit(): Promise<void> }).__visit())
  await row(page, 'import-graph').waitFor()
  equal(await page.locator('.inline-job').count(), 0, 'an old report is gone at the next visit')

  // A picker nobody answers holds nothing up.
  const unanswered = page.waitForEvent('filechooser')
  await press(page, 'Import graph')
  await unanswered
  await page.waitForTimeout(300)
  equal([await able(page), await page.locator('.inline-job').count()], [COMMANDS, 0], 'the commands do not wait for a picker')

  // The id of a graph that was deleted: free by the list, and refused by the engine. It is offered once.
  const auth = { Authorization: `Bearer ${cell.token}` }
  assert((await fetch(`${cell.apiUrl}/graphs/orchard-copy`, { method: 'DELETE', headers: auth })).ok, 'orchard-copy is deleted')
  offered.length = 0
  answers.push(TAKE, '')
  await choose(page, download.suggestedFilename(), archive)
  said = await ended(page, 'failed', 'import-graph')
  equal(await detail(said), 'The name orchard-copy belonged to a graph that was deleted, and cannot be used again. Nothing was imported. Choose another name.', 'a deleted id')
  assert(/already exists: orchard-copy/.test(await engine(said)), `the engine’s words: ${await engine(said)}`)
  assert(!(await graphs(cell)).includes('orchard-copy'), 'there is no such graph')
  await shoot(page, '20-import-deleted-id')
  answers.push('orchard-copy', '')
  await press(page, 'Duplicate graph')
  said = await ended(page, 'failed', 'duplicate-graph')
  equal([await detail(said), offered], ['The name orchard-copy belonged to a graph that was deleted, and cannot be used again. Nothing was copied. Choose another name.',
    ['orchard-copy', '', 'orchard-copy-2', '']], 'a deleted id, for a duplicate; it is not offered again')

  // Two reads of the job that fail are tried again.
  let aborted = 0
  await page.route('**/graphs/jobs/**', (route) => {
    if (aborted === 2) return route.continue()
    aborted += 1
    return route.abort()
  })
  answers.push('orchard-flaky', '')
  await choose(page, 'orchard.tar.gz', archive)
  said = await ended(page, 'succeeded', 'import-graph')
  equal([aborted, (await detail(said)).startsWith('Graph archive imported as orchard-flaky.')], [2, true], 'two reads lost, and the import reported')
  await page.unroute('**/graphs/jobs/**')

  // 403: the graph's own address on this gardend holds one graph, as a hosted cell does, and refuses to make another.
  const door = await open(cell, GRAPH, ['orchard-door', ''], { api: `${cell.apiUrl}/o/user%3Aowner/g/${GRAPH}` })
  // That address answers only pages of its own origin, as hosted Sophia's is. The engine's own answers are let through to this one.
  await door.route('**/o/**', async (route) => {
    const answer = await route.fetch()
    await route.fulfill({ response: answer, headers: { ...answer.headers(), 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } })
  })
  const refused = door.waitForResponse((response) => response.url().endsWith('/graphs/import') && response.request().method() === 'POST')
  await choose(door, 'orchard.tar.gz', archive)
  equal((await refused).status(), 403, 'the engine’s answer at the door')
  said = await ended(door, 'failed', 'import-graph')
  equal(await detail(said), 'The engine refused this import. Nothing was imported.', '403')
  assert((await engine(said)).includes('is disabled in a single-graph gardend cell'), `the engine’s words at the door: ${await engine(said)}`)
  await shoot(door, '10-import-403')

  // Lost track of: the connection fails while the engine works. A reload takes the report up again, once.
  await page.route('**/graphs/jobs/**', (route) => route.abort())
  answers.push('orchard-lost', '')
  await choose(page, 'orchard.tar.gz', archive)
  said = await ended(page, 'unknown', 'import-graph')
  equal(await detail(said), 'Lost track of the import. It may still finish as orchard-lost. Look for it in your graphs before trying again.', 'an outcome that is not known')
  equal((await said.locator('.job-state').innerText()).trim(), 'Unknown', 'neither Complete nor Failed')
  await shoot(page, '11-import-unknown')
  await page.unroute('**/graphs/jobs/**')
  await page.reload()
  said = await ended(page, 'succeeded', 'import-graph')
  assert((await detail(said)).startsWith('Graph archive imported as orchard-lost.'), 'the import, after a reload')
  await page.reload()
  await row(page, 'import-graph').waitFor()
  equal(await page.locator('.inline-job').count(), 0, 'a finished import is not reported again')

  // Cancelled by somebody else while the engine works: its record of the job ends, and its work may not.
  obstruct(cell.profileDir, 'orchard-cancelled')
  const sentOff = page.waitForResponse((response) => response.url().endsWith('/graphs/import') && response.request().method() === 'POST')
  answers.push('orchard-cancelled', '')
  await choose(page, 'orchard.tar.gz', archive)
  const { job_id: cancelling } = await (await sentOff).json() as { job_id: string }
  // Once the engine has begun: a job that is cancelled as it starts can go on as if it had not been.
  for (let tries = 0; tries < 60 && !(await graphs(cell)).includes('orchard-cancelled'); tries += 1) await page.waitForTimeout(250)
  await page.waitForTimeout(1500)
  const cancelled = await (await fetch(`${cell.apiUrl}/graphs/jobs/${cancelling}`, { method: 'DELETE', headers: auth })).json() as { cancelled: boolean; previous_status: string }
  equal([cancelled.cancelled, cancelled.previous_status], [true, 'running'], 'the job is cancelled while it runs')
  said = await ended(page, 'unknown', 'import-graph')
  equal([await detail(said), await engine(said)], ['Lost track of the import. It may still finish as orchard-cancelled. Look for it in your graphs before trying again.', 'Job cancelled'], 'an import another cancelled')

  // Failed with a part of the archive in a new graph: a folder stands where the engine must write a document's file.
  const poor = await spawnGardend({ env: { GARDEN_CRDT_MAX_RETRIES: '1' } })
  cells.push(poor)
  await tool(client(poor), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
  obstruct(poor.profileDir, 'orchard-part')
  assert(!(await graphs(poor)).includes('orchard-part'), 'no such graph before')
  const partly = await open(poor, GRAPH, ['orchard-part', ''])
  await choose(partly, 'orchard.tar.gz', archive)
  said = await ended(partly, 'failed', 'import-graph')
  console.log(`part of an archive: ${await engine(said)}`)
  equal([(await graphs(poor)).includes('orchard-part'), await detail(said)],
    [true, 'The import failed. A graph named orchard-part is in your list and may hold only part of the archive. Import again under another name.'], 'a graph with part of the archive')
  await shoot(partly, '12-import-partial')

  // The same, where the list could not be read before: the graph of that name may be one that was there.
  obstruct(poor.profileDir, 'orchard-perhaps')
  const unread = await open(poor, GRAPH, ['orchard-perhaps', ''])
  await unread.route('**/graphs/catalog', (route) => route.abort(), { times: 1 })
  await choose(unread, 'orchard.tar.gz', archive)
  said = await ended(unread, 'failed', 'import-graph')
  equal(await detail(said), 'The import failed. There may be a graph named orchard-perhaps with only part of the archive. Import again under another name.', 'a graph that may be older')

  // An engine that is stopped while it works, and one that answers at the address of another. Its imports cannot end while the folder stands in the way.
  const port = await new Promise<number>((free) => {
    const socket = createSocketServer().listen(0, '127.0.0.1', () => {
      const found = (socket.address() as AddressInfo).port
      socket.close(() => free(found))
    })
  })
  const env = { GARDEN_LOOPBACK_PORT: String(port), GARDEN_LOOPBACK_TOKEN: 'settings-graph-archive-restart', GARDEN_CRDT_MAX_RETRIES: '100000' }
  const profile = mkdtempSync(join(tmpdir(), 'settings-restart.'))
  profiles.push(profile)
  const first = await spawnGardend({ env, profileDir: profile })
  cells.push(first)
  await tool(client(first), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
  const answered: (string | null)[] = []
  const restarted = await open(first, GRAPH, answered)
  const running = report(restarted, 'import-graph').and(restarted.locator(':is([data-status="running"], [data-status="queued"])'))
  const sending = async (graph: string): Promise<string> => {
    const taken = restarted.waitForResponse((response) => response.url().endsWith('/graphs/import') && response.request().method() === 'POST')
    answered.push(graph, '')
    await choose(restarted, 'orchard.tar.gz', archive)
    const { job_id: job } = await (await taken).json() as { job_id: string }
    await running.waitFor()
    return job
  }

  // Stopped, and started again at the same address: it finishes the import, and its record of the job stays "running".
  const inTheWay = obstruct(profile, 'orchard-restart')
  const interrupted = await sending('orchard-restart')
  equal(await able(restarted), [], 'the commands wait for an import that goes on')
  for (let tries = 0; tries < 60 && !(await graphs(first)).includes('orchard-restart'); tries += 1) await new Promise((next) => setTimeout(next, 250))
  await restarted.waitForTimeout(1500)
  process.kill(first.pid, 'SIGKILL')
  await restarted.waitForFunction(() => [...document.querySelector('mn-settings-page')!.shadowRoot!.querySelectorAll<HTMLButtonElement>('[data-action-id] button')].every((button) => !button.disabled), undefined, { timeout: 6_000 })
  equal([await able(restarted), await running.count()], [COMMANDS, 1], 'no command waits for an engine that is gone, though its import is not given up yet')
  rmSync(inTheWay, { recursive: true })
  const second = await spawnGardend({ env, profileDir: profile })
  cells.push(second)
  const recordOf = async (): Promise<string> => (await (await fetch(`${second.apiUrl}/graphs/jobs/${interrupted}`, { headers: { Authorization: `Bearer ${second.token}` } })).json() as { status: string }).status
  for (let tries = 0; tries < 120 && !(await titles(client(second), 'orchard-restart').catch((): string[] => [])).includes('Quince'); tries += 1) await new Promise((next) => setTimeout(next, 500))
  assert((await titles(client(second), 'orchard-restart')).includes('Quince'), 'the engine finished the import')
  equal(await recordOf(), 'running', 'and still says that it runs')
  await restarted.reload()
  await running.waitFor()
  equal(await able(restarted), COMMANDS, 'no command waits for an import taken up again')
  await shoot(restarted, '21-import-taken-up-again')
  // Eleven minutes later, by the page's clock: the engine may still be writing what the import made.
  await restarted.clock.setSystemTime(Date.now() + 11 * 60_000)
  await restarted.reload()
  await running.waitFor()
  await restarted.waitForTimeout(3000)
  equal([await running.count(), await detail(running)], [1, 'Importing orchard-restart…'], 'an import is waited for as long as it can take')
  // Twenty and more: the engine would have said by now. The graph of the second is one that is not there.
  const stored = (): Promise<string | null> => restarted.evaluate(() => sessionStorage.getItem(Object.keys(sessionStorage).find((key) => key.includes('graph-import'))!))
  const store = (jobs: unknown): Promise<void> => restarted.evaluate((value) => sessionStorage.setItem(Object.keys(sessionStorage).find((key) => key.includes('graph-import'))!, value), JSON.stringify(jobs))
  const [kept] = JSON.parse((await stored())!) as Record<string, unknown>[]
  await restarted.clock.setSystemTime(Date.now() + 21 * 60_000)
  await restarted.reload()
  said = await ended(restarted, 'unknown', 'import-graph')
  equal(await detail(said), 'The engine has not said how this import ended. There is a graph named orchard-restart; it may still be filling. Check what is in it before you rely on it.', 'an import nobody watches')
  await shoot(restarted, '22-import-unwatched')
  await restarted.evaluate((key) => sessionStorage.setItem(key, '[]'), `shrubbery.organism.graph-import:settings-graph-archive-user:${second.apiUrl}:${GRAPH}`)
  await store([{ ...kept, graph: 'orchard-nowhere' }])
  await restarted.reload()
  said = await ended(restarted, 'unknown', 'import-graph')
  equal(await detail(said), 'The engine has not said how this import ended. There is no graph named orchard-nowhere yet. Look again before you import it a second time.', 'an import nobody watches, and no graph')
  await restarted.reload()
  await row(restarted, 'import-graph').waitFor()
  equal(await restarted.locator('.inline-job').count(), 0, 'it is forgotten')
  await restarted.clock.setSystemTime(Date.now())

  // Another engine at the same address does not know the job: one question, and it is over.
  await restarted.route('**/graphs/jobs/**', (route) => route.abort())
  answered.push('orchard-gone', '')
  await choose(restarted, 'orchard.tar.gz', archive)
  await ended(restarted, 'unknown', 'import-graph')
  await restarted.unroute('**/graphs/jobs/**')
  await second.kill()
  const other = await spawnGardend({ env })
  cells.push(other)
  let questions = 0
  restarted.on('request', (request) => { if (/\/graphs\/jobs\//.test(request.url())) questions += 1 })
  await restarted.reload()
  said = await ended(restarted, 'unknown', 'import-graph')
  equal([await detail(said), questions], ['The engine can no longer say how this ended. There is no graph named orchard-gone.', 1], 'a job the engine does not know')
  await shoot(restarted, '23-import-not-known')
  await restarted.reload()
  await row(restarted, 'import-graph').waitFor()
  equal(await restarted.locator('.inline-job').count(), 0, 'it is forgotten')

  // The statements for other tools.
  const trig = page.waitForEvent('download')
  await press(page, 'Export statements (TriG)')
  said = await ended(page, 'succeeded', 'export-graph', 'export-graph-statements')
  equal((await trig).suggestedFilename(), 'orchard.trig', 'the TriG file')
  assert((await bytesOf(await trig)).toString('utf8').includes('Bramley'), 'the TriG file holds the statements')
  assert((await bytesOf(await trig)).toString('utf8').includes(':projection:'), 'the engine’s projections are in the TriG file')
  assert(/^Download started: orchard\.trig \(.*\)\.\nStatements: \d+$/.test(await detail(said)), `the statements: ${await detail(said)}`)
  await shoot(page, '13-statements')

  // An archive that is damaged on its way: it is not saved. The engine's answer, with its first member's bytes changed.
  await page.route('**/export', async (route) => {
    const answer = await route.fetch()
    const body = Buffer.from(await answer.body())
    body.fill(0, 20, 120)
    await route.fulfill({ response: answer, body })
  })
  saved = 0
  await press(page, 'Export graph')
  said = await ended(page, 'failed', 'export-graph')
  equal(await detail(said), 'The archive the engine made could not be read. Nothing was saved.', 'an archive that cannot be read')
  await page.waitForTimeout(500)
  equal(saved, 0, 'nothing is saved')
  await page.unroute('**/export')
  // Its beginning can be read, and one byte near its end is another.
  await page.route('**/export', async (route) => {
    const answer = await route.fetch()
    const body = Buffer.from(await answer.body())
    body[body.length - 40]! ^= 0xff
    await route.fulfill({ response: answer, body })
  })
  await press(page, 'Export graph')
  said = await ended(page, 'failed', 'export-graph')
  equal(await detail(said), 'The archive the engine made could not be read. Nothing was saved.', 'an archive damaged after its manifest')
  await page.waitForTimeout(500)
  equal(saved, 0, 'nothing is saved')
  await page.unroute('**/export')
  await shoot(page, '14-export-unreadable')
  // A browser that cannot check says so.
  const unable = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await unable.addInitScript(() => { Reflect.deleteProperty(globalThis, 'DecompressionStream') })
  const unchecked = await open(cell, PLAIN, [], {}, unable)
  await exportOf(unchecked)
  equal([await state(said), (await notes(said))[0]], ['Complete', 'This browser cannot check the file for damage.'], 'a file nobody checked')
  await shoot(unchecked, '27-export-not-checked')

  // Each import is told of until its end has been on show: one that another came after, one that ended while Settings
  // was shut, and one that ended while the reader was in another section.
  const kinds = await open(cell, GRAPH, ['orchard-one', '', 'orchard-two', ''])
  const ends = kinds.locator('[data-action-id="import-graph"] [data-job-id="import-graph"][data-status="succeeded"] .row-description')
  const told = async (): Promise<string[]> => (await ends.allInnerTexts()).map((words) => words.split('\n')[0]!)
  await kinds.route('**/graphs/jobs/**', (route) => route.abort())
  await choose(kinds, 'orchard.tar.gz', archive)
  await ended(kinds, 'unknown', 'import-graph')
  await choose(kinds, 'orchard.tar.gz', archive)
  await ended(kinds, 'unknown', 'import-graph')
  await kinds.unroute('**/graphs/jobs/**')
  await kinds.reload()
  await ends.nth(1).waitFor()
  equal(await told(), ['Graph archive imported as orchard-two.', 'Graph archive imported as orchard-one.'], 'two imports lost track of are both told')
  await shoot(kinds, '28-two-imports')
  await kinds.reload()
  await row(kinds, 'import-graph').waitFor()
  equal(await kinds.locator('.inline-job').count(), 0, 'and forgotten once they were on show')
  for (const [graph, away] of [
    ['orchard-shut', () => kinds.evaluate(() => (window as unknown as { __leave(): void }).__leave())],
    ['orchard-elsewhere', () => kinds.locator('mn-settings-page').getByRole('button', { name: 'Interface', exact: true }).click()],
  ] as const) {
    let go = (): void => undefined
    const wait = new Promise<void>((free) => { go = free })
    let answers = 0
    await kinds.route('**/graphs/jobs/**', async (route) => { await wait; await route.continue() })
    kinds.on('requestfinished', (request) => { if (request.url().endsWith('/result')) answers += 1 })
    await kinds.evaluate((id) => { window.prompt = (_, offered) => offered === '' ? '' : id }, graph)
    await choose(kinds, 'orchard.tar.gz', archive)
    await report(kinds, 'import-graph').and(kinds.locator('[data-status="running"]')).waitFor()
    await away()
    go()
    for (let tries = 0; tries < 100 && !answers; tries += 1) await kinds.waitForTimeout(100)
    await kinds.waitForTimeout(500)
    equal(await report(kinds, 'import-graph').count(), 0, `the end of ${graph} is not on show`)
    await kinds.unroute('**/graphs/jobs/**')
    await kinds.reload()
    await ends.first().waitFor()
    equal(await told(), [`Graph archive imported as ${graph}.`], `${graph} is told after a reload`)
    await kinds.reload()
    await row(kinds, 'import-graph').waitFor()
    equal(await kinds.locator('.inline-job').count(), 0, `${graph} is told once`)
  }
  // A page whose clock is eleven minutes, or an hour, ahead of the engine's: how long an import takes is measured by one clock.
  await kinds.clock.setSystemTime(Date.now() + 60 * 60_000)
  await kinds.reload()
  await row(kinds, 'import-graph').waitFor()
  await kinds.evaluate(() => { window.prompt = (_, offered) => offered === '' ? '' : 'orchard-early' })
  await choose(kinds, 'orchard.tar.gz', archive)
  await ended(kinds, 'succeeded', 'import-graph')
  equal(await told(), ['Graph archive imported as orchard-early.'], 'an import on a page whose clock is fast')

  // 409: another export of the graph is being made. Exports asked for by hand keep the engine busy until one meets it.
  let busy = true
  const others = Array.from({ length: 4 }, async () => {
    while (busy) await (await fetch(`${cell.apiUrl}/graphs/${GRAPH}/export`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: '{"format":"archive"}' })).arrayBuffer()
  })
  let conflict: string[] = []
  try {
    for (let attempt = 0; attempt < 60 && !conflict.length; attempt += 1) {
      const status = page.waitForResponse((response) => response.url().endsWith('/export') && response.request().method() === 'POST')
      await press(page, 'Export graph')
      const code = (await status).status()
      // A refusal that comes at once after an earlier failure is drawn as failed twice over, so the mark that `press`
      // leaves on a report is not taken off: this one is known by its words.
      await (code === 409
        ? report(page, 'export-graph').getByText('Another archive of this graph is being made.')
        : report(page, 'export-graph').and(page.locator('[data-status="succeeded"]'))).waitFor()
      if (code === 409) conflict = [await detail(report(page, 'export-graph')), await engine(report(page, 'export-graph'))]
    }
  } finally {
    busy = false
    await Promise.all(others)
  }
  equal(conflict, ['Another archive of this graph is being made. Nothing was downloaded. Wait for it to finish, then export again.',
    'An archive of graph orchard is being exported. Wait for it to finish, then export again.'], '409')
  await shoot(page, '15-export-409')

  // 422: a document no archive can carry.
  await tool(mcp, 'create_graph', { graph_id: LONG, title: 'Orchard, long' })
  await tool(mcp, 'write_document', { graph_id: LONG, document_id: `pear-${'a'.repeat(110)}`, title: 'Pear', content: 'A long name.' })
  const long = await open(cell, LONG, [])
  await press(long, 'Export graph')
  said = await ended(long, 'failed', 'export-graph')
  equal(await detail(said), 'The engine refused to make this archive. Nothing was downloaded.', '422')
  assert(/^Document pear-a+ has an id of 115 characters.*Nothing was exported\.$/.test(await engine(said)), `422: ${await engine(said)}`)
  await said.locator('summary').click()
  await shoot(long, '16-export-422-details')

  // Hosted: what its engine refuses is not offered, and Export promises no Import.
  const hosted = await open(cell, GRAPH, [], { mode: 'hosted' })
  equal(await able(hosted), ['Export graph', 'Export statements (TriG)'], 'the commands of hosted Sophia')
  for (const action of ['duplicate-graph', 'import-graph']) equal(await row(hosted, action).locator('.card-copy').innerText(), 'Not available in hosted Sophia yet.', action)
  equal(await row(hosted, 'export-graph').locator('.card-copy').innerText(),
    `Downloads this graph’s documents, statements and current memories as one archive (.tar.gz). ${LEFT}`, 'Export graph, hosted')
  await shoot(hosted, '17-hosted')

  // More contrast: no quiet ink is left in the page's own commands.
  await hosted.emulateMedia({ contrast: 'more' })
  equal(await hosted.locator('mn-settings-page').evaluate((settings) => {
    const quiet = getComputedStyle(settings.shadowRoot!.querySelector('.card-secondary .button')!).color
    const probe = settings.shadowRoot!.querySelector('.content')!.appendChild(document.createElement('i'))
    probe.style.color = 'var(--mn-color-text-secondary)'
    const second = getComputedStyle(probe).color
    probe.remove()
    return quiet === second ? 'secondary' : `${quiet}, not ${second}`
  }), 'secondary', 'a quiet command with more contrast')

  // The engine waits ten minutes for an import, says it failed, and goes on with it.
  if (patient) {
    said = report(patient, 'import-graph').and(patient.locator(':not([data-status="running"], [data-status="queued"])'))
    await said.waitFor({ timeout: 640_000 })
    equal([await said.getAttribute('data-status'), await detail(said)],
      ['unknown', 'Lost track of the import. It may still finish as orchard-stuck. Look for it in your graphs before trying again.'], 'an import that stays in the queue')
    assert((await engine(said)).includes('remains durably queued'), `the engine’s words: ${await engine(said)}`)
  }

  // An engine from before the archive.
  if (OLDER) {
    const older = await spawnGardend({ bin: OLDER })
    cells.push(older)
    await tool(client(older), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
    const old = await open(older, GRAPH, [])
    saved = 0
    old.on('download', () => { saved += 1 })
    await press(old, 'Export graph')
    said = await ended(old, 'failed', 'export-graph')
    equal(await detail(said), 'This version of the Garden engine cannot make a graph archive, so nothing was downloaded. Export statements (TriG) still works.', 'an older engine')
    equal(saved, 0, 'nothing is saved under the name of an archive')
    assert(await old.getByRole('button', { name: 'Export graph', exact: true }).isEnabled(), 'the button stays')
    await shoot(old, '18-older-engine')
    const still = old.waitForEvent('download')
    await press(old, 'Export statements (TriG)')
    equal((await still).suggestedFilename(), 'orchard.trig', 'TriG on an older engine')
  } else if (REQUIRE_OLD) throw new Error('--require-old: set GARDEN_BIN_BEFORE_ARCHIVE to a gardend from before the graph archive')

  equal(errors, [], 'page errors')
  console.log(`settings graph archive: ok, ${checks} checks; ${OLDER ? 'old engine tested' : 'OLD ENGINE NOT TESTED (GARDEN_BIN_BEFORE_ARCHIVE is not set)'}; ${WAIT ? 'queue limit tested' : 'QUEUE LIMIT NOT TESTED (--wait-queue-limit)'}`)
} finally {
  await browser.close()
  await vite.close()
  for (const cell of cells) await cell.kill()
  for (const profile of profiles) rmSync(profile, { recursive: true, force: true })
}
