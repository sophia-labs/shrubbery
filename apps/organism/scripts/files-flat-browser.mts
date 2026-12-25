/**
 * The Files surfaces in each skin, light and dark, in a real browser (Chromium) over the suites' CONTRACT-files v1 server: the grid at rest,
 * hovered, selected, dragging and over a folder; connections; the list; Trash; a picture, a text and a PDF; the notes; Show info.
 * Keeps a picture of each and `geometry.json` (every card's and control's box), so two revisions can be compared.
 * In Sophia it also checks what a page without boxes must still show: focus, selection, the drop target, the notes' edge.
 * A second pass draws the rarer states: an empty folder, a new folder being named, cut, contested and refused cards, the Source switch, a long
 * note with its link picker open, the running head of a scrolled page, more contrast and forced colours. PASS=main or PASS=states runs one.
 *
 *   SKINS=emporium,garden,glass SHOTS_DIR=/path node --import tsx scripts/files-flat-browser.mts     (exit 1 on any failed check)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'
import { startFilesContractServer } from '../src/cell/__tests__/support/files-contract-server.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.FILES_FLAT_PORT ?? 5263)
const shots = process.env.SHOTS_DIR ?? resolve(appDir, '.files-flat-shots')
const skins = (process.env.SKINS ?? 'emporium').split(',')
mkdirSync(shots, { recursive: true })
let failed = 0
const check = (name: string, ok: boolean, detail?: unknown): void => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`) }

function picture(): Uint8Array<ArrayBuffer> {
  const png = new PNG({ width: 480, height: 300 })
  for (let y = 0; y < 300; y++) for (let x = 0; x < 480; x++) png.data.set(y > 190 ? [70, 98, 92, 255] : [214 - Math.round(y / 6), 220 - Math.round(y / 8), 214, 255], (y * 480 + x) * 4)
  return new Uint8Array(PNG.sync.write(png))
}
function pdf(): Uint8Array<ArrayBuffer> {
  const text = 'BT /F1 28 Tf 72 700 Td (Tide tables) Tj ET'
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let out = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const xref = out.length
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out) as Uint8Array<ArrayBuffer>
}

const cell = await startFilesContractServer({ graphIncarnation: 'inc-flat-1', anyFolder: true })
cell.folders.set('field', { id: 'field', name: 'Field notes', parentId: null, section: 'artifacts', order: 1 })
for (const [name, type, body] of [
  ['heron.png', 'image/png', picture()], ['tide-tables.pdf', 'application/pdf', pdf()],
  ['reading-list.md', 'text/markdown', new TextEncoder().encode('# Reading list\n\n- Teal and Teal, 1969\n- Pennings and Bertness, 2001\n')],
  ['counts.csv', 'text/csv', new TextEncoder().encode('stake,stems\n1,40\n2,31\n')], ['old-draft.txt', 'text/plain', new TextEncoder().encode('Superseded.\n')],
] as const) {
  const form = new FormData(); form.set('file', new File([body as Uint8Array<ArrayBuffer>], name, { type }))
  const r = await fetch(`${cell.base}/artifacts/${cell.graphId}/files`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}` }, body: form })
  if (!r.ok) throw new Error(`seed ${name}: ${r.status}`)
}
// Two datasheets in their own folder: one read plainly, one with a value the readers disagreed on.
cell.folders.set('sheets', { id: 'sheets', name: 'Datasheets', parentId: null, section: 'artifacts', order: 2 })
for (const [id, name] of [['ds-opa', 'ti-opa2134_DS.pdf'], ['ds-tps', 'ti-tps54331_DS.pdf']] as const) {
  const form = new FormData(); form.set('file', new File([pdf()], name, { type: 'application/pdf' })); form.set('artifactId', id); form.set('parentId', 'sheets')
  const r = await fetch(`${cell.base}/artifacts/${cell.graphId}/files`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}` }, body: form })
  if (!r.ok) throw new Error(`seed ${name}: ${r.status}`)
}
cell.datasheets.set('ds-opa', { part: 'OPA134', maker: '', productType: 'unknown', rowCount: 82, fileName: 'ti-opa2134_DS.pdf', families: ['OPA2134', 'OPA134', 'OPA4134'],
  params: [{ pred: 'gainBandwidth', typ: 8, unit: 'MHz', conf: 'medium' }, { pred: 'supplyVoltage', lo: 5, hi: 36, typ: 30, unit: 'V', conf: 'medium' }] })
cell.datasheets.set('ds-tps', { part: 'TPS54331', maker: 'Texas Instruments', productType: 'converter', rowCount: 44, fileName: 'ti-tps54331_DS.pdf', families: ['TPS54331'],
  params: [{ pred: 'vin', hi: 28, unit: 'V', conf: 'contested', diag: 'disagreement: "prose=?–28 vs roc=3.5–28"' }, { pred: 'iout', hi: 3, unit: 'A', conf: 'medium' }] })
const idOf = (name: string): string => { const hit = [...cell.artifacts.entries()].find(([, a]) => JSON.stringify(a).includes(name)); if (!hit) throw new Error(`no ${name}`); return hit[0] }
cell.wires.set('w-flat', { id: 'w-flat', sourceDocumentId: idOf('counts.csv'), targetDocumentId: idOf('reading-list.md'), targetGraphId: cell.graphId, predicate: 'supports', bidirectional: false })

const server = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'warn',
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, proxy: { '/files-cell': { target: cell.base, changeOrigin: true, rewrite: p => p.replace(/^\/files-cell/, '') } } } })
await server.listen()
const browser = await chromium.launch({ headless: process.env.SHRUBBERY_HEADED !== '1' })
const errors: string[] = []
const pass = process.env.PASS ?? 'all'
const geometry: Record<string, unknown> = {}

/** One painted colour of an element against the ground under it, through shadow roots. */
const contrastOf = (page: Page, selector: string, property: string) => page.locator(selector).first().evaluate((el, prop) => {
  type C = [number, number, number, number]
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const read = (css: string): C => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; return [d[0]!, d[1]!, d[2]!, d[3]! / 255] }
  const over = (a: C, b: C): C => [0, 1, 2].map(i => a[i]! * a[3] + b[i]! * (1 - a[3])).concat(1) as C
  const lum = (c: C) => { const f = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
  const chain: Element[] = []
  for (let at: Element | null = el; at; at = at.assignedSlot ?? at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) chain.unshift(at)
  const ground = chain.reduce<C>((under, at) => over(read(getComputedStyle(at).backgroundColor), under), [255, 255, 255, 1])
  const value = getComputedStyle(el).getPropertyValue(prop)
  const colour = value === 'none' ? 'transparent' : value.match(/(rgba?|color|oklab|oklch)\([^)]*\)/)?.[0] ?? value
  const [x, y] = [lum(over(read(colour), ground)), lum(ground)]
  return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100
}, property)
const css = (page: Page, selector: string, property: string) => page.locator(selector).first().evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property)

