/**
 * centre-arrivals-gardend-browser.mts — what is on screen after one thing is opened on top of another, in the real shell
 * against a real gardend on a throwaway profile (no mocks). For every ordered pair of "arrivals" (LEAF-CONTRACT.md §4.2)
 * it loads a fresh page, performs the first, performs the second, and records the centre leaves, the right panel, the
 * sidebar's selected row and the URL's query. The record beside this file is TODAY's behaviour, bugs included: a
 * refactor of the shell has to leave it identical. It also records what the shell's context channels hold
 * (nucleus/context-channels.ts), and fails when `active-document` is not the document or board on screen.
 *
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism run test:centre-arrivals-gardend      compare a run with the record
 *   RECORD=1 ...                                                                      write the record
 *   ONLY=home,workflow>home ...      (compare only) the pairs whose first or second arrival, or `a>b` key, is named
 *   EXPLORE=1 ...                    print each arrival's snapshot and the controls on screen; touches no record
 *   SHOT_PAIRS='workflow>home' SHOTS_DIR=<dir> ...   also take a picture of those pairs
 *   WAYS=control ...                 one way only (below); default control,service
 *   CENTRE_ARRIVALS_PORT=5463 · WORKERS=3 (pages at once)
 *
 * Every pair is performed two ways, against one record: `control`, by the control or event a person's gesture reaches, and
 * `service`, by `navigation.open` (nucleus/shell-navigation.ts). The way through the service leaves out the sidebar's own
 * marks: a click marks its row in the tree itself, and nothing was clicked.
 *
 * Exit 1 on any difference from the record, when an arrival performed alone does not take, or when a channel and the
 * screen disagree.
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'
import { PNG } from 'pngjs'
import { createGraphAndSeedUxConfig, resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient, mcpText } from '../src/cell/loopback-mcp.js'
import type { NavigationRequest, ShellNavigation } from '@shrubbery/nucleus'

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, '..')
const recordPath = join(here, 'centre-arrivals.record.json')
const port = Number(process.env.CENTRE_ARRIVALS_PORT ?? 5463)
const G = 'centre-arrivals-proof'
const RECORD = !!process.env.RECORD
const EXPLORE = !!process.env.EXPLORE
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null
const shotPairs = new Set(process.env.SHOT_PAIRS?.split(',') ?? [])
const shotsDir = process.env.SHOTS_DIR
const ways = (process.env.WAYS ?? 'control,service').split(',') as Way[]
const workers = Math.max(1, Number(process.env.WORKERS ?? 3))
const require_ = createRequire(import.meta.url)
const seedPath = resolve(dirname(require_.resolve('@shrubbery/nucleus')), 'workspace/__generated__/garden-default.ux.nt')

if (RECORD && (only || !ways.includes('control'))) throw new Error('RECORD=1 writes the whole record: drop ONLY and WAYS')

// ── seed: one of each thing ─────────────────────────────────────────────────
interface Seeded { boardId: string; workflowId: string; objectIri: string }

async function seed(cell: GardendCell, mcp: LoopbackMcpClient): Promise<Seeded> {
  const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const result = await mcp.toolsCall(name, args)
    const text = mcpText(result)
    if ((result as { isError?: boolean }).isError) throw new Error(`seed ${name}: ${text.slice(0, 400)}`)
    try { return JSON.parse(text) as Record<string, unknown> } catch { return { text } }
  }
  const upload = async (artifactId: string, filename: string, type: string, bytes: Uint8Array): Promise<void> => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(bytes)], { type }), filename)
    form.append('artifactId', artifactId)
    const response = await fetch(`${cell.apiUrl}/artifacts/${G}/files`, {
      method: 'POST', headers: { Authorization: `Bearer ${cell.token}`, Origin: 'http://127.0.0.1' }, body: form,
    })
    if (!response.ok) throw new Error(`seed upload ${filename}: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`)
  }
  const idOf = (result: Record<string, unknown>, what: string): string => {
    const id = /"documentId"\s*:\s*"([^"]+)"/.exec(JSON.stringify(result).replace(/\\"/g, '"'))?.[1]
    if (!id) throw new Error(`seed ${what}: no documentId in ${JSON.stringify(result).slice(0, 300)}`)
    return id
  }

  await call('create_folder', { graphId: G, folderId: 'fld-field', name: 'Field notes', section: 'documents' })
  await call('create_document', { graphId: G, documentId: 'doc-marsh', title: 'The salt marsh' })
  await call('write_document', {
    graphId: G, documentId: 'doc-marsh',
    content: `<heading level="1">The salt marsh</heading><paragraph data-tags='["tides"]'>Read the tide gauge first. <tagChip name="tides"/></paragraph>`,
  })
  const boardId = idOf(await call('whiteboard_create', { graphId: G, title: 'Creek food web' }), 'board')
  await call('whiteboard_apply', { graphId: G, documentId: boardId, moves: [{ op: 'add', ref: 'grass', shape: 'box', text: 'Cordgrass' }] })
  const workflowId = idOf(await call('workflow_plan_create', { graphId: G, title: 'Survey the creek' }), 'workflow')

  const png = new PNG({ width: 32, height: 32 })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([40, 110, 80, 255], i)
  await upload('art-heron', 'heron.png', 'image/png', PNG.sync.write(png))
  await upload('zot-TIDES001', 'tide-tables.pdf', 'application/pdf', new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'))

  // The graph is checkpointed into source authority before the object writes (card-object-browser-harness.mts).
  await call('source_pull', { graphId: G })
  await mcp.callTool('emporium_write', {
    graph_id: G, vocab: 'emporium-bookmark',
    records: [{ kind: 'Bookmark', clientRef: 'arrivals-bookmark', url: 'https://shrubbery.test/tides', title: 'Tide gauge handbook' }],
  })
  const found = await call('sparql_query', { graphId: G, query: 'SELECT ?s WHERE { GRAPH ?g { ?s a ?c . FILTER(STRENDS(STR(?c), "Bookmark")) } }' })
  const objectIri = (found as { results?: { bindings?: { s?: { value?: string } }[] } }).results?.bindings?.[0]?.s?.value
  if (!objectIri) throw new Error(`seed object: no Bookmark subject in ${JSON.stringify(found).slice(0, 400)}`)

  // One real current-state contest (contested-surface-gardend.mts), so the bottom bar offers its Contested badge.
  const { graphIncarnation } = await mcp.callTool('source_pull', { graphId: G }) as { graphIncarnation: string }
  for (const [operationId, title, clientId, causalOrder] of [['claim-a', 'Claim A', 'device-a', 1], ['claim-b', 'Claim B', 'device-b', 2]] as const) {
    await mcp.callTool('source_push', {
      graphId: G, graphIncarnation,
      operations: [{
        kind: 'currentState', operationId, vocab: 'emporium-bookmark', class: 'Bookmark', objectId: 'contested-bookmark', baseVersion: 'root',
        record: { kind: 'Bookmark', url: 'https://shrubbery.test/contested', title }, clientId, causalOrder,
      }],
    })
  }
  return { boardId, workflowId, objectIri }
}

// ── arrivals ────────────────────────────────────────────────────────────────
/** Thrown when the page offers no way to perform an arrival; the pair is recorded as unreachable with this reason. */
class Unreachable extends Error {}

