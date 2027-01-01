/**
 * reader-room-gardend-browser.mts: the reading room (src/read/) in a browser with touch, on a real gardend with a
 * throwaway profile. What is asked of each mark is asked of the engine, not of the page.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:reader-room     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { chromium, webkit, type Browser, type BrowserContext, type Page, type WebSocketRoute } from 'playwright'
import { GRAPH, OTHER, startReaderServer, type ReaderServer } from './reader-room-scenes.mjs'

const webkitRun = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit'
const only = process.env.READER_ROOM_ONLY ? new RegExp(process.env.READER_ROOM_ONLY) : null

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const same = (found: unknown, wanted: unknown, what: string): void =>
  assert(JSON.stringify(found) === JSON.stringify(wanted), `${what}: ${JSON.stringify(found)}, not ${JSON.stringify(wanted)}`)

async function until<T>(what: string, look: () => Promise<T | null | undefined | false>, ms = 20_000): Promise<T> {
  const end = Date.now() + ms
  let last: unknown
  while (Date.now() < end) {
    try { const found = await look(); if (found) return found } catch (error) { last = error }
    await new Promise((next) => setTimeout(next, 120))
  }
  throw new Error(`${what} did not happen in ${ms / 1000} s${last ? `: ${(last as Error).message}` : ''}`)
}

const SIZES = {
  'ipad-13-sideways': { width: 1376, height: 1032 },
  'ipad-13-upright': { width: 1032, height: 1376 },
  'ipad-11-sideways': { width: 1210, height: 834 },
  'ipad-11-upright': { width: 834, height: 1210 },
  'ipad-air-upright': { width: 820, height: 1180 },
  half: { width: 680, height: 1032 },
  narrow: { width: 390, height: 844 },
} as const
type Size = keyof typeof SIZES

interface Room { readonly page: Page; readonly context: BrowserContext; readonly errors: string[] }

/** A network that can be taken away whole: what is asked anew, and the sockets that are open. */
async function breakable(context: BrowserContext): Promise<(off: boolean) => Promise<void>> {
  let off = false
  const sockets = new Set<WebSocketRoute>()
  await context.routeWebSocket(/.*/, (socket) => {
    if (off) { void socket.close(); return }
    sockets.add(socket)
    socket.connectToServer()
  })
  return async (now) => {
    off = now
    await context.setOffline(now)
    if (now) for (const socket of sockets) await socket.close().catch(() => {})
    sockets.clear()
  }
}

async function open(browser: Browser, server: ReaderServer, query: string, size: Size = 'ipad-11-sideways', context?: BrowserContext): Promise<Room> {
  const within = context ?? await browser.newContext({ viewport: SIZES[size], hasTouch: true, reducedMotion: 'reduce' })
  const page = await within.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f')
  await page.goto(`${server.origin}/read.html${query}`)
  await page.locator('body[data-read="reading"], body[data-read="library"], body[data-read="error"]').waitFor({ timeout: 90_000 })
  return { page, context: within, errors }
}
const item = (what: string, more = ''): string => `?graph=${GRAPH}&${what}${more}`

/** The words are on the page, and the page is at rest. */
async function readable(page: Page): Promise<void> {
  await page.locator('mn-reading-room .chapter p, mn-reading-room .textLayer span').first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(300)
}

/** Where some words stand now, brought into the middle of the page first. */
function wordsAt(page: Page, words: string): Promise<{ from: { x: number; y: number }; to: { x: number; y: number } }> {
  return until(`“${words}” on the page`, () => page.evaluate((wanted) => {
    const root = document.querySelector('mn-reading-room')!.shadowRoot!
    for (const scope of root.querySelectorAll('.chapter, .textLayer')) {
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      const parts: { node: Text; at: number }[] = []
      let text = ''
      while (walker.nextNode()) { const node = walker.currentNode as Text; parts.push({ node, at: text.length }); text += node.data }
      const index = text.indexOf(wanted)
      if (index < 0) continue
      const point = (offset: number, end: boolean): [Text, number] => {
        const part = [...parts].reverse().find(({ at }) => (end ? at < offset : at <= offset))!
        return [part.node, offset - part.at]
      }
      const range = document.createRange()
      range.setStart(...point(index, false))
      range.setEnd(...point(index + wanted.length, true))
      const box = scope.closest('.book, .pdf')!
      const frame = box.getBoundingClientRect()
      const middle = range.getBoundingClientRect()
      if (middle.top < frame.top + 60 || middle.bottom > frame.bottom - 60) { box.scrollTop += middle.top - frame.top - frame.height / 2; return null }
      const rects = [...range.getClientRects()].filter(({ width }) => width > 0)
      const [first, last] = [rects[0]!, rects[rects.length - 1]!]
      return { from: { x: first.left + 1, y: first.top + first.height / 2 }, to: { x: last.right - 1, y: last.top + last.height / 2 } }
    }
    return null
  }, words))
}

