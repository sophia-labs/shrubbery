/**
 * Real-browser proof that graph panels give their WebGL contexts back.
 *
 * A page has about sixteen live contexts; past that the browser takes the oldest
 * one, which is how a long-lived graph went blank after other panels had come and
 * gone. This mounts and removes a second <mn-graph-panel> beside the production
 * sh-graph-host twenty times, counting every context the page ever made.
 *
 *   pnpm --dir apps/organism test:graph-context-browser
 *   SHRUBBERY_BROWSER_ENGINE=webkit pnpm --dir apps/organism test:graph-context-browser
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, webkit, type Page } from 'playwright'
import { PNG } from 'pngjs'
import { createServer } from 'vite'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.SHRUBBERY_GRAPH_CONTEXT_PORT ?? 5207)
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const CYCLES = 20

const RAIL = 'sh-graph-host mn-graph-panel mn-graph-three'
const LEAF = '#leaf mn-graph-three'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

// Runs before the app: remember every WebGL context the page creates. A string,
// so that the TypeScript loader adds nothing the page does not have. The list
// is weak: WebKit counts a lost context until it is collected, so a counter that
// held them would run the page out of contexts by itself.
const COUNT_CONTEXTS = `
  window.__contexts = []
  const seen = new WeakSet()
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const context = getContext.call(this, type, ...rest)
    if (context && /webgl/.test(type) && !seen.has(context)) {
      seen.add(context)
      window.__contexts.push(new WeakRef(context))
    }
    return context
  }
`

const contexts = (page: Page): Promise<{ made: number; live: number }> => page.evaluate(() => {
  const made = (window as unknown as { __contexts: WeakRef<WebGLRenderingContext>[] }).__contexts
  return { made: made.length, live: made.filter(ref => ref.deref()?.isContextLost() === false).length }
})

/** A second panel, fed the rail panel's own projection, in a box over the page. */
async function mountLeaf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const source = document.querySelector('sh-graph-host')!.shadowRoot!.querySelector('mn-graph-panel')! as unknown as Record<string, unknown>
    let box = document.querySelector<HTMLElement>('#leaf')
    if (!box) {
      box = document.createElement('div')
      box.id = 'leaf'
      box.style.cssText = 'position:fixed;left:0;top:60px;width:420px;height:360px;display:flex;z-index:100'
      document.body.append(box)
    }
    const panel = document.createElement('mn-graph-panel') as unknown as HTMLElement & Record<string, unknown>
    panel.style.cssText = 'display:flex;flex:1'
    for (const key of ['title', 'status', 'nodes', 'edges', 'documentNodes', 'documentEdges', 'viewMode']) panel[key] = source[key]
    box.replaceChildren(panel)
  })
  await page.locator(`${LEAF} canvas`).waitFor({ state: 'visible' })
}

const removeLeaf = (page: Page): Promise<void> => page.evaluate(() => {
  document.querySelector('#leaf')!.replaceChildren()
})

/** The canvas holds a picture: many colours, not one flat box. */
async function assertDraws(page: Page, selector: string, label: string): Promise<void> {
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const png = PNG.sync.read(await page.locator(`${selector} canvas`).screenshot({ type: 'png' }))
  const colors = new Set<string>()
  for (let offset = 0; offset < png.data.length; offset += 4 * 19) {
    colors.add(`${png.data[offset]},${png.data[offset + 1]},${png.data[offset + 2]}`)
  }
  assert(colors.size > 24, `${label}: the canvas had only ${colors.size} sampled colours`)
}