type Way = 'control' | 'service'
interface Arrival {
  /** How it is performed: written into the record. */
  readonly via: string
  /** A centre leaf or element that must be on screen after performing it alone. */
  readonly takes: (snapshot: Snapshot) => boolean
  readonly perform: (page: Page) => Promise<void>
  /** The same arrival, asked of the shell's navigation service. */
  readonly request: NavigationRequest
}

async function press(page: Page, selector: string, what: string, options: { button?: 'right' } = {}): Promise<void> {
  const target = page.locator(selector).first()
  try {
    await target.waitFor({ state: 'visible', timeout: 8_000 })
    await target.click({ ...options, timeout: 8_000 })
  } catch (error) {
    throw new Unreachable(`${what}: ${String(error).split('\n')[0]!.slice(0, 160)}`)
  }
}
/** Open it through the service, as code in the page would. A refusal is a failure of the run, never a recorded result. */
async function openByService(page: Page, request: NavigationRequest): Promise<void> {
  const outcome = await page.evaluate(
    asked => (window as unknown as { __shrubberyShell: { navigation: ShellNavigation } }).__shrubberyShell.navigation.open(asked),
    request,
  )
  if (outcome.status !== 'opened') throw new Error(`navigation refused ${JSON.stringify(request.target)}: ${outcome.reason}`)
}
const sidebarRow = (id: string) => `mn-sidebar-panel [role="treeitem"][data-node-id="${id}"]`

