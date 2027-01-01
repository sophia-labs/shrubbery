/**
 * design-council-shots.mts — screenshots of the real shell against a real gardend on a fresh temp profile, seeded with a
 * small invented research notebook (the natural history of a salt marsh). Writes NN-slug.png into SHOTS_DIR.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism exec tsx scripts/design-council-shots.mts
 *   ONLY=02,05 (shot groups) · EXPLORE=1 (dump visible controls instead) · SHOTS_DIR=<dir> · DC_PORT=5347
 *   ONLY=proof takes a file, a document and Settings, light and dark, and uploads two files to the notebook.
 *     PROOF_SKINS=default,garden: `default` stores no skin, so the page wears what a new reader gets.
 *     PROOF_STATES=1 adds hover, focus, menu, comments, wires, graph, chat turns (one with a tool call, one with code), the Files grid and list, a split, the sidebar closed, two dialogs,
 *     a popover and three more settings sections.
 *     PROOF_CONTRAST=1 takes every screen for a reader who asks for more contrast.
 *     PROOF_AUDIT=1 prints what each screen paints. PROOF_CHECK=1 audits and FAILS on text under WCAG AA:
 *     `pnpm -C apps/organism test:painted-contrast`.
 *   SERVE=1 takes no pictures: it seeds the notebook, serves the shell with live reload and stays up until Ctrl-C.
 */
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium, type Browser, type Page } from 'playwright'
import { createServer } from 'vite'
import { PNG } from 'pngjs'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.DC_PORT ?? 5347)
const outDir = process.env.SHOTS_DIR ?? join(tmpdir(), 'design-council-shots')
if (!process.env.SERVE) mkdirSync(outDir, { recursive: true })
const G = 'marsh-notebook'
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null
const notes: string[] = []

let cell: GardendCell | null = null
let server: Awaited<ReturnType<typeof createServer>> | null = null
let browser: Browser | null = null

// ── seed ────────────────────────────────────────────────────────────────────
const wl = (id: string, label: string) => `<wikilink targetDocId="${id}" label="${label}"/>`
const tag = (n: string) => `<tagChip name="${n}"/>`
/** The bodies below are written as HTML for legibility and sent as TipTap XML, which keeps wiki links and tags. */
/** A paragraph's tags are its `data-tags`, which the editor would only write once it had opened the document. */
const tagged = (h: string) => h.replace(/<p>([\s\S]*?)<\/p>/g, (whole, body: string) => {
  const names = [...body.matchAll(/<tagChip name="([^"]+)"\/>/g)].map(m => m[1])
  return names.length ? `<p data-tags='${JSON.stringify(names)}'>${body}</p>` : whole
})
const xml = (h: string) => tagged(h)
  .replace(/<pre><code class="language-(\w+)">([\s\S]*?)<\/code><\/pre>/g, '<codeBlock language="$1">$2</codeBlock>')
  .replace(/<h([1-3])>([\s\S]*?)<\/h\1>/g, '<heading level="$1">$2</heading>')
  .replace(/<p( data-tags='[^']*')?>/g, '<paragraph$1>').replace(/<\/p>/g, '</paragraph>').replace(/<(\/?)ul>/g, '<$1bulletList>').replace(/<(\/?)ol>/g, '<$1orderedList>')
  .replace(/<(\/?)li>/g, '<$1listItem>').replace(/<\/?tbody>/g, '').replace(/<(\/?)tr>/g, '<$1tableRow>')
  .replace(/<(\/?)th>/g, '<$1tableHeader>').replace(/<(\/?)td>/g, '<$1tableCell>')

const folders = [['field', 'Field notes'], ['species', 'Species accounts'], ['methods', 'Methods'], ['drafts', 'Drafts']] as const

const LONG = [
  '<h1>The Salt Marsh Through a Year</h1>',
  `<p>A salt marsh is a meadow that the sea visits twice a day. What grows here has to tolerate flooding, salt in the root zone, and soil with almost no oxygen. These notes follow one tidal creek from the upland edge to the open mudflat. ${tag('overview')} ${tag('ecology')}</p>`,
  '<h2>Zonation</h2>',
  `<p>The plants sort themselves into bands by how long each patch stays under water. The method for measuring this is in ${wl('transect', 'Transect protocol')}, and the dominant grass has its own page at ${wl('cordgrass', 'Smooth cordgrass')}.</p>`,
  '<blockquote><p>Walk from the mud toward the trees and you are walking, centimetre by centimetre, out of the tide.</p></blockquote>',
  '<h3>Low marsh</h3>',
  '<p>Flooded on nearly every tide. Cordgrass stands alone here, moving oxygen down through hollow tissue to its roots.</p>',
  '<ul><li><p>Ribbed mussels wedge between stems and bind the sediment.</p></li><li><p>Fiddler crabs open burrows that let air into the mud.</p></li><li><p>Periwinkles graze fungus off the standing leaves.</p></li></ul>',
  '<h3>High marsh</h3>',
  `<p>Flooded only on spring tides. Evaporation leaves salt behind, and salt pannes form where nothing but ${wl('glasswort', 'Glasswort')} will grow.</p>`,
  '<h2>A season of observations</h2>',
  '<p>Visits were made at low water. The order of work on each visit:</p>',
  '<ol><li><p>Read the tide gauge and note the wind.</p></li><li><p>Walk the transect from stake one to stake nine.</p></li><li><p>Count crab burrows in each quadrat.</p></li><li><p>Sample porewater salinity at two depths.</p></li></ol>',
  '<table><tbody><tr><th><p>Zone</p></th><th><p>Flooding</p></th><th><p>Porewater salinity</p></th><th><p>Dominant plant</p></th></tr><tr><td><p>Low marsh</p></td><td><p>Daily</p></td><td><p>28 ppt</p></td><td><p>Smooth cordgrass</p></td></tr><tr><td><p>High marsh</p></td><td><p>Spring tides</p></td><td><p>36 ppt</p></td><td><p>Saltmeadow hay</p></td></tr><tr><td><p>Panne</p></td><td><p>Irregular</p></td><td><p>58 ppt</p></td><td><p>Glasswort</p></td></tr></tbody></table>',
  '<h2>Reducing the burrow counts</h2>',
  '<p>Counts are converted to a density per square metre before comparing zones.</p>',
  '<pre><code class="language-python">QUADRAT_M2 = 0.25\n\ndef density(counts):\n    """Mean burrows per square metre."""\n    return sum(counts) / (len(counts) * QUADRAT_M2)</code></pre>',
  `<p>Open questions are collected in ${wl('questions', 'Open questions')}. ${tag('todo')} ${tag('tides')}</p>`,
].join('')

const docs: [string, string, string | null, string][] = [
  ['year', 'The Salt Marsh Through a Year', null, LONG],
  ['questions', 'Open questions', null, `<p>Does snail grazing change how much cordgrass survives a dry summer? ${tag('todo')}</p><p>Why did the pannes near stake seven widen between June and August?</p>`],
  ['log-april', 'April: first walk', 'field', `<p>Last year\u2019s stems are still standing, grey and hollow. New shoots are a finger long. ${tag('spring')}</p>`],
  ['log-june', 'June: burrow counts', 'field', `<p>Burrows are densest along the creek bank. See ${wl('fiddler', 'Fiddler crab')}. ${tag('tides')}</p>`],
  ['log-october', 'October: the turn', 'field', `<p>The grass has gone gold and is beginning to lodge. Wrack piles along the upland edge. ${tag('autumn')}</p>`],
  ['cordgrass', 'Smooth cordgrass', 'species', `<p>Spartina alterniflora excretes salt through glands on the leaf; on dry mornings the crystals are visible. ${tag('plants')}</p>`],
  ['glasswort', 'Glasswort', 'species', `<p>A succulent annual of the pannes that turns red in autumn. ${tag('plants')}</p>`],
  ['fiddler', 'Fiddler crab', 'species', `<p>The male carries one very large claw and waves it at the mouth of his burrow. ${tag('animals')}</p>`],
  ['mussel', 'Ribbed mussel', 'species', `<p>A filter feeder that lives half buried among cordgrass roots. ${tag('animals')}</p>`],
  ['transect', 'Transect protocol', 'methods', `<p>Nine stakes at ten metre intervals, from the upland edge to the creek. A quarter square metre quadrat is laid on the north side of each. ${tag('methods')}</p>`],
  ['salinity', 'Measuring porewater salinity', 'methods', `<p>Draw water from 5 and 15 centimetres with a sipper and read it with a refractometer. ${tag('methods')}</p>`],
  ['essay', 'Essay: land that breathes', 'drafts', '<p>The marsh fills and empties like a slow lung.</p>'],
]

async function call(mcp: LoopbackMcpClient, name: string, args: Record<string, unknown>): Promise<unknown> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await mcp.toolsCall(name, args)
      if ((r as { isError?: boolean })?.isError) throw new Error(JSON.stringify(r).slice(0, 400))
      return r
    } catch (e) {
      if (attempt === 1) notes.push(`seed ${name} failed: ${String(e).slice(0, 400)}`)
    }
  }
  return null
}

