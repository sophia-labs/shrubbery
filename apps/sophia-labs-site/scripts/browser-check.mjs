// node scripts/browser-check.mjs [out-dir]     (pnpm check:browser [out-dir], after pnpm build)
//
// Serves dist/ on a free loopback port, under the response headers dist/_headers gives each path, and opens both
// pages in headless Chromium (Playwright) from 320 px through 1440 px, in light and dark, with script and without.
// Fails (exit 1) when:
//   - any command block's text is wider than its box (a command a person is meant to run is clipped
//     or must be scrolled sideways), with script (inside mn-code-block) or without (the plain <pre>);
//   - a command's copied text is not one line, or differs from the text shown;
//   - a page scrolls sideways, text is clipped by its box, or the console reports an error (a CSP violation is one);
//   - either page is served with any policy but scripts/csp.txt;
//   - a page in the light fetches a night plate, or a page in the dark shows or fetches a day plate that has a night drawing;
//   - printed from either theme, a plate is missing or reversed, or any text is not dark on light;
//   - in forced colours, a plate has no paper of its own, the caution has no rule, or words take the colour of the ground;
//   - "Open the reader" ends below the first screen, on a phone the part its browser's bars leave;
//   - in print the caution has no rule;
//   - the caption of a command wraps onto its box, or a phone loses the labels of the table of places;
//   - the reader does not give the answer §1 prints for the query §1 prints.
// With <out-dir>, writes full-page screenshots (deviceScaleFactor 2) and the phone hero alone.
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(join(process.cwd(), 'noop.js'))
let chromium
try { ({ chromium } = require('playwright')) } catch { ({ chromium } = createRequire(import.meta.url)('playwright')) }

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
/** The whole policy, kept apart from _headers so that a source added there fails here. */
const siteCsp = readFileSync(new URL('csp.txt', import.meta.url), 'utf8').trim()
const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.sh': 'text/plain; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
}

/** dist/_headers as Cloudflare reads it: every rule whose path matches applies in order; `! Name` drops a header, a repeated name joins. */
const rules = readFileSync(join(DIST, '_headers'), 'utf8').trim().split(/\n\s*\n/).map((block) => {
  const [path, ...lines] = block.split('\n')
  return { match: new RegExp('^' + path.trim().split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'), lines: lines.map((line) => line.trim()) }
})
function headersFor(path) {
  const headers = new Map()
  for (const { match, lines } of rules) {
    if (!match.test(path)) continue
    for (const line of lines) {
      if (line.startsWith('!')) { headers.delete(line.slice(1).trim().toLowerCase()); continue }
      const at = line.indexOf(':')
      const name = line.slice(0, at).toLowerCase()
      const value = line.slice(at + 1).trim()
      headers.set(name, headers.has(name) ? headers.get(name) + ', ' + value : value)
    }
  }
  return Object.fromEntries(headers)
}

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = join(DIST, normalize(path))
  if (file.startsWith(DIST) && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (!file.startsWith(DIST) || !existsSync(file)) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...headersFor(path) })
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
      captionLines: (() => { const label = el.shadowRoot?.querySelector('.label'); return label ? Math.round(label.getBoundingClientRect().height / (parseFloat(getComputedStyle(label).fontSize) * 1.5)) : 1 })(),
      code: el.getAttribute('code') ?? '',
      shown,
    }
  })
}

