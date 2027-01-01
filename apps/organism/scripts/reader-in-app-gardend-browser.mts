/**
 * reader-in-app-gardend-browser.mts: the Reader in a pane of the app, on a real gardend with a throwaway profile. Every
 * kind of file is opened from Files, marked and written on, and what became of the mark is asked of the engine; then
 * documents are read in the editor's place, also two at once.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:reader-in-app     (SHRUBBERY_BROWSER_ENGINE=webkit, READER_ONLY=<name>, SHOTS_DIR=<folder>)
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import { ANTS, bookBytes, GRAPH, MORNING, printedPages, SOLITUDE, startReaderServer, STREAM, WOODS, type ReaderServer } from './reader-room-scenes.mjs'

const only = process.env.READER_ONLY ? new RegExp(process.env.READER_ONLY) : null
const shots = process.env.SHOTS_DIR
if (shots) mkdirSync(shots, { recursive: true })

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }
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

const wordFile = (paragraphs: readonly string[]): Uint8Array => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`),
})
const wrapped = (text: string): string => text.split(' ').reduce<string[]>((lines, word) => {
  const last = lines[lines.length - 1]!
  if (`${last} ${word}`.length > 72) lines.push(word); else lines[lines.length - 1] = last ? `${last} ${word}` : word
  return lines
}, ['']).join('\n')

const MIME_WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const CODE = `/** How long a walk takes. */\nexport function walk(miles: number): number {\n  const pace = 20 // minutes for a mile\n  return miles * pace\n}\n`
/** Each kind of file, some words that stand in it, and the name of its card. */
const FILES: readonly { id: string; label: string; mime: string; bytes: Uint8Array; mark: string; note: string }[] = [
  { id: 'notes-md', label: 'On the pond.md', mime: 'text/markdown', bytes: strToU8(`# On the pond\n\n${MORNING}\n\n## Evening\n\n${SOLITUDE} A *strange* liberty.\n\n- perch\n- pickerel\n\n<script>window.broken = true</script>\n`), mark: 'the awakening hour', note: 'the rippling wind' },
  { id: 'page-html', label: 'Saved page.html', mime: 'text/html', bytes: strToU8(`<!doctype html><html><head><title>Woods</title><style>p{color:red}</style></head><body><main><h1>Woods</h1><p onclick="window.broken=true">${WOODS}</p><p>${ANTS}</p></main><script>window.broken = true</script></body></html>`), mark: 'the marrow of life', note: 'error upon error' },
  { id: 'plain-txt', label: 'Stream.txt', mime: 'text/plain', bytes: strToU8(`${wrapped(STREAM)}\n\n${wrapped(MORNING)}\n`), mark: 'pebbly with stars', note: 'a religious exercise' },
  { id: 'word-docx', label: 'Letter.docx', mime: MIME_WORD, bytes: wordFile([SOLITUDE, ANTS]), mark: 'a strange liberty', note: 'Simplicity, simplicity' },
  { id: 'walk-ts', label: 'walk.ts', mime: 'text/plain', bytes: strToU8(CODE), mark: 'minutes for a mile', note: 'miles * pace' },
]

interface Visit { readonly page: Page; readonly errors: string[]; close(): Promise<void> }
async function visit(browser: Browser, server: ReaderServer, size = { width: 1440, height: 900 }, documentId = ''): Promise<Visit> {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f')
  await page.goto(`${server.origin}/?source=cell&graph=${GRAPH}${documentId ? `&explorerDocument=${documentId}` : ''}`, { waitUntil: 'domcontentloaded' })
  await row(page, 'Of the morning').waitFor({ state: 'visible', timeout: 90_000 })
  return { page, errors, close: () => context.close() }
}
const row = (page: Page, label: string): Locator => page.locator('mn-sidebar-panel [role=treeitem]', { hasText: label }).first()
const room = (page: Page): Locator => page.locator('mn-reading-room').first()
async function shot(page: Page, name: string): Promise<void> { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }) }

async function openFiles(page: Page): Promise<void> {
  const list = page.locator('.mn-files-pane [data-face="list"]')
  if (!await list.count()) await page.locator('mn-sidebar-panel button.section-action[data-action-id="open-files"]').first().click({ force: true })
  await list.click()
}
async function openFile(page: Page, label: string): Promise<void> {
  await openFiles(page)
  await page.locator('.mn-files-pane .list [role="row"][data-key]', { has: page.getByText(label, { exact: true }) }).first().dblclick()
  await readable(page)
}
async function readable(page: Page): Promise<void> {
  await page.locator('mn-reading-room .chapter :is(p, pre), mn-reading-room .textLayer span').first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(300)
}

