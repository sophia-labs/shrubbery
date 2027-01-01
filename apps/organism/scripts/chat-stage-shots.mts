/**
 * chat-stage-shots.mts — pictures of the chat panel's Storybook stages, for the states the local cell cannot reach
 * (a turn that wrote, a carried window and its seam, a notice, a question, the balance). These are FIXTURES on a
 * stage: they show how a state is drawn, and prove nothing about a running conversation.
 *   pnpm -C apps/storybook build-storybook && SHOTS_DIR=<dir> pnpm -C apps/organism exec tsx scripts/chat-stage-shots.mts
 *   SKINS=emporium,garden,98,glass,hotdog-stand · WIDTHS=420,280,1100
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
const widths = (process.env.WIDTHS ?? '420').split(',').map(Number)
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
  for (const skin of skins) for (const width of widths) for (const theme of ['light', 'dark'] as const) for (const [name, day, night] of stages) {
    const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, colorScheme: theme })
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${port}/iframe.html?id=${theme === 'dark' ? night : day}&viewMode=story&globals=skin:${skin};theme:${theme}`)
    await page.waitForSelector('sh-chat-panel .messages-container', { timeout: 30_000 })
    await page.waitForTimeout(1200)
    const base = `stage-${name}-${skin}-${width}-${theme}`
    await page.screenshot({ path: join(out, `${base}.png`) })
    await page.locator('sh-chat-panel .messages-container').evaluate(el => { el.scrollTop = 0 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(out, `${base}-top.png`) })
    console.log('shot', base)
    await ctx.close()
  }
} finally {
  await browser.close()
  server.close()
}