/** Text wider than the box that hides or scrolls it, and pictures that did not load. Runs in the page. */
function clipped() {
  const wide = [...document.querySelectorAll('main *, header *, footer *')].filter((el) => {
    const box = el.getBoundingClientRect()
    if (!box.width || el.closest('svg, pre, .plate')) return false
    return box.right > document.documentElement.clientWidth + 1 || (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible')
  })
  return wide.map((el) => `${el.tagName.toLowerCase()}.${el.className}`).slice(0, 5)
}

/** What print or forced colours would lose: plates, and text that is not dark on light. Runs in the page. */
function paper() {
  const luminance = (color) => { const [r, g, b] = color.match(/[\d.]+/g).map(Number); return (.2126 * r + .7152 * g + .0722 * b) / 255 }
  const solid = (color) => !/, 0\)$/.test(color) && color !== 'transparent'
  const all = [...document.querySelectorAll('body, body *')].flatMap((el) => [el, ...(el.shadowRoot?.querySelectorAll('*') ?? [])]).filter((el) => el.checkVisibility() && !el.closest('svg'))
  const spoken = all.filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()))
  return {
    schemes: [document.documentElement, document.body].map((el) => getComputedStyle(el).colorScheme).join(),
    pale: spoken.filter((el) => luminance(getComputedStyle(el).color) > .3).map((el) => `${el.localName}.${el.className}`).slice(0, 5),
    dark: [document.documentElement, ...all].filter((el) => solid(getComputedStyle(el).backgroundColor) && luminance(getComputedStyle(el).backgroundColor) < .7 && !el.matches('.letter-card *')).map((el) => `${el.localName}.${el.className}`).slice(0, 5),
    plates: [...document.querySelectorAll('.plate')].filter((el) => el.checkVisibility()).map((el) => {
      const style = getComputedStyle(el), box = el.getBoundingClientRect()
      const ink = el.localName === 'svg' ? el.querySelector('path')?.getTotalLength() > 0
        : el.localName === 'img' ? el.naturalWidth > 0 : style.backgroundImage.includes('-night.webp')
      return { name: el.getAttribute('class'), drawn: box.width > 40 && box.height > 40 && ink, exact: style.printColorAdjust === 'exact', filter: style.filter, ground: style.backgroundColor }
    }),
    caution: [...document.querySelectorAll('.caution')].map((el) => parseFloat(getComputedStyle(el).borderLeftWidth)),
  }
}

/** The switch between the two readings of the letters. */
async function letters(page, tag) {
  const mentions = page.getByRole('checkbox', { name: 'Include mentions' })
  const sample = page.locator('#path-sample')
  check((await sample.innerText()).includes('3 paths'), tag + ' letter paths by address')
  await mentions.check()
  check((await sample.innerText()).includes('Letter 2299'), tag + ' letter path by mention')
  check(await page.locator('.follow-mentions').isVisible() && !await page.locator('.follow-mail').isVisible(), tag + ' link follows the chosen reading')
  check(new URL(await page.locator('.follow-mentions').getAttribute('href')).searchParams.get('mentions') === '1', tag + ' mentions destination')
  await mentions.uncheck()
}

