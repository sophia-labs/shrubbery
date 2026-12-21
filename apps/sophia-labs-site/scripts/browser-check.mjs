// node scripts/browser-check.mjs [out-dir]     (pnpm check:browser [out-dir], after pnpm build)
//
// Serves dist/ on a free loopback port and opens it in headless Chromium (Playwright) from 320 px through
// 1440 px, in light and dark, with script and without. Fails (exit 1) when:
//   - any command block's text is wider than its box (a command a person is meant to run is clipped
//     or must be scrolled sideways), with script (inside mn-code-block) or without (the plain <pre>);
//   - a command's copied text is not one line, or differs from the text shown;
//   - the page scrolls sideways, or the console reports an error.
// With <out-dir>, writes full-page screenshots (deviceScaleFactor 2) and the phone hero alone.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(join(process.cwd(), 'noop.js'))
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = createRequire(import.meta.url)('playwright')) }

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.sh': 'text/plain; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon',
}

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '')
  let file = join(DIST, path || 'index.html')
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/`

const failures = []
const check = (ok, what) => { if (!ok) { failures.push(what); console.log(`FAIL ${what}`) } }

/** Every command box on the page: is its text wider than the box? Runs in the page. */
function measure() {
  return [...document.querySelectorAll('mn-code-block')].map((el) => {
    const pre = el.shadowRoot?.querySelector('pre') ?? el.querySelector('pre')
    const shown = (pre?.textContent ?? '').replace(/\n$/, '')
    return {
      id: el.id,
      defined: !!el.shadowRoot,
      scrollWidth: pre?.scrollWidth ?? -1,
      clientWidth: pre?.clientWidth ?? -1,
      boxRight: el.getBoundingClientRect().right,
      code: el.getAttribute('code') ?? '',
      shown,
    }
  })
}

const browser = await chromium.launch()
try {
  for (const script of [true, false]) {
    for (const scheme of ['light', 'dark']) {
      if (!script && scheme === 'dark') continue // without script the page is light
      for (const width of [320, 390, 781, 1024, 1440]) {
        const tag = `${width}px ${scheme}${script ? '' : ' no-script'}`
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme, javaScriptEnabled: script })
        const page = await ctx.newPage()
        const errors = []
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
        page.on('pageerror', (e) => errors.push(String(e)))
        await page.goto(base, { waitUntil: 'networkidle' })
        await page.evaluate(() => document.fonts.ready)
        if (script) await page.waitForFunction(() => [...document.querySelectorAll('mn-code-block')].every((el) => el.shadowRoot?.querySelector('pre')))
        const mentions = page.getByRole('checkbox', { name: 'Include mentions' })
        const sample = page.locator('#path-sample')
        check((await sample.innerText()).includes('3 paths'), tag + ' letter paths by address')
        await mentions.check()
        check((await sample.innerText()).includes('Letter 2299'), tag + ' letter path by mention')
        if (await page.locator('.follow-mentions').count()) {
          check(await page.locator('.follow-mentions').isVisible() && !await page.locator('.follow-mail').isVisible(), tag + ' link follows the chosen reading')
          check(new URL(await page.locator('.follow-mentions').getAttribute('href')).searchParams.get('mentions') === '1',tag + ' mentions destination')
        }
        await mentions.uncheck()
        check(await page.locator('.slip').count() === 2, tag + ' early printings')
        const blocks = await page.evaluate(measure)
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
        check(blocks.length > 0, `${tag}: no command blocks found`)
        for (const b of blocks) {
          check(b.defined === script, `${tag}: ${b.id} ${script ? 'not drawn by mn-code-block' : 'drawn without script?'}`)
          check(b.scrollWidth <= b.clientWidth, `${tag}: ${b.id} text is ${b.scrollWidth}px wide in a ${b.clientWidth}px box`)
          check(b.boxRight <= width, `${tag}: ${b.id} box ends at ${Math.round(b.boxRight)}px, past the ${width}px viewport`)
          check(!b.code.includes('\n'), `${tag}: ${b.id} copies more than one line`)
          check(b.shown.replace(/^\$ /, '') === b.code, `${tag}: ${b.id} shows "${b.shown}" but copies "${b.code}"`)
        }
        check(!sideways, `${tag}: the page scrolls sideways`)
        check(errors.length === 0, `${tag}: console errors: ${errors.join(' | ')}`)
        console.log(`${tag}: ${blocks.length} command blocks, widest text ${Math.max(...blocks.map((b) => b.scrollWidth - b.clientWidth))}px over its box (<= 0 fits)`)
        if (out) {
          const name = `home-${width}-${script ? scheme : 'nojs'}`
          await page.screenshot({ path: join(out, `${name}.png`), fullPage: true })
          if (width === 390 && script) await page.locator('.hero').screenshot({ path: join(out, `hero-390-${scheme}.png`) })
        }
        await ctx.close()
      }
    }
  }
} finally {
  await browser.close()
  server.close()
}
console.log(failures.length ? `${failures.length} failed` : 'all checks passed')
process.exit(failures.length ? 1 : 0)
