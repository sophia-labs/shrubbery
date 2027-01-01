/**
 * chat-stage-shots.mts — pictures of the chat panel's Storybook stages, for the states the local cell cannot reach
 * (a turn that wrote, a carried window and its seam, a notice, a question, the balance). These are FIXTURES on a
 * stage: they show how a state is drawn, and prove nothing about a running conversation.
 *   pnpm -C apps/storybook build-storybook && SHOTS_DIR=<dir> pnpm -C apps/organism exec tsx scripts/chat-stage-shots.mts
 *   SKINS=emporium,garden,98,glass,hotdog-stand · WIDTHS=240r,420r,1100,390
 *   A width ending in r is a rail: the panel that wide, docked at the right of a 1280x900 desktop window (so the
 *   phone's rules do not apply). A bare width is the whole window. CHECK=1 measures and fails on what must hold.
 *   STAGES=apparatus limits the stages.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../storybook/storybook-static')
const out = process.env.SHOTS_DIR ?? 'chat-stage-shots'
mkdirSync(out, { recursive: true })
const skins = (process.env.SKINS ?? 'emporium').split(',')
const widths = (process.env.WIDTHS ?? '420').split(',').map(spec => ({ width: Number.parseInt(spec, 10), rail: spec.endsWith('r'), label: spec }))
const onlyStages = process.env.STAGES?.split(',')
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
  try {
    const body = await readFile(join(root, path === '/' ? 'index.html' : path))
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body)
  } catch { res.writeHead(404).end() }
})
await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
const port = (server.address() as { port: number }).port
const browser = await chromium.launch({ headless: true })
const stages = [['apparatus', 'chat-kernel--apparatus', 'chat-kernel--apparatus-dark'], ['prose', 'chat-kernel--prose-and-states', 'chat-kernel--prose-and-states-dark'], ['live', 'chat-kernel--live-panel', 'chat-kernel--dark-panel']] as const
try {
  for (const skin of skins) for (const { width, rail, label } of widths) for (const theme of ['light', 'dark'] as const) for (const [name, day, night] of stages) {
    if (onlyStages && !onlyStages.includes(name)) continue
    const ctx = await browser.newContext({ viewport: rail ? { width: 1280, height: 900 } : { width, height: width <= 600 ? 844 : 1000 }, deviceScaleFactor: 2, colorScheme: theme })
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${port}/iframe.html?id=${theme === 'dark' ? night : day}&viewMode=story&globals=skin:${skin};theme:${theme}`)
    await page.waitForSelector('sh-chat-panel .messages-container', { timeout: 30_000 })
    if (rail) await page.locator('sh-chat-panel').evaluate((el, w) => { const p = el as HTMLElement; p.style.width = `${w}px`; p.style.marginLeft = 'auto'; p.style.borderLeft = '1px solid color-mix(in srgb, currentColor 30%, transparent)' }, width)
    await page.waitForTimeout(1200)
    const base = `stage-${name}-${skin}-${label}-${theme}`
    const shot = (path: string) => rail ? page.locator('sh-chat-panel').screenshot({ path }) : page.screenshot({ path })
    await shot(join(out, `${base}.png`))
    if (process.env.CHECK) {
      // Measured in the browser: the conversation's share, the hint, the title's room, the weight of one's own words.
      // A string, so the bundler adds nothing the page does not have.
      const m = await page.evaluate(`(() => {
        const q = function (sel) { return document.querySelector('sh-chat-panel ' + sel) }
        const box = function (sel) { const el = q(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } }
        const apparatus = q('.composer-apparatus')
        const controls = Array.from(document.querySelectorAll('sh-chat-panel .composer-apparatus button, sh-chat-panel .composer-apparatus textarea'))
        return {
          panel: Math.round(document.querySelector('sh-chat-panel').getBoundingClientRect().height),
          conversation: box('.messages-wrapper'),
          apparatus: apparatus ? { h: apparatus.clientHeight, content: apparatus.scrollHeight } : null,
          apparatusControls: controls.length,
          hiddenControls: controls.filter(function (c) { const cs = getComputedStyle(c); return cs.display === 'none' || cs.visibility === 'hidden' }).length,
          field: box('.composer-input-wrapper'),
          send: box('.send-button'),
          hint: box('.composer-hint'),
          hintText: q('.composer-hint') ? q('.composer-hint').textContent.trim() : null,
          foot: box('.composer-foot'),
          title: box('.super-bar-chat-title'),
          ownWeights: Array.from(document.querySelectorAll('sh-chat-panel .message.user')).map(function (el) { return (el.classList.contains('long') ? 'long' : 'short') + ':' + getComputedStyle(el.querySelector('.message-content')).fontWeight }),
        }
      })()`) as { panel: number; conversation: { w: number; h: number } | null; apparatus: { h: number; content: number } | null; apparatusControls: number; hiddenControls: number; field: { w: number; h: number } | null; send: { w: number; h: number } | null; hint: { w: number; h: number } | null; hintText: string | null; foot: unknown; title: unknown; ownWeights: string[] }
      console.log('measure', base, JSON.stringify(m))
      const fail = (why: string) => { console.log('CHECK-FAIL', base, why); process.exitCode = 1 }
      if (m.conversation && m.conversation.h < Math.min(170, 0.39 * m.panel)) fail(`conversation ${m.conversation.h}px of ${m.panel}px`)
      if (m.hiddenControls > 0) fail(`${m.hiddenControls} controls above the field are hidden`)
      if (!m.field || m.field.h < 40 || !m.send || m.send.h < 20) fail('the field or Send lost its place')
      if (!m.hintText) fail('the key hint left the page')
      if (skin === 'emporium' && m.ownWeights.some(w => w !== 'short:600' && w !== 'long:400')) fail(`own weights ${m.ownWeights.join(' ')}`)
      if (rail && width <= 260 && m.hint && m.hint.w > 2) fail(`hint still drawn at ${width}px: ${m.hint.w}px wide`)
      if (width >= 380 && name !== 'apparatus' && m.hint && m.hint.w < 20) fail(`hint hidden at ${width}px`)
    }
    await page.locator('sh-chat-panel .messages-container').evaluate(el => { el.scrollTop = 0 })
    await page.waitForTimeout(300)
    await shot(join(out, `${base}-top.png`))
    console.log('shot', base)
    await ctx.close()
  }
} finally {
  await browser.close()
  server.close()
}
