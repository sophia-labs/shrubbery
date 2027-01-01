/**
 * comments-leaf-gardend-browser.mts: the Comments leaf in a real browser on a real gardend: as the Comments view of the
 * live app's right panel, and alone at an address.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:comments-leaf-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   SHOTS_DIR=<folder>   also write pictures
 *   ONLY=<words>         only the cases with these words in their name
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { mcpText } from '../src/cell/loopback-mcp.js'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { blockIds, GRAPH, LEAF_SCENES, placeMarshComments } from './leaf-scenes.mjs'
import { openScene, pageText, settled, startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}
/** Ask until it answers as expected. The last answer is in the message. */
async function comes(ask: () => Promise<unknown>, expected: unknown, message: string, within = 15_000): Promise<void> {
  const until = Date.now() + within
  let answer: unknown
  do {
    answer = await ask()
    if (JSON.stringify(answer) === JSON.stringify(expected)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  } while (Date.now() < until)
  equal(answer, expected, message)
}

const PANNES = 'The salt pannes'
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser: Browser = await engine.launch()
/** Another client of the engine: a tool call in a session of its own. */
const call = async (name: string, args: Record<string, unknown>): Promise<string> => mcpText(await server.mcp.toolsCall(name, { graphId: GRAPH, ...args }))
const comment = (commentId: string, args: Record<string, unknown>): Promise<string> => call('edit_comment', { documentId: 'salt-pannes', commentId, ...args })
const [, , third] = await blockIds(server.mcp, 'salt-pannes')
const board = /"documentId"\s*:\s*"([^"]+)"/.exec(await call('whiteboard_create', { title: 'Creek food web' }))![1]!
await call('edit_comment', { documentId: board, commentId: 'c-board', action: 'set', text: 'Left on a board by a tool' })
await call('create_document', { documentId: 'long', title: 'A long walk' })
await call('write_document', {
  documentId: 'long', format: 'xml', awaitDurable: true,
  content: [...Array.from({ length: 40 }, (_, at) => `Step ${at} along the creek.`), 'The far bank is reached at last.'].map((text) => `<paragraph>${text}</paragraph>`).join(''),
})
await call('edit_comment', { documentId: 'long', commentId: 'c-far', action: 'set', text: 'How far is it?', blockId: (await blockIds(server.mcp, 'long')).at(-1), find: 'far bank' })

/** The document itself, as another client holds it. */
const room = new LoopbackCrdtBackend({
  mcpUrl: server.cell.mcpUrl,
  token: server.cell.token,
  WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
}).open({ kind: 'doc', graphId: GRAPH, docId: 'salt-pannes' }, undefined)
await room.whenSynced
const entries = (room.doc as Y.Doc).getMap<Record<string, unknown>>('comments')
/** The comments that a passage of the text is marked with, in the room. */
const marksInRoom = async (): Promise<string[]> => (room.doc as Y.Doc).getXmlFragment('content').toArray()
  .flatMap((block) => (block as Y.XmlElement).toArray() as Y.XmlText[])
  .flatMap((text) => text.toDelta() as { attributes?: { commentMark?: { commentId: string } } }[])
  .flatMap(({ attributes }) => attributes?.commentMark?.commentId ?? [])
const inRoom = (commentId: string, ...fields: string[]) => async (): Promise<unknown[]> => fields.map((field) => entries.get(commentId)?.[field] ?? null)

const SEEDED = ['c-water', 'c-grass', 'c-map']
/** Each case begins with the same comments, however the one before it ended. */
async function putBack(): Promise<void> {
  for (const commentId of new Set([...entries.keys(), ...await marksInRoom()])) await comment(commentId, { action: 'delete' })
  await comes(async () => [[...entries.keys()], await marksInRoom()], [[], []], 'the comments a case has left behind')
  await placeMarshComments(server.mcp)
  await comes(async () => [[...entries.keys()].sort(), await marksInRoom(), entries.get('c-grass')?.resolved], [[...SEEDED].sort(), ['c-water', 'c-grass'], true], 'the comments to begin with')
}