async function select(page: Page, words: string): Promise<void> {
  const { from, to } = await wordsAt(page, words)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  await page.locator('mn-reading-room [data-act="note"]').first().waitFor({ timeout: 10_000 })
}
async function mark(page: Page, words: string, color: string): Promise<void> {
  await select(page, words)
  await page.locator(`mn-reading-room .ink[data-color="${color}"]`).first().tap()
}
async function note(page: Page, words: string, text: string): Promise<void> {
  await select(page, words)
  await page.locator('mn-reading-room [data-act="note"]').first().tap()
  await page.locator('mn-reading-room .write textarea').fill(text)
  await page.locator('mn-reading-room [data-act="keep"]').tap()
}
/** How many passages are painted in a colour: what the browser holds for it, not what the page says. */
const painted = (page: Page, color: string): Promise<number> => page.evaluate((name) =>
  [...(CSS as unknown as { highlights: Map<string, { size: number }> }).highlights].filter(([key]) => key.endsWith(`-${name}`)).reduce((sum, [, ranges]) => sum + ranges.size, 0), color)
const waitingIn = (page: Page): Promise<number> => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('mn-read%3Av1%3Awaiting'))
  .reduce((sum, key) => sum + (JSON.parse(localStorage.getItem(key)!) as unknown[]).length, 0))
const settled = (page: Page): Promise<true> => until('every mark to be taken', async () => await waitingIn(page) === 0)
const words = (comments: readonly Record<string, unknown>[]): string[] => comments.map(({ quotedText }) => String(quotedText).replace(/\s+/g, ' ')).sort()