function arrivals(s: Seeded): Record<string, Arrival> {
  const leafIs = (id: string) => (snapshot: Snapshot): boolean => snapshot.centre.some(leaf => leaf.leaf === id)
  const place = (name: 'home' | 'files' | 'contested' | 'parked-work', itemId?: string): NavigationRequest =>
    ({ target: { kind: 'place', place: name, graphId: G, ...(itemId ? { itemId } : {}) } })
  const clickRow = (id: string, request: NavigationRequest, takes: Arrival['takes']): Arrival => ({
    via: 'click: sidebar row', takes, request, perform: page => press(page, sidebarRow(id), `sidebar row ${id}`),
  })
  return {
    document: clickRow('doc-marsh', { target: { kind: 'document', graphId: G, documentId: 'doc-marsh' } }, snapshot => snapshot.centre.some(leaf => leaf.shows.includes('The salt marsh'))),
    board: clickRow(s.boardId, { target: { kind: 'document', graphId: G, documentId: s.boardId } }, leafIs('workspace-center-whiteboard')),
    workflow: clickRow(s.workflowId, {
      target: { kind: 'document', graphId: G, documentId: s.workflowId }, view: { faceId: 'garden.workflow-plan' },
    }, leafIs('workspace-center-workflow-plan')),
    object: {
      via: 'event: sh-object-view-intent open-object',
      takes: leafIs('workspace-center-object-page'),
      request: { target: { kind: 'graph', graphId: G, subjectIri: s.objectIri } },
      perform: page => page.evaluate(([iri, graphId]) => {
        document.dispatchEvent(new CustomEvent('sh-object-view-intent', { detail: { intent: { kind: 'open-object', iri, graphId } } }))
      }, [s.objectIri, G] as const),
    },
    tag: clickRow('tag:tides', { target: { kind: 'tag', graphId: G, tagName: 'tides' } }, leafIs('workspace-center-tag-lens')),
    zotero: clickRow('zot-TIDES001', { target: { kind: 'artifact', graphId: G, artifactId: 'zot-TIDES001' } }, leafIs('workspace-center-zotero')),
    artifact: {
      via: 'click: sidebar row menu "Open Artifact"',
      takes: leafIs('workspace-center-artifact'),
      // The file as the menu's command describes it, which is less than the sidebar's row knows (no file type).
      request: {
        target: { kind: 'artifact', graphId: G, artifactId: 'art-heron' },
        view: {
          faceId: 'garden.artifact',
          params: { node: { id: 'art-heron', label: 'heron.png', kind: 'artifact', mimeType: 'image/png', status: 'ready', ingestedDocumentId: null } },
        },
      },
      perform: async page => {
        await press(page, sidebarRow('art-heron'), 'sidebar row art-heron', { button: 'right' })
        await press(page, 'mn-context-menu button[data-menu-item-id="artifact.open"]', 'menu item artifact.open')
      },
    },
    file: clickRow('art-heron', place('files', 'art-heron'), leafIs('workspace-center-files')),
    files: {
      via: 'click: sidebar "open Files" action',
      takes: leafIs('workspace-center-files'),
      request: place('files'),
      perform: page => press(page, 'mn-sidebar-panel [data-action-id="open-files"]', 'open-files action'),
    },
    contested: {
      via: 'click: bottom bar local copy status, then its Contested badge',
      takes: leafIs('workspace-center-contested-table'),
      request: place('contested'),
      perform: async page => {
        await press(page, 'mn-bottom-bar button[data-source-indicator][data-state="contested"]', 'local copy status')
        await press(page, 'mn-bottom-bar mn-badge[data-source-badge="contested"]', 'contested badge')
      },
    },
    parked: {
      // No badge exists without parked work, which takes a deleted-and-recreated graph to make.
      via: 'event: mn-source-badge-activate parked',
      takes: leafIs('workspace-center-parked-work'),
      request: place('parked-work'),
      perform: async page => {
        await page.locator('mn-bottom-bar').first().evaluate(element => {
          element.dispatchEvent(new CustomEvent('mn-source-badge-activate', { bubbles: true, composed: true, detail: { kind: 'parked' } }))
        })
      },
    },
    home: {
      via: 'click: top bar Home',
      takes: snapshot => snapshot.centre.some(leaf => /home/.test(leaf.leaf) || leaf.faces.some(face => /home/.test(face))),
      request: place('home'),
      perform: page => press(page, 'mn-top-bar [data-app-action="home"]', 'Home button'),
    },
  }
}