const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const composer = (page: Page): Locator => page.locator('sh-chat-panel hoja-editor [contenteditable="true"]')
const tab = (page: Page, id: string): Locator => page.locator(`sh-pane-tabs[data-pane="right"] [data-tab="${id}"]`)
const panel = (page: Page): Locator => page.locator('mn-comments-panel')
const card = (page: Page, commentId: string): Locator => panel(page).locator(`[data-comment-id="${commentId}"]`)
const field = (page: Page): Locator => panel(page).locator('textarea')
/** The cards as drawn, in order; a resolved one is in brackets. */
const listed = (page: Page): Promise<string[]> => panel(page).locator('[data-comment-id]').evaluateAll((cards) =>
  cards.map((element) => element.classList.contains('resolved') ? `(${element.getAttribute('data-comment-id')})` : element.getAttribute('data-comment-id')!))
const BEGIN = ['c-water', '(c-grass)', 'c-map']
const lit = (page: Page): Promise<string[]> => panel(page).locator('.comment-card.hovered').evaluateAll((cards) => cards.map((element) => element.getAttribute('data-comment-id')!))
/** The number on the tab. */
const count = async (page: Page): Promise<number> => Number(/\d+/.exec(await tab(page, 'comments').innerText())?.[0] ?? 0)
/** The highlights in the editor, and the one that is lit. */
const highlights = (page: Page): Promise<{ all: string[]; lit: string[] }> => page.evaluate(() => {
  const marks = [...document.querySelector('sh-editor-host')!.shadowRoot!.querySelectorAll('.comment-mark')]
  const ids = (some: Element[]) => some.map((mark) => mark.getAttribute('data-comment-id')!)
  return { all: ids(marks), lit: ids(marks.filter((mark) => mark.hasAttribute('data-active') && mark.getAttribute('data-active') !== 'false')) }
})
const allHighlights = async (page: Page): Promise<string[]> => (await highlights(page)).all
const channels = (page: Page): Promise<{ document: string | null; selection: unknown }> => page.evaluate(() => {
  const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null } } }).__shrubberyShell
  const selection = context.get('selection')
  return { document: (context.get('active-document')?.documentId ?? null) as string | null, selection: selection?.commentId ?? selection?.kind ?? null }
})
/** Work in the panel without choosing anything: a press on the empty part under its list. */
async function pressBelow(page: Page): Promise<void> {
  const { x, y, width, height } = (await panel(page).boundingBox())!
  await page.mouse.click(x + width / 2, y + height - 12)
}
/** Turn the right panel by a command, so that nothing is clicked and no field is left by a click. */
const turn = (page: Page, to: string): Promise<void> => page.evaluate((id) => {
  document.querySelector('sh-pane-tabs[data-pane="right"]')!.dispatchEvent(new CustomEvent('mn-panel-toggle', { detail: { panel: id }, bubbles: true, composed: true }))
}, to)
/** The words of a comment in the panel, in its field or as text. Read in one step: the panel can come between two. */
const words = (page: Page, commentId: string): Promise<{ typing: boolean; text: string } | null> => card(page, commentId).evaluateAll(([shown]) => {
  const open = shown?.querySelector('textarea')
  return shown ? { typing: open != null, text: open?.value ?? shown.querySelector('.comment-text')?.textContent?.trim() ?? '' } : null
})
const away = (page: Page): Promise<void> => page.mouse.move(700, 5)

/** Where a word of the third paragraph is on the screen. */
const middleOf = (page: Page, word: string): Promise<[number, number]> => editor(page).locator('p').nth(2).evaluate((paragraph, wanted) => {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  let text = walker.nextNode() as Text | null
  while (text && !text.data.includes(wanted)) text = walker.nextNode() as Text | null
  const range = document.createRange()
  range.setStart(text!, text!.data.indexOf(wanted))
  range.setEnd(text!, text!.data.indexOf(wanted) + wanted.length)
  const { x, y, width, height } = range.getBoundingClientRect()
  return [x + width / 2, y + height / 2]
}, word)

interface App {
  readonly page: Page
  readonly errors: string[]
}