let boardId: string | null = null
async function seed(mcp: LoopbackMcpClient): Promise<void> {
  await call(mcp, 'create_graph', { graph_id: G, title: 'Marsh notebook' })
  for (const [id, name] of folders) await call(mcp, 'create_folder', { graphId: G, folderId: id, name })
  await call(mcp, 'create_folder', { graphId: G, folderId: 'empty', name: 'Winter (not started)' })
  for (const [id, title, parentId] of docs) await call(mcp, 'create_document', { graphId: G, documentId: id, title, ...(parentId ? { parentId } : {}) })
  for (const [id, , , body] of docs) await call(mcp, 'write_document', { graphId: G, documentId: id, content: xml(body) })
  await call(mcp, 'create_document', { graphId: G, documentId: 'blank', title: 'Untitled note', parentId: 'drafts' })
  await call(mcp, 'create_wires', { graphId: G, wires: [
    { sourceDocumentId: 'year', targetDocumentId: 'cordgrass', predicate: 'references' },
    { sourceDocumentId: 'year', targetDocumentId: 'transect', predicate: 'relatedTo' },
    { sourceDocumentId: 'year', targetDocumentId: 'glasswort', predicate: 'references' },
    { sourceDocumentId: 'log-june', targetDocumentId: 'year', predicate: 'supports' },
    { sourceDocumentId: 'fiddler', targetDocumentId: 'year', predicate: 'relatedTo' },
    { sourceDocumentId: 'mussel', targetDocumentId: 'cordgrass', predicate: 'supports' },
    { sourceDocumentId: 'salinity', targetDocumentId: 'transect', predicate: 'partOf' },
  ] })
  for (const [cid, find, text] of [
    ['c-oxygen', 'almost no oxygen', 'Worth a citation here. Redox readings from June would do.'],
    ['c-bands', 'sort themselves into bands', 'Should elevation get its own section before this?'],
    ['c-spring', 'Flooded only on spring tides', 'Check the gauge log: storm surge also reached stake three.'],
  ]) await call(mcp, 'edit_comment', { graphId: G, documentId: 'year', comment_id: cid, action: 'set', find, text, author: 'Field reader' })
  const made = await call(mcp, 'whiteboard_create', { graphId: G, title: 'Creek food web' })
  boardId = /"documentId"\s*:\s*"([^"]+)"/.exec(JSON.stringify(made).replace(/\\"/g, '"'))?.[1] ?? null
  if (boardId) await call(mcp, 'whiteboard_apply', { graphId: G, documentId: boardId, moves: [
    { op: 'add', ref: 'grass', shape: 'box', text: 'Cordgrass', color: 'green' },
    { op: 'add', ref: 'snail', shape: 'box', text: 'Periwinkle' },
    { op: 'add', ref: 'crab', shape: 'box', text: 'Fiddler crab' },
    { op: 'add', ref: 'heron', shape: 'ellipse', text: 'Heron', color: 'blue' },
    { op: 'add', ref: 'q', shape: 'note', text: 'Who eats the mussels?' },
    { op: 'connect', from: 'grass', to: 'snail', label: 'grazed by' },
    { op: 'connect', from: 'grass', to: 'crab', label: 'shelters' },
    { op: 'connect', from: 'crab', to: 'heron', label: 'eaten by' },
    { op: 'layout' },
  ] })
}

/** Two files beside the notebook's documents, for the proof's file screen. */
async function uploadFiles(at: GardendCell): Promise<void> {
  const png = new PNG({ width: 32, height: 32 })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([40, 110, 80, 255], i)
  const files: [string, string, string, Uint8Array][] = [
    ['art-heron', 'heron.png', 'image/png', PNG.sync.write(png)],
    ['zot-TIDES001', 'tide-tables.pdf', 'application/pdf', new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')],
  ]
  for (const [id, name, type, bytes] of files) {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(bytes)], { type }), name)
    form.append('artifactId', id)
    const r = await fetch(`${at.apiUrl}/artifacts/${G}/files`, { method: 'POST', headers: { Authorization: `Bearer ${at.token}`, Origin: 'http://127.0.0.1' }, body: form })
    if (!r.ok) throw new Error(`upload ${name}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`)
  }
}

// ── page helpers (Playwright locators pierce open shadow roots) ─────────────
const sleep = (p: Page, ms = 900) => p.waitForTimeout(ms)