const PAGES = [['front', ''], ['tools', 'tools/']]
/** Screen heights by width. A phone's browser takes `bars` of its screen (Safari's bars, both showing). */
const SCREENS = { 320: { height: 568, bars: 108 }, 375: { height: 667, bars: 114 }, 390: { height: 844, bars: 180 } }
const screen = (width) => SCREENS[width] ?? { height: 900, bars: 0 }
const browser = await chromium.launch()
try {
  for (const [name, path] of PAGES) for (const script of [true, false]) {
    for (const system of ['light', 'dark']) {
      // Without script the page is light whatever the system asks for.
      const scheme = script ? system : 'light'
      for (const width of [320, 375, 390, 781, 1024, 1440]) {
        const { height, bars } = screen(width)
        const tag = `/${path} ${width}px ${system}${script ? '' : ' no-script'}`
        const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: system, javaScriptEnabled: script })
        const page = await ctx.newPage()
        const errors = []
        const fetched = []
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
        page.on('pageerror', (e) => errors.push(String(e)))
        page.on('request', (r) => fetched.push(new URL(r.url()).pathname))
        const response = await page.goto(base + path, { waitUntil: 'networkidle' })
        const csp = response.headers()['content-security-policy'] ?? ''
        check(csp === siteCsp, `${tag}: served with "${csp}"`)
        check((response.headers()['cache-control'] ?? '').includes('no-transform'), `${tag}: may be transformed in transit`)
        await page.evaluate(() => document.fonts.ready)
        // With script off Chromium loads images eagerly and page timers never fire.
        // Otherwise walk the page to trigger all the lazy images.
        if (script) await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)) }
          scrollTo(0, 0)
        })
        await page.waitForLoadState('networkidle')
        const night = fetched.filter((file) => file.endsWith('-night.webp'))
        const shown = await page.locator('.plate').evaluateAll((all) => all.filter((el) => getComputedStyle(el).display !== 'none').map((el) => [el.classList.contains('by-night'), el.classList.contains('by-day'), el.localName !== 'img' || el.naturalWidth > 0]))
        check(shown.every(([, , loaded]) => loaded), `${tag}: a plate did not load`)
        if (scheme === 'light') check(night.length === 0 && shown.every(([isNight]) => !isNight), `${tag}: night plates by day: ${night}`)
        else check(shown.every(([, isDay]) => !isDay) && night.length === shown.filter(([isNight]) => isNight).length, `${tag}: at night ${shown.length} plates, night files ${night}`)
        const both = night.map((file) => file.replace('-night', '')).filter((file) => fetched.includes(file))
        check(both.length === 0, `${tag}: day plates fetched at night: ${both}`)
        if (name === 'front') {
          await letters(page, tag)
          check(await page.locator('.slip').count() === 2, tag + ' early printings')
          const labels = await page.locator('.cell-label').evaluateAll((all) => all.filter((el) => el.checkVisibility()).length)
          check(labels === (width <= 560 ? 8 : 0), `${tag}: ${labels} labels in the table of places`)
          check(await page.getByRole('columnheader', { name: 'What leaves your machine' }).count() === 1, `${tag}: a column head lost to assistive technology`)
          // From the top of the page: the switch above has scrolled it.
          const bottom = await page.locator('.hero .primary').evaluate((el) => Math.round(el.getBoundingClientRect().bottom + scrollY))
          check(bottom > 0 && bottom <= height - bars, `${tag}: the way in ends at ${bottom}px, and the first screen at ${height - bars}px`)
          const plate = await page.locator('.hero .plate').evaluateAll((all) => all.filter((el) => el.checkVisibility()).map((el) => Math.round(el.getBoundingClientRect().top + scrollY)))
          check(plate.length === 1, `${tag}: ${plate.length} frontispieces`)
          if (width === 390) check(plate[0] < height, `${tag}: the frontispiece begins at ${plate[0]}px, below the screen`)
          if (script && bars) console.log(`  ${width}x${height} ${system}: the way in ends at ${bottom}px of ${height - bars}, the frontispiece begins at ${plate[0]}px`)
        } else {
          if (script) await page.waitForFunction(() => [...document.querySelectorAll('mn-code-block')].every((el) => el.shadowRoot?.querySelector('pre')))
          const blocks = await page.evaluate(measure)
          check(blocks.length > 0, `${tag}: no command blocks found`)
          for (const b of blocks) {
            check(b.defined === script, `${tag}: ${b.id} ${script ? 'not drawn by mn-code-block' : 'drawn without script?'}`)
            check(b.scrollWidth <= b.clientWidth, `${tag}: ${b.id} text is ${b.scrollWidth}px wide in a ${b.clientWidth}px box`)
            check(b.boxRight <= width, `${tag}: ${b.id} box ends at ${Math.round(b.boxRight)}px, past the ${width}px viewport`)
            check(b.captionLines <= 1, `${tag}: ${b.id} caption is ${b.captionLines} lines`)
            check(!b.code.includes('\n'), `${tag}: ${b.id} copies more than one line`)
            check(b.shown.replace(/^\$ /, '') === b.code, `${tag}: ${b.id} shows "${b.shown}" but copies "${b.code}"`)
          }
        }
        const cut = await page.evaluate(clipped)
        check(cut.length === 0, `${tag}: clipped or past the edge: ${cut.join(', ')}`)
        check(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `${tag}: the page scrolls sideways`)
        check(errors.length === 0, `${tag}: console errors: ${errors.join(' | ')}`)
        if (out) {
          const file = `${name}-${width}-${script ? system : 'nojs-' + system}`
          await page.screenshot({ path: join(out, `${file}.png`), fullPage: true })
        }
        await ctx.close()
      }
    }
    console.log(`/${path} ${script ? 'with' : 'without'} script: checked`)
  }
  // Paper and forced colours, from both themes.
  for (const [name, path] of PAGES) for (const colorScheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 900 }, colorScheme })
    const page = await ctx.newPage()
    const tag = `/${path} ${colorScheme}`
    const plates = name === 'front' ? 4 : 0
    const settle = () => page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)) }
      await Promise.all([...document.images].filter((image) => image.checkVisibility()).map((image) => image.decode()))
    })
    await page.goto(base + path, { waitUntil: 'networkidle' })
    await settle()
    await page.emulateMedia({ media: 'print', colorScheme })
    const print = await page.evaluate(paper)
    check(print.plates.length === plates && print.plates.every((plate) => plate.drawn && plate.exact && plate.filter === 'none'), `${tag} print: plates ${JSON.stringify(print.plates)}`)
    check(print.schemes === 'light,light', `${tag} print: the canvas is ${print.schemes}`)
    check(!print.pale.length && !print.dark.length, `${tag} print: pale text ${print.pale}, dark ground ${print.dark}`)
    check(print.caution.length === 1 && print.caution[0] >= 2, `${tag} print: caution rule ${print.caution}`)
    await page.emulateMedia({ media: null, colorScheme })
    if (out) await page.pdf({ path: join(out, `${name}-${colorScheme}.pdf`), format: 'A4', margin: { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' } })
    await page.emulateMedia({ media: 'screen', colorScheme, forcedColors: 'active' })
    const forced = await page.evaluate(paper)
    check(forced.plates.length === plates && forced.plates.every((plate) => plate.drawn && plate.filter === 'none' && plate.ground === 'rgb(247, 246, 241)'), `${tag} forced colours: plates ${JSON.stringify(forced.plates)}`)
    check(forced.caution.length === 1 && forced.caution[0] >= 4, `${tag} forced colours: caution rule ${forced.caution}`)
    const lost = await page.evaluate(() => {
      const ground = getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).join()
      return [...document.querySelectorAll('main *')].filter((el) => !el.closest('svg') && el.checkVisibility() && [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()))
        .filter((el) => getComputedStyle(el).color.match(/\d+/g).slice(0, 3).join() === ground && /, 0\)$/.test(getComputedStyle(el).backgroundColor)).map((el) => el.outerHTML.slice(0, 80))
    })
    check(!lost.length, `${tag} forced colours: text in the colour of its ground ${lost}`)
    if (out) await page.screenshot({ path: join(out, `${name}-forced-${colorScheme}.png`), fullPage: true })
    await ctx.close()
    console.log(`${tag}: print and forced colours checked`)
  }
  // §1 prints a query and its answer. Ask the reader, as it is served here, the same question.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage()
  await page.goto(base)
  const query = await page.locator('.query').innerText()
  const printed = await page.locator('.answer tbody :is(th, td)').allInnerTexts()
  await page.goto(base + 'try/?example=hamlet')
  await page.locator('[data-act="view"][data-id="query"]:visible').first().click()
  await page.locator('#query').fill(query)
  await page.locator('button[data-act="run"]:visible').first().click()
  await page.locator('#results tbody tr').first().waitFor()
  const answered = await page.locator('#results tbody td').evaluateAll((cells) => cells.map((cell) => cell.innerText.trim()))
  check(printed.length === 2 && answered.length === 2 && printed.every((text, i) => answered[i].includes(text)), `the reader answers ${JSON.stringify(answered)}, the page prints ${JSON.stringify(printed)}`)
  console.log(`the reader answers the printed query with ${JSON.stringify(answered)}`)
  await ctx.close()
} finally {
  await browser.close()
  server.close()
}
console.log(failures.length ? `${failures.length} failed` : 'all checks passed')
process.exit(failures.length ? 1 : 0)