// ── the screen ──────────────────────────────────────────────────────────────
interface Leaf { leaf: string; faces: string[]; shows: string }
interface Snapshot {
  centre: Leaf[]
  rightPanel: { tab: string[]; leaves: string[] }
  sidebarSelected: string[]
  query: Record<string, string>
}

/** What the shell's channels hold (`window.__shrubberyShell`, development only). */
interface Channels { activeDocument: { graphId: string; documentId: string } | null; selection: Record<string, unknown> | null }

function readChannels(): Channels {
  const { context } = (window as unknown as { __shrubberyShell: { context: { get(channel: string): unknown } } }).__shrubberyShell
  return { activeDocument: context.get('active-document') as Channels['activeDocument'], selection: context.get('selection') as Channels['selection'] }
}

/** How `active-document` disagrees with the screen, or null. */
function disagreement(screen: Snapshot, { activeDocument }: Channels): string | null {
  const named = activeDocument?.documentId ?? null
  if (activeDocument && activeDocument.graphId !== G) return `active-document names the graph ${activeDocument.graphId}`
  // Contested and Parked work are drawn over whatever is open, which only the sidebar still marks.
  if (screen.centre.some(leaf => /contested|parked-work/.test(leaf.leaf))) {
    return named === null || screen.sidebarSelected.includes(named) ? null : `active-document is ${named}, which the sidebar does not mark`
  }
  // The seed's one text document; an open board is in the URL, and stays there while it waits beneath an object page.
  const shown = screen.centre.some(leaf => leaf.leaf === 'center-primary') ? 'doc-marsh' : screen.query.wb ?? null
  return named === shown ? null : `active-document is ${named}, the screen shows ${shown}`
}

/** Runs in the page. No named inner function survives tsx without `__name`, which the init script provides. */
function readScreen(): Snapshot {
  const all = (from: Element | Document | ShadowRoot): Element[] => {
    const out: Element[] = []
    const stack: (Element | Document | ShadowRoot)[] = [from]
    while (stack.length) {
      const node = stack.pop()!
      if (node instanceof Element && node.shadowRoot) stack.push(node.shadowRoot)
      const children = Array.from(node.children)
      for (let i = children.length - 1; i >= 0; i--) { out.push(children[i]!); stack.push(children[i]!) }
    }
    return out
  }
  const visible = (element: Element): boolean => {
    const box = element.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'
  }
  const everything = all(document)
  const surface = everything.find(element => element.tagName === 'SH-WORKSPACE-SURFACE')
  const wrappers = surface ? all(surface).filter(element => element.hasAttribute('data-layout-node-id')) : []
  const inRight = (id: string): boolean => id.startsWith('workspace-panel:right') || id.startsWith('workspace-right')
  const isLeaf = (element: Element): boolean => !all(element).some(inner => inner.hasAttribute('data-layout-node-id'))
  const centre: Leaf[] = []
  const right: string[] = []
  for (const wrapper of wrappers) {
    const id = wrapper.getAttribute('data-layout-node-id')!
    if (!isLeaf(wrapper) || !visible(wrapper)) continue
    if (inRight(id)) {
      const inner = all(wrapper).find(element => /^(MN|SH)-/.test(element.tagName) && visible(element))
      right.push(`${id} ${inner?.tagName.toLowerCase() ?? ''}`.trim())
      continue
    }
    if (!/cent(er|re)/.test(id) || id.startsWith('workspace-spine:')) continue
    const inside = [wrapper, ...all(wrapper)]
    const faces = [...new Set(inside.filter(element => /^(MN|SH)-/.test(element.tagName) && visible(element)).map(element => element.tagName.toLowerCase()))]
    // What tells two leaves of one kind apart: its first visible heading, or the document's own.
    const heading = inside.find(element => /^(H1|H2)$/.test(element.tagName) && visible(element) && element.textContent!.trim())
    centre.push({ leaf: id, faces: faces.slice(0, 3), shows: (heading?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) })
  }
  const tab = everything
    .filter(element => element.matches('sh-pane-tabs[data-pane="right"]'))
    .flatMap(tabs => all(tabs).filter(element => element.getAttribute('aria-selected') === 'true' && visible(element)).map(element => element.getAttribute('data-tab') ?? ''))
  const sidebarSelected = everything
    .filter(element => element.tagName === 'MN-SIDEBAR-PANEL')
    .flatMap(panel => all(panel).filter(element => element.getAttribute('role') === 'treeitem' && element.getAttribute('aria-selected') === 'true').map(element => element.getAttribute('data-node-id') ?? ''))
  return {
    centre: centre.sort((a, b) => a.leaf.localeCompare(b.leaf)),
    rightPanel: { tab, leaves: right.sort() },
    sidebarSelected: sidebarSelected.sort(),
    query: Object.fromEntries(new URLSearchParams(location.search)),
  }
}