/** Select some words with the pointer, in the nth room there is. */
async function select(page: Page, words: string, nth = 0): Promise<void> {
  const host = page.locator('mn-reading-room').nth(nth)
  const { from, to } = await until(`“${words}” on the page`, () => host.evaluate((element, wanted) => {
    for (const scope of element.shadowRoot!.querySelectorAll('.chapter, .textLayer')) {
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      const parts: { node: Text; at: number }[] = []
      let text = ''
      while (walker.nextNode()) { const node = walker.currentNode as Text; parts.push({ node, at: text.length }); text += node.data.replace(/\n/g, ' ') }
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
      if (box.scrollHeight > box.clientHeight + 4 && (middle.top < frame.top + 20 || middle.bottom > frame.bottom - 20)) { box.scrollTop += middle.top - frame.top - frame.height / 2; return null }
      const rects = [...range.getClientRects()].filter(({ width }) => width > 0)
      const [first, last] = [rects[0]!, rects[rects.length - 1]!]
      return { from: { x: first.left + 1, y: first.top + first.height / 2 }, to: { x: last.right - 1, y: last.top + last.height / 2 } }
    }
    return null
  }, words))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 4 })
  await page.mouse.up()
  await host.locator('[data-act="note"]').first().waitFor({ timeout: 10_000 })
}
async function mark(page: Page, words: string, color: string, nth = 0): Promise<void> {
  await select(page, words, nth)
  await page.locator('mn-reading-room').nth(nth).locator(`.ink[data-color="${color}"]`).first().click()
}
async function note(page: Page, words: string, text: string, nth = 0): Promise<void> {
  const host = page.locator('mn-reading-room').nth(nth)
  await select(page, words, nth)
  await host.locator('[data-act="note"]').first().click()
  await host.locator('.write textarea').fill(text)
  await host.locator('[data-act="keep"]').click()
}
/** The note stands in the margin. Beside a wide page there is none until it is asked for. */
async function noted(page: Page, text: string): Promise<void> {
  const note = room(page).locator('.margin .note', { hasText: text })
  const margin = room(page).getByRole('button', { name: 'Margin', exact: true })
  if (await margin.getAttribute('aria-pressed') !== 'true' && await margin.getAttribute('aria-expanded') !== 'true') await margin.click()
  await note.waitFor({ timeout: 20_000 })
}
/** From the pane's own tools: in the row, or under More when the pane is narrow. */
async function read(page: Page, nth = 0): Promise<void> {
  const host = page.locator('sh-editor-host').nth(nth)
  await until('the tools', async () => await host.locator('[data-block-select], [data-toolbar-more]').count() > 0)
  await page.waitForTimeout(400)
  const button = host.locator('[data-original-view-toggle]').first()
  if (await button.isVisible()) { await button.click(); return }
  await host.locator('[data-toolbar-more]').first().click()
  await page.getByRole('menuitem', { name: 'Read', exact: true }).first().click()
}
const quotes = (comments: readonly Record<string, unknown>[]): string[] => comments.map(({ quotedText }) => String(quotedText).replace(/\s+/g, ' ')).sort()
/** The engine has found each in the text of the document, a moment after it has it. */
const placed = (server: ReaderServer, documentId: string): Promise<unknown> => until('both marks in the text of the document', async () => {
  const list = await server.comments(documentId)
  if (list.length !== 2 || list.some(({ blockId }) => !blockId)) throw new Error(JSON.stringify(list.map(({ quotedText, blockId }) => [quotedText, blockId ?? null])))
  return true
})
const clean = (errors: readonly string[]): void => same(errors, [], 'errors on the page')