const boxes = (page: Page) => page.evaluate(() => {
  const pane = document.querySelector('.mn-files-pane')!, canvas = pane.querySelector('mn-files-canvas')?.shadowRoot
  const all = [...pane.querySelectorAll('button, select, input, .list [role=row], hoja-editor'), ...(canvas?.querySelectorAll('.card, .handle, button') ?? [])]
  return all.map(e => { const r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.getAttribute('title') ?? e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)} ${[r.x, r.y, r.width, r.height].map(n => Math.round(n * 10) / 10).join(' ')}` })
})

try {
  if (pass !== 'states') for (const skin of skins) for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' })
    await context.addInitScript('window.__name = (f) => f')
    const page = await context.newPage(); page.setDefaultTimeout(20_000)
    page.on('pageerror', e => errors.push(e.message))
    const look = async (screen: string): Promise<void> => {
      await page.waitForTimeout(450)
      await page.screenshot({ path: resolve(shots, `${skin}-${screen}-${theme}.png`) })
      geometry[`${skin}-${screen}-${theme}`] = await boxes(page)
    }
    const label = (what: string) => `${skin} ${theme}: ${what}`
    const flat = skin === 'emporium'
    await page.goto(`http://127.0.0.1:${port}/files-rudiments-browser-harness.html?cell=/files-cell&token=${cell.token}&graph=${cell.graphId}`)
    await page.evaluate(([s, t]) => { document.documentElement.dataset.theme = t; if (s !== 'garden') document.documentElement.dataset.skin = s }, [skin, theme] as const)
    await page.waitForFunction(() => (window as any).__filesHarness?.state?.visible === true)
    await page.evaluate(() => (window as any).__openFiles())
    const canvas = '.mn-files-pane mn-files-canvas'
    const card = (name: string) => page.locator(`${canvas} .card[role="option"][title="${name}"]`)
    const back = () => page.locator('.mn-files-pane [data-action="back"]').click()
    await page.locator('.mn-files-pane [data-face="canvas"]').click()
    await card('heron.png').waitFor(); await page.waitForTimeout(2500)
    const middle = async (name: string) => { const b = (await card(name).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
    await page.mouse.move(700, 780); await look('grid')
    await card('tide-tables.pdf').hover(); await look('hover')
    await card('heron.png').click(); await page.mouse.move(700, 780); await look('selected')
    if (flat) {
      check(label('a selected card has an ink edge, 3:1'), await contrastOf(page, `${canvas} .card[aria-selected="true"]`, 'border-top-color') >= 3 && await css(page, `${canvas} .card[aria-selected="true"]`, 'border-top-width') === '1px')
      check(label('the drawings keep their outline, 3:1'), await contrastOf(page, `${canvas} .card[title="tide-tables.pdf"] mn-file-glyph .outline`, 'stroke') >= 3)
    }
    await page.keyboard.press('ArrowRight'); await look('card-focus')
    // A drag in the open, then over the folder; Escape puts the card back.
    const from = await middle('heron.png'), folder = await middle('Field notes')
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 180, 640, { steps: 12 }); await look('dragging')
    if (flat) check(label('a dragged card keeps an edge'), await contrastOf(page, `${canvas} .card[data-dragging]`, 'border-top-color') >= 3)
    await page.mouse.move(folder.x + 12, folder.y + 8, { steps: 12 }); await look('drop-target')
    if (flat) check(label('the drop target is ringed, 3:1'), await contrastOf(page, `${canvas} .card[data-drop-target]`, 'box-shadow') >= 3)
    await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(300)

    // Every control of the header and the canvas shows the keyboard where it is.
    const focusShown = async (selector: string): Promise<void> => {
      const hit = page.locator(selector).first(); await hit.focus()
      const seen = await hit.evaluate(el => {
        const s = getComputedStyle(el), clipped = getComputedStyle(el.parentElement!).overflowX !== 'visible'
        const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && (!clipped || parseFloat(s.outlineOffset) < 0)
        return { visible: el.matches(':focus-visible'), ring: outline || (!clipped && s.boxShadow !== 'none'), clipped }
      })
      check(label(`focus shows on ${selector}`), seen.visible && seen.ring, seen)
    }
    await page.keyboard.press('Tab')
    if (flat) for (const s of ['.mn-files-pane .seg [data-face="canvas"]', '.mn-files-pane .seg [data-face="list"]', '.mn-files-pane select', '.mn-files-pane [data-action="trash"]', `${canvas} .controls button.word`]) await focusShown(s)
    await page.locator('.mn-files-pane .seg [data-face="canvas"]').focus(); await look('switch-focus')

    await page.locator('.mn-files-pane [data-face="list"]').click(); await page.locator('.mn-files-pane .list [data-key]', { hasText: 'heron.png' }).click(); await page.mouse.move(700, 780); await look('list')
    const open = async (name: string): Promise<void> => { await page.locator('.mn-files-pane .list [data-key]', { hasText: name }).dblclick(); await page.waitForTimeout(1500); await page.mouse.move(700, 880) }

    await open('heron.png'); await page.locator('.fpage .picture img').waitFor(); await look('picture')
    const title = page.locator('.mn-files-pane .reader-row .title')
    check(label('the picture\'s name is said once: the heading, not the row too'), await page.locator('.fpage h1').innerText() === 'heron.png' && !await title.isVisible() && await title.getAttribute('aria-hidden') === 'true')
    check(label('the count is out of sight while a file is open, and still in the live region'), await page.locator('.mn-files-pane > footer').evaluate(el => el.getBoundingClientRect().height <= 1)
      && /\d+ items/.test(await page.locator('.mn-files-pane > footer [role="status"][aria-live="polite"]').textContent() ?? ''))
    if (flat) {
      check(label('the notes field has a boundary, 3:1'), await contrastOf(page, '.fp-notes', 'border-top-color') >= 3 && await css(page, '.fp-notes', 'border-top-width') === '1px')
      for (const s of ['.mn-files-pane [data-action="back"]', '.mn-files-pane [data-action="download"]', '.fpage .hoja-editor__format-toggle']) { await page.keyboard.press('Tab'); await focusShown(s) }
    }
    await page.locator('.fpage .fp-notes .ProseMirror').click(); await look('notes-focus')
    if (flat) check(label('writing in the notes, the field has its edge, 3:1'), await contrastOf(page, '.fp-notes', 'outline-color') >= 3 && await css(page, '.fp-notes', 'outline-style') === 'solid')
    await back()
    await open('reading-list.md'); await look('text')
    const source = page.locator('.mn-files-pane [data-action="source"]')
    if (await source.count()) { await source.click(); await page.mouse.move(700, 880); await look('text-source') }
    await back()
    await open('tide-tables.pdf'); await page.locator('.mn-files-pane mn-reader, .mn-files-pane mn-pdf-reader').first().waitFor(); await page.waitForTimeout(1500); await look('pdf')
    check(label('a plain PDF has no heading of its own, so the row names it'), await title.count() === 1 && await title.innerText() === 'tide-tables.pdf')
    await back()
    // The list face removes a file, so Trash has a row; Restore brings it back for the next skin.
    await page.locator('.mn-files-pane .list [data-key]', { hasText: 'old-draft.txt' }).click(); await page.keyboard.press('Delete')
    await page.locator('.mn-files-pane footer .message').waitFor(); await page.mouse.move(700, 780); await look('undo')
    await page.locator('.mn-files-pane [data-action="trash"]').click(); await page.locator('.mn-files-pane .trash [data-key]').first().waitFor(); await look('trash')
    await page.locator('.mn-files-pane .trash [data-action="restore"]').first().click(); await page.waitForTimeout(800); await back()
    await page.locator('.mn-files-pane .list [data-key]', { hasText: 'old-draft.txt' }).waitFor()
    await page.locator('.mn-files-pane .list [data-key]', { hasText: 'heron.png' }).click({ button: 'right' })
    await page.locator('mn-context-menu button', { hasText: 'Show info' }).click(); await page.locator('mn-file-info').waitFor(); await page.mouse.move(700, 780); await look('info')
    await page.locator('.mn-files-pane [data-face="canvas"]').click(); await page.waitForTimeout(500)

    await card('Datasheets').dblclick(); await page.locator(`${canvas} .card[data-evidence]`).nth(1).waitFor(); await page.mouse.move(700, 780); await look('sheets')
    await card('ti-opa2134_DS.pdf').dblclick(); await page.locator('.fpage h1', { hasText: 'OPA2134' }).waitFor(); await page.mouse.move(700, 880); await look('sheet-page')
    check(label('a datasheet is headed by the part, so the row keeps the file\'s name'), await title.count() === 1 && await title.innerText() === 'ti-opa2134_DS.pdf')
    await back()

    // The phone's list, drawn by itself: this harness has no phone layout.
    await page.evaluate(() => {
      const list = document.createElement('mn-mobile-file-list'); list.id = 'phone'; list.style.cssText = 'position:fixed;inset:0;z-index:999;width:390px'
      document.body.append(list)
    })
    await page.waitForTimeout(400)
    const phone = page.locator('#phone .workspace-btn'); if (await phone.count()) await phone.click()
    await look('phone-sheet')
    // A narrow pane: the row stays one row, Back at one end and the tools at the other.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${page.url()}&forcePane=1`)
    await page.evaluate(([s, t]) => { document.documentElement.dataset.theme = t; if (s !== 'garden') document.documentElement.dataset.skin = s }, [skin, theme] as const)
    await page.waitForFunction(() => (window as any).__filesHarness?.state?.visible === true)
    await page.evaluate(() => (window as any).__openFiles()); await page.locator('.mn-files-pane [data-face="list"]').click()
    await open('heron.png'); await page.locator('.fpage .picture img').waitFor(); await look('narrow-picture')
    const rowShape = () => page.locator('.mn-files-pane .reader-row').evaluate(el => { const r = el.getBoundingClientRect(), at = (a: string) => el.querySelector(`[data-action="${a}"]`)!.getBoundingClientRect()
      return { oneRow: Math.abs(at('back').y - at('download').y) < 2, ends: at('back').x - r.x < 20 && r.right - at('download').right < 20, spill: el.scrollWidth - el.clientWidth } })
    const row = await rowShape()
    check(label('narrow: one row, Back and Download at its ends, nothing spills'), row.oneRow && row.ends && row.spill <= 0, row)
    // A name no heading repeats stays in the row at this width too.
    const named = async (screen: string, name: string): Promise<void> => {
      await look(screen); const shape = await rowShape()
      check(label(`narrow: the row names ${name}, on one row, nothing spills`), await title.isVisible() && await title.innerText() === name && shape.oneRow && shape.ends && shape.spill <= 0, shape)
    }
    await back(); await open('tide-tables.pdf'); await page.locator('.mn-files-pane mn-reader .pdfViewer .page canvas').first().waitFor(); await named('narrow-pdf', 'tide-tables.pdf')
    await back(); await open('Datasheets'); await card('ti-opa2134_DS.pdf').dblclick(); await page.locator('.fpage h1', { hasText: 'OPA2134' }).waitFor(); await named('narrow-sheet-page', 'ti-opa2134_DS.pdf')
    await context.close()
  }

  // The rarer states, last: they add a file and move a card, which would change every picture above.
  if (pass !== 'main') {
    const web = new FormData(); web.set('file', new File(['<h1>Marsh log</h1><p>Two herons at the weir.</p>'], 'marsh-log.html', { type: 'text/html' }))
    const sent = await fetch(`${cell.base}/artifacts/${cell.graphId}/files`, { method: 'POST', headers: { Authorization: `Bearer ${cell.token}` }, body: web })
    if (!sent.ok) throw new Error(`seed marsh-log.html: ${sent.status}`)
  }
  if (pass !== 'main') for (const skin of skins) for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' })
    await context.addInitScript('window.__name = (f) => f')
    const canvas = '.mn-files-pane mn-files-canvas', flat = skin === 'emporium'
    const label = (what: string) => `${skin} ${theme}: ${what}`
    const start = async (): Promise<Page> => {
      const page = await context.newPage(); page.setDefaultTimeout(20_000); page.on('pageerror', e => errors.push(e.message))
      await page.goto(`http://127.0.0.1:${port}/files-rudiments-browser-harness.html?cell=/files-cell&token=${cell.token}&graph=${cell.graphId}`)
      await page.evaluate(([s, t]) => { document.documentElement.dataset.theme = t; if (s !== 'garden') document.documentElement.dataset.skin = s }, [skin, theme] as const)
      await page.waitForFunction(() => (window as any).__filesHarness?.state?.visible === true)
      await page.evaluate(() => (window as any).__openFiles()); await page.locator('.mn-files-pane [data-face="canvas"]').click()
      await page.locator(`${canvas} .card[title="heron.png"]`).first().waitFor(); await page.waitForTimeout(1500)
      return page
    }
    const page = await start()
    const look = async (screen: string, of: Page = page): Promise<void> => { await of.waitForTimeout(450); await of.screenshot({ path: resolve(shots, `${skin}-${screen}-${theme}.png`) }) }
    const card = (name: string, of: Page = page) => of.locator(`${canvas} .card[role="option"][title="${name}"]:not([data-role="ghost"])`)
    const back = () => page.locator('.mn-files-pane [data-action="back"]').click()

    await page.emulateMedia({ contrast: 'more' }); await page.mouse.move(700, 780); await look('contrast-more')
    if (flat) check(label('more contrast frames a card at rest again, 3:1'), await contrastOf(page, `${canvas} .card[title="tide-tables.pdf"]`, 'border-top-color') >= 3)
    await page.emulateMedia({ contrast: 'no-preference', forcedColors: 'active' }); await card('heron.png').click(); await page.mouse.move(700, 780); await look('forced-colours')
    const outline = (selector: string, part?: string) => page.locator(`${canvas} ${selector}`).first().evaluate((el, pseudo) => { const s = getComputedStyle(el, pseudo); return s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth) }, part)
    check(label('forced colours: the selected card is outlined, the others are not'), await outline('.card[aria-selected="true"]', '::after') >= 2 && await outline('.card[title="Datasheets"]', '::after') === 0)
    await page.keyboard.press('ArrowRight'); await look('forced-colours-focus')
    check(label('forced colours: the card with the keyboard is outlined'), await outline('.card:focus-visible') >= 2)
    const [lift, over] = [(await card('heron.png').boundingBox())!, (await card('Field notes').boundingBox())!]
    await page.mouse.move(lift.x + 72, lift.y + 60); await page.mouse.down(); await page.mouse.move(over.x + 84, over.y + 70, { steps: 12 }); await look('forced-colours-drop')
    check(label('forced colours: the drop target is outlined'), await outline('.card[data-drop-target]') >= 2)
    await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(300)
    await page.emulateMedia({ contrast: null, forcedColors: null })
    if (flat) for (const end of ['counts.csv', 'reading-list.md']) check(label(`${end} is an end of a line and has an edge to end at`), await css(page, `${canvas} .card[title="${end}"]`, 'border-top-color') !== 'rgba(0, 0, 0, 0)')

    await card('heron.png').click(); await page.keyboard.press('Control+x'); await page.locator(`${canvas} .card[data-cut]`).waitFor(); await page.mouse.move(700, 780); await look('cut')
    await page.keyboard.press('Escape')
    await page.locator('.mn-files-pane button', { hasText: 'New folder' }).click(); await page.locator(`${canvas} .card[data-role="draft"]`).waitFor(); await look('draft')
    await page.keyboard.press('Escape')
    await card('Field notes').dblclick(); await page.locator('.mn-files-pane .files-empty, mn-files-canvas .files-empty').first().waitFor(); await page.mouse.move(700, 880); await look('empty-folder')
    await page.locator('.mn-files-pane nav button').first().click(); await card('heron.png').waitFor()

    // A long note: its picker opens beside the button that opened it.
    const row = page.locator('.mn-files-pane .reader-row .title'), body = page.locator('.fpage'), file = page.locator('.mn-files-pane')
    const said = async () => (await file.ariaSnapshot()).split('\n').filter(l => /heron\.png/.test(l) && !/button|article|region|img|toolbar/.test(l)).length
    await card('heron.png').dblclick(); await page.locator('.fpage .picture img').waitFor()
    check(label('the heading in view: the row does not repeat the name; it is said once'), !await row.isVisible() && await said() === 1, await said())
    const note = page.locator('.fpage .fp-notes .ProseMirror'); await note.click(); await page.keyboard.press('Control+End')
    if (!/line 30/.test(await note.innerText())) for (let i = 1; i <= 30; i++) { await page.keyboard.type(`Heron at the weir, line ${i}`); await page.keyboard.press('Enter') }
    const link = page.locator('.fpage .fp-notes button[aria-label="Link a document"]'); await link.scrollIntoViewIfNeeded(); await link.click()
    const tray = page.locator('.fpage .hoja-editor__wikilink-tray'); await tray.waitFor(); await look('note-picker')
    const at = { tray: (await tray.boundingBox())!, link: (await link.boundingBox())! }
    if (flat) check(label('the link picker opens beside its button, in view'), Math.abs(at.tray.y + at.tray.height - at.link.y) < 24 && at.tray.y < 860 && at.tray.y + at.tray.height > 90, at)
    await page.keyboard.press('Escape')

    await body.evaluate(el => { el.scrollTop = el.scrollHeight }); await page.waitForTimeout(300); await look('running-head')
    check(label('the heading scrolled away: the row names the file, quietly, and it is still said once'),
      await row.isVisible() && await row.innerText() === 'heron.png' && await css(page, '.mn-files-pane .reader-row .title', 'font-weight') === '400' && await said() === 1, await said())
    if (flat) check(label('the running head is 4.5:1'), await contrastOf(page, '.mn-files-pane .reader-row .title', 'color') >= 4.5)
    await body.evaluate(el => { el.scrollTop = 0 }); await page.waitForTimeout(300)
    check(label('the heading back in view: the row is silent again'), !await row.isVisible() && await said() === 1)
    await body.evaluate(el => { el.scrollTop = el.scrollHeight }); await page.waitForTimeout(300); await back()
    await card('marsh-log.html').dblclick(); await page.locator('.mn-files-pane [data-action="source"]').waitFor(); await page.waitForTimeout(800)
    check(label('the next file opens with its heading in view and a silent row'), !await row.isVisible())
    await look('source'); await page.locator('.mn-files-pane [data-action="source"]').click(); await page.mouse.move(700, 880); await look('source-on'); await back()

    // A contest is two tabs moving one card from the same base; a refused card is drawn from the state the component takes (no server path gives one).
    const dragTo = async (of: Page, toX: number, toY: number) => { const b = (await card('old-draft.txt', of).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2
      await of.bringToFront(); await of.mouse.move(x, y); await of.mouse.down(); await of.mouse.move(toX, toY, { steps: 12 }); await of.mouse.up(); await of.waitForTimeout(900) }
    await dragTo(page, 420, 600)      // placed once, so both tabs move it from a position the cell holds
    const other = await start()
    await dragTo(page, 420, 700); await dragTo(other, 760, 600)
    await other.locator(`${canvas} .card[data-role="ghost"]`).waitFor(); await other.mouse.move(1000, 780); await look('contested', other)
    await other.locator(`${canvas} .card[data-role="ghost"]`).click(); await other.waitForTimeout(1200); await other.close()
    await page.locator(canvas).evaluate(el => { const c = el as unknown as { input: Record<string, unknown> }; const key = el.shadowRoot!.querySelector('.card[title="heron.png"]')!.getAttribute('data-card-key')!
      c.input = { ...c.input, placementStates: { [key]: 'rejected' } } })
    await page.locator(`${canvas} .card[data-state="rejected"]`).waitFor(); await look('refused')
    await context.close()
  }
} catch (error) {
  check('scenario completed', false, error instanceof Error ? error.message : String(error))
} finally {
  check('no page errors', errors.length === 0, errors)
  writeFileSync(resolve(shots, 'geometry.json'), JSON.stringify(geometry, null, 1))
  await browser.close(); await server.close(); await cell.close()
}
process.exit(failed ? 1 : 0)