async function show(page: Page, documentId: string): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
  await comes(async () => (await channels(page)).document, documentId, 'the open document')
}
/** Pages that this suite is loading again, and for a second afterwards. */
const reloading = new Set<Page>()
async function load(page: Page, documentId: string | null): Promise<void> {
  reloading.add(page)
  try {
    await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  } finally {
    setTimeout(() => reloading.delete(page), 1_000)
  }
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  if (documentId) {
    await show(page, documentId)
    await editor(page).locator('p').first().waitFor({ timeout: 60_000 })
  }
}
/** The app with a document open in its editor, and a view of its right panel shown. */
async function appWith(documentId: string | null = 'salt-pannes', view = 'comments'): Promise<App> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', colorScheme: 'light' })
  const page = await context.newPage()
  const errors: string[] = []
  // WebKit reports a request that a reload cut off as a page error (`… due to access control checks`), and the sidebar may be
  // reading its rows when this suite reloads. That one message is set aside then, as in sidebar-marks. At any other time it counts.
  page.on('pageerror', (error) => {
    if (reloading.has(page) && /due to access control checks/.test(error.message)) return
    errors.push(error.stack ?? error.message)
  })
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(() => localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: 'light' })))
  await load(page, documentId)
  await tab(page, view).click()
  if (view === 'comments') await panel(page).waitFor()
  return { page, errors }
}
async function done({ page, errors }: App): Promise<void> {
  equal(errors, [], 'errors')
  await page.context().close()
}

async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.SHOTS_DIR
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  await away(page)
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(folder, `${name}.png`) })
}

const scene = (name: string) => LEAF_SCENES.find((candidate) => candidate.name === name)!

