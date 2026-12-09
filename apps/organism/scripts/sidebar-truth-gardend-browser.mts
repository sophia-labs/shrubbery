/**
 * The sidebar's tree is the engine's workspace: in a real browser against a real gardend (no mocks).
 *
 * The incident (Sophia.app, graph `drama`, 2026-12-09): an agent made a whiteboard through MCP; the open app never
 * showed it, and a reload showed it for a moment and then took it away. The page was reading its tree from a
 * complete local copy of the graph (IndexedDB) that the engine had stopped refreshing: the graph had grown past
 * what one `source_pull` carries (32 MiB), every pull was refused, and the copy of the day before kept answering.
 *
 * This drives that case end to end, with the engine refusing for the real reason:
 *   1. a graph whose complete copy is large but allowed; the page opens it and keeps a copy (as the app did);
 *   2. a write made elsewhere shows without a reload (the graph is still under the capacity);
 *   3. the graph grows past the capacity: the engine now refuses `source_pull` (`source_bundle_too_large`);
 *   4. writes made elsewhere (a whiteboard, a rename, a folder, a move, a trash) must still show, without a reload;
 *   5. a reload must never show the newer tree and then an older one;
 *   6. the engine's workspace is what it was told, and the page wrote nothing over it.
 *
 *   node --import tsx scripts/sidebar-truth-gardend-browser.mts        (exit 1 on any failed check)
 *   SHRUBBERY_BROWSER_ENGINE=webkit ...                                 (the app's own engine family)
 *   SIDEBAR_TRUTH_RECEIPT=/path/file.json ...                           (the timeline and every check, as JSON)
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { chromium, webkit, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { createGraphAndSeedUxConfig, resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const graphId = 'sidebar-truth-proof'
const port = Number(process.env.SIDEBAR_TRUTH_PORT ?? 5263)
const engineName = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? 'webkit' : 'chromium'
const receiptPath = process.env.SIDEBAR_TRUTH_RECEIPT
const shots = process.env.SHOTS_DIR
if (shots) mkdirSync(shots, { recursive: true })
const require_ = createRequire(import.meta.url)
const seedPath = resolve(dirname(require_.resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt')
const MIB = 1024 * 1024

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms))

interface Check { readonly name: string; readonly ok: boolean; readonly detail?: unknown }
const checks: Check[] = []
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => {
  if (!ok) failed++
  checks.push({ name, ok, ...(detail === undefined ? {} : { detail }) })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`)
}

/** One tree row as the sidebar draws it. */
interface Row { readonly id: string; readonly kind: string; readonly level: number; readonly label: string }

/** Every row the sidebar shows now (through every open shadow root). */
async function treeRows(page: Page): Promise<Row[]> {
  // No named function inside: the script loader wraps those in a helper the page does not have.
  return page.evaluate(() => {
    const rows: { id: string; kind: string; level: number; label: string }[] = []
    const roots: (Document | ShadowRoot)[] = [document]
    while (roots.length > 0) {
      const root = roots.pop()!
      for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
        if (element.shadowRoot) roots.push(element.shadowRoot)
        if (element.getAttribute('role') === 'treeitem' && element.dataset.nodeId) {
          rows.push({
            id: element.dataset.nodeId,
            kind: element.dataset.kind ?? '',
            level: Number(element.getAttribute('aria-level') ?? '1'),
            label: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
          })
        }
      }
    }
    return rows
  })
}

async function rowsUntil(page: Page, ok: (rows: Row[]) => boolean, timeoutMs: number): Promise<{ readonly ok: boolean; readonly ms: number; readonly rows: Row[] }> {
  const started = Date.now()
  let rows: Row[] = []
  while (Date.now() - started < timeoutMs) {
    rows = await treeRows(page)
    if (ok(rows)) return { ok: true, ms: Date.now() - started, rows }
    await sleep(100)
  }
  return { ok: false, ms: Date.now() - started, rows }
}

const has = (rows: readonly Row[], id: string): boolean => rows.some(row => row.id === id)
const labelOf = (rows: readonly Row[], id: string): string | null => rows.find(row => row.id === id)?.label ?? null
const brief = (rows: readonly Row[]): string[] => rows.map(row => `${'  '.repeat(row.level - 1)}${row.label} [${row.id}]`)

