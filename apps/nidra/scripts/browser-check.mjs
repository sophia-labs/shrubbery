// node scripts/browser-check.mjs <base-url> <out-dir> [--waitlist]
//
// A headless Chrome over CDP (its own profile) walks every page of the site at 1440 px and 390 px,
// in light and dark (the system preference, emulated), and checks what a reader would notice:
// the console stays clean (CSP refusals included), there is no horizontal scroll, the page scrolls
// as a document (the surface grew to its content; no inner scroller), the legal line is in the
// footer, and each page shows its own heading. Full-page screenshots of each go into <out-dir>.
// --waitlist also submits the home page's waitlist form (a real POST: only against a local Worker).
// --resolve=<host>:<ip> pins a host to an address (a DNS change this machine's resolver has not seen yet).
// --beacon also checks Cloudflare's Web Analytics beacon on every page: its script loads and it reports
// (on a proxied zone, to the site's own /cdn-cgi/rum).
// Exits 1 if a check fails.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const [base, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const tryWaitlist = process.argv.includes('--waitlist')
const beacon = process.argv.includes('--beacon')
const insights = []
const resolve = process.argv.find((a) => a.startsWith('--resolve='))?.slice('--resolve='.length)
if (!base || !out) {
  console.error('usage: node scripts/browser-check.mjs <base-url> <out-dir> [--waitlist]')
  process.exit(2)
}
mkdirSync(out, { recursive: true })
const LEGAL = 'Nidra is built on NVIDIA Auto Ontology (Apache-2.0). Sophia Labs is not affiliated with NVIDIA.'
const PAGES = [['home', '/', 'Nidra'], ['how-it-works', '/how-it-works', 'How it works'], ['run-locally', '/run-locally', 'Run it locally'], ['download', '/download', 'Advanced']]
const WIDTHS = [['desktop', 1440, 900], ['phone', 390, 844]]
const port = 9300 + Math.floor(Math.random() * 400)
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${out}/profile`, '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', ...(resolve ? [`--host-resolver-rules=MAP ${resolve.split(':')[0]} ${resolve.split(':')[1]}`] : []), 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const failures = []
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what) }

let ws
let id = 0
const pending = new Map()
let logs = []
const DEEP = `window.__deep = (sel, root = document, out = []) => { root.querySelectorAll(sel).forEach((e) => out.push(e)); root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) window.__deep(sel, e.shadowRoot, out) }); return out };`

try {
  let target
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(200)
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page') } catch {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(m.params.type)) logs.push(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`)
    if (m.method === 'Runtime.exceptionThrown') logs.push(`EXCEPTION: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`)
    if (m.method === 'Log.entryAdded' && m.params.entry.level !== 'verbose' && m.params.entry.level !== 'info') logs.push(`log.${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url ?? ''}`)
    if (m.method === 'Network.responseReceived' && /cloudflareinsights\.com|\/cdn-cgi\/rum/.test(m.params.response.url)) insights.push({ url: m.params.response.url, status: m.params.response.status })
    if (m.method === 'Network.loadingFailed' && /cloudflareinsights/.test(m.params.errorText + (m.params.blockedReason ?? ''))) insights.push({ url: m.params.requestId, status: 0, error: m.params.errorText })
  }
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.result?.exceptionDetails) throw new Error(`evaluate failed: ${r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text}`)
    return r.result?.result?.value
  }
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable')
  if (beacon) await cdp('Network.enable')

  for (const [scheme] of [['light'], ['dark']]) {
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })
    for (const [size, width, height] of WIDTHS) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: size === 'phone' ? 2 : 1, mobile: size === 'phone' })
      for (const [name, path, heading] of PAGES) {
        if (scheme === 'dark' && name !== 'home' && name !== 'download') continue
        logs = []
        const seenBefore = insights.length
        await cdp('Page.navigate', { url: `${base}${path}` })
        let ready = false
        for (let i = 0; i < 100 && !ready; i++) {
          await sleep(100)
          ready = await ev(`(() => { ${DEEP} const s = __deep('nidra-surface')[0]; const cells = __deep('[data-face]'); return !!s && cells.length > 0 && parseFloat(s.style.height || '0') > 200 })()`).catch(() => false)
        }
        // Let fonts load and the surface's fit-to-content settle (a ResizeObserver round or two).
        await ev('document.fonts.ready.then(() => true)')
        for (let i = 0; i < 30; i++) {
          await sleep(100)
          const inner = await ev(`(() => { ${DEEP} const o = __deep('nidra-surface')[0]?.querySelector('[data-layout-node-kind="grid"]'); return o ? o.scrollHeight - o.clientHeight : -1 })()`)
          if (inner <= 1) break
        }
        const tag = `${name} ${size} ${scheme}`
        check(ready, `${tag}: the page laid out from the graph`)
        const m = await ev(`(async () => { ${DEEP} await document.fonts.ready;
          const s = __deep('nidra-surface')[0]; const outer = s?.querySelector('[data-layout-node-kind="grid"]');
          const h1 = __deep('[data-face] h1')[0]?.textContent?.trim();
          return { sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight,
            innerScroll: outer ? outer.scrollHeight - outer.clientHeight : -1,
            wide: __deep('[data-face]').filter((f) => f.scrollWidth > f.clientWidth + 1).map((f) => f.dataset.face + ' ' + f.scrollWidth + '>' + f.clientWidth), legal: __deep('footer .legal')[0]?.textContent ?? '', h1,
            skin: document.documentElement.dataset.skin, theme: document.documentElement.dataset.theme, title: document.title } })()`)
        check(m.sw <= m.iw, `${tag}: no horizontal scroll (${m.sw} <= ${m.iw})`)
        check(m.wide.length === 0, `${tag}: no section is wider than its column${m.wide.length ? ` (${m.wide.join(', ')})` : ''}`)
        check(m.sh > m.ih && m.innerScroll <= 1, `${tag}: scrolls as a document (page ${m.sh}px, inner scroller ${m.innerScroll}px)`)
        check(m.legal === LEGAL, `${tag}: the legal line is in the footer`)
        check(m.h1 === heading, `${tag}: the heading is "${heading}" (${m.h1})`)
        check(m.skin === 'nidra' && m.theme === scheme, `${tag}: data-skin=nidra data-theme=${scheme} (${m.skin}/${m.theme})`)
        check(logs.length === 0, `${tag}: the console is clean${logs.length ? `\n      ${logs.join('\n      ')}` : ''}`)
        if (beacon) {
          for (let i = 0; i < 30 && !insights.slice(seenBefore).some((r) => /beacon\.min\.js/.test(r.url)); i++) await sleep(100)
          const here = insights.slice(seenBefore)
          check(here.some((r) => /static\.cloudflareinsights\.com\/beacon\.min\.js/.test(r.url) && r.status === 200), `${tag}: the analytics beacon script loads (${here.map((r) => `${r.status} ${r.url.split('?')[0]}`).join(', ') || 'no request'})`)
        }
        const fold = await cdp('Page.captureScreenshot', { format: 'png' })
        writeFileSync(`${out}/${name}-${size}-${scheme}-fold.png`, Buffer.from(fold.result.data, 'base64'))
        // The whole page: a viewport as tall as the document (so nothing is captured that a reader would not see).
        await cdp('Emulation.setDeviceMetricsOverride', { width, height: Math.min(m.sh, 12000), deviceScaleFactor: size === 'phone' ? 2 : 1, mobile: size === 'phone' })
        await sleep(500)
        const full = await ev('document.documentElement.scrollHeight')
        await cdp('Emulation.setDeviceMetricsOverride', { width, height: Math.min(full, 12000), deviceScaleFactor: size === 'phone' ? 2 : 1, mobile: size === 'phone' })
        await sleep(300)
        const shot = await cdp('Page.captureScreenshot', { format: 'png' })
        writeFileSync(`${out}/${name}-${size}-${scheme}.png`, Buffer.from(shot.result.data, 'base64'))
        await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: size === 'phone' ? 2 : 1, mobile: size === 'phone' })
      }
    }
  }

  if (tryWaitlist) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `${base}/#waitlist` })
    await sleep(2500)
    const result = await ev(`(async () => { ${DEEP}
      const form = __deep('#waitlist form')[0]; form.querySelector('[name=email]').value = 'browser-check@example.org';
      form.requestSubmit(); for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); const j = __deep('.joined')[0]; if (j) return j.textContent.trim(); const e = __deep('.form-error')[0]; if (e) return 'ERROR ' + e.textContent } return 'nothing' })()`)
    check(/You are on the list/.test(result), `the waitlist form posts and confirms (${result})`)
    const shot = await cdp('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${out}/waitlist-joined.png`, Buffer.from(shot.result.data, 'base64'))
  }
  if (beacon) {
    // The beacon reports on page hide too: leave the last page, then look for its reports.
    await cdp('Page.navigate', { url: 'about:blank' })
    await sleep(1500)
    // On a proxied zone it reports to the site's own /cdn-cgi/rum (cloudflareinsights.com/cdn-cgi/rum otherwise).
    const reports = insights.filter((r) => /\/cdn-cgi\/rum/.test(r.url))
    check(reports.length > 0 && reports.every((r) => r.status >= 200 && r.status < 300), `the beacon reports (${reports.length} reports to ${[...new Set(reports.map((r) => new URL(r.url).host))].join(', ') || 'nowhere'}: ${[...new Set(reports.map((r) => r.status))].join(', ') || 'none'})`)
  }
} catch (e) {
  check(false, `the check ran: ${e instanceof Error ? e.message : e}`)
} finally {
  try { ws?.close() } catch {}
  chrome.kill()
}
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nall checks passed')
process.exit(failures.length ? 1 : 0)
