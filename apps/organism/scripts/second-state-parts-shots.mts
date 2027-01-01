/**
 * second-state-parts-shots.mts: the status bar's states, the faces, the object cards and the workflow views, photographed
 * one scene at a time from second-state-parts-harness.html. The shell itself is design-council-shots.mts (ONLY=proof).
 *   SHOTS_DIR=<dir> pnpm -C apps/organism exec tsx scripts/second-state-parts-shots.mts
 *   PROOF_SKINS=default,garden,glass · SCENES=bar-states,home · PROOF_CHECK=1 fails on text under WCAG AA
 */
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { classCatalogFrom, findClassEntry, objectTriplesQuery, sparqlRows, triplesFromRows, typedObjectModel, typesOf, parseNTriplesTerm } from '@shrubbery/nucleus/object-faces'
import { DREAM_REPORT, loadFixtures, queryRows, TYPED_ITEM, UNFIT_ITEM, vocabFixture } from '../../../packages/runtime/src/object-view/__tests__/typed-fixture-store.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..'), out = resolve(process.env.SHOTS_DIR!), want = Number(process.env.DC_PORT ?? 5396)
mkdirSync(out, { recursive: true })
const store = loadFixtures(), catalog = classCatalogFrom(vocabFixture()), contract = findClassEntry(catalog, DREAM_REPORT)!
const model = (iri: string) => { const triples = triplesFromRows(sparqlRows(queryRows(store, objectTriplesQuery(iri)))); return typedObjectModel({ iri, types: typesOf(iri, triples), triples, contract, catalog }) }
const json = (iri: string) => JSON.parse(parseNTriplesTerm(queryRows(store, `SELECT ?j WHERE { GRAPH ?g { <${iri}> <http://mnemosyne.dev/workflow#json> ?j } }`).rows[0]!.j!).value)
const typed = model(TYPED_ITEM), unfit = model(UNFIT_ITEM)
const models = { typed, unfit, json: [json(TYPED_ITEM), json(UNFIT_ITEM)], itemClass: { iri: DREAM_REPORT, label: contract.label, plural: contract.plural, columns: typed.fields.map((f) => ({ key: f.key, label: f.label })) } }
const server = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port: want, strictPort: false, hmr: false }, logLevel: 'error' })
await server.listen()
const port = (server.httpServer!.address() as { port: number }).port
const browser = await chromium.launch()
let bad = 0
try {
  const open = async (skin: string, theme: string, scene: string) => {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 760 }, reducedMotion: 'reduce' }); const page = await ctx.newPage(); const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript('window.__name = (f) => f'); await page.addInitScript((m) => { (window as any).__models = m }, models)
    await page.goto(`http://127.0.0.1:${port}/second-state-parts-harness.html?skin=${skin}&theme=${theme}&scene=${scene}`)
    await page.waitForFunction(() => (window as any).__done, undefined, { timeout: 120_000 }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(600)
    return { ctx, page, errors }
  }
  const first = await open('garden', 'light', 'home'); const all = await first.page.evaluate(() => (window as any).__scenes as string[]); await first.ctx.close()
  const scenes = process.env.SCENES ? process.env.SCENES.split(',') : all
  const jobs: { skin: string; theme: string; scene: string }[] = []
  for (const skin of (process.env.PROOF_SKINS ?? 'default').split(',').map((s) => s === 'default' ? 'emporium' : s)) for (const theme of ['light', 'dark']) jobs.push(...scenes.map((scene) => ({ skin, theme, scene })))
  const work = async (): Promise<void> => { for (let j = jobs.shift(); j; j = jobs.shift()) {
    const { skin, theme, scene } = j
    const { ctx, page, errors } = await open(skin, theme, scene)
    if (scene === 'wf-scene-focus') { await page.keyboard.press('Tab'); await page.evaluate(() => (window as any).__focusTab()); await page.waitForTimeout(500) }
    if (scene.startsWith('focus-')) { await page.keyboard.press('Tab'); const ok = await page.evaluate(() => { const f = (r: Document | ShadowRoot): HTMLElement | null => { const h = r.querySelector<HTMLElement>((window as any).__focus); if (h) return h; for (const e of r.querySelectorAll('*')) if (e.shadowRoot) { const x = f(e.shadowRoot); if (x) return x } return null }; const t = f(document); t?.focus(); return !!t && t.matches(':focus-visible') }); if (!ok) { bad++; console.log('NO FOCUS', skin, theme, scene) } await page.waitForTimeout(200) }
    const err = await page.evaluate(() => (window as any).__error); if (err || errors.length) { bad++; console.log('BAD', skin, theme, scene, err, errors.slice(0, 2)) }
    await page.screenshot({ path: join(out, `${skin === 'emporium' ? 'default' : skin}-${scene}-${theme}.png`), animations: 'disabled', caret: 'hide' })
    if (process.env.PROOF_CHECK) for (const l of await page.evaluate(audit)) { bad++; console.log('UNDER AA', skin, theme, scene, l) }
    await ctx.close()
  } }
  await Promise.all([work(), work(), work()])
} finally { await browser.close(); await server.close() }
console.log(`done, ${bad} bad`)
process.exit(bad ? 1 : 0)

function audit(): string[] {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })!
  const px = (c: string, base: number[]) => { cx.fillStyle = `rgb(${base.join(',')})`; cx.fillRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
  const parent = (e: Element): Element | null => e.assignedSlot ?? e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null)
  const out: string[] = []; const seen = new Set<string>()
  const walk = (r: Document | ShadowRoot) => { for (const e of r.querySelectorAll('*')) { if (e.shadowRoot) walk(e.shadowRoot)
    const ph = (e as HTMLInputElement).placeholder; const text = ph ? `placeholder ${ph}` : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join(' ').trim(); if (!text || ['STYLE', 'SCRIPT', 'OPTION'].includes(e.tagName)) continue
    const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2 || (e as HTMLButtonElement).disabled) continue
    const chain: Element[] = []; for (let p: Element | null = e; p; p = parent(p)) chain.push(p)
    if (chain.some((p) => p.matches('[aria-hidden=true]'))) continue // decoration
    let bg = [255, 255, 255]; for (const p of chain.reverse()) bg = px(getComputedStyle(p).backgroundColor, bg)
    const fg = px((ph ? getComputedStyle(e, '::placeholder') : getComputedStyle(e)).getPropertyValue(e instanceof SVGElement ? 'fill' : 'color'), bg); const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x); const ratio = (hi! + 0.05) / (lo! + 0.05)
    if (ratio < 4.5) { const k = `${ratio.toFixed(2)} ${e.tagName.toLowerCase()}.${e.className} "${text.slice(0, 40)}"`; if (!seen.has(k)) { seen.add(k); out.push(k) } } } }
  walk(document); return out
}