/** The page's persisted copy of the graph (IndexedDB), read in the page: its epoch and when it was committed. */
async function localCopy(page: Page): Promise<{ readonly epoch: string; readonly committedAt: number; readonly documents: number } | null> {
  return page.evaluate(async (graph) => {
    const names = (await indexedDB.databases()).map(entry => entry.name)
    if (!names.includes('shrubbery-source-mirror-v1')) return null
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const request = indexedDB.open('shrubbery-source-mirror-v1')
      request.onsuccess = () => done(request.result)
      request.onerror = () => fail(request.error)
    })
    try {
      if (!db.objectStoreNames.contains('mirrors')) return null
      // The keys first: the records are tens of megabytes, and this is asked again and again while one is awaited.
      const keys = await new Promise<IDBValidKey[]>((done, fail) => {
        const request = db.transaction('mirrors', 'readonly').objectStore('mirrors').getAllKeys()
        request.onsuccess = () => done(request.result)
        request.onerror = () => fail(request.error)
      })
      if (!keys.some(key => String(key).includes(encodeURIComponent(graph)))) return null
      const records = await new Promise<unknown[]>((done, fail) => {
        const request = db.transaction('mirrors', 'readonly').objectStore('mirrors').getAll()
        request.onsuccess = () => done(request.result as unknown[])
        request.onerror = () => fail(request.error)
      })
      for (const value of records) {
        const record = value as { graphId?: string; epoch?: string; committedAt?: number; bundle?: { documents?: unknown[] } }
        if (record.graphId === graph) {
          return { epoch: String(record.epoch), committedAt: Number(record.committedAt), documents: record.bundle?.documents?.length ?? 0 }
        }
      }
      return null
    } finally {
      db.close()
    }
  }, graphId)
}

/** What the page has asked and drawn so far: its sidebar reads (the shell's own measure) and its requests to the cell. */
async function traffic(page: Page): Promise<{ readonly sidebarReads: number; readonly mcp: number; readonly workspaceSnapshots: number; readonly requests: number }> {
  return page.evaluate(() => {
    const resources = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/cell/'))
    return {
      sidebarReads: performance.getEntriesByName('shrubbery:sidebar.refresh').length,
      mcp: resources.filter(name => name.endsWith('/mcp')).length,
      workspaceSnapshots: resources.filter(name => name.endsWith('/workspace/blob')).length,
      requests: resources.length,
    }
  })
}

/**
 * How long a change may take to show. Without the fix it never shows, so the bound only has to outlast the
 * rig: Home's three.js graph redraws when the tree changes, and headless Chromium has no GPU. On a busy
 * machine one `WebGLRenderer.setSize` held the page's main thread for 19 of 20 seconds (receipt
 * 19-chromium-profile.json, 2026-12-09). The times themselves are in the receipt.
 */
const SHOWS_WITHIN_MS = 30_000

let cell: GardendCell | null = null
let server: ViteDevServer | null = null
let browser: Browser | null = null
let loopbackPath: string | null = null
const previousLoopbackManifest = process.env.GARDEND_LOOPBACK_MANIFEST
const pageErrors: string[] = []
/** Requests WebKit cut off because the page was being replaced (the reload): reported, not counted as errors. */
const navigationAborts: string[] = []
let navigating = false
const receipt: Record<string, unknown> = { engine: engineName, graphId, startedAt: new Date().toISOString() }

