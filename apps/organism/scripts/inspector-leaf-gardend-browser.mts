/**
 * inspector-leaf-gardend-browser.mts: the Inspector leaf in a real browser on a real gardend: as the Inspector view of
 * the live app's right panel, where it follows what is selected, and alone at an address.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:inspector-leaf-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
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
import { blockIds, GRAPH, LEAF_SCENES, placeMarshComments, type LeafScene } from './leaf-scenes.mjs'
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
    answer = await ask().catch((error: Error) => `(${error.message.split('\n')[0]})`)
    if (JSON.stringify(answer) === JSON.stringify(expected)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  } while (Date.now() < until)
  equal(answer, expected, message)
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser: Browser = await engine.launch()
/** Another client of the engine: a tool call in a session of its own. */
const call = async (name: string, args: Record<string, unknown>): Promise<string> => mcpText(await server.mcp.toolsCall(name, { graphId: GRAPH, ...args }))
const comment = (commentId: string, args: Record<string, unknown>): Promise<string> => call('edit_comment', { documentId: 'salt-pannes', commentId, ...args })
const [firstBlock] = await blockIds(server.mcp, 'salt-pannes')
const board = /"documentId"\s*:\s*"([^"]+)"/.exec(await call('whiteboard_create', { title: 'Creek food web' }))![1]!
await call('create_folder', { folderId: 'fld-field', name: 'Field notes', section: 'documents' })
await call('workflow_plan_create', { title: 'Survey plan' })
{
  const form = new FormData()
  form.append('file', new Blob(['High water at 06:12 and 18:40.'], { type: 'text/plain' }), 'tide-times.txt')
  form.append('artifactId', 'art-tides')
  const response = await fetch(`${server.cell.apiUrl}/artifacts/${GRAPH}/files`, {
    method: 'POST', headers: { Authorization: `Bearer ${server.cell.token}`, Origin: 'http://127.0.0.1' }, body: form,
  })
  assert(response.ok, `the file to inspect: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`)
}

/** The commented document itself, as another client holds it. */
const room = new LoopbackCrdtBackend({
  mcpUrl: server.cell.mcpUrl,
  token: server.cell.token,
  WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
}).open({ kind: 'doc', graphId: GRAPH, docId: 'salt-pannes' }, undefined)
await room.whenSynced
const entries = (room.doc as Y.Doc).getMap<Record<string, unknown>>('comments')
const inRoom = (commentId: string, field: string) => async (): Promise<unknown> => entries.get(commentId)?.[field] ?? null

const SEEDED = ['c-water', 'c-grass', 'c-map']
/** Each case begins with the same comments, however the one before it ended. */
async function putBack(): Promise<void> {
  if ([...entries.keys()].sort().join() === [...SEEDED].sort().join() && entries.get('c-water')?.resolved !== true && entries.get('c-grass')?.resolved === true) return
  for (const commentId of [...entries.keys()]) await comment(commentId, { action: 'delete' })
  await comes(async () => [...entries.keys()], [], 'the comments a case has left behind')
  await placeMarshComments(server.mcp)
  await comes(async () => [[...entries.keys()].sort(), entries.get('c-grass')?.resolved], [[...SEEDED].sort(), true], 'the comments to begin with')
}

const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const composer = (page: Page): Locator => page.locator('sh-chat-panel hoja-editor [contenteditable="true"]')
const tab = (page: Page, id: string): Locator => page.locator(`sh-pane-tabs[data-pane="right"] [data-tab="${id}"]`)
const panel = (page: Page): Locator => page.locator('mn-inspector')
const row = (page: Page, group: string, id: string): Locator => panel(page).locator(`[data-group="${group}"] [data-relation-id="${id}"]`)
const sidebarRow = (page: Page, id: string): Locator => page.locator(`mn-sidebar-panel [role="treeitem"][data-node-id="${id}"]`)