/** Open a file, mark it, write on it: it is the same file afterwards, in the same place, with its marks. */
async function throughFiles(browser: Browser, server: ReaderServer, file: { id: string; label: string; mark: string; note: string }): Promise<void> {
  const before = await server.documents()
  const { page, errors, close } = await visit(browser, server)
  const listed = async (): Promise<string[]> => (await page.locator('mn-sidebar-panel [role=treeitem]').allTextContents()).map((text) => text.replace(/\s+/g, ' ').trim()).sort()
  await openFile(page, file.label)
  await shot(page, `file-${file.id}`)
  const tree = await listed()
  same((await server.documents()).length, before.length, 'reading changes nothing')
  await mark(page, file.mark, 'green')
  await note(page, file.note, `About ${file.id}`)
  const beside = `notes-${file.id}`
  const comments = await until('both marks in the engine', async () => { const list = await server.comments(beside); if (list.length !== 2) throw new Error(`it has ${JSON.stringify(quotes(list))}`); return list })
  same(quotes(comments), [file.mark, file.note].sort(), 'what was marked')
  assert(comments.every(({ anchor }) => anchor), 'each knows where in the file it stands')
  await noted(page, `About ${file.id}`)
  await shot(page, `file-${file.id}-marked`)
  assert(!await page.evaluate(() => (window as { broken?: boolean }).broken), 'something in the file ran')
  // The file is the file it was: no document of its words, and nothing new to see beside it.
  same((await server.documents()).filter(({ id }) => !before.some((other) => other.id === id)).map(({ id }) => id), [beside], 'only the page of notes was made')
  assert(!JSON.stringify((await server.call('read_document', { graphId: GRAPH, documentId: beside })).content ?? '').includes(file.mark), 'the words of the file are not copied')
  await page.waitForTimeout(500)
  same(await listed(), tree, 'the list of the workspace')
  // Away and back, and in a window opened anew: the file is found with its marks.
  await room(page).locator('[data-room="back"]').click()
  await room(page).waitFor({ state: 'detached' })
  await openFile(page, file.label)
  await noted(page, `About ${file.id}`)
  clean(errors)
  await close()
}