async function boot(opts: { w?: number; h?: number; dpr?: number; settings?: Record<string, unknown>; path?: string } = {}): Promise<Page> {
  const w = opts.w ?? 1440
  const ctx = await browser!.newContext({ viewport: { width: w, height: opts.h ?? 900 }, deviceScaleFactor: opts.dpr ?? 1, colorScheme: 'light', ...(process.env.PROOF_CONTRAST ? { contrast: 'more' as const } : {}), ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) })
  const page = await ctx.newPage()
  page.on('pageerror', e => { if (process.env.EXPLORE) console.log('pageerror', e.message) })
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript((s) => { localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify(s)) }, { skinDefault: 2, theme: 'light', ...(opts.settings ?? {}) }) // marked, so a stored Garden is a choice
  await page.goto(`http://127.0.0.1:${port}${opts.path ?? `/g/${G}`}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await sleep(page, 3500)
  return page
}
const close = (p: Page) => p.context().close()

async function openDoc(page: Page, id: string): Promise<void> {
  const ok = await page.evaluate(([documentId, graphId]) => {
    const sw = document.querySelector('mn-document-switcher')
    sw?.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId } }))
    return !!sw
  }, [id, G] as const)
  if (!ok) throw new Error('no switcher')
  await page.waitForFunction(() => !!document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]')?.textContent?.trim(), undefined, { timeout: 60_000 }).catch(() => {})
  await sleep(page, 2500)
}

async function shot(page: Page, name: string, extra: Record<string, unknown> = {}): Promise<void> {
  await page.screenshot({ path: join(outDir, `${name}.png`), ...extra })
  console.log('shot', name)
}

/** Every visible control, through shadow roots. */
async function dump(page: Page, label: string): Promise<void> {
  const rows = await page.evaluate(() => {
    const out: string[] = []
    const walk = (root: Document | ShadowRoot, host: string) => {
      for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
        if (el.matches('button,[role=button],[role=tab],[role=menuitem],[role=treeitem],input,select,a[href],summary,[data-node-id]')) {
          const r = el.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) out.push(`${host} ${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} "${(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}" ${[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => `${a.name}=${a.value.slice(0, 20)}`).join(' ')} @${Math.round(r.x)},${Math.round(r.y)}`)
        }
        if (el.shadowRoot) walk(el.shadowRoot, el.tagName.toLowerCase())
      }
    }
    walk(document, 'doc')
    return out
  })
  console.log(`\n===== ${label}\n${rows.join('\n')}`)
}

async function group(id: string, fn: () => Promise<void>): Promise<void> {
  if (only && !only.has(id)) return
  try { await fn() } catch (e) { notes.push(`group ${id}: ${String(e).slice(0, 300)}`); console.log('FAIL', id, String(e).slice(0, 600)) }
  for (const c of browser!.contexts()) await c.close().catch(() => {})
}

// ── shots ───────────────────────────────────────────────────────────────────
const row = (p: Page, id: string) => p.locator(`mn-sidebar-panel [data-node-id="${id}"]`)
const footer = (p: Page, name: string) => p.locator('mn-bottom-bar').getByRole('button', { name, exact: true })
const paneTab = (p: Page, pane: 'left' | 'right', id: string) => p.locator(`sh-pane-tabs[data-pane="${pane}"] [data-tab="${id}"]`)
const newMenu = (p: Page) => p.locator('mn-sidebar-panel mn-dropdown-button.new-menu button.trigger')
const viewMenu = (p: Page) => p.locator('mn-sidebar-panel mn-dropdown-button.view-menu button.trigger')
const openSplit = (p: Page) => p.evaluate((graphId) => document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document-split', { detail: { graphId, documentId: 'transect' } })), G)

/** Drag the right pane's divider as far right as it goes: the pane at its minimum width. */
async function narrowRightPane(p: Page): Promise<void> {
  const box = await p.locator('sh-pane-tabs[data-pane="right"]').boundingBox()
  if (!box) throw new Error('no right pane')
  await p.mouse.move(box.x - 2, 450); await p.mouse.down(); await p.mouse.move(1438, 450, { steps: 20 }); await p.mouse.up(); await sleep(p, 1500)
  const after = await p.locator('sh-pane-tabs[data-pane="right"]').boundingBox()
  notes.push(`right pane width: ${Math.round(box.width)}px -> ${Math.round(after?.width ?? 0)}px`)
}

async function docPage(opts: Parameters<typeof boot>[0] = {}, id = 'year'): Promise<Page> {
  const p = await boot(opts)
  await openDoc(p, id)
  return p
}

/** Put the caret in the first body paragraph. */
async function caret(p: Page): Promise<void> {
  await p.locator('sh-editor-host .editor-mount p').first().click({ position: { x: 200, y: 12 } })
  await sleep(p, 500)
}

async function expandFolders(p: Page): Promise<void> {
  for (const id of ['field', 'species']) { await row(p, id).locator('button.expand').click(); await sleep(p, 500) }
}

/** What the page paints, through shadow roots: text under AA, and the distinct grounds, inks, faces, radii and shadows. */
async function audit(p: Page, label: string): Promise<void> {
  const found = await p.evaluate(() => {
    type C = [number, number, number, number]
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
    const pen = canvas.getContext('2d', { willReadFrequently: true })!
    const read = (css: string): C => {
      pen.clearRect(0, 0, 1, 1); pen.fillStyle = 'rgba(0,0,0,0)'; pen.fillStyle = css; pen.fillRect(0, 0, 1, 1)
      const d = pen.getImageData(0, 0, 1, 1).data
      return [d[0]!, d[1]!, d[2]!, d[3]! / 255]
    }
    const over = (a: C, b: C): C => [0, 1, 2].map(i => a[i]! * a[3] + b[i]! * (1 - a[3])).concat(1) as C
    const lum = (c: C): number => { const f = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const ratio = (a: C, b: C): number => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const hex = (c: C): string => '#' + c.slice(0, 3).map(v => Math.round(v!).toString(16).padStart(2, '0')).join('')
    const parent = (e: Element): Element | null => e.assignedSlot ?? e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null)
    const all: Element[] = []
    const stack: (Document | ShadowRoot)[] = [document]
    while (stack.length) for (const e of Array.from(stack.pop()!.querySelectorAll('*'))) { all.push(e); if (e.shadowRoot) stack.push(e.shadowRoot) }
    const chain = (e: Element): Element[] => { const out: Element[] = []; for (let at: Element | null = e; at; at = parent(at)) out.push(at); return out }
    const ground = (e: Element): C => chain(e).reverse().reduce<C>((under, at) => over(read(getComputedStyle(at).backgroundColor), under), [255, 255, 255, 1])
    const sets = { grounds: new Map<string, number>(), inks: new Map<string, number>(), faces: new Map<string, number>(), radii: new Map<string, number>(), shadows: new Map<string, number>(), images: new Map<string, number>() }
    const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)
    const low: string[] = []
    const hosts: string[] = []
    let boxes = 0
    for (const e of all) {
      const r = e.getBoundingClientRect(); const s = getComputedStyle(e)
      if (r.width < 2 || r.height < 2 || s.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue
      if (e.shadowRoot) hosts.push(chain(e).filter(at => at.tagName.includes('-') || at.id).map(at => at.tagName.toLowerCase() + (at.getRootNode() === document ? '' : '*')).reverse().join(' > '))
      if (chain(e).some(at => getComputedStyle(at).opacity === '0')) continue
      if (read(s.backgroundColor)[3] > 0) add(sets.grounds, hex(ground(e)))
      if (s.backgroundImage !== 'none') add(sets.images, `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').slice(0, 30)}`)
      if (s.boxShadow.split(/,(?![^(]*\))/).some(one => read(one.match(/rgba?\([^)]*\)|color\([^)]*\)/)?.[0] ?? '#000')[3] > 0) && s.boxShadow !== 'none') add(sets.shadows, `${e.tagName.toLowerCase()}.${String(e.getAttribute('class') ?? '').slice(0, 30)}`)
      if (s.borderTopWidth !== '0px' && s.borderBottomWidth !== '0px' && s.borderLeftWidth !== '0px' && s.borderRightWidth !== '0px' && read(s.borderTopColor)[3] > 0 && s.borderTopStyle !== 'none') { boxes++; add(sets.radii, s.borderTopLeftRadius) }
      const text = Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent!.trim())
      const field = (e.matches('input,textarea') && (e as HTMLInputElement).placeholder && !(e as HTMLInputElement).value)
      if (!text && !field) continue
      const under = ground(e); const own = read(field ? getComputedStyle(e, '::placeholder').color : s.color)
      const opacity = chain(e).reduce((o, at) => o * Number(getComputedStyle(at).opacity), 1)
      const ink = over([own[0], own[1], own[2], own[3] * opacity], under)
      add(sets.inks, hex(ink)); add(sets.faces, s.fontFamily.split(',')[0]!.replace(/"/g, ''))
      const need = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5
      // WCAG 1.4.3 leaves out inactive controls and pure decoration.
      const off = chain(e).some(at => at.matches(':disabled,[aria-disabled=true]')) ? ' (disabled)' : e.matches('[aria-hidden=true]') ? ' (decoration)' : ''
      const got = ratio(ink, under)
      if (got < need) low.push(`${got.toFixed(2)}${off} ${hex(ink)} on ${hex(under)} ${(parent(e)?.tagName ?? '').toLowerCase()} ${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${(field ? (e as HTMLInputElement).placeholder : e.textContent!).trim().slice(0, 30)}"`)
    }
    const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}×${n}`).join('  ')
    return { boxes, low, hosts: [...new Set(hosts)], ...Object.fromEntries(Object.entries(sets).map(([k, m]) => [k, `(${m.size}) ${top(m)}`])) }
  })
  if (process.env.PROOF_AUDIT) console.log(`\nAUDIT ${label} ${JSON.stringify(found, null, 1)}`)
  for (const line of found.low) if (!/^[\d.]+ \((disabled|decoration)\)/.test(line)) underAA.push(`${label}: ${line}`)
  audited++
}

/** Text under AA, by screen: disabled controls and decoration apart, PROOF_CHECK allows none. */
const underAA: string[] = []
let audited = 0
function checkContrast(expected: number): void {
  for (const line of underAA) console.error(`UNDER AA  ${line}`)
  const broken = notes.filter(note => note.startsWith('group proof'))
  if (broken.length) throw new Error(`painted contrast: some screens were not reached: ${broken.join('; ')}`)
  if (audited !== expected) throw new Error(`painted contrast: ${audited} screens were audited, not ${expected}`)
  if (underAA.length) throw new Error(`painted contrast: ${underAA.length} text under AA on ${audited} screens`)
  console.log(`painted contrast: ${audited} screens, no text under AA`)
}

/** The second-state proof: a file selected beside the chat, a document, and Settings. */
async function proof(): Promise<void> {
  const openSettings = async (p: Page, section?: string): Promise<void> => {
    await p.locator('mn-top-bar button.settings-action').click()
    await p.locator('mn-settings-page button.nav-item').first().waitFor({ timeout: 60_000 }); await sleep(p, 2000)
    if (section) { await p.locator(`mn-settings-page button.nav-item[data-section-id="${section}"]`).click(); await sleep(p, 2000) }
    await p.mouse.move(720, 890); await sleep(p, 500)
  }
  const skins = (process.env.PROOF_SKINS ?? 'default').split(',')
  const look = async (p: Page, label: string): Promise<void> => {
    await shot(p, label)
    if (process.env.PROOF_AUDIT || process.env.PROOF_CHECK) await audit(p, label)
  }
  for (const skin of skins) for (const theme of ['light', 'dark']) {
    const settings = skin === 'default' ? { theme } : { skin, theme }
    const name = (screen: string) => `${skin}-${screen}-${theme}`
    await group('proof', async () => {
      const p = await boot({ settings })
      await row(p, 'art-heron').click(); await sleep(p, 3000); await p.mouse.move(720, 890); await sleep(p, 500)
      await look(p, name('file'))
      if (!process.env.PROOF_STATES) return
      await row(p, 'cordgrass').or(row(p, 'year')).first().hover(); await sleep(p, 500); await look(p, name('state-hover'))
      for (let i = 0; i < 9; i++) { await p.keyboard.press('Tab'); await sleep(p, 100) }
      await look(p, name('state-focus'))
      await newMenu(p).click(); await sleep(p); await look(p, name('state-menu'))
    })
    await group('proof', async () => {
      const p = await docPage({ settings }); await p.mouse.move(720, 890); await sleep(p, 500); await look(p, name('document'))
      if (!process.env.PROOF_STATES) return
      await p.locator('sh-editor-host').getByText('Counts are converted').scrollIntoViewIfNeeded(); await sleep(p); await look(p, name('state-document-lower'))
      await paneTab(p, 'right', 'comments').click(); await sleep(p, 2500); await look(p, name('state-comments'))
      await paneTab(p, 'right', 'wires').click(); await sleep(p, 2500); await look(p, name('state-wires'))
      await paneTab(p, 'right', 'graph').click(); await sleep(p, 5000); await look(p, name('state-graph'))
      await paneTab(p, 'right', 'chat').click(); await sleep(p, 800)
      await p.locator('sh-chat-panel hoja-editor .ProseMirror').click(); await p.keyboard.type('Which stake sits on the panne edge?'); await sleep(p, 500)
      await look(p, name('state-chat-draft')); await p.keyboard.press('Enter'); await sleep(p, 4000); await look(p, name('state-chat-sent'))
    })
    if (process.env.PROOF_STATES) await group('proof', async () => {
      const p = await boot({ settings })
      await p.locator('mn-sidebar-panel [data-action-id="open-files"]').click(); await sleep(p, 3500)
      await p.locator('.mn-files-pane [data-face="canvas"]').click(); await p.mouse.move(720, 700); await sleep(p, 1500); await look(p, name('state-files-grid')) // the face is remembered across pages
      await p.locator('.mn-files-pane [data-face="list"]').click(); await sleep(p, 2000); await look(p, name('state-files-list'))
    })
    if (process.env.PROOF_STATES) await group('proof', async () => {
      const p = await docPage({ settings })
      await newMenu(p).click(); await sleep(p, 500); await p.locator('mn-sidebar-panel [data-menu-item-id="new-folder"]').click(); await sleep(p, 1500)
      await look(p, name('state-dialog')); await p.keyboard.press('Escape'); await sleep(p, 500)
      await footer(p, 'Export document').click(); await sleep(p, 1500); await look(p, name('state-dialog-export')); await p.keyboard.press('Escape'); await sleep(p, 500)
      await p.locator('mn-sidebar-panel').getByText('Open questions', { exact: true }).first().click({ button: 'right' })
      await p.locator('mn-context-menu button', { hasText: 'Move to Folder' }).click(); await p.locator('mn-folder-picker-dialog .folder-item', { hasText: 'Methods' }).click(); await sleep(p)
      await look(p, name('state-dialog-move')); await p.keyboard.press('Escape'); await sleep(p, 500)
      await p.locator('mn-bottom-bar button[aria-label^="Local copy status"]').click(); await sleep(p); await look(p, name('state-popover'))
    })
    if (process.env.PROOF_STATES) await group('proof', async () => {
      const p = await docPage({ settings })
      await openSplit(p); await p.locator('sh-editor-host').nth(1).waitFor(); await sleep(p, 4000); await p.mouse.move(720, 890); await sleep(p, 500); await look(p, name('state-split'))
      // The handle on the divider shows on hover; the press is the reader's own.
      await p.locator('[data-panel-controls="left"] [data-panel-mode="collapsed"]').first().click({ force: true }); await p.mouse.move(720, 890); await sleep(p, 1500)
      await look(p, name('state-sidebar-closed'))
    })
    await group('proof', async () => {
      const p = await boot({ settings }); await openSettings(p, 'appearance'); await look(p, name('settings'))
      if (!process.env.PROOF_STATES) return
      for (const id of ['account', 'interface', 'history']) {
        await p.locator(`mn-settings-page button.nav-item[data-section-id="${id}"]`).click(); await sleep(p, 2000); await look(p, name(`state-settings-${id}`))
      }
    })
  }
  // Last, because "add a footer" really changes the cell's interface config: a reply with a tool call, and code in a message.
  if (process.env.PROOF_STATES) for (const skin of skins) for (const theme of ['light', 'dark']) await group('proof', async () => {
    const p = await docPage({ settings: skin === 'default' ? { theme } : { skin, theme } })
    await conversation(p)
    await openSteps(p)
    const tool = chatPanel(p).locator('.tool-call-header').last()
    await tool.click(); await sleep(p, 800); await tool.scrollIntoViewIfNeeded(); await look(p, `${skin}-state-chat-tool-${theme}`)
    // The composer escapes a typed fence and the local driver writes none, so the fence goes to the panel's own send action.
    await chatPanel(p).evaluate((panel) => { (panel as HTMLElement & { onSend(text: string): void }).onSend('Is this right?\n\n```python\nQUADRAT_M2 = 0.25\n```') })
    await replied(p, 3); await chatPanel(p).locator('.code-block').last().scrollIntoViewIfNeeded(); await look(p, `${skin}-state-chat-code-${theme}`)
    for (const part of ['.code-block', '.tool-call']) {
      const frame = await chatPanel(p).locator(part).last().evaluate(el => getComputedStyle(el).borderTopColor)
      if (/transparent|, 0\)$/.test(frame)) throw new Error(`${part} has no edge, ${theme}: ${frame}`)
    }
  })
  // Per skin and theme: a file, a document and Settings; with the states, 25 screens.
  if (process.env.PROOF_CHECK) checkContrast(skins.length * 2 * (process.env.PROOF_STATES ? 25 : 3))
}

async function shots(): Promise<void> {
  if (only?.has('proof')) return proof()
  await group('01', async () => { const p = await boot(); await shot(p, '01-home') })
  await group('02', async () => { const p = await docPage(); await shot(p, '02-document-three-pane') })
  await group('02b', async () => {
    const p = await docPage()
    await p.locator('sh-editor-host').getByText('Counts are converted').scrollIntoViewIfNeeded(); await sleep(p)
    await shot(p, '02b-document-table-code')
  })
  await group('03', async () => {
    const p = await docPage({ dpr: 2 })
    await shot(p, '03-editor-detail-2x', { clip: { x: 281, y: 46, width: 739, height: 819 } })
  })
  await group('04', async () => {
    const p = await docPage(); await caret(p)
    await p.locator('mn-editor-toolbar mn-dropdown-button').filter({ hasText: 'Font' }).locator('button.trigger').click(); await sleep(p)
    await shot(p, '04-toolbar-font-dropdown')
  })
  await group('05', async () => {
    const p = await docPage(); await expandFolders(p)
    await row(p, 'cordgrass').hover(); await sleep(p)
    await shot(p, '05-sidebar-tree-expanded-hover')
    await row(p, 'tag:todo').scrollIntoViewIfNeeded(); await row(p, 'tag:todo').click(); await sleep(p, 2000)
    await shot(p, '05b-sidebar-tags-tag-clicked')
  })
  // 06-sidebar-graph-tab has no after: the left Graph tab is gone (the graph is the right pane's).
  await group('06', async () => {
    const p = await docPage()
    await paneTab(p, 'left', 'outline').click(); await sleep(p, 2000); await shot(p, '06b-sidebar-outline-tab')
  })
  await group('07', async () => {
    const p = await docPage()
    await shot(p, '07-rail-sophia-chat-empty')
    await paneTab(p, 'right', 'comments').click(); await sleep(p, 2500); await shot(p, '07b-rail-comments')
    await paneTab(p, 'right', 'wires').click(); await sleep(p, 2500); await shot(p, '07c-rail-wires')
    await paneTab(p, 'right', 'graph').click(); await sleep(p, 5000); await shot(p, '07d-rail-graph')
  })
  // The graph in each theme, in both of its views, and through a change of theme while it is open.
  await group('07g', async () => {
    const openGraph = async (settings: Record<string, unknown>, name: string): Promise<Page> => {
      const p = await docPage({ settings })
      await paneTab(p, 'right', 'graph').click(); await sleep(p, 5000); await shot(p, `07g-graph-${name}-workspace`)
      await p.getByRole('button', { name: 'This Document' }).click(); await sleep(p, 4000); await shot(p, `07g-graph-${name}-document`)
      return p
    }
    const p = await openGraph({}, 'light')
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
    await sleep(p, 2500); await shot(p, '07g-graph-light-then-dark')
    await openGraph({ theme: 'dark' }, 'dark')
    await openGraph({ skin: 'emporium' }, 'sophia-skin')
    await openGraph({ skin: 'emporium', theme: 'dark' }, 'sophia-skin-dark')
    await openGraph({ skin: 'mithras' }, 'mithras')
    for (const skin of ['glass', '98', 'hotdog-stand']) {
      const q = await docPage({ settings: { skin } })
      await paneTab(q, 'right', 'graph').click(); await sleep(q, 5000); await shot(q, `07g-graph-${skin}-workspace`); await close(q)
    }
  })
  await group('26', async () => {
    const p = await docPage(); await newMenu(p).click(); await sleep(p); await shot(p, '26-new-menu')
    await p.keyboard.press('Escape'); await sleep(p, 500); await viewMenu(p).click(); await sleep(p); await shot(p, '27-view-menu')
  })
  await group('28', async () => {
    const p = await docPage(); await p.locator('mn-editor-toolbar [data-toolbar-more] button').first().click(); await sleep(p); await shot(p, '28-toolbar-more-menu')
  })
  await group('30', async () => {
    const p = await docPage(); await openSplit(p); await sleep(p, 4000)
    await p.locator('mn-editor-toolbar [data-toolbar-more]:visible button').first().click(); await sleep(p); await shot(p, '30-split-toolbar-more-open')
  })
  await group('32', async () => {
    const p = await docPage(); await paneTab(p, 'right', 'comments').click(); await sleep(p, 1500); await narrowRightPane(p)
    for (const [n, id] of [['32a-right-min-comments', 'comments'], ['32b-right-min-wires', 'wires'], ['32c-right-min-graph', 'graph'], ['32d-right-min-chat', 'chat']] as const) {
      await paneTab(p, 'right', id).click(); await sleep(p, id === 'graph' ? 5000 : 2000); await shot(p, n)
    }
  })
  await group('33', async () => {
    const p = await docPage({ w: 1280, h: 800 }); await shot(p, '33-three-pane-1280')
  })
  await group('08', async () => {
    const p = await docPage(); await p.keyboard.press(`${mod}+o`); await sleep(p); await p.keyboard.type('marsh'); await sleep(p, 2000)
    await shot(p, '08-quick-open-query')
  })
  await group('08b', async () => {
    const p = await docPage(); await p.keyboard.press(`${mod}+k`); await sleep(p, 1500)
    await shot(p, '08b-command-palette')
  })
  await group('09', async () => {
    const p = await boot(); const i = p.locator('mn-sidebar-panel input.search-input'); await i.click(); await p.keyboard.type('crab'); await sleep(p, 3000)
    await shot(p, '09-sidebar-search-results')
  })
  await group('10', async () => {
    const p = await docPage(); await row(p, 'questions').click({ button: 'right' }); await sleep(p)
    await shot(p, '10-file-context-menu')
  })
  await group('11', async () => {
    const p = await docPage()
    await openSplit(p)
    await sleep(p, 4000); await shot(p, '11-split-view')
  })
  await group('12', async () => {
    const p = await docPage(); await caret(p); await p.keyboard.press(`${mod}+\\`); await sleep(p, 4000); await shot(p, '12-zen-mode')
    await p.mouse.move(700, 300); await p.mouse.move(900, 200, { steps: 5 }); await sleep(p, 600); await shot(p, '31-zen-exit-visible')
  })
  await group('13', async () => {
    const p = await docPage()
    await p.locator('mn-top-bar button.breadcrumb[data-breadcrumb-id="marsh-notebook"]').click(); await sleep(p, 1500)
    await shot(p, '13-graph-breadcrumb-clicked') // the local shell passes no workspace list, so this goes Home rather than opening a selector
    await p.keyboard.press('Escape'); await sleep(p, 500)
    await p.locator('mn-top-bar button.appearance-btn').click(); await sleep(p); await shot(p, '13b-appearance-menu')
    await p.keyboard.press('Escape'); await sleep(p, 500)
    await p.locator('mn-top-bar mn-dropdown-button button.trigger').click(); await sleep(p); await shot(p, '13c-visual-style-menu')
    await p.keyboard.press('Escape'); await sleep(p, 500)
    await p.locator('mn-top-bar button.app-picker').click(); await sleep(p); await shot(p, '13d-app-picker')
  })
  await group('13s', async () => {
    const p = await boot(); await p.locator('mn-top-bar button.settings-action').click()
    await p.locator('mn-settings-page button.nav-item').first().waitFor({ timeout: 60_000 }); await sleep(p, 2500)
    for (const [n, id] of ['account', 'appearance', 'interface', 'history', 'graph-ops', 'imports', 'api-mcp', 'local-ai'].entries()) {
      await p.locator(`mn-settings-page button.nav-item[data-section-id="${id}"]`).click(); await sleep(p, 2000)
      await shot(p, `13e${n + 1}-settings-${id}`)
    }
  })
  await group('13t', async () => {
    const p = await boot(); await p.locator('mn-top-bar button.settings-action').click()
    await p.locator('mn-settings-page button.nav-item').first().waitFor({ timeout: 60_000 }); await sleep(p, 2000)
    for (const [name, id] of [['13e2b-settings-appearance-scrolled', 'appearance'], ['13e8b-settings-local-ai-scrolled', 'local-ai']] as const) {
      await p.locator(`mn-settings-page button.nav-item[data-section-id="${id}"]`).click(); await sleep(p, 2000)
      await p.mouse.move(900, 600); await p.mouse.wheel(0, 3000); await sleep(p, 1000); await shot(p, name)
    }
  })
  await group('20e', async () => {
    const p = await boot({ w: 390, h: 844 })
    await p.locator('mn-mobile-tabs button.destination:visible').filter({ hasText: 'Browse' }).first().click(); await sleep(p, 2500)
    await p.getByRole('button', { name: /marsh-notebook/ }).filter({ visible: true }).last().click(); await sleep(p, 1500)
    await shot(p, '20e-mobile-workspace-selector')
  })
  await group('22e', async () => {
    const p = await boot(); await p.locator('mn-sidebar-panel [data-action-id="open-files"]').click(); await sleep(p, 3000)
    await p.locator('mn-files-canvas .card', { hasText: 'Winter' }).first().dblclick(); await sleep(p, 2500)
    await shot(p, '22e-empty-folder')
  })
  await group('14', async () => {
    const p = await docPage(); await newMenu(p).click(); await sleep(p, 500); await p.locator('mn-sidebar-panel [data-menu-item-id="new-folder"]').click(); await sleep(p, 1500)
    await shot(p, '14-new-folder')
  })
  await group('14b', async () => {
    const p = await docPage(); await row(p, 'questions').click({ button: 'right' }); await sleep(p, 500)
    await p.locator('mn-context-menu button[data-menu-item-id="document.delete"]').click(); await sleep(p, 1500)
    await shot(p, '14b-delete-confirmation'); await p.keyboard.press('Escape')
  })
  await group('14c', async () => {
    const p = await docPage(); await footer(p, 'Export document').click(); await sleep(p, 1500); await shot(p, '14c-export')
  })
  await group('15', async () => {
    const p = await boot(); await p.locator('mn-sidebar-panel [data-action-id="open-files"]').click(); await sleep(p, 3500); await shot(p, '15-files-canvas')
    await p.locator('.mn-files-pane [data-face="list"]').click(); await sleep(p, 2000); await shot(p, '15b-files-list')
  })
  await group('16', async () => {
    if (!boardId) throw new Error('no whiteboard was seeded')
    const p = await boot(); await row(p, boardId).click(); await sleep(p, 9000); await shot(p, '16-whiteboard')
  })
  await group('17', async () => {
    const p = await docPage(); await caret(p); await p.keyboard.press(`${mod}+;`); await sleep(p, 1500)
    await p.keyboard.type('Smooth'); await sleep(p, 2000); await shot(p, '17-wire-flow-pick-document')
    await p.keyboard.press('Enter'); await sleep(p, 2500); await shot(p, '17b-wire-flow-pick-block')
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await sleep(p, 2000); await shot(p, '17c-wire-flow-pick-predicate')
  })
  const dark = { theme: 'dark' }
  await group('18', async () => { const p = await boot({ settings: dark }); await shot(p, '18-dark-home') })
  await group('18b', async () => { const p = await docPage({ settings: dark }); await shot(p, '18b-dark-document-and-chat') })
  await group('19', async () => {
    for (const [n, skin] of ['glass', 'mithras', '98', 'emporium', 'hotdog-stand'].entries()) {
      const p = await docPage({ settings: { skin } }); await shot(p, `19${'abcde'[n]}-skin-${skin}`); await close(p)
    }
  })
  const phone = { w: 390, h: 844 }
  await group('20', async () => {
    const p = await boot(phone); await shot(p, '20-mobile-home')
    await openDoc(p, 'year'); await shot(p, '20b-mobile-document')
  })
  await group('20c', async () => {
    const p = await boot(phone)
    const tab = (n: string) => p.locator('mn-mobile-tabs button.destination:visible').filter({ hasText: n }).first()
    await tab('Browse').click(); await sleep(p, 2500); await shot(p, '20c-mobile-browse')
    await tab('Sophia').click(); await sleep(p, 2500); await shot(p, '20d-mobile-chat')
  })
  await group('21', async () => { const p = await docPage({ w: 1024, h: 768 }); await shot(p, '21-narrow-desktop-1024') })
  await group('22', async () => { const p = await docPage({}, 'year'); await row(p, 'drafts').locator('button.expand').click(); await row(p, 'blank').click(); await sleep(p, 3000); await shot(p, '22-empty-document') })
  await group('22b', async () => { const p = await docPage(); await p.locator('mn-bottom-bar button.source-indicator').click(); await sleep(p, 1500); await shot(p, '22b-local-copy-popup') })
  await group('23', async () => {
    const p = await boot()
    await p.keyboard.press('Tab'); await sleep(p, 500); await shot(p, '23-focus-first-tab')
    for (let i = 0; i < 6; i++) await p.keyboard.press('Tab')
    await sleep(p, 500); await shot(p, '23b-focus-seventh-tab')
    await p.keyboard.press('F6'); await sleep(p, 500); await shot(p, '23c-focus-after-f6')
  })
  await group('24', async () => {
    for (const [name, w, h] of [['24-hosted-sign-in-1440', 1440, 900], ['24b-hosted-sign-in-390', 390, 844]] as const) {
      const ctx = await browser!.newContext({ viewport: { width: w, height: h }, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) })
      const p = await ctx.newPage()
      await p.goto('https://garden.sophia-labs.com', { waitUntil: 'networkidle', timeout: 60_000 }); await sleep(p, 4000); await shot(p, name)
      await ctx.close()
    }
  })
  // Version history as the app docks it beside a document: empty, then with two saved versions compared.
  await group('12h', async () => {
    const p = await docPage()
    const openHistory = async (): Promise<void> => {
      await p.locator('mn-editor-toolbar [data-toolbar-more]').first().click(); await sleep(p, 500)
      await p.locator('mn-editor-toolbar [data-menu-item-id="history"]').first().click(); await sleep(p, 4000)
    }
    const save = async (): Promise<void> => {
      await p.locator('mn-doc-history-panel button.ghost-button', { hasText: /save/i }).first().click(); await sleep(p, 4000)
    }
    await openHistory(); await shot(p, '12h-history-docked-first-open')
    await save(); await p.getByRole('button', { name: 'Close Version history' }).click(); await sleep(p, 1000)
    await caret(p); await p.keyboard.type(' A sentence added between two saved versions.'); await sleep(p, 6000)
    await openHistory(); await save(); await shot(p, '12h-history-docked-two-versions')
    await p.setViewportSize({ width: 820, height: 900 }); await sleep(p, 1500); await shot(p, '12h-history-one-pane-820')
  })
  await chatShots()
  await chatPaneShots()
  // Last, because it stops the cell: the workspace with its gardend gone.
  await group('z', async () => {
    // A second page with version history already open, to ask the engine for something once it is gone.
    const h = await docPage()
    await h.locator('mn-editor-toolbar [data-toolbar-more]').first().click(); await sleep(h, 500)
    await h.locator('mn-editor-toolbar [data-menu-item-id="history"]').first().click(); await sleep(h, 4000)
    const p = await docPage(); await cell!.kill(); await sleep(p, 2000)
    await caret(p); await p.keyboard.type(' A line typed after the engine stopped.'); await sleep(p, 12000)
    await shot(p, '22c-engine-stopped')
    await p.locator('mn-bottom-bar button.source-indicator').click(); await sleep(p, 1500); await shot(p, '22d-engine-stopped-popup')
    // One honest failure: ask the stopped engine to save a version.
    await h.bringToFront()
    await h.locator('mn-doc-history-panel button.ghost-button', { hasText: /save/i }).first().click(); await sleep(h, 25000)
    await shot(h, '29-failure-report')
  })
}

// ── chat helpers (group 25) ─────────────────────────────────────────────────
const chatPanel = (p: Page) => p.locator('sh-chat-panel:visible').first()
/** In Sophia a run of steps is one line with the calls folded under it: open the last, so a call can be pressed. */
async function openSteps(p: Page): Promise<void> {
  const line = chatPanel(p).locator('.step-line[aria-expanded="false"]:visible').last()
  if (await line.count()) { await line.click(); await sleep(p, 300) }
}
const composer = (p: Page) => chatPanel(p).locator('hoja-editor [contenteditable="true"]')

/** Wait until the thread holds `n` assistant turns and nothing is still streaming. */
async function replied(p: Page, n: number): Promise<void> {
  await p.waitForFunction((want) => {
    const find = (root: Document | ShadowRoot): Element | null => {
      const hit = root.querySelector('sh-chat-panel')
      if (hit) return hit
      for (const el of Array.from(root.querySelectorAll('*'))) { const inner = el.shadowRoot && find(el.shadowRoot); if (inner) return inner }
      return null
    }
    const panel = find(document)
    return !!panel && panel.querySelectorAll('article.message.assistant').length >= want
      && panel.querySelector('.messages-container')?.getAttribute('aria-busy') === 'false'
      && !panel.querySelector('.message-bubble.streaming')
  }, n, { timeout: 30_000 })
  await sleep(p, 1200)
}

async function say(p: Page, text: string, n: number): Promise<void> {
  await composer(p).click(); await p.keyboard.type(text); await p.keyboard.press('Enter')
  await replied(p, n)
}

/** A first message carrying a document reference, typed as `[[query` so the tray filters on it. */
async function referenceTurn(p: Page): Promise<void> {
  await composer(p).click(); await p.keyboard.type('What should I check next in [[Transect'); await sleep(p, 2000)
  await p.keyboard.press('Enter'); await sleep(p, 800)
  await p.keyboard.type('?'); await p.keyboard.press('Enter')
  await replied(p, 1)
}

async function conversation(p: Page): Promise<void> {
  await referenceTurn(p)
  await say(p, 'add a footer', 2) // the one kind of phrase the local driver answers with a tool call
}

async function chatShots(): Promise<void> {
  await group('25', async () => {
    let p = await docPage()
    await chatPanel(p).locator('button.model-selector-trigger').click(); await sleep(p, 1200)
    await shot(p, '25d-chat-voice-selector')
    await p.keyboard.press('Escape'); await sleep(p, 500)

    await composer(p).click(); await p.keyboard.type('Compare the salinity readings from the two pannes.')
    await chatPanel(p).getByRole('button', { name: 'Show formatting' }).click(); await sleep(p, 1000)
    await shot(p, '25f-chat-composer-tools')
    await chatPanel(p).getByRole('button', { name: 'Clear message' }).click(); await sleep(p, 500)
    await composer(p).click(); await p.keyboard.type('Summarise ')
    await chatPanel(p).getByRole('button', { name: 'Link a document' }).click(); await sleep(p, 800)
    await p.keyboard.type('salt'); await sleep(p, 2000)
    await shot(p, '25f2-chat-composer-link-document')
    await close(p)

    p = await docPage()
    await conversation(p)
    await shot(p, '25-chat-thread')
    await chatPanel(p).locator('.messages-container').evaluate(el => { el.scrollTop = 0 }); await sleep(p, 800)
    await shot(p, '25j-chat-thread-top')
    await chatPanel(p).locator('.messages-container').evaluate(el => { el.scrollTop = el.scrollHeight }); await sleep(p, 800)
    await openSteps(p)
    const tool = chatPanel(p).locator('.tool-call-header').last()
    if (await tool.count()) {
      await tool.click(); await sleep(p, 800); await tool.scrollIntoViewIfNeeded()
      await shot(p, '25i-chat-tool-call-expanded')
    } else notes.push('no tool call rendered')
    await chatPanel(p).locator('button.slot-indicator').nth(1).click(); await sleep(p, 1500)
    await shot(p, '25e-chat-sessions')
    await say(p, 'A second conversation, in slot two.', 1)
    await chatPanel(p).locator('button.super-bar-identity').click(); await sleep(p, 2000)
    await shot(p, '25e2-chat-history')
    await close(p)

    p = await docPage({ dpr: 2 })
    await conversation(p)
    const box = (await chatPanel(p).boundingBox())!
    await shot(p, '25b-chat-thread-detail-2x', { clip: box })
    await close(p)

    // Mid-reply: the driver reads the cell's interface config over MCP inside the tool call. Holding that request
    // keeps the real running state on screen; nothing in the page is faked.
    p = await docPage()
    await referenceTurn(p)
    let release = () => {}
    const held = new Promise<void>(res => { release = res })
    await p.route('**/cell/mcp**', async route => { await held; await route.continue().catch(() => {}) })
    await composer(p).click(); await p.keyboard.type('add a footer'); await p.keyboard.press('Enter'); await sleep(p, 2500)
    await shot(p, '25c-chat-streaming')
    release(); await sleep(p, 1500)
    await close(p)

    p = await docPage({ settings: { theme: 'dark' } })
    await conversation(p)
    await shot(p, '25g-chat-thread-dark')
    await close(p)

    p = await boot({ w: 390, h: 844 })
    await p.locator('mn-mobile-tabs button.destination:visible').filter({ hasText: 'Sophia' }).first().click(); await sleep(p, 2500)
    await conversation(p)
    await shot(p, '25h-chat-thread-mobile')
  })
}

/**
 * ONLY=chatpane: the chat pane alone, in every state the local cell can really reach, by day and by night.
 * Whole-page pictures show the pane in its place; `-pane` pictures are the pane's own box at 2x.
 */
async function chatPaneShots(): Promise<void> {
  const pane = async (p: Page, name: string) => { const box = await chatPanel(p).boundingBox(); if (box) await shot(p, `${name}-pane`, { clip: box }) }
  const both = async (p: Page, name: string) => { await shot(p, name); await pane(p, name) }
  const end = (p: Page) => chatPanel(p).locator('.messages-container').evaluate(el => { el.scrollTop = el.scrollHeight })
  for (const theme of ['light', 'dark'] as const) {
    await group('chatpane', async () => {
      const settings = { theme }
      let p = await docPage({ settings, dpr: 2 })
      await both(p, `cp-empty-${theme}`)
      await composer(p).click(); await p.keyboard.type('Which stake sits on the panne edge?'); await sleep(p, 600)
      await pane(p, `cp-draft-${theme}`)
      await chatPanel(p).locator('button.model-selector-trigger').click(); await sleep(p, 1200)
      await shot(p, `cp-voices-${theme}`)
      await close(p)

      p = await docPage({ settings, dpr: 2 })
      await conversation(p)
      await both(p, `cp-thread-${theme}`)
      // In Sophia a run of steps is a line; the calls are under it.
      const line = chatPanel(p).locator('.step-line:visible').last()
      if (await line.count()) { await line.scrollIntoViewIfNeeded(); await pane(p, `cp-steps-${theme}`); await line.click(); await sleep(p, 400) }
      const tool = chatPanel(p).locator('.tool-call-header').last()
      if (await tool.count()) { await tool.click(); await sleep(p, 800); await tool.scrollIntoViewIfNeeded(); await pane(p, `cp-tool-open-${theme}`); await tool.click() } else notes.push('chatpane: no tool call rendered')
      await say(p, 'What else can you do here?', 3)
      await chatPanel(p).evaluate((panel) => { (panel as HTMLElement & { onSend(text: string): void }).onSend('Is this right?\n\n```python\nQUADRAT_M2 = 0.25\nstakes = [0, 5, 10, 15]\n```\n\nAnd a list:\n\n- first stake\n- second stake') })
      await replied(p, 4)
      await say(p, 'add a header', 5)
      await say(p, 'Thank you. One more question about the cordgrass page.', 6)
      await end(p); await sleep(p, 600)
      await both(p, `cp-long-${theme}`)
      await chatPanel(p).locator('.messages-container').evaluate(el => { el.scrollTop = 0 }); await sleep(p, 800)
      await pane(p, `cp-long-top-${theme}`)
      await end(p)
      await narrowRightPane(p)
      await both(p, `cp-narrow-${theme}`)
      const narrowTitle = chatPanel(p).locator('[data-session-history]:visible').first()
      if (await narrowTitle.count()) {
        await narrowTitle.click(); await sleep(p, 1500)
        await both(p, `cp-narrow-history-${theme}`)
        await p.keyboard.press('Escape'); await sleep(p, 600)
      } else notes.push('chatpane: no title to open history from in the narrow rail')
      const more = chatPanel(p).locator('.compact-actions-trigger:visible').first()
      if (await more.count()) { await more.click(); await sleep(p, 500); await pane(p, `cp-menu-${theme}`) }
      const wide = chatPanel(p).locator('[data-header-action="popout"]:visible').first()
      if (await wide.count()) { await wide.click(); await sleep(p, 1500); await shot(p, `cp-wide-${theme}`) } else notes.push('chatpane: no popout control visible')
      await close(p)

      // Mid-reply, held as in group 25: the driver's own request to the cell waits; nothing in the page is faked.
      p = await docPage({ settings, dpr: 2 })
      await referenceTurn(p)
      let release = () => {}
      const held = new Promise<void>(res => { release = res })
      await p.route('**/cell/mcp**', async route => { await held; await route.continue().catch(() => {}) })
      await composer(p).click(); await p.keyboard.type('add a footer'); await p.keyboard.press('Enter'); await sleep(p, 2500)
      await both(p, `cp-streaming-${theme}`)
      release(); await sleep(p, 1500)
      await close(p)

      // A step that fails: the same request is refused on the wire, so the cell's real error path draws.
      p = await docPage({ settings, dpr: 2 })
      await referenceTurn(p)
      await p.route('**/cell/mcp**', route => route.abort('failed'))
      await composer(p).click(); await p.keyboard.type('add a footer'); await p.keyboard.press('Enter'); await sleep(p, 6000)
      await both(p, `cp-error-${theme}`)
      await p.context().setOffline(true); await sleep(p, 4000)
      await pane(p, `cp-offline-${theme}`)
      await close(p)

      p = await docPage({ settings, dpr: 2 })
      await conversation(p)
      await chatPanel(p).locator('button.slot-indicator, [data-session-slot]').nth(1).click(); await sleep(p, 1500)
      await pane(p, `cp-second-slot-${theme}`)
      await say(p, 'A second conversation, in slot two.', 1)
      await chatPanel(p).locator('button.super-bar-identity, [data-session-history]').first().click(); await sleep(p, 2000)
      await shot(p, `cp-history-${theme}`)
      const host = p.locator('sh-chat-host').first()
      const drawer = await host.locator('[data-chat-history-drawer]').boundingBox()
      if (drawer) await shot(p, `cp-history-${theme}-pane`, { clip: drawer })
      await host.locator('[data-chat-history-rename]').first().click(); await sleep(p, 500)
      if (drawer) await shot(p, `cp-history-rename-${theme}-pane`, { clip: drawer })
      await p.keyboard.press('Escape'); await sleep(p, 300)
      await host.locator('[data-chat-history-search]').fill('transect'); await sleep(p, 600)
      if (drawer) await shot(p, `cp-history-search-${theme}-pane`, { clip: drawer })
      await close(p)

      p = await boot({ w: 390, h: 844, settings })
      await p.locator('mn-mobile-tabs button.destination:visible').filter({ hasText: 'Sophia' }).first().click(); await sleep(p, 2500)
      await shot(p, `cp-mobile-empty-${theme}`)
      await conversation(p)
      await shot(p, `cp-mobile-thread-${theme}`)
      const phoneTitle = chatPanel(p).locator('[data-session-history]:visible').first()
      if (await phoneTitle.count()) { await phoneTitle.click(); await sleep(p, 1500); await shot(p, `cp-mobile-history-${theme}`) } else notes.push('chatpane: no title to open history from on the phone')
    })
  }
}

try {
  const bin = resolveGardendBin()
  console.log('gardend', bin)
  cell = await spawnGardend({ bin, readyTimeoutMs: 45_000 })
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  await seed(mcp)
  if (only?.has('proof')) await uploadFiles(cell)
  // The dev proxy reads this manifest; keep it in the temp profile, not in the app directory.
  const manifest = join(cell.profileDir, 'design-council-loopback.json')
  writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: G }))
  process.env.GARDEND_LOOPBACK_MANIFEST = manifest
  process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS = '20000'
  const serve = !!process.env.SERVE
  server = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port, strictPort: true, ...(serve ? {} : { hmr: false }) }, logLevel: 'error' })
  await server.listen()
  if (serve) {
    console.log(`OPEN http://127.0.0.1:${port}/g/${G}`)
    await new Promise<void>(res => { process.once('SIGINT', res); process.once('SIGTERM', res) })
  } else {
    browser = await chromium.launch({ headless: true })
    await shots()
  }
} finally {
  console.log('NOTES', JSON.stringify(notes, null, 1))
  await browser?.close()
  await server?.close()
  await cell?.kill()
}