interface Facts {
  title: string | null
  type: string | null
  chips: Record<string, string>
  /** The rows of each group, by its key. */
  groups: Record<string, string[]>
  /** What it says in place of rows, or of everything. */
  says: string | null
  actions: string[]
}
/** What the panel shows, read in one step: the panel can change between two. */
const facts = (page: Page): Promise<Facts> => panel(page).evaluate((element) => {
  const root = element.shadowRoot!
  const text = (selector: string, from: ParentNode = root): string | null => from.querySelector(selector)?.textContent?.trim().replace(/\s+/g, ' ') ?? null
  return {
    title: text('.identity-title'),
    type: text('.identity-type'),
    chips: Object.fromEntries([...root.querySelectorAll('.chip')].map((chip) => [text('.chip-label', chip)!, text('.chip-value', chip)!])),
    groups: Object.fromEntries([...root.querySelectorAll('.relation-group')].map((group) =>
      [group.getAttribute('data-group')!, [...group.querySelectorAll('.relation-primary')].map((item) => item.textContent!.trim()).sort()])),
    says: text('.relations-lazy') ?? text('[data-empty-state="problem"]') ?? text('[data-empty-state="nothing-selected"] .empty-title'),
    actions: [...root.querySelectorAll('.action-btn .action-label')].map((label) => label.textContent!.trim()),
  }
})
/** Some of what the panel shows. */
const shows = (page: Page, ...keys: (keyof Facts)[]) => async (): Promise<unknown[]> => {
  const all = await facts(page)
  return keys.map((key) => all[key])
}
const busy = (page: Page): Promise<string | null> => panel(page).getAttribute('aria-busy')