const tests: [string, (browser: Browser, server: ReaderServer) => Promise<void>][] = [
  ['the library lists every graph, and a touch opens what it names', async (browser, server) => {
    const { page, context } = await open(browser, server, '')
    await until('five things to read', async () => await page.locator('#library [data-list="all"] li').count() === 5)
    await page.locator('#library .find').fill('of the')
    same(await page.locator('#library [data-list="all"] .t').allTextContents(), ['Of the day'], 'found by name')
    await page.locator('#library [data-list="all"] a').first().tap()
    await readable(page)
    assert(new URL(page.url()).searchParams.get('graph') === OTHER, page.url())
    await page.locator('mn-reading-room [data-room="library"]').tap()
    await page.locator('#library [data-list="reading"] li').first().waitFor()
    same(await page.locator('#library [data-list="reading"] .t').allTextContents(), ['Of the day'], 'what was being read')
    await context.close()
  }],

  ['a PDF that is only a file is read without being changed; two quick marks make one document of it', async (browser, server) => {
    const before = await server.documents()
    const { page, context, errors } = await open(browser, server, item('file=walden-pdf'))
    await readable(page)
    await page.waitForTimeout(800)
    same((await server.documents()).length, before.length, 'documents after only reading')
    await mark(page, 'cheerful invitation', 'yellow')
    await mark(page, 'religious exercise', 'green')
    same([await painted(page, 'yellow'), await painted(page, 'green')], [1, 1], 'painted at once')
    await settled(page)
    const made = (await server.documents()).filter(({ id }) => !before.some((other) => other.id === id))
    same(made.length, 1, `documents made of one file (${JSON.stringify(made)})`)
    same(new URL(page.url()).searchParams.get('doc'), made[0]!.id, 'the address is the document’s')
    same(words(await server.comments(made[0]!.id)), ['cheerful invitation', 'religious exercise'], 'the engine has both')

    await mark(page, 'Nature herself', 'blue')
    await mark(page, 'up early and bathed', 'pink')
    await note(page, 'the awakening hour', 'Thoreau gets up before the book does.')
    await settled(page)
    const comments = await server.comments(made[0]!.id)
    same(comments.filter(({ kind }) => kind === 'highlight').map(({ color }) => color).sort(), ['blue', 'green', 'pink', 'yellow'], 'four colours')
    same(comments.filter(({ text }) => text).map(({ text }) => text), ['Thoreau gets up before the book does.'], 'the note')
    assert(comments.every(({ anchor }) => (anchor as { page?: number }).page === 1), 'each mark knows its page')

    await page.reload()
    await readable(page)
    await until('the marks after a reload', async () => (await Promise.all(['yellow', 'green', 'blue', 'pink'].map((color) => painted(page, color)))).join() === '1,1,1,2') // the note is in the ink last used
    await page.locator('mn-reading-room .margin .note', { hasText: 'Thoreau gets up' }).waitFor()
    // The file by its old address is the document now.
    await page.goto(`${server.origin}/read.html${item('file=walden-pdf')}`)
    await readable(page)
    await until('the marks by the file’s own address', async () => await painted(page, 'green') === 1)
    same((await server.documents()).length, before.length + 1, 'documents after opening the file again')
    same(errors, [], 'errors')
    await context.close()
  }],

  ['two windows mark one book at the same moment: one document, both marks', async (browser, server) => {
    const before = await server.documents()
    const one = await open(browser, server, item('file=walden-epub'))
    const two = await open(browser, server, item('file=walden-epub'), 'ipad-11-sideways', webkitRun ? undefined : one.context)
    await Promise.all([readable(one.page), readable(two.page)])
    await select(one.page, 'sandy bottom')
    await two.page.bringToFront()
    await select(two.page, 'broad swath')
    await Promise.all([one, two].map(({ page }, index) => page.evaluate((color) => {
      (document.querySelector('mn-reading-room')!.shadowRoot!.querySelector(`.ink[data-color="${color}"]`) as HTMLElement).click()
    }, index ? 'blue' : 'green')))
    await Promise.all([settled(one.page), settled(two.page)])
    const made = (await server.documents()).filter(({ id }) => !before.some((other) => other.id === id))
    same(made.length, 1, 'documents made of one book')
    await until('both marks', async () => JSON.stringify(words(await server.comments(made[0]!.id))) === JSON.stringify(['broad swath', 'sandy bottom']))
    await one.context.close()
    await two.context.close()
  }],

  ['a document of the graph: marked, noted, changed, removed, and the same in the app’s own comments', async (browser, server) => {
    const { page, context, errors } = await open(browser, server, item('doc=walden-notes'))
    await readable(page)
    await mark(page, 'wished to live deliberately', 'green')
    await note(page, 'frittered away by detail', 'And this was before the telephone.')
    await settled(page)
    const held = (await server.comments('walden-notes')).find(({ text }) => text)!
    same([held.quotedText, held.kind, (held.anchor as { chapter?: number }).chapter], ['frittered away by detail', 'comment', 0], 'the note as the engine has it')

    await page.locator('mn-reading-room .margin .note', { hasText: 'telephone' }).tap()
    await page.locator('mn-reading-room .margin [data-act="write"]').tap()
    await page.locator('mn-reading-room .write textarea').fill('Before the telegraph, nearly.')
    await page.locator('mn-reading-room [data-act="keep"]').tap()
    await until('the changed words', async () => (await server.comments('walden-notes')).some(({ text }) => text === 'Before the telegraph, nearly.'))

    const { from } = await wordsAt(page, 'wished to live deliberately')
    await page.touchscreen.tap(from.x + 20, from.y)
    await page.locator('mn-reading-room .ink[data-color="pink"]').first().tap()
    await until('the other colour', async () => (await server.comments('walden-notes')).some(({ color, kind }) => color === 'pink' && kind === 'highlight'))
    await page.reload()
    await readable(page)
    await until('the marks after a reload', async () => await painted(page, 'pink') === 1)

    const app = await context.newPage()
    await app.setViewportSize({ width: 1376, height: 1032 })
    await app.goto(`${server.origin}/g/${GRAPH}?explorerDocument=walden-notes`)
    await app.locator('sh-pane-tabs[data-pane="right"] [data-tab="comments"]').click({ timeout: 60_000 })
    await app.locator('mn-comments-panel', { hasText: 'Before the telegraph, nearly.' }).waitFor({ timeout: 60_000 })
    await app.close()

    await page.locator('mn-reading-room .margin .note', { hasText: 'telegraph' }).tap()
    // Every frame from here on: once the note has gone it must not show again while the engine and the room catch up.
    await page.evaluate(() => {
      const seen: number[] = []
      Object.assign(window, { seen })
      const look = (): void => {
        const count = document.querySelector('mn-reading-room')!.shadowRoot!.querySelectorAll('.margin .note').length
        if (seen[seen.length - 1] !== count) seen.push(count)
        requestAnimationFrame(look)
      }
      look()
    })
    await page.locator('mn-reading-room .margin [data-act="remove"]').tap()
    await until('the note to be gone', async () => !(await server.comments('walden-notes')).some(({ text }) => text))
    await page.waitForTimeout(1500)
    same(await page.evaluate(() => (window as unknown as { seen: number[] }).seen), [1, 0], 'notes in the margin, as they changed')
    same(errors, [], 'errors')
    await context.close()
  }],

  ['an agent’s remarks are a small sign until they are asked for', async (browser, server) => {
    for (const [id, text] of [['agent-1', 'Aurora is the Roman dawn.'], ['agent-2', 'The Greeks called her Eos.']] as const) {
      await server.operation('document.editComment', 'of-the-day', { commentId: id, text, find: 'worshipper of Aurora', quotedText: 'worshipper of Aurora', author: 'Margin reader' }, OTHER)
    }
    for (const size of ['ipad-11-sideways', 'narrow'] as const) {
      const { page, context } = await open(browser, server, `?graph=${OTHER}&doc=of-the-day`, size)
      await readable(page)
      const sign = size === 'narrow' ? page.locator('rd-sign button') : page.locator('mn-reading-room .sign')
      await sign.waitFor({ state: 'visible', timeout: 15_000 })
      assert(/2/.test(await sign.textContent() ?? ''), `the sign says how many: ${await sign.textContent()}`)
      same(await page.getByText('Aurora is the Roman dawn.').count(), 0, 'remarks in view before they are asked for')
      const box = (await sign.boundingBox())!
      assert(box.width >= 44 && box.height >= 40, `the sign is ${box.width} by ${box.height}`)
      await sign.tap()
      if (size === 'narrow') await page.locator('rd-fold .sign').waitFor()
      await page.getByText('Aurora is the Roman dawn.').waitFor()
      await page.getByText('Margin reader').first().waitFor()
      await context.close()
    }
  }],

  ['narrower than 700 the margin folds: signs in the text, notes beneath, nothing over the words', async (browser, server) => {
    for (const size of ['half', 'narrow'] as const) {
      const { page, context } = await open(browser, server, item('doc=walden-notes'), size)
      await readable(page)
      same(await page.locator('mn-reading-room .margin').count(), 0, 'margin columns')
      await note(page, size === 'half' ? 'fish in the sky' : 'strange liberty', `A note at ${size}.`)
      await settled(page)
      const sign = page.locator('rd-sign button').last()
      if (await page.locator('rd-fold').count() === 0) await sign.tap()
      await page.locator('rd-fold').getByText(`A note at ${size}.`).waitFor()
      const over = await page.evaluate(() => {
        const root = document.querySelector('mn-reading-room')!.shadowRoot!
        const fold = root.querySelector('rd-fold')!.getBoundingClientRect()
        return [...root.querySelectorAll('.chapter p')].filter((p) => { const box = p.getBoundingClientRect(); return box.bottom > fold.top + 2 && box.top < fold.bottom - 2 }).length
      })
      same(over, 0, 'paragraphs under the note')
      await select(page, 'sandy bottom')
      const strip = (await page.locator('mn-reading-room .under').boundingBox())!
      const text = (await page.locator('mn-reading-room .book').boundingBox())!
      assert(text.y + text.height <= strip.y + 1, `the strip begins at ${strip.y}, the text ends at ${text.y + text.height}`)
      await context.close()
    }
  }],

  ['offline: marks wait, say so, outlive the page, and arrive once', async (browser, server) => {
    const context = await browser.newContext({ viewport: SIZES['ipad-11-sideways'], hasTouch: true, reducedMotion: 'reduce' })
    const cut = await breakable(context)
    const { page } = await open(browser, server, item('doc=kusamakura'), 'ipad-11-sideways', context)
    await readable(page)
    await cut(true)
    await mark(page, '角が立つ', 'blue')
    await note(page, '窮屈だ', '意地を通しすぎた。')
    const foot = page.locator('mn-reading-room .foot .waiting')
    await foot.filter({ hasText: 'Offline. 2 notes waiting.' }).waitFor({ timeout: 20_000 })
    same([await painted(page, 'blue'), await painted(page, 'note')], [2, 1], 'painted while offline: both in the ink last used, one with a note')
    await page.locator('mn-reading-room .margin .wait').first().waitFor()
    same(await waitingIn(page), 2, 'kept in the browser')
    same((await server.comments('kusamakura')).length, 0, 'comments on the engine while offline')
    await page.close()
    await cut(false)
    const back = await open(browser, server, item('doc=kusamakura'), 'ipad-11-sideways', context)
    await readable(back.page)
    await settled(back.page)
    await until('both to be on the engine', async () => JSON.stringify(words(await server.comments('kusamakura'))) === JSON.stringify(['窮屈だ', '角が立つ'].sort()))
    same(await back.page.locator('mn-reading-room .foot .waiting').count(), 0, 'nothing is said to wait')
    await context.close()
  }],

  ['a mark the engine refuses is kept, and the page says why', async (browser, server) => {
    await server.operation('document.write', 'passing', { title: 'Passing', content: 'The current slides away, but eternity remains.', format: 'markdown' })
    const { page, context } = await open(browser, server, item('doc=passing'))
    await readable(page)
    await server.call('delete_document', { graphId: GRAPH, documentId: 'passing' })
    await note(page, 'eternity remains', 'These words must not be lost.')
    const foot = page.locator('mn-reading-room .foot .waiting')
    await foot.filter({ hasText: '1 note was not accepted' }).waitFor({ timeout: 30_000 })
    assert(/not in graph|deleted|tombstoned/i.test(await foot.textContent() ?? ''), `the reason: ${await foot.textContent()}`)
    await page.locator('mn-reading-room .margin .note', { hasText: 'These words must not be lost.' }).waitFor()
    same(await waitingIn(page), 1, 'kept in the browser')
    await foot.getByText('Try again').tap()
    await page.waitForTimeout(1500)
    same(await waitingIn(page), 1, 'kept after another refusal')
    await context.close()
  }],

  ['a touch low on the page turns it by a screen less two lines; keys do the same', async (browser, server) => {
    const { page, context } = await open(browser, server, item('doc=walden-notes'), 'narrow')
    await readable(page)
    const state = (): Promise<{ top: number; height: number; line: number }> => page.evaluate(() => {
      const book = document.querySelector('mn-reading-room')!.shadowRoot!.querySelector('.book')!
      return { top: book.scrollTop, height: book.clientHeight, line: Number.parseFloat(getComputedStyle(book.querySelector('.chapter')!).lineHeight) }
    })
    const start = await state()
    await page.touchscreen.tap(180, 740)
    await until('the page to turn', async () => (await state()).top > start.top)
    const turned = await state()
    assert(Math.abs(turned.top - start.top - (turned.height - 2 * turned.line)) < 3, `turned by ${turned.top - start.top} of ${turned.height}`)
    await page.touchscreen.tap(180, 120)
    await until('the page to turn back', async () => (await state()).top <= start.top + 1)
    await page.touchscreen.tap(180, 420)
    await page.waitForTimeout(300)
    same((await state()).top, start.top, 'a touch in the middle')
    await page.keyboard.press('Space')
    await until('the space bar', async () => (await state()).top > start.top)
    await page.keyboard.press('ArrowLeft')
    await until('the left arrow', async () => (await state()).top <= start.top + 1)
    await context.close()
  }],

  ['a Pencil drawn across words marks whole words; two fingers make a page larger', async (browser, server) => {
    const { page, context } = await open(browser, server, `?graph=${OTHER}&doc=of-the-day`)
    await readable(page)
    const { from, to } = await wordsAt(page, 'pebbly with stars')
    // No desktop engine has a Pencil: the events are made here as iPadOS sends them, and everything after them is real.
    await page.evaluate(({ from, to }) => {
      const room = document.querySelector('mn-reading-room')!
      const send = (type: string, x: number, y: number): void => {
        const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
        Object.defineProperty(event, 'changedTouches', { value: [{ clientX: x, clientY: y, touchType: 'stylus' }] })
        Object.defineProperty(event, 'touches', { value: [{ clientX: x, clientY: y, touchType: 'stylus' }] })
        room.shadowRoot!.elementFromPoint(from.x, from.y)!.dispatchEvent(event)
      }
      send('touchstart', from.x + 12, from.y)
      send('touchmove', (from.x + to.x) / 2, from.y)
      send('touchmove', to.x - 10, to.y)
      send('touchend', to.x - 10, to.y)
    }, { from, to })
    await until('the Pencil’s mark', async () => words(await server.comments('of-the-day', OTHER)).includes('pebbly with stars'))
    await context.close()

    const pdf = await open(browser, server, item('file=walden-pdf'))
    await readable(pdf.page)
    const width = (): Promise<number> => pdf.page.evaluate(() => document.querySelector('mn-reading-room')!.shadowRoot!.querySelector('.page')!.getBoundingClientRect().width)
    const before = await width()
    await pdf.page.evaluate(() => {
      const target = document.querySelector('mn-reading-room')!.shadowRoot!.querySelector('.page')!
      const send = (type: string, gap: number): void => {
        const touches = gap ? [{ clientX: 400 - gap, clientY: 400 }, { clientX: 400 + gap, clientY: 400 }] : []
        const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
        Object.defineProperty(event, 'changedTouches', { value: touches })
        Object.defineProperty(event, 'touches', { value: touches })
        target.dispatchEvent(event)
      }
      send('touchstart', 100)
      for (const gap of [110, 125, 140, 150]) send('touchmove', gap)
      send('touchend', 0)
    })
    await until('the page to be half as large again', async () => Math.abs(await width() / before - 1.5) < 0.06)
    await pdf.context.close()
  }],

  ['a selection made by touch brings what can be done with it, each as large as a finger', async (browser, server) => {
    const { page, context } = await open(browser, server, item('doc=walden-notes'))
    await readable(page)
    const { from } = await wordsAt(page, 'practise resignation')
    await page.touchscreen.tap(from.x, 420)
    await page.evaluate(() => {
      const root = document.querySelector('mn-reading-room')!.shadowRoot!
      const walker = document.createTreeWalker(root.querySelector('.chapter')!, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode as Text
        const at = node.data.indexOf('practise resignation')
        if (at >= 0) { getSelection()!.setBaseAndExtent(node, at, node, at + 20); return }
      }
    })
    const acts = page.locator('mn-reading-room .acts button')
    await acts.first().waitFor()
    for (const box of await acts.evaluateAll((all) => all.map((button) => { const { width, height } = button.getBoundingClientRect(); return { width, height, label: button.getAttribute('aria-label') ?? button.textContent } }))) {
      assert(box.height >= 44 && box.width >= 27, `“${box.label}” is ${box.width} by ${box.height}`)
    }
    for (const box of await page.locator('mn-reading-room .head a, mn-reading-room .head button').evaluateAll((all) => all.map((button) => button.getBoundingClientRect().height))) assert(box >= 44, `a word of the head is ${box} high`)
    await context.close()
  }],

  ['every width: the text and its margin fit, and no note stands on the text', async (browser, server) => {
    for (const size of Object.keys(SIZES) as Size[]) {
      for (const what of ['doc=walden-notes', 'file=walden-pdf']) {
        const { page, context } = await open(browser, server, item(what), size)
        await readable(page)
        const found = await page.evaluate(() => {
          const root = document.querySelector('mn-reading-room')!.shadowRoot!
          const box = root.querySelector('.book, .pdf')!
          const text = root.querySelector('.chapter, .page')!.getBoundingClientRect()
          const margin = root.querySelector('.margin')?.getBoundingClientRect()
          return { wide: box.scrollWidth - box.clientWidth, text: text.width, right: text.right, margin: margin && { left: margin.left, right: margin.right, width: margin.width }, window: innerWidth }
        })
        assert(found.wide <= 1, `${size} ${what}: ${found.wide} too wide`)
        assert(found.text >= Math.min(320, found.window - 60), `${size} ${what}: the text is ${found.text} wide`)
        const column = { 1376: 300, 1210: 280, 1032: 260, 834: 200, 820: 200 }[found.window as 1376] ?? 0
        if (what.startsWith('doc') || found.window >= 1000) same(found.margin?.width ?? 0, column, `${size} ${what}: the margin`)
        if (found.margin) assert(found.margin.left >= found.right && found.margin.right <= found.window, `${size} ${what}: the margin runs from ${found.margin.left} to ${found.margin.right}, the text to ${found.right}`)
        await context.close()
      }
    }
  }],

  ['night is the night of the whole app; contents, type and find are at hand', async (browser, server) => {
    const { page, context, errors } = await open(browser, server, item('file=walden-epub'))
    await readable(page)
    await page.locator('mn-reading-room [data-room="type"]').tap()
    await page.locator('mn-reading-room .panel.right').getByText('Night', { exact: true }).tap()
    same(await page.evaluate(() => [document.documentElement.dataset.theme, (JSON.parse(localStorage.getItem('shrubbery.organism.settings.v1')!) as { theme: string }).theme]), ['dark', 'dark'], 'the light')
    const size = (): Promise<number> => page.evaluate(() => Number.parseFloat(getComputedStyle(document.querySelector('mn-reading-room')!.shadowRoot!.querySelector('.chapter')!).fontSize))
    const before = await size()
    await page.locator('mn-reading-room .panel.right').getByText('A+').tap()
    await until('larger letters', async () => await size() > before)
    await page.locator('mn-reading-room [data-room="contents"]').tap()
    await page.locator('mn-reading-room .panel.left').getByText('The Ponds').tap()
    await until('the chapter', async () => /The Ponds/.test(await page.locator('mn-reading-room .foot .where').textContent() ?? ''))
    await page.keyboard.press('Escape')
    await page.locator('mn-reading-room [data-room="find"]').tap()
    await page.locator('mn-reading-room .find input').fill('bullfrogs')
    await until('what was looked for', async () => await painted(page, 'find-current') === 1)
    same(errors, [], 'errors')
    await context.close()
  }],

  ['from the app’s Reader into the room, and with a question back to the app', async (browser, server) => {
    const marked = (await server.documents()).find(({ id }) => id.startsWith('from-walden-pdf'))
    assert(marked, 'the PDF has become a document')
    const context = await browser.newContext({ viewport: { width: 1376, height: 1032 } })
    await context.addInitScript(() => document.addEventListener('mn-chat-compose', (event) => {
      (window as unknown as { asked?: string }).asked ??= (event as CustomEvent<{ text: string }>).detail.text
    }, true))
    const app = await context.newPage()
    await app.addInitScript('window.__name = (f) => f')
    await app.goto(`${server.origin}/g/${GRAPH}?explorerDocument=${marked.id}`)
    await app.locator('mn-reader .textLayer span').first().waitFor({ timeout: 90_000 })
    await app.evaluate(() => {
      const reader = document.querySelector('mn-reader') ?? null
      const find = (root: ParentNode): Element | null => {
        for (const element of root.querySelectorAll('*')) { if (element.localName === 'mn-reader') return element; const inner = element.shadowRoot && find(element.shadowRoot); if (inner) return inner }
        return null
      }
      const bar = (reader ?? find(document))!.shadowRoot!.querySelector('mn-reader-bar')!
      bar.dispatchEvent(new CustomEvent('rd-bar-menu', { detail: { id: 'window' } }))
    })
    await app.locator('body[data-read="reading"]').waitFor({ timeout: 60_000 })
    same(new URL(app.url()).searchParams.get('doc'), marked.id, 'the room has the same document')
    await readable(app)
    await select(app, 'cheerful invitation')
    await app.locator('mn-reading-room [data-act="ask"]').first().click()
    await app.waitForURL(/\/g\//)
    const asked = await until('the question in the app', () => app.evaluate(() => (window as unknown as { asked?: string }).asked), 90_000)
    assert(asked.includes('> cheerful invitation'), asked)
    await context.close()
  }],
]

const browser = await (webkitRun ? webkit : chromium).launch()
const server = await startReaderServer()
let failed = 0
try {
  for (const [name, run] of tests) {
    if (only && !only.test(name)) continue
    const from = Date.now()
    try {
      await run(browser, server)
      console.log(`ok   ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n     ${(error as Error).stack}`)
      const page = browser.contexts().flatMap((context) => context.pages()).pop()
      if (process.env.READER_ROOM_SHOTS) await page?.screenshot({ path: `${process.env.READER_ROOM_SHOTS}/fail-${failed}.png` }).catch(() => {})
      for (const context of browser.contexts()) await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(failed ? `${failed} failed` : `all passed in ${webkitRun ? 'WebKit' : 'Chromium'}`)
process.exit(failed ? 1 : 0)