/** The page's requests still unanswered. One older than ten seconds is a long poll, not an arrival loading. */
const pending = new WeakMap<Page, Map<object, number>>()

/** The screen once it has stopped changing: the same reading, with nothing in flight, for `quietMs`, after `minMs`. */
async function settled(page: Page, minMs = 1_200, quietMs = 1_500, maxMs = 45_000): Promise<{ snapshot: Snapshot; channels: Channels; still: boolean }> {
  const started = Date.now()
  let last = ''
  let since = Date.now()
  for (;;) {
    const snapshot = await page.evaluate(readScreen)
    const channels = await page.evaluate(readChannels)
    const text = JSON.stringify([snapshot, channels])
    const loading = [...pending.get(page)!.values()].some(at => Date.now() - at < 10_000)
    if (text !== last || loading) { last = text; since = Date.now() }
    const now = Date.now()
    if (now - started >= minMs && now - since >= quietMs) return { snapshot, channels, still: true }
    if (now - started >= maxMs) return { snapshot, channels, still: false }
    await page.waitForTimeout(150)
  }
}

/** Generated ids become stable names, keys are sorted. */
function stable(value: unknown, seeded: Seeded): unknown {
  const text = (raw: string): string => raw
    .split(seeded.boardId).join('<board>')
    .split(seeded.workflowId).join('<workflow>')
    .split(seeded.objectIri).join('<object>')
    .split(encodeURIComponent(seeded.objectIri)).join('<object>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
  if (typeof value === 'string') return text(value)
  if (Array.isArray(value)) return value.map(item => stable(item, seeded))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), stable(item, seeded)] as const).sort(([a], [b]) => a.localeCompare(b)))
  }
  return value
}

// ── run ─────────────────────────────────────────────────────────────────────
type Result = { screen: Snapshot; channels: Channels } | { unreachable: string }

let cell: GardendCell | null = null
let server: ViteDevServer | null = null
let browser: Browser | null = null
let failed = false
const began = Date.now()

async function freshPage(rows: readonly string[]): Promise<Page> {
  const context = await browser!.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
  const page = await context.newPage()
  const inFlight = new Map<object, number>()
  pending.set(page, inFlight)
  page.on('request', request => inFlight.set(request, Date.now()))
  page.on('requestfinished', request => inFlight.delete(request))
  page.on('requestfailed', request => inFlight.delete(request))
  await page.addInitScript('window.__name = (f) => f')
  await page.goto(`http://127.0.0.1:${port}/g/${G}`, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  // Ready when the tree is read and the contest has reached the bottom bar. A row that never shows is left to its arrival.
  for (const id of rows) await page.locator(sidebarRow(id)).first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {})
  await page.locator('mn-bottom-bar button[data-source-indicator][data-state="contested"]').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})
  await settled(page, 500, 1_000)
  return page
}