/** What is open and what is selected, as the page's channels have them. */
const channels = (page: Page): Promise<{ document: string | null; selection: string | null }> => page.evaluate(() => {
  const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null } } }).__shrubberyShell
  const selection = context.get('selection')
  const id = selection && (selection.commentId ?? selection.wireId ?? selection.blockId ?? selection.folderId ?? selection.artifactId ?? selection.documentId ?? selection.graphId)
  return { document: (context.get('active-document')?.documentId ?? null) as string | null, selection: selection ? `${selection.kind} ${id}` : null }
})
/** Turn the right panel by a command, so that nothing is clicked and no field is left by a click. */
const turn = (page: Page, to: string): Promise<void> => page.evaluate((id) => {
  document.querySelector('sh-pane-tabs[data-pane="right"]')!.dispatchEvent(new CustomEvent('mn-panel-toggle', { detail: { panel: id }, bubbles: true, composed: true }))
}, to)
const away = (page: Page): Promise<void> => page.mouse.move(700, 5)
/** Remember the chat and the editor as they are now. `kept` then says of each whether it is still the same node. */
const remember = (page: Page): Promise<void> => page.evaluate(() => {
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
const kept = (page: Page): Promise<boolean[]> => page.evaluate(() => (window as unknown as { __same(): boolean[] }).__same())
const keptChat = async (page: Page): Promise<boolean[]> => (await kept(page)).slice(0, 2)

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
/** The app with a document open in its editor, and the Inspector in its right panel. */
async function appWith(documentId: string | null = 'year'): Promise<App> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', colorScheme: 'light' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(() => localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: 'light' })))
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  if (documentId) {
    await show(page, documentId)
    await editor(page).locator('p').first().waitFor({ timeout: 60_000 })
  }
  await turn(page, 'inspector')
  await panel(page).waitFor()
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

const scene = (name: string): LeafScene => LEAF_SCENES.find((candidate) => candidate.name === name)!
/** The Inspector alone, about one thing. */
const alone = (query: Record<string, string>, settles: LeafScene['settles'] = 'ready') =>
  openScene(browser, server.origin, { ...scene('inspector'), url: `/leaf.html?${new URLSearchParams({ face: 'inspector', graph: GRAPH, ...query })}`, settles })
const setContext = (page: Page, channel: string, value: Record<string, unknown> | null): Promise<void> => page.evaluate(([name, held]) =>
  (window as unknown as { __leaf: { setContext(channel: string, value: unknown): void } }).__leaf.setContext(name!, held), [channel, value] as const)
/** Every editor and sidebar on the page, and every script of one that was fetched. */
const EDITORS_ON_THE_PAGE = `(() => {
  const found = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /tiptap|prosemirror|editor-kernel|hoja/i.test(name))
  const walk = (root) => root.querySelectorAll('*').forEach((element) => {
    if (element.matches('[contenteditable], .ProseMirror, hoja-editor, sh-editor-host, sh-file-pane, mn-sidebar-panel')) found.push(element.tagName)
    if (element.shadowRoot) walk(element.shadowRoot)
  })
  walk(document)
  return found
})()`

const YEAR = {
  title: 'year',
  type: 'Document',
  chips: { Graph: GRAPH, Document: 'year' },
  groups: {
    wires: ['references -> Open questions', 'supports -> Transect protocol'],
    backlinks: ['contradicts <- Open questions'],
    'linked-from': ['Open questions'],
  },
  says: null,
  actions: [],
}
/** A group with nothing in it is not drawn. */
const PANNES = { comments: ['For how many days?', 'Name the species.', 'This page needs a map.'] }
/** Who wrote it and for whom: a page that knows whose browser it is says "for you". */
const BY_THE_READER = 'Comment by Field reader (claimed), for Owner'

const steps: [string, () => Promise<void>][] = [
  ['with nothing selected it shows the open document: its wires, who links to it and its comments, and it is a leaf', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => facts(page), YEAR, 'what it says of the document')
    equal(await channels(page), { document: 'year', selection: 'document year' }, 'what is open and selected')
    equal(await panel(page).evaluate((element) => element.closest('[data-layout-node-id]')!.getAttribute('data-layout-node-id')), 'workspace-panel:right:inspector', 'the leaf it is in')
    equal(await page.locator('mn-inspector').count(), 1, 'inspectors on the page')
    const [box, body] = await Promise.all([panel(page).boundingBox(), page.locator('.right-panel-body').boundingBox()])
    equal(box, body, 'it fills the pane under the tabs')
    await picture(page, 'inspector-year')
    await done(app)
  }],

  ['it follows the open document in place, names a board by its title, and has nothing selected to show when nothing is open', async () => {
    const app = await appWith(null)
    const { page } = app
    await comes(shows(page, 'says', 'title'), ['Nothing selected', null], 'with nothing open')
    await panel(page).evaluate((element) => Object.assign(element, { __held: true }))
    await show(page, 'salt-pannes')
    await comes(shows(page, 'title', 'groups'), ['salt-pannes', PANNES], 'the commented document')
    await show(page, 'year')
    await comes(() => facts(page), YEAR, 'the wired document')
    equal(await panel(page).evaluate((element) => (element as unknown as { __held?: boolean }).__held === true), false, 'the empty panel is the leaf\'s own, and the document\'s is another')
    await panel(page).evaluate((element) => Object.assign(element, { __held: true }))
    await show(page, 'salt-pannes')
    await comes(shows(page, 'title'), ['salt-pannes'], 'back on the commented document')
    equal(await panel(page).evaluate((element) => (element as unknown as { __held?: boolean }).__held === true), true, 'the same panel from one document to the next')
    await show(page, board)
    await comes(shows(page, 'title', 'type'), ['Creek food web', 'Whiteboard'], 'a board')
    await done(app)
  }],

  ['a comment row makes the comment its subject, and resolving, reopening and deleting it there reach the room', async () => {
    const app = await appWith('salt-pannes')
    const { page } = app
    await comes(shows(page, 'title', 'actions'), ['salt-pannes', []], 'the document, which nothing is done to here')
    await row(page, 'comments', 'c-water').click()
    await comes(() => channels(page), { document: 'salt-pannes', selection: 'comment c-water' }, 'what is selected')
    await comes(() => facts(page), {
      title: 'For how many days?',
      type: 'Comment by Field reader (claimed), for you',
      chips: { Graph: GRAPH, Document: 'salt-pannes', Comment: 'c-water', Status: 'open' },
      // Of the paragraph it is on.
      groups: { comments: ['For how many days?'] },
      says: null,
      actions: ['Resolve comment', 'Delete comment'],
    }, 'what it says of the comment')
    await picture(page, 'inspector-comment')
    await panel(page).getByText('Resolve comment').click()
    await comes(inRoom('c-water', 'resolved'), true, 'resolved, in the room')
    await comes(shows(page, 'chips', 'actions'), [{ Graph: GRAPH, Document: 'salt-pannes', Comment: 'c-water', Status: 'resolved' }, ['Reopen comment', 'Delete comment']], 'once it is resolved')
    await panel(page).getByText('Reopen comment').click()
    await comes(inRoom('c-water', 'resolved'), false, 'open again, in the room')
    await panel(page).getByText('Delete comment').click()
    await comes(async () => entries.has('c-water'), false, 'whether the room still has it')
    // What is gone is not selected: the document is the subject again.
    await comes(() => channels(page), { document: 'salt-pannes', selection: 'document salt-pannes' }, 'what is selected after it')
    await comes(shows(page, 'title', 'actions'), ['salt-pannes', []], 'the document again')
    await done(app)
  }],

  ['a wire row makes the wire its subject, until something else is selected', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => facts(page), YEAR, 'the document')
    await row(page, 'wires', 'w-bands').click()
    await comes(() => channels(page), { document: 'year', selection: 'wire w-bands' }, 'what is selected')
    await comes(() => facts(page), {
      title: 'supports -> Transect protocol', type: 'Wire', chips: { Graph: GRAPH, Wire: 'w-bands' }, groups: {}, says: null, actions: [],
    }, 'what it says of the wire')
    await picture(page, 'inspector-wire')
    // The page keeps the choice: it is still made after the panel has shown the chat and is turned back.
    await tab(page, 'chat').click()
    await composer(page).waitFor()
    equal(await channels(page), { document: 'year', selection: 'wire w-bands' }, 'what is selected while the chat shows')
    await turn(page, 'inspector')
    await comes(shows(page, 'title', 'type'), ['supports -> Transect protocol', 'Wire'], 'the wire, with the Inspector shown again')
    equal(await channels(page), { document: 'year', selection: 'wire w-bands' }, 'what is selected then')
    await show(page, 'questions')
    await comes(() => channels(page), { document: 'questions', selection: 'document questions' }, 'on another document')
    await comes(shows(page, 'title'), ['questions'], 'the other document')
    // Working in the panel does not bring the wire back.
    await panel(page).dispatchEvent('pointerdown', { bubbles: true, composed: true })
    await page.waitForTimeout(300)
    equal(await channels(page), { document: 'questions', selection: 'document questions' }, 'after a press in the panel')
    await done(app)
  }],

  ['a file inspected from the sidebar\'s menu and the graph at Home are each its subject, and a folder pressed there is still the page\'s to show', async () => {
    const app = await appWith()
    const { page } = app
    const leafOf = () => panel(page).evaluate((element) => element.closest('[data-layout-node-id]')!.getAttribute('data-layout-node-id'))
    await sidebarRow(page, 'art-tides').click({ button: 'right' })
    await page.locator('mn-context-menu button[data-menu-item-id="artifact.inspect"]').click()
    await comes(shows(page, 'title', 'type'), ['tide-times.txt', 'Artifact'], 'the file')
    const { chips } = await facts(page)
    equal([chips.Graph, chips.Artifact, chips.MIME], [GRAPH, 'art-tides', 'text/plain'], 'what it says of the file')
    equal(await channels(page), { document: 'year', selection: 'artifact art-tides' }, 'what is selected')
    equal(await leafOf(), 'workspace-panel:right:inspector', 'the leaf it is in')
    await picture(page, 'inspector-file')
    await page.locator('mn-top-bar [data-app-action="home"]').click()
    await comes(() => facts(page), {
      title: GRAPH, type: 'Workspace', chips: { Graph: GRAPH }, groups: {}, says: null, actions: [],
    }, 'the graph')
    equal(await leafOf(), 'workspace-panel:right:inspector', 'the leaf it is in')
    // A folder pressed in the sidebar opens Files, and what Files has chosen is drawn by the page, as it was before.
    await sidebarRow(page, 'fld-field').click()
    await comes(() => facts(page), {
      title: 'Field notes', type: 'Folder', chips: { Location: 'Files', Contains: '0 items' }, groups: {}, says: null, actions: [],
    }, 'the folder, as Files says it')
    equal(await leafOf(), 'workspace-panel:right', 'where the page draws it')
    await done(app)
  }],

  ['a document inspected from the sidebar while another is open is named, and its connections wait until it is opened', async () => {
    const app = await appWith()
    const { page } = app
    await sidebarRow(page, 'transect').click({ button: 'right' })
    await page.locator('mn-context-menu button[data-menu-item-id="document.inspect"]').click()
    await comes(() => channels(page), { document: 'year', selection: 'document transect' }, 'what is open and selected')
    await comes(() => facts(page), {
      title: 'transect', type: 'Document', chips: { Graph: GRAPH, Document: 'transect' }, groups: {}, says: 'Open this document to see its connections.', actions: [],
    }, 'what it says of a document that is not open')
    await show(page, 'transect')
    await comes(shows(page, 'title', 'groups', 'says'), ['transect', { backlinks: ['supports <- The salt marsh through a year'], 'linked-from': ['The salt marsh through a year'] }, null], 'once it is open')
    await done(app)
  }],

  ['Chat, Inspector, Comments and Wires take turns, and the chat, its draft and the editor stay as they are', async () => {
    const app = await appWith('salt-pannes')
    const { page } = app
    await tab(page, 'chat').click()
    await composer(page).click()
    await page.keyboard.type('A question not yet asked')
    await remember(page)
    for (const id of ['inspector', 'chat', 'inspector', 'comments', 'inspector', 'wires', 'inspector', 'chat']) {
      if (id === 'inspector') await turn(page, id)
      else await tab(page, id).click()
      await (id === 'inspector' ? panel(page) : id === 'comments' ? page.locator('mn-comments-panel [data-comment-id="c-water"]') : id === 'wires' ? page.locator('sh-wires-panel') : composer(page)).waitFor()
      if (id === 'inspector') await comes(shows(page, 'title'), ['salt-pannes'], 'the Inspector, each time it is turned to')
      equal(await kept(page), [true, true, true, true], `the same nodes after ${id}`)
    }
    equal(await page.evaluate(() => (window as unknown as { __gone: number }).__gone), 0, 'times one of them left the page')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the draft')
    // What the page draws in the Inspector's place leaves the chat as it is too. Files takes the editor's place, so only the chat is asked after.
    await turn(page, 'inspector')
    await comes(shows(page, 'title'), ['salt-pannes'], 'the Inspector')
    await sidebarRow(page, 'fld-field').click()
    await comes(shows(page, 'chips'), [{ Location: 'Files', Contains: '0 items' }], 'what Files has chosen, where the Inspector was')
    equal(await keptChat(page), [true, true], 'the same chat under what the page drew')
    await tab(page, 'chat').click()
    await composer(page).waitFor()
    equal(await keptChat(page), [true, true], 'the same chat, shown again')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the draft, after that')
    await done(app)
  }],

  ['a workflow opened in the centre leaves the chat as it is, with the Inspector showing and with the Chat', async () => {
    const app = await appWith('year')
    const { page } = app
    const workflow = page.locator('mn-sidebar-panel [role="treeitem"]', { hasText: 'Survey plan' }).first()
    await tab(page, 'chat').click()
    await composer(page).click()
    await page.keyboard.type('A question not yet asked')
    await remember(page)
    await turn(page, 'inspector')
    await comes(shows(page, 'title'), ['year'], 'the Inspector')
    // A workflow has an inspector of its own, which the page draws where this one was. The centre then shows nothing of a graph.
    await workflow.click()
    await page.locator('sh-workflow-scene').waitFor()
    await page.locator('sh-workflow-inspector').waitFor()
    equal(await panel(page).count(), 0, 'Inspector panels beside the workflow\'s own')
    equal(await keptChat(page), [true, true], 'the same chat under the workflow\'s inspector')
    await show(page, 'year')
    await comes(shows(page, 'title'), ['year'], 'the Inspector, with a document open again')
    equal(await keptChat(page), [true, true], 'the same chat with a document open again')
    await tab(page, 'chat').click()
    await composer(page).waitFor()
    await workflow.click()
    await page.locator('sh-workflow-scene').waitFor()
    await page.waitForTimeout(500)
    equal(await keptChat(page), [true, true], 'the same chat, showing, when a workflow is opened')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the draft')
    await done(app)
  }],

  ['no moment of a switch pairs a document with what was selected in another, whatever is pressed meanwhile', async () => {
    const app = await appWith('salt-pannes')
    const { page } = app
    await page.evaluate(() => {
      const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null; subscribe(name: string, listener: () => void): unknown } } }).__shrubberyShell
      const said: unknown[] = []
      const note = () => {
        const selection = context.get('selection')
        said.push([context.get('active-document')?.documentId ?? null, selection?.kind ?? null, selection?.documentId ?? selection?.wireId ?? null])
      }
      for (const name of ['active-document', 'selection']) context.subscribe(name, note)
      Object.assign(window, { __said: said })
    })
    /** What is chosen in the Inspector on each document: a comment of it, or a wire that the next document has no end of. */
    const choice: Record<string, readonly [group: string, id: string, selected: string]> = {
      'salt-pannes': ['comments', 'c-water', 'comment c-water'],
      year: ['wires', 'w-bands', 'wire w-bands'],
      questions: ['wires', 'w-pannes', 'wire w-pannes'],
    }
    let from = 'salt-pannes'
    for (const [to, press] of [['year', false], ['salt-pannes', true], ['questions', true], ['salt-pannes', true], ['year', true], ['questions', false]] as const) {
      const [group, id, selected] = choice[from]!
      await row(page, group, id).click()
      await comes(() => channels(page), { document: from, selection: selected }, `the choice on ${from}`)
      // The press is made in the same breath as the switch, and at each frame until the panel has turned.
      await page.evaluate(([graphId, documentId, pressing]) => {
        const shown = document.querySelector('mn-inspector')!
        const pressIt = () => { if (pressing) shown.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })) }
        document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId } }))
        pressIt()
        return new Promise<void>((resolve) => {
          const frame = () => {
            pressIt()
            if (shown.shadowRoot!.querySelector('.identity-title')?.textContent?.trim() === documentId) resolve()
            else requestAnimationFrame(frame)
          }
          frame()
        })
      }, [GRAPH, to, press] as const)
      await page.waitForTimeout(300)
      equal(await channels(page), { document: to, selection: `document ${to}` }, `what is selected on ${to}`)
      from = to
    }
    const said = await page.evaluate(() => (window as unknown as { __said: [string | null, string | null, string | null][] }).__said)
    assert(said.filter(([, kind]) => kind === 'comment' || kind === 'wire').length >= 6, `the choices were heard: ${JSON.stringify(said)}`)
    // A wire belongs to the documents at its two ends, and none of these was chosen on a document it then went to.
    const ends: Record<string, readonly string[]> = { 'w-bands': ['year', 'transect'], 'w-pannes': ['questions', 'year'] }
    const paired = ([open, kind, of]: [string | null, string | null, string | null]): boolean =>
      kind === null || of === null ? true : kind === 'wire' ? ends[of]!.includes(open!) : of === open
    equal(said.filter((moment) => !paired(moment)), [], 'an open document paired with what is of another')
    await done(app)
  }],

  ['alone at an address, with no editor and no sidebar, it shows the document\'s facts from the engine and hears what is done elsewhere', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('inspector'))
    await comes(() => facts(page), YEAR, 'what it says of the document')
    equal(await busy(page), 'false', 'whether it is still loading')
    equal(await page.evaluate(() => window.__leaf!.header), { title: 'Inspector', icon: 'info', status: 'year' }, 'its header')
    equal(await page.evaluate(EDITORS_ON_THE_PAGE), [], 'editors and sidebars on the page')
    equal(await panel(page).locator('.close-btn').count(), 0, 'a way to close what nothing put there')
    await picture(page, 'inspector-alone')
    await panel(page).locator('[data-group="linked-from"] [data-relation-id]').first().click()
    equal(await page.evaluate(() => window.__leaf!.navigations.map(({ target }) => target)), [
      { kind: 'document', graphId: GRAPH, documentId: 'questions' },
    ], 'what it asked the page to show')
    // The page it asked has opened another document, and this one is still what it is about.
    await page.waitForTimeout(300)
    equal(await facts(page), YEAR, 'what it says of the document after that')
    equal(errors, [], 'errors')
    await page.context().close()

    const pannes = await alone({ resource: 'document', document: 'salt-pannes' })
    await comes(shows(pannes.page, 'title', 'groups'), ['salt-pannes', PANNES], 'the commented document')
    await comment('c-while-alone', { action: 'set', text: 'Heard?' })
    await comes(shows(pannes.page, 'groups'), [{ comments: ['For how many days?', 'Heard?', 'Name the species.', 'This page needs a map.'] }], 'with a comment made elsewhere')
    equal(pannes.errors, [], 'errors')
    await pannes.page.context().close()
  }],

  ['alone, a comment is its subject, and what is done to it there reaches the room', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('inspector-comment'))
    await comes(shows(page, 'title', 'type', 'actions'), ['For how many days?', BY_THE_READER, ['Resolve comment', 'Delete comment']], 'the comment')
    await panel(page).getByText('Resolve comment').click()
    await comes(inRoom('c-water', 'resolved'), true, 'resolved, in the room')
    await comes(shows(page, 'actions'), [['Reopen comment', 'Delete comment']], 'once it is resolved')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['alone, a block, a wire, a folder, a file and a graph are each named from the address', async () => {
    const block = await alone({ resource: 'block', document: 'salt-pannes', block: firstBlock! })
    await comes(() => facts(block.page), {
      title: 'Block in salt-pannes', type: 'Block', chips: { Graph: GRAPH, Document: 'salt-pannes', Block: firstBlock },
      groups: { comments: ['For how many days?'] }, says: null, actions: [],
    }, 'the block, with what is on it')
    await block.page.context().close()
    // A wire is read from the document it is of, and alone there is none open.
    const wire = await alone({ resource: 'wire', wire: 'w-bands' })
    await comes(shows(wire.page, 'title', 'type', 'chips'), ['Wire', 'Wire', { Graph: GRAPH, Wire: 'w-bands' }], 'the wire with no document open')
    await setContext(wire.page, 'active-document', { kind: 'document', graphId: GRAPH, documentId: 'year' })
    await comes(shows(wire.page, 'title'), ['supports -> Transect protocol'], 'the wire, once a document of it is open')
    await wire.page.context().close()
    const folder = await alone({ resource: 'folder', folder: 'fld-field' })
    await comes(shows(folder.page, 'title', 'type'), ['Field notes', 'Folder'], 'the folder, named by the graph index')
    await folder.page.context().close()
    const file = await alone({ resource: 'artifact', artifact: 'art-tides' })
    await comes(shows(file.page, 'title', 'type'), ['tide-times.txt', 'Artifact'], 'the file, named by the graph index')
    equal((await facts(file.page)).chips.MIME, 'text/plain', 'its kind')
    await file.page.context().close()
    const graph = await alone({ resource: 'graph' })
    await comes(shows(graph.page, 'title', 'type'), [GRAPH, 'Workspace'], 'the graph')
    await graph.page.context().close()
  }],

  ['alone, it follows what is selected, falls back to the open document, and says so when there is neither', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('inspector-following'))
    await comes(shows(page, 'title', 'type'), ['salt-pannes', 'Document'], 'what is selected to begin with')
    await setContext(page, 'selection', null)
    await settled(page, 'empty')
    assert((await pageText(page)).includes('Nothing to inspect.'), await pageText(page))
    await setContext(page, 'active-document', { kind: 'document', graphId: GRAPH, documentId: 'year' })
    await settled(page, 'ready')
    await comes(() => facts(page), YEAR, 'the open document, with nothing selected')
    await setContext(page, 'selection', { kind: 'wire', graphId: GRAPH, wireId: 'w-pannes' })
    await comes(shows(page, 'title', 'type'), ['contradicts -> Open questions', 'Wire'], 'a wire of the open document, selected')
    await setContext(page, 'selection', { kind: 'comment', graphId: GRAPH, documentId: 'salt-pannes', commentId: 'c-map' })
    // Alone, a thing is read from its own document, whichever is open.
    await comes(shows(page, 'title', 'type', 'groups', 'says'), ['This page needs a map.', BY_THE_READER, PANNES, null], 'a comment of a document that is not the open one')
    await setContext(page, 'selection', null)
    await comes(() => facts(page), YEAR, 'the open document again')
    // Alone there is no page to keep a choice: the leaf says it on the channel, until something else is selected.
    await row(page, 'wires', 'w-bands').click()
    await comes(shows(page, 'title', 'type'), ['supports -> Transect protocol', 'Wire'], 'a wire chosen in the leaf')
    await setContext(page, 'selection', { kind: 'document', graphId: GRAPH, documentId: 'questions' })
    await comes(shows(page, 'title'), ['questions'], 'what is selected elsewhere after that')
    await panel(page).dispatchEvent('pointerdown', { bubbles: true, composed: true })
    await page.waitForTimeout(300)
    equal(await shows(page, 'title', 'type')(), ['questions', 'Document'], 'after a press in the leaf')
    await setContext(page, 'selection', null)
    await comes(() => facts(page), YEAR, 'the open document, once more')
    await setContext(page, 'active-document', null)
    await settled(page, 'empty')
    equal(errors, [], 'errors')
    await page.context().close()

    const nothing = await openScene(browser, server.origin, scene('inspector-nothing'))
    assert((await pageText(nothing.page)).includes('Nothing to inspect.'), await pageText(nothing.page))
    await picture(nothing.page, 'inspector-nothing')
    await nothing.page.context().close()
  }],

  ['alone, a document that is not there is said not to be, is not made, and is shown once it is', async () => {
    const { page } = await alone({ resource: 'document', document: 'lagoon' })
    await comes(shows(page, 'says', 'title'), ['This graph has no such document.', null], 'what it says of a document that is not there')
    equal(await busy(page), 'false', 'whether it is still loading')
    await picture(page, 'inspector-unknown-document')
    assert(!(await call('list_documents', {})).includes('lagoon'), 'looking for a document made one')
    await call('create_document', { documentId: 'lagoon', title: 'The lagoon' })
    await comes(shows(page, 'says', 'title', 'type'), [null, 'lagoon', 'Document'], 'once the document is there', 60_000)
    await comes(() => busy(page), 'false', 'whether it is still loading')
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