const steps: [string, () => Promise<void>][] = [
  ['the panel lists the open document\'s comments, open and resolved, counts the open ones on its tab, and is a leaf', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => listed(page), BEGIN, 'the comments of the document')
    await comes(() => count(page), 2, 'the number on the tab')
    equal(await card(page, 'c-water').locator('.comment-quoted-text').innerText(), 'leaves water behind', 'the passage it quotes')
    equal(await card(page, 'c-map').locator('.comment-no-quote').innerText(), 'No passage quoted', 'one that quotes nothing')
    assert((await card(page, 'c-water').locator('.comment-author').innerText()).startsWith('Field reader (claimed)'), 'who wrote it')
    equal(await panel(page).evaluate((element) => element.closest('[data-layout-node-id]')!.getAttribute('data-layout-node-id')), 'workspace-panel:right:comments', 'the leaf it is in')
    const [box, body] = await Promise.all([panel(page).boundingBox(), page.locator('.right-panel-body').boundingBox()])
    equal(box, body, 'it fills the pane under the tabs')
    await picture(page, 'comments-pannes')
    await done(app)
  }],

  ['it follows the open document in place, and is empty on a board and when nothing is open', async () => {
    const app = await appWith(null)
    const { page } = app
    await panel(page).getByText('No comments yet').waitFor()
    await panel(page).getByText('Select text or a block').waitFor()
    equal(await count(page), 0, 'the number on the tab with nothing open')
    await picture(page, 'comments-nothing-open')
    await show(page, 'salt-pannes')
    await comes(() => listed(page), BEGIN, 'the first document')
    await panel(page).evaluate((element) => Object.assign(window, { __panel: element }))
    await show(page, 'long')
    await comes(() => listed(page), ['c-far'], 'the next document')
    await comes(() => count(page), 1, 'the number on the tab for it')
    await show(page, board)
    await comes(() => listed(page), [], 'a board')
    await page.waitForTimeout(1_000)
    equal([await listed(page), await count(page)], [[], 0], 'a board, which has never shown any')
    await show(page, 'salt-pannes')
    await comes(() => listed(page), BEGIN, 'and back')
    equal(await panel(page).evaluate((element) => element === (window as unknown as { __panel: Element }).__panel), true, 'the same panel throughout')
    await done(app)
  }],

  ['what another client does shows in the list, on the tab and in the text, without a refresh', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => listed(page), BEGIN, 'the comments to begin with')
    await comment('c-elsewhere', { action: 'set', blockId: third, find: 'stake seven', text: 'Which side?' })
    await comes(() => listed(page), [...BEGIN, 'c-elsewhere'], 'with a comment made by a tool')
    await comes(() => count(page), 3, 'the number on the tab')
    await comes(() => allHighlights(page), ['c-water', 'c-grass', 'c-elsewhere'], 'its highlight')
    await comment('c-elsewhere', { action: 'resolve' })
    await comes(() => listed(page), [...BEGIN, '(c-elsewhere)'], 'resolved by a tool')
    // Another connection to the document's own room, as another window has.
    entries.set('c-window', { text: 'From another window', author: 'Someone', authorId: 'someone', createdAt: Date.now(), updatedAt: Date.now(), resolved: false })
    await comes(() => listed(page), [...BEGIN, '(c-elsewhere)', 'c-window'], 'with one made in another window')
    await comment('c-elsewhere', { action: 'delete' })
    await comes(() => listed(page), [...BEGIN, 'c-window'], 'after a tool deleted one')
    await comes(() => allHighlights(page), ['c-water', 'c-grass'], 'its highlight has gone')
    await done(app)
  }],

  ['editing, resolving and reopening reach the room, and are there after a reload', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'c-water').locator('.comment-text').click()
    await comes(() => field(page).inputValue(), 'For how many days?', 'the words to edit')
    await page.keyboard.press('End')
    await page.keyboard.type(' Ask the warden.')
    await page.keyboard.press('Control+Enter')
    await comes(inRoom('c-water', 'text'), ['For how many days? Ask the warden.'], 'the words in the room')
    await card(page, 'c-water').locator('.comment-text').click()
    await page.keyboard.type('Not this')
    await page.keyboard.press('Escape')
    await comes(() => field(page).count(), 0, 'fields after Escape')
    await card(page, 'c-map').locator('.resolve').click()
    await comes(inRoom('c-map', 'resolved'), [true], 'resolved in the room')
    await card(page, 'c-grass').locator('.resolve').click()
    await comes(inRoom('c-grass', 'resolved'), [false], 'reopened in the room')
    await comes(() => count(page), 2, 'the number on the tab')
    await load(page, 'salt-pannes')
    await tab(page, 'comments').click()
    await comes(() => listed(page), ['c-water', 'c-grass', '(c-map)'], 'after a reload')
    equal((await card(page, 'c-water').locator('.comment-text').innerText()).trim(), 'For how many days? Ask the warden.', 'the words after a reload')
    await done(app)
  }],

  ['deleting in the panel leaves no highlight, here, in the room or after a reload, and undoing what was typed before does not bring one back', async () => {
    const app = await appWith()
    const { page } = app
    await editor(page).locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type(' So far.')
    await comes(() => allHighlights(page), ['c-water', 'c-grass'], 'the highlights to begin with')
    await card(page, 'c-water').locator('.comment-quoted-text').click()
    await comes(() => channels(page), { document: 'salt-pannes', selection: 'c-water' }, 'what is selected')
    await card(page, 'c-water').locator('.delete').click()
    await comes(() => listed(page), BEGIN.slice(1), 'after deleting it')
    // The next card has moved up under the pointer, and lights its own passage if the browser says so.
    await away(page)
    await comes(() => highlights(page), { all: ['c-grass'], lit: [] }, 'the highlights')
    await comes(marksInRoom, ['c-grass'], 'the marks in the room')
    equal(entries.has('c-water'), false, 'the comment in the room')
    await comes(() => channels(page), { document: 'salt-pannes', selection: 'document' }, 'what is selected once it has gone')
    await comes(() => editor(page).evaluate((element) => element === (element.getRootNode() as ShadowRoot).activeElement), true, 'the editor has the keyboard')
    await page.keyboard.press('ControlOrMeta+z')
    await comes(async () => (await editor(page).innerText()).includes('So far.'), false, 'the typing has been undone')
    equal(await allHighlights(page), ['c-grass'], 'the highlights after undo')
    await load(page, 'salt-pannes')
    await comes(() => allHighlights(page), ['c-grass'], 'the highlights after a reload')
    await done(app)
  }],

  ['deleting alone at an address takes the highlight off the document open in the app, and does not move the keyboard there', async () => {
    const app = await appWith()
    await comes(() => allHighlights(app.page), ['c-water', 'c-grass'], 'the highlights to begin with')
    await tab(app.page, 'comments').focus()
    const { page, errors } = await openScene(browser, server.origin, scene('comments'))
    await comes(() => listed(page), BEGIN, 'the comments, alone')
    await card(page, 'c-water').locator('.delete').click()
    await comes(() => listed(app.page), BEGIN.slice(1), 'the comments in the app')
    await comes(() => allHighlights(app.page), ['c-grass'], 'the highlights in the app')
    await comes(marksInRoom, ['c-grass'], 'the marks in the room')
    equal(await editor(app.page).evaluate((element) => (element.getRootNode() as ShadowRoot).activeElement === null), true, 'the keyboard is not in the editor')
    equal(errors, [], 'errors')
    await page.context().close()
    await done(app)
  }],

  ['choosing a comment brings its passage into view and lights it, and the inspector takes it', async () => {
    const app = await appWith('long')
    const { page } = app
    await comes(() => listed(page), ['c-far'], 'the comments')
    const seen = () => page.locator('sh-editor-host .comment-mark[data-comment-id="c-far"]').first().evaluate((mark) => {
      const { top, bottom } = mark.getBoundingClientRect()
      return top > 0 && bottom < innerHeight
    })
    equal(await seen(), false, 'the passage is in view to begin with')
    await card(page, 'c-far').hover()
    await comes(async () => [(await highlights(page)).lit, await lit(page)], [['c-far'], ['c-far']], 'what is lit under the pointer')
    equal(await seen(), false, 'pointing alone does not scroll')
    await card(page, 'c-far').locator('.comment-quoted-text').click()
    await comes(seen, true, 'the passage is in view')
    await comes(() => channels(page), { document: 'long', selection: 'c-far' }, 'what is open and selected')
    await away(page)
    await comes(async () => [(await highlights(page)).lit, await lit(page)], [[], []], 'what is lit once the pointer has left')
    await turn(page, 'inspector')
    await comes(async () => (await channels(page)).selection, 'c-far', 'it stays selected when the panel has gone')
    await done(app)
  }],

  ['a comment added in the editor shows in the panel, which opens for it', async () => {
    const app = await appWith('salt-pannes', 'chat')
    const { page } = app
    await comes(() => count(page), 2, 'the number on the tab while the chat shows')
    await page.mouse.dblclick(...await middleOf(page, 'widest'))
    await page.locator('sh-editor-host mn-editor-toolbar').getByRole('button', { name: 'Add comment' }).first().click()
    await comes(async () => (await listed(page)).length, 4, 'comments in the panel')
    const made = (await listed(page)).find((id) => !BEGIN.includes(id))!
    await comes(async () => [(await highlights(page)).lit, await lit(page)], [[made], [made]], 'what is lit')
    await comes(() => channels(page), { document: 'salt-pannes', selection: made }, 'what is selected')
    equal(await card(page, made).locator('.comment-quoted-text').innerText(), 'widest', 'the passage it quotes')
    await card(page, made).locator('.comment-text').click()
    await page.keyboard.type('Measured in June')
    await page.keyboard.press('Control+Enter')
    await comes(inRoom(made, 'text', 'author'), ['Measured in June', 'Owner'], 'the new comment in the room')
    await done(app)
  }],

  ['Chat, Comments and Wires take turns, and the chat, its draft and the editor stay as they are', async () => {
    const app = await appWith()
    const { page } = app
    await tab(page, 'chat').click()
    await composer(page).click()
    await page.keyboard.type('A question not yet asked')
    await page.evaluate(() => {
      const host = document.querySelector('sh-editor-host')!
      const nodes = () => [document.querySelector('sh-chat-host'), document.querySelector('sh-chat-host')?.shadowRoot?.firstElementChild ?? null, document.querySelector('sh-editor-host'), host.shadowRoot!.querySelector('.editor-mount [contenteditable="true"]')]
      const held = nodes()
      Object.assign(window, { __same: () => nodes().map((node, at) => node !== null && node === held[at]), __gone: 0 })
      new MutationObserver((records) => {
        for (const { removedNodes } of records) for (const node of removedNodes) {
          if (node instanceof Element && (node.matches('sh-chat-host, sh-editor-host') || node.querySelector('sh-chat-host, sh-editor-host'))) (window as unknown as { __gone: number }).__gone += 1
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
    for (const id of ['comments', 'chat', 'comments', 'wires', 'comments', 'wires', 'chat']) {
      await tab(page, id).click()
      await (id === 'comments' ? card(page, 'c-water') : id === 'wires' ? page.locator('sh-wires-panel') : composer(page)).waitFor()
      equal(await page.evaluate(() => (window as unknown as { __same(): boolean[] }).__same()), [true, true, true, true], `the same nodes after ${id}`)
    }
    equal(await page.evaluate(() => (window as unknown as { __gone: number }).__gone), 0, 'times one of them left the page')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the draft')
    await done(app)
  }],

  ['words being typed on a comment outlast a change from elsewhere, and a turn of the chat', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'c-water').locator('.comment-text').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' And')
    await field(page).evaluate((element) => Object.assign(window, { __field: element }))
    await comment('c-remote', { action: 'set', text: 'Meanwhile' })
    await comes(() => listed(page), [...BEGIN, 'c-remote'], 'with a comment made meanwhile')
    await comment('c-grass', { action: 'delete' })
    await comes(() => listed(page), ['c-water', 'c-map', 'c-remote'], 'after one was deleted meanwhile')
    await page.keyboard.type(' then?')
    equal(await field(page).inputValue(), 'For how many days? And then?', 'the words, still being typed')
    equal(await field(page).evaluate((element) => element === (window as unknown as { __field: Element }).__field), true, 'the same field')
    await turn(page, 'chat')
    await composer(page).waitFor()
    await turn(page, 'comments')
    // Some browsers leave a field that goes off the page, which saves its words; in the others it is still open.
    await comes(async () => (await words(page, 'c-water'))?.text, 'For how many days? And then?', 'the words after the chat')
    await done(app)
  }],

  ['words begun on two documents both wait, unsaved, while the person goes from one to the other', async () => {
    const app = await appWith()
    const { page } = app
    const begin = async (commentId: string, more: string) => {
      await card(page, commentId).locator('.comment-text').click()
      await page.keyboard.press('End')
      await page.keyboard.type(more)
    }
    const far = async () => /How far is it\?[^"\\]*/.exec(await call('read_document', { documentId: 'long', format: 'json' }))?.[0]
    const farBefore = await far()
    await comes(() => listed(page), BEGIN, 'the first document')
    await begin('c-water', ' Half')
    await show(page, 'long')
    await comes(() => listed(page), ['c-far'], 'the second document')
    equal(await words(page, 'c-far'), { typing: false, text: 'How far is it?' }, 'the second document, to begin with')
    await begin('c-far', ' In steps')
    for (const round of [1, 2]) {
      await show(page, 'salt-pannes')
      await comes(() => words(page, 'c-water'), { typing: true, text: 'For how many days? Half' }, `the first, returned to ${round}`)
      await show(page, 'long')
      await comes(() => words(page, 'c-far'), { typing: true, text: 'How far is it? In steps' }, `the second, returned to ${round}`)
    }
    await page.waitForTimeout(1_000)
    equal(await inRoom('c-water', 'text')(), ['For how many days?'], 'the first in the room')
    equal(await far(), farBefore, 'the second in the engine')
    await field(page).focus()
    await page.keyboard.press('Escape')
    await show(page, 'salt-pannes')
    await comes(() => words(page, 'c-water'), { typing: true, text: 'For how many days? Half' }, 'the first, once the second was given up')
    await field(page).focus()
    await page.keyboard.press('Control+Enter')
    await comes(inRoom('c-water', 'text'), ['For how many days? Half'], 'the first in the room once it is saved')
    await done(app)
  }],

  ['a choice is over once something else is selected: working in the panel does not bring it back', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'c-water').locator('.comment-quoted-text').click()
    await comes(async () => (await channels(page)).selection, 'c-water', 'what is selected')
    await page.mouse.dblclick(...await middleOf(page, 'widest'))
    await page.locator('sh-editor-host mn-editor-toolbar').getByRole('button', { name: 'Add comment' }).first().click()
    await comes(async () => (await listed(page)).length, 4, 'comments in the panel')
    const made = (await listed(page)).find((id) => !BEGIN.includes(id))!
    await comes(async () => (await channels(page)).selection, made, 'what is selected once one was added')
    await card(page, made).locator('.comment-text').click()
    await page.keyboard.type('Measured')
    equal((await channels(page)).selection, made, 'what is selected while words are typed on it')
    await page.keyboard.press('Control+Enter')
    await pressBelow(page)
    await page.waitForTimeout(300)
    equal((await channels(page)).selection, made, 'what is selected after more work in the panel')
    await done(app)
  }],

  ['a comment that is chosen here and deleted elsewhere is not selected any more', async () => {
    const app = await appWith()
    const { page } = app
    await card(page, 'c-water').locator('.comment-quoted-text').click()
    await comes(async () => (await channels(page)).selection, 'c-water', 'what is selected')
    await comment('c-water', { action: 'delete' })
    await comes(() => listed(page), BEGIN.slice(1), 'after a tool deleted it')
    await comes(() => channels(page), { document: 'salt-pannes', selection: 'document' }, 'what is selected')
    await pressBelow(page)
    await page.waitForTimeout(300)
    equal(await channels(page), { document: 'salt-pannes', selection: 'document' }, 'what is selected after a press in the panel')
    await done(app)
  }],

  ['no moment of a switch pairs a document with a comment of another, whatever is pressed meanwhile', async () => {
    const app = await appWith()
    const { page } = app
    await page.evaluate(() => {
      const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null; subscribe(name: string, listener: () => void): unknown } } }).__shrubberyShell
      const said: unknown[] = []
      const note = () => {
        const selection = context.get('selection')
        said.push([context.get('active-document')?.documentId ?? null, selection?.documentId ?? null, selection?.commentId ?? null])
      }
      for (const name of ['active-document', 'selection']) context.subscribe(name, note)
      Object.assign(window, { __said: said })
    })
    const first: Record<string, string> = { 'salt-pannes': 'c-water', long: 'c-far' }
    let from = 'salt-pannes'
    for (const [to, press] of [['long', false], ['salt-pannes', true], ['long', true], ['salt-pannes', false]] as const) {
      await comes(async () => (await listed(page))[0], first[from], `the comments of ${from}`)
      await card(page, first[from]!).locator('.comment-quoted-text').click()
      await comes(() => channels(page), { document: from, selection: first[from] }, `the choice on ${from}`)
      // The press is made in the same breath as the switch, and at each frame until the panel has turned.
      await page.evaluate(([graphId, documentId, commentId, pressing]) => {
        const shown = document.querySelector('mn-comments-panel')!
        const pressIt = () => { if (pressing) shown.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })) }
        document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId } }))
        pressIt()
        return new Promise<void>((resolve) => {
          const frame = () => {
            pressIt()
            if (shown.shadowRoot!.querySelector(`[data-comment-id="${commentId}"]`)) resolve()
            else requestAnimationFrame(frame)
          }
          frame()
        })
      }, [GRAPH, to, first[to]!, press] as const)
      await page.waitForTimeout(300)
      equal(await channels(page), { document: to, selection: 'document' }, `what is selected on ${to}`)
      from = to
    }
    const said = await page.evaluate(() => (window as unknown as { __said: [string | null, string | null, string | null][] }).__said)
    assert(said.filter(([, , commentId]) => commentId).length >= 4, `the choices were heard: ${JSON.stringify(said)}`)
    equal(said.filter(([document, of]) => of !== null && of !== document), [], 'an open document paired with what is of another')
    await done(app)
  }],

  ['with Contested or Parked work over the document, choosing a comment closes it and shows the passage', async () => {
    const app = await appWith('long')
    const { page } = app
    await comes(() => listed(page), ['c-far'], 'the comments')
    const seen = () => page.locator('sh-editor-host:not([aria-hidden="true"]) .comment-mark[data-comment-id="c-far"]').evaluateAll(([mark]) => {
      const box = mark?.getBoundingClientRect()
      return box !== undefined && box.height > 0 && box.top > 0 && box.bottom < innerHeight
    })
    for (const place of ['contested', 'parked-work']) {
      await page.evaluate(([graphId, name]) => {
        void (window as unknown as { __shrubberyShell: { navigation: { open(request: unknown): Promise<unknown> } } }).__shrubberyShell.navigation.open({ target: { kind: 'place', place: name, graphId } })
      }, [GRAPH, place] as const)
      await editor(page).waitFor({ state: 'detached' })
      await card(page, 'c-far').locator('.comment-quoted-text').click()
      await comes(seen, true, `the passage is in view, over it ${place}`)
      await comes(() => channels(page), { document: 'long', selection: 'c-far' }, `what is selected, over it ${place}`)
    }
    await done(app)
  }],

  ['a document whose text is read-only is commented on like any other', async () => {
    const workspace = new LoopbackCrdtBackend({
      mcpUrl: server.cell.mcpUrl, token: server.cell.token,
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
    }).open({ kind: 'workspace', graphId: GRAPH }, undefined)
    await workspace.whenSynced
    const entry = () => (workspace.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('salt-pannes')
    await comes(async () => entry() !== undefined, true, 'the document in the workspace')
    const app = await appWith()
    try {
      entry()!.set('readOnly', true)
      await comes(() => editor(app.page).count(), 0, 'its text can be edited')
      await app.page.waitForTimeout(2_000)
      await comes(() => panel(app.page).locator('.resolve, .delete').count(), 6, 'what writes is offered')
      await card(app.page, 'c-map').locator('.resolve').click()
      await comes(inRoom('c-map', 'resolved'), [true], 'resolved in the room')
      await card(app.page, 'c-water').locator('.delete').click()
      await comes(marksInRoom, ['c-grass'], 'the marks in the room')
      await comes(() => app.page.locator('sh-editor-host .comment-mark').evaluateAll((marks) => marks.map((mark) => mark.getAttribute('data-comment-id'))), ['c-grass'], 'the highlights')
    } finally {
      entry()!.set('readOnly', false)
      await comes(async () => entry()!.get('readOnly'), false, 'its text may be changed again')
      workspace.destroy()
    }
    await done(app)
  }],

  ['alone at an address, with no editor and no sidebar, it lists the comments and hears what is done elsewhere', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('comments'))
    await comes(() => listed(page), BEGIN, 'the comments')
    equal(await page.evaluate(() => window.__leaf!.header?.status), PANNES, 'the header names the document')
    equal(await page.evaluate(`(() => {
      const found = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /tiptap|prosemirror|editor-kernel|hoja/i.test(name))
      const walk = (root) => root.querySelectorAll('*').forEach((element) => {
        if (element.matches('[contenteditable], .ProseMirror, hoja-editor, sh-editor-host, sh-file-pane, mn-sidebar-panel')) found.push(element.tagName)
        if (element.shadowRoot) walk(element.shadowRoot)
      })
      walk(document)
      return found
    })()`), [], 'editors and sidebars on the page')
    await comment('c-while-alone', { action: 'set', text: 'Heard?' })
    await comes(() => listed(page), [...BEGIN, 'c-while-alone'], 'with a comment made elsewhere')
    await card(page, 'c-while-alone').locator('.comment-text').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Yes.')
    await page.keyboard.press('Control+Enter')
    await comes(inRoom('c-while-alone', 'text'), ['Heard? Yes.'], 'the words in the room')
    await card(page, 'c-while-alone').locator('.delete').click()
    await comes(() => listed(page), BEGIN, 'after deleting it here')
    await comes(async () => entries.has('c-while-alone'), false, 'whether the room has it')
    await picture(page, 'comments-alone')

    await card(page, 'c-water').locator('.comment-quoted-text').click()
    equal(await page.evaluate(() => window.__leaf!.navigations.map(({ target, at }) => ({ target, at }))), [
      { target: { kind: 'document', graphId: GRAPH, documentId: 'salt-pannes' }, at: { commentId: 'c-water', blockId: entries.get('c-water')!.blockId } },
    ], 'what it asked the page to show')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['alone, a document that is not there is said not to be, and is not made', async () => {
    const { page } = await openScene(browser, server.origin, scene('comments-unknown-document'))
    await panel(page).getByText('This graph has no such document.').waitFor()
    equal(await panel(page).getAttribute('aria-busy'), 'false', 'whether it is still loading')
    await picture(page, 'comments-unknown-document')
    assert(!(await call('list_documents', {})).includes('estuary'), 'looking for a document made one')
    await page.context().close()
  }],

  ['alone, it follows the open document, and says so when there is none', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('comments-following'))
    await comes(() => listed(page), BEGIN, 'the comments of the first')
    const open = (documentId: string | null) => page.evaluate(([graphId, id]) =>
      window.__leaf!.setContext('active-document', id === null ? null : { kind: 'document', graphId: graphId!, documentId: id! }), [GRAPH, documentId] as const)
    await open('year')
    await panel(page).getByText('No comments yet').waitFor()
    equal(await panel(page).getByText('Select text or a block').count(), 0, 'how to comment on a text that is not here')
    await open(null)
    await settled(page, 'empty')
    assert((await pageText(page)).includes('Open a document to see its comments.'), await pageText(page))
    equal(errors, [], 'errors')
    await page.context().close()
  }],
]

const only = process.env.ONLY
let failed = 0
const chosen = steps.filter(([name]) => !only || name.includes(only))
try {
  for (const [name, run] of chosen) {
    try {
      await run()
      console.log(`ok   ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n${(error as Error).stack}`)
      const [page] = browser.contexts().at(-1)?.pages() ?? []
      if (page) await picture(page, `failed-${failed}`)
      for (const context of browser.contexts()) await context.close()
    } finally {
      await putBack()
    }
  }
} finally {
  room.destroy()
  await browser.close()
  await server.close()
}
console.log(`${chosen.length - failed} of ${chosen.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