try {
  const binary = resolveGardendBin()
  if (!existsSync(binary)) throw new Error(`no gardend at ${binary}`)
  receipt.gardend = binary
  cell = await spawnGardend({ bin: binary, readyTimeoutMs: 30_000, env: { GARDEN_NO_UPDATE_CHECK: '1' } })
  loopbackPath = join(cell.profileDir, 'vite-loopback.json')
  process.env.GARDEND_LOOPBACK_MANIFEST = loopbackPath
  await createGraphAndSeedUxConfig(cell, graphId, readFileSync(seedPath, 'utf8'))
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const text = mcpText(await mcp.toolsCall(name, args))
    try { return JSON.parse(text) as Record<string, unknown> } catch { return { text } }
  }
  /** Ask the engine itself for a complete copy (not through the page): 'ok' or its refusal code. */
  const pullVerdict = async (): Promise<string> => {
    try {
      await mcp.toolsCall('source_pull', { graphId })
      return 'ok'
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return /capacity|too_large/i.test(message) ? 'source_bundle_too_large' : `error: ${message.slice(0, 200)}`
    }
  }
  /** A file of `mib` MiB of noise, stored in the graph as the Files pane stores one (CONTRACT-files §3: no parsing). */
  const ballast = async (name: string, mib: number): Promise<void> => {
    const form = new FormData()
    form.append('file', new Blob([randomBytes(mib * MIB)], { type: 'application/octet-stream' }), name)
    form.append('artifactId', `art-${name.replace(/[^a-z0-9]+/gi, '-')}`)
    const response = await fetch(`${cell!.apiUrl}/artifacts/${encodeURIComponent(graphId)}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cell!.token}`, Origin: 'http://127.0.0.1' },
      body: form,
    })
    if (!response.ok) throw new Error(`storing ${name} failed: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`)
  }

  await call('create_folder', { graphId, folderId: 'fld-parts', name: 'Parts', section: 'documents' })
  await call('create_document', { graphId, documentId: 'doc-alpha', title: 'Alpha' })
  await call('create_document', { graphId, documentId: 'doc-gamma', title: 'Gamma' })
  // A copy as large as the one the app held of `drama` (21.8 MB): it is slow to open, as that one was.
  await ballast('ballast-under-capacity.bin', 20)
  check('setup: the engine gives a complete copy of the graph (under the capacity)', await pullVerdict() === 'ok')
  writeFileSync(loopbackPath, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId }, null, 2))

  // The dev server's proxy gives the cell two idle seconds (vite.config.ts), a bound sized for small graphs.
  // This graph's complete copy is a 56 MB answer: on a busy machine the browser reads it with pauses longer
  // than that, the proxy drops the cell's side, and the browser's request never ends (seen 2026-12-09: one
  // pull, open for four minutes, with the cell, the proxy and the browser all idle). The app has no such proxy.
  process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS ??= '120000'
  server = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, logLevel: 'warn' })
  await server.listen()
  browser = await (engineName === 'webkit' ? webkit : chromium).launch({ headless: process.env.SHRUBBERY_HEADED !== '1' })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page: Page = await context.newPage()
  page.on('pageerror', error => {
    if (navigating && /due to access control checks/.test(error.message)) navigationAborts.push(error.message)
    else pageErrors.push(error.message)
  })
  // Every whole-graph pull the page asks for, and how it ended: a copy that never lands is one of these.
  const pullStarted = new Map<unknown, { readonly atMs: number; endedMs?: number; outcome?: string }>()
  const sourcePulls: { readonly atMs: number; endedMs?: number; outcome?: string }[] = []
  receipt.sourcePulls = sourcePulls
  const harnessStarted = Date.now()
  page.on('request', request => {
    if (request.method() !== 'POST' || !request.url().endsWith('/mcp') || !(request.postData() ?? '').includes('"source_pull"')) return
    const pull = { atMs: Date.now() - harnessStarted }
    pullStarted.set(request, pull)
    sourcePulls.push(pull)
  })
  page.on('requestfinished', request => {
    const pull = pullStarted.get(request)
    if (!pull) return
    pull.endedMs = Date.now() - harnessStarted
    void request.response().then(async response => {
      // A whole graph is tens of megabytes: only a short answer (a refusal) is read.
      const sizes = await request.sizes().catch(() => null)
      const bytes = sizes?.responseBodySize ?? -1
      const text = bytes >= 0 && bytes < 64_000 ? await response?.text().catch(() => '') ?? '' : ''
      const code = /source_bundle_too_large|"isError":\s*true/.exec(text)?.[0]
      pull.outcome = `${response?.status() ?? 'no response'} ${bytes} bytes${code ? ` ${code}` : ''}`
    }).catch(() => { pull.outcome = 'finished, unread' })
  })
  page.on('requestfailed', request => {
    const pull = pullStarted.get(request)
    if (!pull) return
    pull.endedMs = Date.now() - harnessStarted
    pull.outcome = `failed: ${request.failure()?.errorText ?? 'unknown'}`
  })
  if (process.env.DEBUG_CONSOLE) page.on('console', message => console.log('  [page]', message.text().slice(0, 240)))
  const shot = async (name: string): Promise<void> => { if (shots) await page.screenshot({ path: join(shots, `${engineName}-${name}.png`) }) }
  // perf=1: the shell records each sidebar read as a `shrubbery:sidebar.refresh` measure that says where it read from.
  const url = `http://127.0.0.1:${port}/?source=cell&graph=${encodeURIComponent(graphId)}&perf=1`

  // 1. The page opens the graph and keeps a complete copy of it.
  // The dev server transforms the whole app on the first request: minutes on a busy machine.
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 300_000 })
  await page.evaluate(() => performance.setResourceTimingBufferSize(5000))
  const opened = await rowsUntil(page, rows => has(rows, 'doc-alpha') && has(rows, 'doc-gamma') && has(rows, 'fld-parts'), 90_000)
  check('1. the page shows the tree it opened', opened.ok, brief(opened.rows))
  let copy = null as Awaited<ReturnType<typeof localCopy>>
  const copyAsked = Date.now()
  const copyWait: Record<string, number>[] = []
  while (!copy && Date.now() - copyAsked < 240_000) {
    copy = await localCopy(page)
    if (!copy) await sleep(1000)
    // A slow copy is either a page that cannot get a turn (the answer to a trivial question is late) or a page
    // that is asking in a loop (the requests grow): the receipt says which.
    if (!copy && Date.now() - copyAsked > copyWait.length * 10_000 + 10_000) {
      const asked = Date.now()
      const seen = await traffic(page)
      copyWait.push({ atMs: asked - copyAsked, answeredInMs: Date.now() - asked, ...seen })
    }
  }
  receipt.copyWait = copyWait
  check('1. the page keeps a complete local copy (IndexedDB)', copy !== null, copy)
  receipt.copyAtOpen = copy
  receipt.copyAtOpenWaitMs = Date.now() - copyAsked
  // Without a copy the page reads the engine and nothing below is the incident: stop here.
  if (!copy) throw new Error('the page did not keep a local copy of the graph: the reproduction has no subject')

  // 2. Under the capacity, a write made elsewhere shows without a reload.
  await call('create_document', { graphId, documentId: 'doc-beta', title: 'Beta' })
  const beta = await rowsUntil(page, rows => has(rows, 'doc-beta'), SHOWS_WITHIN_MS)
  check('2. under the capacity: a document made elsewhere shows without a reload', beta.ok, { ms: beta.ms, rows: brief(beta.rows) })
  // Let the page's copy catch up with it, so the copy it keeps is as new as a copy can be.
  const caughtUpAsked = Date.now()
  let caughtUp = await localCopy(page)
  while ((caughtUp?.documents ?? 0) < 3 && Date.now() - caughtUpAsked < 120_000) {
    await sleep(500)
    caughtUp = await localCopy(page)
  }
  receipt.copyBeforeCapacity = caughtUp
  receipt.copyCaughtUpMs = Date.now() - caughtUpAsked
  check('2. under the capacity: the page\'s copy catches up with it', (caughtUp?.documents ?? 0) === 3, caughtUp)
  // Nothing is changing now: a page that goes on reading its tree or pulling the graph is in a loop.
  await sleep(4000)
  const quietFrom = await traffic(page)
  await sleep(6000)
  const quietTo = await traffic(page)
  check('2. with nothing changing, the page reads its tree no more and asks the cell (almost) nothing', quietTo.sidebarReads === quietFrom.sidebarReads && quietTo.mcp - quietFrom.mcp <= 4 && quietTo.workspaceSnapshots === quietFrom.workspaceSnapshots, { from: quietFrom, to: quietTo })
  receipt.quiet = { from: quietFrom, to: quietTo }

  // 3. The graph grows past what one pull carries: the engine refuses every pull from here on.
  // SIDEBAR_TRUTH_PROFILE=1 (Chromium): where the page's main thread goes from here until the whiteboard shows.
  const profiler = process.env.SIDEBAR_TRUTH_PROFILE === '1' && engineName === 'chromium' ? await context.newCDPSession(page) : null
  if (profiler) {
    await profiler.send('Profiler.enable')
    await profiler.send('Profiler.start')
  }
  await ballast('ballast-over-capacity.bin', 14)
  const verdict = await pullVerdict()
  check('3. the engine now refuses a complete copy (source_bundle_too_large)', verdict === 'source_bundle_too_large', verdict)
  await sleep(1500)

  // 4. The incident: writes made elsewhere while the page is open, on a graph past the capacity.
  const board = await call('whiteboard_create', { graphId, title: 'Proposed core' })
  const boardId = String(board.documentId ?? board.document_id ?? '')
  check('4. the engine made the whiteboard', boardId.length > 0, board)
  const shown = await rowsUntil(page, rows => has(rows, boardId), SHOWS_WITHIN_MS)
  check('4. past the capacity: a whiteboard made elsewhere shows without a reload', shown.ok, { ms: shown.ms, rows: brief(shown.rows) })
  if (profiler) {
    const { profile } = await profiler.send('Profiler.stop')
    const interval = (profile.endTime - profile.startTime) / Math.max(1, profile.samples?.length ?? 1) / 1000
    const self = new Map<string, number>()
    const byId = new Map(profile.nodes.map(node => [node.id, node]))
    for (const id of profile.samples ?? []) {
      const frame = byId.get(id)?.callFrame
      if (!frame) continue
      const name = `${frame.functionName || '(anonymous)'} ${frame.url.split('/').slice(-2).join('/').split('?')[0]}:${frame.lineNumber + 1}`
      self.set(name, (self.get(name) ?? 0) + interval)
    }
    receipt.profile = {
      totalMs: Math.round((profile.endTime - profile.startTime) / 1000),
      selfMs: [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, ms]) => `${Math.round(ms)} ${name}`),
    }
  }
  await shot('4-whiteboard-made-elsewhere')

  await call('rename', { graph_id: graphId, entity_type: 'document', entity_id: 'doc-alpha', new_name: 'Alpha (renamed)' })
  const renamed = await rowsUntil(page, rows => (labelOf(rows, 'doc-alpha') ?? '').includes('Alpha (renamed)'), SHOWS_WITHIN_MS)
  check('4. past the capacity: a rename made elsewhere shows', renamed.ok, { ms: renamed.ms, label: labelOf(renamed.rows, 'doc-alpha') })

  await call('create_folder', { graphId, folderId: 'fld-later', name: 'Later', section: 'documents' })
  const folder = await rowsUntil(page, rows => has(rows, 'fld-later'), SHOWS_WITHIN_MS)
  check('4. past the capacity: a folder made elsewhere shows', folder.ok, { ms: folder.ms })

  await call('move_documents', { graphId, documentIds: ['doc-gamma'], parentId: 'fld-parts' })
  // A collapsed folder draws no children: the document leaves the root level (or sits one level down).
  const moved = await rowsUntil(page, rows => !rows.some(row => row.id === 'doc-gamma' && row.level === 1), SHOWS_WITHIN_MS)
  check('4. past the capacity: a move made elsewhere shows (the document left the root)', moved.ok, { ms: moved.ms, rows: brief(moved.rows) })

  await call('delete_document', { graphId, documentId: 'doc-beta' })
  const trashed = await rowsUntil(page, rows => !has(rows, 'doc-beta'), SHOWS_WITHIN_MS)
  check('4. past the capacity: a trash made elsewhere shows', trashed.ok, { ms: trashed.ms })
  await shot('4-after-writes-elsewhere')
  receipt.copyAfterCapacity = await localCopy(page)

  // 4b. The page's own write on the same graph: made through the real dialog, it must show and reach the engine.
  const ownTitle = 'Written in the page'
  let ownMade = false
  try {
    const home = page.locator('mn-home-view')
    if (await home.locator('button.new-document').count() === 0) await page.locator('mn-top-bar [data-app-action="home"]').click()
    await home.locator('button.new-document').first().click({ timeout: 10_000 })
    const dialog = page.locator('mn-input-dialog')
    await dialog.locator('input.input').waitFor({ state: 'visible', timeout: 10_000 })
    await dialog.locator('input.input').fill(ownTitle)
    await dialog.locator('button.confirm-button').click()
    ownMade = true
  } catch (error) {
    check('4b. the page offers New Document', false, String(error).slice(0, 300))
  }
  if (ownMade) {
    const own = await rowsUntil(page, rows => rows.some(row => row.kind !== 'tag' && row.label.includes(ownTitle)), SHOWS_WITHIN_MS)
    check('4b. past the capacity: the page\'s own new document shows in its tree', own.ok, { ms: own.ms, rows: brief(own.rows) })
    await sleep(3000)
    const still = await treeRows(page)
    check('4b. and stays there', still.some(row => row.label.includes(ownTitle)), brief(still))
    const engineHas = JSON.stringify(await call('get_workspace', { graphId, depth: 4 })).includes(ownTitle)
    check('4b. and the engine has it', engineHas)
  }
  await shot('4b-own-write')

  // 5. A reload: sampled for 15 s from the moment the new document commits. Once the newer tree is shown, an older one must never replace it.
  const timeline: { readonly ms: number; readonly rendered: boolean; readonly board: boolean; readonly renamed: boolean; readonly beta: boolean; readonly rows: number }[] = []
  const reloadAsked = Date.now()
  navigating = true
  await page.goto(url, { waitUntil: 'commit', timeout: 300_000 })
  const reloadStarted = Date.now()
  setTimeout(() => { navigating = false }, 1000)
  receipt.reloadCommitMs = reloadStarted - reloadAsked
  while (Date.now() - reloadStarted < 15_000) {
    let rows: Row[] = []
    try { rows = await treeRows(page) } catch { /* the document is being replaced */ }
    timeline.push({
      ms: Date.now() - reloadStarted,
      rendered: has(rows, 'doc-alpha'),
      board: has(rows, boardId),
      renamed: (labelOf(rows, 'doc-alpha') ?? '').includes('Alpha (renamed)'),
      beta: has(rows, 'doc-beta'),
      rows: rows.length,
    })
    await sleep(20)
  }
  // The transitions only: what the tree showed, and when it changed.
  const transitions = timeline.filter((sample, index) => {
    const previous = timeline[index - 1]
    return !previous || previous.rendered !== sample.rendered || previous.board !== sample.board
      || previous.renamed !== sample.renamed || previous.beta !== sample.beta
  })
  receipt.reloadTransitions = transitions
  console.log('     reload transitions:', JSON.stringify(transitions))
  const firstNewer = timeline.findIndex(sample => sample.rendered && sample.board && sample.renamed && !sample.beta)
  const older = (sample: (typeof timeline)[number]): boolean => sample.rendered && (!sample.board || !sample.renamed || sample.beta)
  const regressed = firstNewer >= 0 ? timeline.slice(firstNewer).filter(older) : []
  const last = timeline[timeline.length - 1]
  check('5. after a reload the tree shows the engine\'s workspace', Boolean(last?.rendered && last.board && last.renamed && !last.beta), last)
  check('5. after a reload a newer tree is never replaced by an older one', firstNewer >= 0 && regressed.length === 0, {
    firstNewerAtMs: firstNewer >= 0 ? timeline[firstNewer]!.ms : null,
    olderAgainAtMs: regressed[0]?.ms ?? null,
    olderSamples: regressed.length,
  })
  const everOlder = timeline.filter(older)
  receipt.reloadOlderSamples = everOlder.length
  check('5. after a reload no older tree is drawn at all', everOlder.length === 0, { olderSamples: everOlder.length, firstAtMs: everOlder[0]?.ms ?? null })
  const reads = await page.evaluate(() => performance.getEntriesByName('shrubbery:sidebar.refresh').map(entry => ({
    atMs: Math.round(entry.startTime + entry.duration),
    tookMs: Math.round(entry.duration),
    source: String(((entry as PerformanceMeasure).detail as { source?: string } | null)?.source ?? ''),
    rows: Number(((entry as PerformanceMeasure).detail as { rows?: number } | null)?.rows ?? 0),
  })))
  receipt.reloadSidebarReads = reads
  console.log('     sidebar reads after the reload:', JSON.stringify(reads))
  const drew = reads.filter(read => read.source === 'workspace' || read.source === 'projection')
  check('5. after a reload every tree drawn was read from the workspace, none from the projection', drew.length > 0 && drew.every(read => read.source === 'workspace'), reads)
  await shot('5-after-reload')

  // 6. The engine's workspace is what it was told: nothing older was written over it.
  await sleep(2000)
  const workspace = JSON.stringify(await call('get_workspace', { graphId, depth: 4 }))
  check('6. the engine still has the whiteboard, the rename and the folder', workspace.includes(boardId) && workspace.includes('Alpha (renamed)') && workspace.includes('fld-later'))
  check('6. the engine still has the document trashed', !workspace.includes('"doc-beta"'))
  check('6. the engine still refuses a complete copy (the page did not shrink the graph)', await pullVerdict() === 'source_bundle_too_large')

  check('no page errors', pageErrors.length === 0, pageErrors)
} catch (error) {
  failed++
  console.log(`FAIL ${(error as Error).stack ?? error}`)
  receipt.error = String((error as Error).stack ?? error)
} finally {
  receipt.checks = checks
  receipt.failed = failed
  receipt.pageErrors = pageErrors
  receipt.navigationAborts = navigationAborts
  if (receiptPath) {
    mkdirSync(dirname(receiptPath), { recursive: true })
    writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`)
  }
  await browser?.close().catch(() => undefined)
  await server?.close().catch(() => undefined)
  if (loopbackPath && existsSync(loopbackPath)) unlinkSync(loopbackPath)
  if (previousLoopbackManifest === undefined) delete process.env.GARDEND_LOOPBACK_MANIFEST
  else process.env.GARDEND_LOOPBACK_MANIFEST = previousLoopbackManifest
  await cell?.kill().catch(() => undefined)
}
process.exit(failed ? 1 : 0)