const server = await createServer({
  root: appDir,
  configFile: resolve(appDir, 'vite.config.ts'),
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
  logLevel: 'warn',
})
await server.listen()
const browser = await engine.launch({ headless: process.env.SHRUBBERY_HEADED !== '1' })

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
  const pageErrors: string[] = []
  const tooMany: string[] = []
  page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  page.on('console', (message) => {
    if (/too many active webgl/i.test(message.text())) tooMany.push(message.text())
  })
  await page.addInitScript(COUNT_CONTEXTS)
  await page.goto(`http://127.0.0.1:${port}/graph-browser-harness.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.locator(`${RAIL} canvas`).waitFor({ state: 'visible', timeout: 60_000 })

  const start = await contexts(page)
  assert(start.live === 1, `one panel should hold one context, holds ${start.live} of ${start.made}`)

  // Mount and remove a whole panel.
  let peak = 0
  for (let cycle = 1; cycle <= CYCLES; cycle++) {
    await mountLeaf(page)
    peak = Math.max(peak, (await contexts(page)).live)
    await removeLeaf(page)
    const after = await contexts(page)
    assert(after.live === 1, `cycle ${cycle}: ${after.live} contexts live after the panel was removed (${after.made} made)`)
  }
  assert(peak === 2, `two panels on screen held ${peak} contexts`)
  await assertDraws(page, RAIL, `rail after ${CYCLES} panels`)

  // The panel's own empty and loading states take its renderer out too: the
  // ordinary way the app did this (document view, then a board or Files).
  await mountLeaf(page)
  for (let cycle = 1; cycle <= CYCLES; cycle++) {
    await page.evaluate(async () => {
      const panel = document.querySelector('#leaf mn-graph-panel') as HTMLElement & { status: string; updateComplete: Promise<unknown> }
      panel.status = 'loading'
      await panel.updateComplete
      panel.status = 'ready'
      await panel.updateComplete
    })
    await page.locator(`${LEAF} canvas`).waitFor({ state: 'visible' })
    const now = await contexts(page)
    assert(now.live === 2, `state cycle ${cycle}: ${now.live} contexts live (${now.made} made)`)
  }
  await assertDraws(page, LEAF, 'panel after its loading states')

  // Moving a panel in the DOM keeps its canvas and camera.
  const beforeMove = await contexts(page)
  const sameCanvas = await page.evaluate(async () => {
    const panel = document.querySelector('#leaf mn-graph-panel')!
    const root = panel.shadowRoot!.querySelector('mn-graph-three')!.shadowRoot!
    const before = root.querySelector('canvas')
    const wrapper = document.createElement('div')
    wrapper.style.cssText = 'display:flex;flex:1'
    document.querySelector('#leaf')!.append(wrapper)
    wrapper.append(panel)
    await new Promise(done => setTimeout(done, 100))
    return before !== null && root.querySelector('canvas') === before
  })
  assert(sameCanvas, 'moving the panel replaced its canvas')
  assert((await contexts(page)).made === beforeMove.made, 'moving the panel made a new context')
  await assertDraws(page, LEAF, 'moved panel')

  // Taken out for a while and put back, it releases and then draws again.
  await page.evaluate(async () => {
    const panel = document.querySelector('#leaf mn-graph-panel')!
    const home = panel.parentElement!
    panel.remove()
    await new Promise(done => setTimeout(done, 100))
    ;(window as unknown as { __kept: unknown }).__kept = { panel, home }
  })
  assert((await contexts(page)).live === 1, 'a removed panel kept its context')
  await page.evaluate(() => {
    const { panel, home } = (window as unknown as { __kept: { panel: Element; home: Element } }).__kept
    home.append(panel)
  })
  await page.locator(`${LEAF} canvas`).waitFor({ state: 'visible' })
  assert((await contexts(page)).live === 2, 'a reconnected panel did not take a context')
  await assertDraws(page, LEAF, 'reconnected panel')

  // A context the browser takes away is said, and can be drawn again.
  const loseLeafContext = (): Promise<void> => page.locator(`${LEAF} canvas`).evaluate((canvas) => {
    const extension = (canvas as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    ;(window as unknown as { __lose: unknown }).__lose = extension
    extension.loseContext()
  })
  const notice = page.locator(`${LEAF} .context-lost`)
  await loseLeafContext()
  await notice.waitFor({ state: 'visible' })
  await page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext())
  await notice.waitFor({ state: 'detached' })
  await assertDraws(page, LEAF, 'restored panel')
  await loseLeafContext()
  await notice.waitFor({ state: 'visible' })
  await notice.locator('button').click()
  await notice.waitFor({ state: 'detached' })
  await assertDraws(page, LEAF, 'redrawn panel')

  await removeLeaf(page)
  const end = await contexts(page)
  assert(end.live === 1, `${end.live} contexts live at the end`)
  await assertDraws(page, RAIL, 'rail at the end')
  // WebKit counts a lost context until its collector reaches it, so this rapid
  // churn can draw its warning although only the contexts counted above are live.
  // Its count is reported; that the live graphs survived is asserted above.
  if (engine === chromium) assert(tooMany.length === 0, `the browser ran out of contexts: ${tooMany[0]}`)
  assert(pageErrors.length === 0, `page errors:\n${pageErrors.join('\n')}`)

  process.stdout.write(`${JSON.stringify({ ok: true, browser: engine.name(), cycles: CYCLES, start, peak, end, outOfContextWarnings: tooMany.length })}\n`)
} finally {
  await browser.close().catch(() => undefined)
  await server.close()
}