async function main(): Promise<void> {
  const bin = resolveGardendBin()
  if (!existsSync(bin)) throw new Error(`no gardend at ${bin}`)
  cell = await spawnGardend({ bin, readyTimeoutMs: 45_000, env: { GARDEN_NO_UPDATE_CHECK: '1' } })
  const manifest = join(cell.profileDir, 'centre-arrivals-loopback.json')
  process.env.GARDEND_LOOPBACK_MANIFEST = manifest
  process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS = '30000'
  await createGraphAndSeedUxConfig(cell, G, readFileSync(seedPath, 'utf8'))
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  const seeded = await seed(cell, mcp)
  writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: G }))
  server = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({ headless: process.env.SHRUBBERY_HEADED !== '1' })

  const table = arrivals(seeded)
  const names = Object.keys(table)
  const rows = ['doc-marsh', seeded.boardId, seeded.workflowId, 'tag:tides', 'zot-TIDES001', 'art-heron']
  // The first load also builds the dev server's bundle; do it once, unmeasured.
  await (await freshPage(rows)).context().close()

  if (EXPLORE) {
    for (const name of names.filter(n => !only || only.has(n))) {
      const page = await freshPage(rows)
      try {
        await table[name]!.perform(page)
        console.log(name, JSON.stringify((await settled(page)).snapshot))
      } catch (error) { console.log(name, 'FAILED', String(error)) }
      if (shotsDir) await page.screenshot({ path: join(shotsDir, `explore-${name}.png`) })
      console.log(await page.evaluate(() => {
        const out: string[] = []
        const stack: (Document | ShadowRoot)[] = [document]
        while (stack.length) for (const el of Array.from(stack.pop()!.querySelectorAll<HTMLElement>('*'))) {
          if (el.shadowRoot) stack.push(el.shadowRoot)
          if (el.matches('button,[role=treeitem]') && el.getBoundingClientRect().width > 0) out.push(`${el.getAttribute('aria-label') || el.title || el.textContent!.trim().slice(0, 30)} {${[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => `${a.name}=${a.value}`).join(' ')}}`)
        }
        return out.join(' | ')
      }))
      await page.context().close()
    }
    return
  }

  const record = !RECORD && existsSync(recordPath)
    ? JSON.parse(readFileSync(recordPath, 'utf8')) as { alone: Record<string, unknown>; pairs: Record<string, unknown> }
    : null
  if (!RECORD && !record) throw new Error(`no record at ${recordPath}: run once with RECORD=1`)

  const disagreeing: string[] = []
  /** Perform the steps on a fresh page. The reason is the first step that could not be performed. */
  const run = async (steps: readonly string[], shot: string | null, way: Way = 'control'): Promise<Result> => {
    const page = await freshPage(rows)
    try {
      for (const [index, name] of steps.entries()) {
        try {
          await (way === 'service' ? openByService(page, table[name]!.request) : table[name]!.perform(page))
        } catch (error) {
          if (!(error instanceof Unreachable)) throw error
          return { unreachable: `${index === steps.length - 1 ? 'second' : 'first'} (${name}): ${error.message}` }
        }
        const { snapshot, channels, still } = await settled(page)
        const wrong = disagreement(snapshot, channels)
        if (wrong) disagreeing.push(`${steps.slice(0, index + 1).join('>')}: ${wrong}`)
        if (!still) return { unreachable: `the screen did not stop changing after ${name}` }
        if (index < steps.length - 1 && !table[name]!.takes(snapshot)) return { unreachable: `first (${name}) did not take` }
        if (index === steps.length - 1) {
          if (shot && shotsDir) { mkdirSync(shotsDir, { recursive: true }); await page.screenshot({ path: join(shotsDir, `${shot}.png`) }) }
          return { screen: snapshot, channels }
        }
      }
      throw new Error('no steps')
    } finally {
      await page.context().close()
    }
  }

  const alone: Record<string, unknown> = {}
  const pairs: Record<string, unknown> = {}
  const differing: string[] = []
  const compare = (kind: 'alone' | 'pairs', key: string, value: unknown): void => {
    if (!record) return
    const was = JSON.stringify(record[kind][key])
    const is = JSON.stringify(value)
    if (was !== is) {
      differing.push(key)
      console.log(`DIFF ${kind} ${key}\n  record: ${was}\n  now:    ${is}`)
    }
  }
  const wanted = (a: string, b?: string): boolean => !only || only.has(a) || (b !== undefined && (only.has(b) || only.has(`${a}>${b}`)))

  /** A few pages at a time: each has its own storage, and the cell and the dev server are only read. */
  const pooled = async <T,>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> => {
    let next = 0
    await Promise.all(Array.from({ length: workers }, async () => { while (next < items.length) await work(items[next++]!) }))
  }
  /** What the two ways share: everything but how it was performed, and the marks a click leaves in the tree. */
  const withoutMarks = (value: unknown): unknown => {
    const { via: _, screen, ...rest } = value as { via?: string; screen?: Snapshot }
    if (!screen) return rest
    const { sidebarSelected: __, ...seen } = screen
    return { ...rest, screen: seen }
  }
  if (ways.includes('control')) await pooled(names.filter(name => wanted(name) || names.some(b => wanted(name, b))), async name => {
    const result = await run([name], null)
    const took = 'screen' in result && table[name]!.takes(result.screen)
    if (!took) { failed = true; console.log(`FAIL ${name} alone did not take: ${JSON.stringify(result)}`) }
    alone[name] = stable({ via: table[name]!.via, ...result }, seeded)
    compare('alone', name, alone[name])
    console.log(`alone ${name} ${took ? 'ok' : 'FAIL'}`)
  })
  let count = 0
  const wantedPairs = names.flatMap(first => names.filter(second => wanted(first, second)).map(second => [first, second] as const))
  if (ways.includes('control')) await pooled(wantedPairs, async ([first, second]) => {
    const key = `${first}>${second}`
    const result = await run([first, second], shotPairs.has(key) ? `${first}-then-${second}` : null)
    pairs[key] = stable(result, seeded)
    compare('pairs', key, pairs[key])
    if (++count % 12 === 0) console.log(`${count}/${wantedPairs.length} pairs, ${Math.round((Date.now() - began) / 1000)} s`)
  })
  // The service way has no record of its own: it is held to the control way's.
  let byService = 0
  if (ways.includes('service')) await pooled(wantedPairs, async ([first, second]) => {
    const key = `${first}>${second}`
    const result = withoutMarks(stable(await run([first, second], null, 'service'), seeded))
    const expected = withoutMarks(record ? record.pairs[key] : pairs[key])
    if (JSON.stringify(result) !== JSON.stringify(expected)) {
      differing.push(`${key} by service`)
      console.log(`DIFF pairs ${key} by service\n  record: ${JSON.stringify(expected)}\n  now:    ${JSON.stringify(result)}`)
    }
    if (++byService % 12 === 0) console.log(`${byService}/${wantedPairs.length} pairs by service, ${Math.round((Date.now() - began) / 1000)} s`)
  })
  if (record && !only && ways.includes('control')) {
    for (const key of Object.keys(record.pairs)) if (!(key in pairs)) differing.push(`${key} (gone)`)
  }

  differing.sort()
  const unreachable = Object.entries(pairs as Record<string, { unreachable?: string }>).filter(([, value]) => value.unreachable).sort(([a], [b]) => a.localeCompare(b))
  console.log(`${count} pairs: ${count - unreachable.length} reached, ${unreachable.length} unreachable`)
  for (const [key, value] of unreachable) console.log(`  unreachable ${key}: ${value.unreachable}`)
  if (disagreeing.length) { failed = true; console.log(`FAIL channel and screen disagree:\n  ${[...new Set(disagreeing)].sort().join('\n  ')}`) }
  else console.log('ok: active-document is what the screen shows, after every arrival')
  if (RECORD) {
    writeFileSync(recordPath, `${JSON.stringify(stable({ alone, pairs }, seeded), null, 2)}\n`)
    console.log(`wrote ${recordPath}`)
  }
  if (differing.length) { failed = true; console.log(`FAIL ${differing.length} differ from the record: ${differing.join(', ')}`) }
  else if (!RECORD) console.log(`ok: identical to the record (${count} pairs by control, ${byService} by service)`)
}

try {
  await main()
} catch (error) {
  failed = true
  console.log(`FAIL ${(error as Error).stack ?? error}`)
} finally {
  // The casts undo TypeScript's narrowing: all three are assigned inside main().
  await (browser as Browser | null)?.close().catch(() => undefined)
  await (server as ViteDevServer | null)?.close().catch(() => undefined)
  await (cell as GardendCell | null)?.kill().catch(() => undefined)
  console.log(`${Math.round((Date.now() - began) / 1000)} s`)
}
process.exit(failed ? 1 : 0)