const tests: [string, (browser: Browser, server: ReaderServer) => Promise<void>][] = [
  ['files: a book', (browser, server) => throughFiles(browser, server, { id: 'woods-epub', label: 'A book of the woods', mark: 'live deliberately', note: 'frittered away by detail' })],
  ['files: a pdf', (browser, server) => throughFiles(browser, server, { id: 'higher-laws', label: 'Higher laws', mark: 'essential facts', note: 'religious exercise' })],
  ...FILES.map((file): [string, (browser: Browser, server: ReaderServer) => Promise<void>] => [`files: ${file.label}`, (browser, server) => throughFiles(browser, server, file)]),

  ['files: the page about a file is one step away, and a file that is no text says what it is', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server)
    await openFile(page, 'Headings.md')
    await room(page).getByRole('button', { name: 'Contents', exact: true }).click()
    await room(page).getByRole('button', { name: 'Evening', exact: true }).first().waitFor({ timeout: 5_000 })
    await shot(page, 'contents')
    await room(page).locator('[data-room="back"]').click()
    await openFile(page, 'Unmarked page.html')
    await room(page).locator('[data-room="type"]').click()
    await room(page).locator('[data-act="about"]').click()
    await page.locator('.mn-files-pane [data-action="source"]').waitFor({ timeout: 20_000 })
    await shot(page, 'about')
    await page.locator('.mn-files-pane [data-action="back"]').click()
    await readable(page)
    await room(page).locator('[data-room="back"]').click()
    await openFiles(page)
    await page.locator('.mn-files-pane .list [role="row"][data-key]', { hasText: 'Not really.txt' }).first().dblclick()
    await page.locator('.mn-files-pane [data-action="download"]').first().waitFor({ timeout: 20_000 })
    same(await page.locator('mn-reading-room').count(), 0, 'no Reader for what has no words')
    await page.locator('.mn-files-pane [data-action="back"]').click()
    await page.locator('.mn-files-pane .list').waitFor()
    clean(errors)
    await close()
  }],

  ['documents: one written here is read, marked, and edited again', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server)
    await row(page, 'Of the morning').click()
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'cheerful invitation' }).waitFor({ timeout: 40_000 })
    await shot(page, 'document-editor')
    await read(page)
    await readable(page)
    await mark(page, 'the awakening hour', 'blue')
    await note(page, 'least somnolence', 'Not before coffee')
    await placed(server, 'of-the-morning')
    await shot(page, 'document-read')
    await room(page).locator('[data-room="back"]').click()
    const editor = page.locator('sh-editor-host .ProseMirror', { hasText: 'cheerful invitation' })
    await editor.waitFor({ state: 'visible' })
    same(await page.locator('mn-reading-room').count(), 0, 'the Reader is put away')
    await editor.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type(' Typed after reading.')
    await until('what was typed in the engine', async () => JSON.stringify(await server.call('read_document', { graphId: GRAPH, documentId: 'of-the-morning' })).includes('Typed after reading'))
    clean(errors)
    await close()
  }],

  ['files: what is written on the page about a file and what is marked in it keep each other', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server)
    await openFile(page, 'Headings.md')
    await mark(page, 'the awakening hour', 'pink')
    await until('the mark in the engine', async () => (await server.comments('notes-headings')).length === 1)
    await room(page).locator('[data-room="type"]').click()
    await room(page).locator('[data-act="about"]').click()
    const notes = page.locator('.mn-files-pane .fp-notes [contenteditable="true"]').first()
    await notes.waitFor({ timeout: 20_000 })
    await notes.click()
    await page.keyboard.type('Read this one twice: the awakening hour.')
    await until('the notes in the engine', async () => JSON.stringify(await server.call('read_document', { graphId: GRAPH, documentId: 'notes-headings' })).includes('Read this one twice'))
    same((await server.comments('notes-headings')).map(({ quotedText }) => quotedText), ['the awakening hour'], 'the mark after the notes were written')
    await page.locator('.mn-files-pane [data-action="back"]').click()
    await readable(page)
    await mark(page, 'strange liberty', 'blue')
    await until('the second mark', async () => (await server.comments('notes-headings')).length === 2)
    assert(JSON.stringify(await server.call('read_document', { graphId: GRAPH, documentId: 'notes-headings' })).includes('Read this one twice'), 'the notes after another mark')
    clean(errors)
    await close()
  }],

  ['documents: an import opens on its original, goes to its text and back', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server, undefined, 'imported')
    await readable(page)
    await shot(page, 'import-original')
    await room(page).locator('[data-room="back"]').click()
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'live deliberately' }).waitFor({ state: 'visible', timeout: 30_000 })
    await shot(page, 'import-text')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'live deliberately' }).waitFor({ state: 'visible', timeout: 60_000 })
    same(await page.locator('mn-reading-room').count(), 0, 'the text was chosen last time')
    clean(errors)
    await close()
  }],

  ['files: on a smaller window there is one line above the page, and the way back keeps the place', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server, { width: 1180, height: 760 })
    await openFile(page, 'Headings.md')
    const over = await page.evaluate(() => {
      const pane = document.querySelector('.mn-files-pane')!
      return {
        heads: [...pane.querySelectorAll(':scope > header, .opened > .bar')].filter((each) => each.getBoundingClientRect().height > 0).length,
        wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        gap: Math.round(pane.querySelector('mn-reading-room')!.getBoundingClientRect().top - pane.getBoundingClientRect().top),
      }
    })
    same(over, { heads: 0, wide: 0, gap: 0 }, 'the Reader is the pane')
    await shot(page, 'files-small')
    await room(page).locator('[data-room="back"]').click()
    await page.locator('.mn-files-pane .list [role="row"][aria-selected="true"]', { hasText: 'Headings.md' }).waitFor()
    clean(errors)
    await close()
  }],

  ['phone: a document is read and marked', async (browser, server) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
    await page.addInitScript('window.__name = (f) => f')
    await page.goto(`${server.origin}/?source=cell&graph=${GRAPH}&explorerDocument=walden-notes`, { waitUntil: 'domcontentloaded' })
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'the awakening hour' }).first().waitFor({ timeout: 60_000 })
    await shot(page, 'phone-editor')
    await page.evaluate(() => document.querySelector('#host')!.dispatchEvent(new CustomEvent('mn-editor-original-view-toggle')))
    await readable(page)
    await shot(page, 'phone-read')
    const box = (await room(page).boundingBox())!
    assert(box.width <= 390 && box.height > 500, `the page has the phone: ${JSON.stringify(box)}`)
    await mark(page, 'cheerful invitation', 'yellow')
    await until('the mark in the engine', async () => (await server.comments('walden-notes')).some(({ quotedText, blockId }) => quotedText === 'cheerful invitation' && blockId))
    clean(errors)
    await context.close()
  }],

  ['documents: two are read side by side, each with its own Reader', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server, { width: 1680, height: 950 }, 'walden-notes')
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'the awakening hour' }).first().waitFor({ timeout: 40_000 })
    await page.getByText('Split view', { exact: true }).first().click()
    await until('two panes', async () => await page.locator('sh-editor-host').count() === 2)
    await row(page, 'Of the morning').click()
    await page.locator('sh-editor-host .ProseMirror', { hasText: 'whose bottom is pebbly' }).last().waitFor({ timeout: 30_000 })
    await read(page, 0)
    await read(page, 1)
    await until('words in both', async () => await page.locator('mn-reading-room').evaluateAll((rooms) => rooms.filter((each) => each.shadowRoot!.querySelector('.chapter p')).length) === 2)
    await page.waitForTimeout(300)
    await shot(page, 'two-panes')
    const titles = await page.locator('mn-reading-room').evaluateAll((rooms) => rooms.map((each) => (each as HTMLElement & { title: string }).title))
    same([...titles].sort(), ['Of the morning', 'Walden, the second chapter'], 'one document in each')
    await page.locator('mn-reading-room').first().locator('[data-room="back"]').click()
    await until('the other stays', async () => await page.locator('mn-reading-room').count() === 1)
    clean(errors)
    await close()
  }],

  ['documents: a passage goes to Sophia with a question, and a mark is found in the text', async (browser, server) => {
    const { page, errors, close } = await visit(browser, server, undefined, 'kusamakura')
    await page.locator('sh-editor-host .ProseMirror', { hasText: '山路' }).first().waitFor({ timeout: 40_000 })
    await read(page)
    await readable(page)
    await select(page, '智に働けば角が立つ')
    await room(page).locator('[data-act="ask"]').first().click()
    await page.getByText('From "草枕":').first().waitFor({ timeout: 20_000 })
    await page.getByText('> 智に働けば角が立つ').first().waitFor()
    await shot(page, 'asked')
    clean(errors)
    await close()
  }],
]

