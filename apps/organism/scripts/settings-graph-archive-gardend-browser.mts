/**
 * settings-graph-archive-gardend-browser.mts: Export graph and Import graph as a person uses them in Settings, in a
 * real browser on a real gardend, from another origin (as the packaged app reaches its engine). A graph is exported,
 * its archive is read back into a new graph, and every way either can be refused is shown in its row.
 *   GARDEN_BIN=<gardend with the graph archive> pnpm -C apps/organism test:settings-graph-archive
 *   GARDEN_BIN_BEFORE_ARCHIVE=<an older gardend>   also: what is said when the engine cannot make an archive
 *   --require-old                                  fail when that older engine is not given
 *   SHOTS_DIR=<folder>                             also: a picture of every state
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const REQUIRE_OLD = process.argv.includes('--require-old')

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

/** What the reader was offered when asked. */
const offered: string[] = []
const TAKE = null
/** Graph Ops of `graph` on `cell`. `answers` are what the reader types when asked, in order; `TAKE` takes what is offered. */
async function open(cell: GardendCell, graph: string, answers: (string | null)[], extra: Record<string, string> = {}): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('dialog', (dialog) => {
    offered.push(dialog.defaultValue())
    void dialog.accept((answers.length ? answers.shift() : '') ?? dialog.defaultValue())
  })
  await page.goto(`${origin}/settings-graph-archive-harness.html?${new URLSearchParams({ api: cell.apiUrl, token: cell.token, graph, ...extra })}`)
  await row(page, 'export-graph').waitFor({ timeout: 90_000 })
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

  const answers: (string | null)[] = []
  const page = await open(cell, GRAPH, answers)
  const COMMANDS = ['Duplicate graph', 'Export graph', 'Export statements (TriG)', 'Import graph']
  const able = async (on: Page): Promise<string[]> => {
    const enabled = await Promise.all(COMMANDS.map((name) => on.getByRole('button', { name, exact: true }).isEnabled()))
    return COMMANDS.filter((_, index) => enabled[index])
  }
  const LEFT = 'Left out: attached files and images, version history and restore points, the contents of the Trash, archived memories, and agents’ own memories and sessions.'

  // Idle: each row says what it is for.
  equal(await row(page, 'export-graph').locator('.card-copy').innerText(),
    `Downloads this graph’s documents, statements and current memories as one archive (.tar.gz) that Import graph can read. ${LEFT}`, 'Export graph')
  equal(await row(page, 'export-graph').locator('.card-secondary-copy').innerText(),
    'Statements only, as a TriG file for other tools. It includes the engine’s own projections, so it counts more statements than the archive.', 'Export statements')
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
  const manifestOf = (bytes: Uint8Array): Manifest => JSON.parse(strFromU8(unpack(bytes)[0]!.bytes)) as Manifest
  const manifest = manifestOf(archive)
  console.log(`left_out: ${JSON.stringify(manifest.left_out)}`)
  let said = await ended(page, 'succeeded', 'export-graph')
  equal([asked, saved], [1, 1], 'one export of two clicks')
  assert(/^orchard-\d{4}-\d\d-\d\d\.tar\.gz$/.test(download.suggestedFilename()), `the file: ${download.suggestedFilename()}`)
  equal([manifest.document_count, manifest.carried.memories, manifest.left_out.documents_without_ydoc.count, manifest.left_out.memory_archives.memories], [3, 2, 1, 1], 'the archive')
  const size = `${(archive.length / 1024).toFixed(1).replace(/\.0$/, '')} KB`
  equal(await detail(said), `Download started: ${download.suggestedFilename()} (${size}).\nDocuments: 3 · Statements: ${manifest.rdf_triple_count} · Memories: 2`, 'the export')
  const kept = Object.values(manifest.left_out.reserved_graphs).reduce((sum, graph) => sum + graph.statements, 0)
  equal(await notes(said), [
    'Left out of the archive: 1 document whose text is kept only in its record, not as an editable page. Lists of archived memories are kept this way. It is still in this graph.',
    'Memories keep their text, not their sources, kind or tags.',
    '1 archived memory is not in the archive.',
    'The version history of 3 documents is not in the archive.',
    ...(kept ? [`${kept} statements the engine keeps for itself, its projections among them, are not in the archive.`] : []),
    '1 other file the engine keeps for this graph is not in the archive.',
  ], 'what was left out: the engine’s log of memories is the other file; its locks and its search index are not worth a word')
  equal(await said.locator('.row-title').count(), 0, 'the report does not name its own row again')
  equal(await said.getByRole('progressbar').count(), 0, 'a finished export has no bar')
  equal(await said.evaluate((job) => job.parentElement!.getAttribute('role')), 'status', 'it is announced')
  equal(await able(page), COMMANDS, 'the commands are back')
  equal(await page.locator('mn-settings-page').evaluate((settings) => {
    const focused = settings.shadowRoot!.activeElement ?? document.activeElement
    return focused?.closest('[data-action-id]')?.getAttribute('data-action-id') ?? focused?.outerHTML.slice(0, 120)
  }), 'export-graph', 'the focus is back on the command')
  await shoot(page, '03-exported')

  // A graph with more to leave out: each kind is named.
  await tool(mcp, 'create_graph', { graph_id: 'orchard-full', title: 'Orchard, full' })
  for (const id of ['plum', 'sloe']) await tool(mcp, 'write_document', { graph_id: 'orchard-full', document_id: id, title: id, content: `The ${id}.` })
  await tool(mcp, 'create_restore_point', { graph_id: 'orchard-full', label: 'before' })
  const binned = await fetch(`${cell.apiUrl}/navigation/orchard-full/documents/sloe`, { method: 'DELETE', headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' } })
  assert(binned.ok, `sloe to the Trash: ${binned.status}`)
  const full = await open(cell, 'orchard-full', [])
  await press(full, 'Export graph')
  const told = await notes(await ended(full, 'succeeded', 'export-graph'))
  console.log(`orchard-full says: ${JSON.stringify(told, null, 1)}`)
  assert(told.includes('1 restore point is not in the archive.'), 'restore points')
  assert(told.includes('Titles of documents in the Trash are in the archive; their contents are not.'), 'the Trash')
  assert(!told.some((note) => /Memories|memor(y|ies) /.test(note)), 'nothing of memories where there are none')
  await shoot(full, '04-exported-more-left-out')

  // Importing, with the id that is offered. Meanwhile no other operation can write on its report, and leaving Settings loses nothing.
  held = new Promise<void>((free) => { release = free })
  await page.route('**/graphs/jobs/**', async (route) => { await held; await route.continue() })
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
  await page.evaluate(() => (window as unknown as { __visit(): Promise<void> }).__visit())
  await report(page, 'import-graph').and(page.locator('[data-status="running"]')).waitFor()
  release()
  said = await ended(page, 'succeeded', 'import-graph')
  await page.unroute('**/graphs/jobs/**')
  equal(await detail(said), 'Graph archive imported as orchard-copy.\nDocuments: 3 · Memories: 2', 'the counts of the import are those of the export')
  equal(await notes(said), ['2 memories came from the file. Recall gives what its author wrote as this graph’s own.'], 'the note on memories')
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

  // Failed with a part of the archive in a new graph: a folder stands where the engine must write a document's file.
  const poor = await spawnGardend({ env: { GARDEN_CRDT_MAX_RETRIES: '1' } })
  cells.push(poor)
  await tool(client(poor), 'create_graph', { graph_id: GRAPH, title: 'Orchard' })
  mkdirSync(join(poor.profileDir, 'graphs', 'orchard-part', 'ydocs', 'documents', 'quince', 'update-v1.bin', 'in-the-way'), { recursive: true })
  assert(!(await graphs(poor)).includes('orchard-part'), 'no such graph before')
  const partly = await open(poor, GRAPH, ['orchard-part', ''])
  await choose(partly, 'orchard.tar.gz', archive)
  said = await ended(partly, 'failed', 'import-graph')
  console.log(`part of an archive: ${await engine(said)}`)
  equal([(await graphs(poor)).includes('orchard-part'), await detail(said)],
    [true, 'The import failed. A graph named orchard-part is in your list with only part of the archive. Delete it before importing again.'], 'a graph with part of the archive')
  await shoot(partly, '12-import-partial')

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
  await shoot(page, '14-export-unreadable')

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
      await report(page, 'export-graph').and(page.locator(`[data-status="${code === 409 ? 'failed' : 'succeeded'}"]`)).waitFor()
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
  console.log(`settings graph archive: ok, ${checks} checks; ${OLDER ? 'old engine tested' : 'OLD ENGINE NOT TESTED (GARDEN_BIN_BEFORE_ARCHIVE is not set)'}`)
} finally {
  await browser.close()
  await vite.close()
  for (const cell of cells) await cell.kill()
}
