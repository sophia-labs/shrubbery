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
// Ways of setting the two voices that were tried and not chosen. They live here, not in the component: TRY=<name>
// lays one over the shipped manner so that it can be photographed beside it.
const P = "sh-chat-panel[data-skin='emporium']"
const tries: Record<string, string> = {
  // The name runs in at the head of the first line, as in a play text set solid.
  runin: `${P} .message { display: block; } ${P} :is(.message, .message.user) .message-byline { position: static !important; float: left; width: auto !important; margin: 0 0.6em 0 0 !important; padding-top: 0 !important; line-height: var(--mn-leading-prose, 1.72) !important; text-align: start !important; }
          ${P} .message-author::after { content: '.'; }
          ${P} .message-bubble, ${P} .message-content, ${P} .message-content .markdown-content { display: block; }`,
  // Names above, and the person's own speech in italic.
  italic: `${P} :is(.message, .message.user) .message-byline { position: static !important; width: auto !important; margin: 0 0 1px !important; padding-top: 0 !important; text-align: start !important; line-height: 1.5 !important; }
           ${P} .message.user .message-content { font-style: italic; }
           ${P} .message.user .message-byline { color: var(--sh-chat-quiet) !important; }`,
  // The names in a left column at every width, speeches indented to it.
  column: `${P} .message { padding-inline-start: 4.75rem; }
           ${P} :is(.message, .message.user) .message-byline { position: absolute !important; left: 0; right: auto !important; width: 4.25rem !important; margin: 0 !important; padding-top: 0.12rem !important; line-height: var(--mn-leading-prose, 1.72) !important; text-align: start !important; }
           ${P} .message-pause { margin-inline-start: -4.75rem; }`,
}
const tryName = process.env.TRY
if (tryName && !tries[tryName]) throw new Error(`TRY must be one of ${Object.keys(tries).join(', ')}`)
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
const stages = [['steps', 'chat-kernel--steps', 'chat-kernel--steps-dark'], ['steps-ja', 'chat-kernel--steps-ja', 'chat-kernel--steps-ja-dark'], ['transcript', 'chat-kernel--transcript', 'chat-kernel--transcript-dark'], ['waiting', 'chat-kernel--transcript-waiting', 'chat-kernel--transcript-waiting-dark'], ['apparatus', 'chat-kernel--apparatus', 'chat-kernel--apparatus-dark'], ['prose', 'chat-kernel--prose-and-states', 'chat-kernel--prose-and-states-dark'], ['live', 'chat-kernel--live-panel', 'chat-kernel--dark-panel']] as const
try {
  for (const skin of skins) for (const { width, rail, label } of widths) for (const theme of ['light', 'dark'] as const) for (const [name, day, night] of stages) {
    if (onlyStages && !onlyStages.includes(name)) continue
    const ctx = await browser.newContext({ viewport: rail ? { width: 1280, height: 900 } : { width, height: width <= 600 ? 844 : 1000 }, deviceScaleFactor: 2, colorScheme: theme })
    const page = await ctx.newPage()
    await page.goto(`http://127.0.0.1:${port}/iframe.html?id=${theme === 'dark' ? night : day}&viewMode=story&globals=skin:${skin};theme:${theme}`)
    await page.waitForSelector('sh-chat-panel .messages-container', { timeout: 30_000 })
    if (tryName) await page.addStyleTag({ content: tries[tryName]! })
    if (rail) await page.locator('sh-chat-panel').evaluate((el, w) => { const p = el as HTMLElement; p.style.width = `${w}px`; p.style.marginLeft = 'auto'; p.style.borderLeft = '1px solid color-mix(in srgb, currentColor 30%, transparent)'; p.style.setProperty('--sh-pane-title-display', 'none') }, width)
    await page.waitForTimeout(1200)
    const base = `stage-${name}${tryName ? `-try-${tryName}` : ''}-${skin}-${label}-${theme}`
    await page.locator('sh-chat-panel .messages-container').evaluate(el => { el.scrollTop = el.scrollHeight })
    await page.waitForTimeout(400)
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
          speech: Array.from(new Set(Array.from(document.querySelectorAll('sh-chat-panel .message .message-bubble > .message-content')).map(function (el) { const cs = getComputedStyle(el); return el.closest('.message').classList.contains('user') ? 'user ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily.split(',')[0] : 'reply ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily.split(',')[0] }))),
          names: Array.from(document.querySelectorAll('sh-chat-panel .message')).map(function (el) { const b = el.querySelector('.message-byline'); const r = b.getBoundingClientRect(); const t = el.querySelector('.message-bubble').getBoundingClientRect(); return { name: b.textContent.trim(), shown: r.width > 0 && getComputedStyle(b).display !== 'none', continues: el.classList.contains('continues'), inside: r.left >= -1 && r.right <= window.innerWidth + 1, hanging: r.right <= t.left } }),
        }
      })()`) as { panel: number; conversation: { w: number; h: number } | null; apparatus: { h: number; content: number } | null; apparatusControls: number; hiddenControls: number; field: { w: number; h: number } | null; send: { w: number; h: number } | null; hint: { w: number; h: number } | null; hintText: string | null; foot: unknown; title: unknown; speech: string[]; names: { name: string; shown: boolean; continues: boolean; inside: boolean; hanging: boolean }[] }
      console.log('measure', base, JSON.stringify(m))
      const fail = (why: string) => { console.log('CHECK-FAIL', base, why); process.exitCode = 1 }
      if (m.conversation && m.conversation.h < Math.min(170, 0.39 * m.panel)) fail(`conversation ${m.conversation.h}px of ${m.panel}px`)
      if (m.hiddenControls > 0) fail(`${m.hiddenControls} controls above the field are hidden`)
      if (!m.field || m.field.h < 40 || !m.send || m.send.h < 20) fail('the field or Send lost its place')
      if (!m.hintText) fail('the key hint left the page')
      if (skin === 'emporium' && !tryName) {
        const faces = new Set(m.speech.map(face => face.replace(/^(user|reply) /, '')))
        if (faces.size > 1) fail(`the two voices are not set alike: ${m.speech.join(' | ')}`)
        const unnamed = m.names.filter(n => !n.continues && !n.shown)
        if (unnamed.length > 0) fail(`${unnamed.length} turns without a drawn name`)
        const outside = m.names.filter(n => n.shown && !n.inside)
        if (outside.length > 0) fail(`a name leaves the pane: ${outside.map(n => n.name).join(', ')}`)
      }
      if (rail && width <= 260 && m.hint && m.hint.w > 2) fail(`hint still drawn at ${width}px: ${m.hint.w}px wide`)
      if (!rail && width >= 1000 && m.hint && m.hint.w < 20) fail(`hint hidden at ${width}px`)
    }
    await page.locator('sh-chat-panel .messages-container').evaluate(el => { el.scrollTop = 0 })
    await page.waitForTimeout(300)
    await shot(join(out, `${base}-top.png`))
    if (process.env.CHECK && skin === 'emporium' && !tryName) {
      // Scrolled away from the end: the way back is drawn, and it lies under the text, over none of it.
      const jump = await page.evaluate(`(() => {
        const b = document.querySelector('sh-chat-panel .scroll-to-bottom'); const c = document.querySelector('sh-chat-panel .messages-container')
        if (!b || !c) return null
        return { top: Math.round(b.getBoundingClientRect().top), textEnds: Math.round(c.getBoundingClientRect().bottom), scrolls: c.scrollHeight > c.clientHeight + 40 }
      })()`) as { top: number; textEnds: number; scrolls: boolean } | null
      if (jump && jump.top < jump.textEnds) { console.log('CHECK-FAIL', base, `the way back covers ${jump.textEnds - jump.top}px of the text`); process.exitCode = 1 }
      const steps = await page.evaluate(`(() => {
        const vis = function (el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
        const runs = Array.from(document.querySelectorAll('sh-chat-panel .step-run')).filter(function (run) { return run.querySelector('.step-line') })
        return {
          runs: runs.length,
          linesShown: runs.filter(function (run) { return vis(run.querySelector('.step-line')) }).length,
          cardsShownClosed: runs.filter(function (run) { return !run.classList.contains('open') }).reduce(function (n, run) { return n + Array.from(run.querySelectorAll('.tool-call-header')).filter(vis).length }, 0),
          reasonsShown: Array.from(document.querySelectorAll('sh-chat-panel .tool-call-error')).filter(vis).length,
          reasons: document.querySelectorAll('sh-chat-panel .tool-call-error').length,
          marked: Array.from(document.querySelectorAll('sh-chat-panel .step-clause:not([data-state="done"])')).map(function (c) { const cs = getComputedStyle(c); return c.getAttribute('data-state') + ' ' + cs.fontStyle + ' ' + cs.fontWeight }),
        }
      })()`) as { runs: number; linesShown: number; cardsShownClosed: number; reasonsShown: number; reasons: number; marked: string[] }
      console.log('measure-steps', base, JSON.stringify(steps), JSON.stringify(jump))
      const bad = (why: string) => { console.log('CHECK-FAIL', base, why); process.exitCode = 1 }
      if (steps.linesShown !== steps.runs) bad(`${steps.runs - steps.linesShown} runs of steps without a drawn line`)
      if (steps.cardsShownClosed > 0) bad(`${steps.cardsShownClosed} step cards drawn under a closed line`)
      if (steps.reasonsShown !== steps.reasons) bad('a failure’s reason is folded away')
      if (steps.marked.some(mark => /^(waiting|failed|refused) /.test(mark) && !/ normal [5-9]00$/.test(mark))) bad(`a step that did not finish is not marked: ${steps.marked.join(' | ')}`)
    }
    if (name.startsWith('steps') && skin === 'emporium' && !tryName) {
      const line = page.locator('sh-chat-panel .step-line').first()
      await line.click()
      await page.locator('sh-chat-panel .tool-call-header').nth(1).click()
      await page.waitForTimeout(400)
      await shot(join(out, `${base}-open.png`))
      const open = await page.locator('sh-chat-panel .step-run.open .tool-call-details').count()
      if (process.env.CHECK && open < 1) { console.log('CHECK-FAIL', base, 'an opened line shows no call with its arguments'); process.exitCode = 1 }
    }
    console.log('shot', base)
    await ctx.close()
  }
} finally {
  await browser.close()
  server.close()
}