const bare = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startReaderServer()
let failed = 0
try {
  for (const { id, label, bytes, mime } of FILES) await server.putFile(id, label, bytes, mime, label)
  await server.putFile('woods-epub', 'A book of the woods', bookBytes('Life in the woods'), 'application/epub+zip', 'woods.epub')
  await server.putFile('higher-laws', 'Higher laws', printedPages('Higher laws', [MORNING, WOODS, ANTS]), 'application/pdf', 'higher-laws.pdf')
  await server.putFile('unmarked', 'Unmarked page.html', strToU8(`<h1>Unmarked</h1><p>${WOODS}</p>`), 'text/html', 'Unmarked page.html')
  await server.putFile('headings', 'Headings.md', strToU8(`# The day\n\n${MORNING}\n\n## Evening\n\n${SOLITUDE}\n`), 'text/markdown', 'Headings.md')
  await server.putFile('not-really', 'Not really.txt', new Uint8Array([0, 1, 2, 3, 0, 0, 255, 254, 0, 7]), 'text/plain', 'Not really.txt')
  await server.operation('document.write', 'of-the-morning', { title: 'Of the morning', content: `${MORNING}\n\n${STREAM}`, format: 'markdown' })
  // A book that somebody imported: a document of its words, read-only, that knows its original.
  await server.putFile('imported-epub', 'An imported book', bookBytes('An imported book'), 'application/epub+zip', 'imported.epub')
  await server.operation('document.write', 'imported', { title: 'An imported book', content: `# Where I Lived\n\n${WOODS}`, format: 'markdown', readOnly: true })
  await server.operation('workspace.createDocument', 'imported', { ifExists: 'update', title: 'An imported book', parentId: null, readOnly: true,
    sourceFile: { storageKey: 'local://artifacts/imported-epub/original/imported.epub', originalFilename: 'imported.epub', mimeType: 'application/epub+zip', fileType: 'epub' } })
  const browser = await bare.launch()
  try {
    for (const [name, run] of tests) {
      if (only && !only.test(name)) continue
      const began = Date.now()
      try { await run(browser, server); console.log(`ok   ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`) } catch (error) {
        failed += 1
        console.log(`FAIL ${name}: ${(error as Error).stack ?? error}`)
        if (shots) for (const [index, page] of browser.contexts().flatMap((context) => context.pages()).entries()) await page.screenshot({ path: join(shots, `FAILED-${name.replace(/[^a-z0-9]+/gi, '-')}-${index}.png`) }).catch(() => undefined)
        for (const context of browser.contexts()) await context.close()
      }
    }
  } finally { await browser.close() }
} finally { await server.close() }
process.exit(failed ? 1 : 0)
