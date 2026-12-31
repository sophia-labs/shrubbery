/**
 * outline-leaf-gardend-browser.mts: the Outline leaf in a real browser on a real gardend: as the Outline view of the
 * live app's left panel, in a second place beside it, and alone at an address.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:outline-leaf-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   SHOTS_DIR=<folder>   also write pictures
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { mcpText } from '../src/cell/loopback-mcp.js'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { GRAPH, LEAF_SCENES } from './leaf-scenes.mjs'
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

const HEADINGS = ['Before you go', 'Tides', 'What to carry', 'On the marsh', 'Walking the transect', 'Afterwards']
const ALL_COMMANDS = ['toggleCollapse', 'collapseAll', 'expandAll', 'moveUp', 'moveDown', 'selectParent', 'selectAll', 'zoomIn', 'zoomOut']
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
/** The end of the line: a Mac's End scrolls and leaves the caret where it is. */
const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const server = await startLeafServer()
const browser: Browser = await engine.launch()
const call = async (name: string, args: Record<string, unknown>): Promise<string> => mcpText(await server.mcp.toolsCall(name, { graphId: GRAPH, ...args }))

/** The rooms as another client holds them. */
const elsewhere = new LoopbackCrdtBackend({
  mcpUrl: server.cell.mcpUrl,
  token: server.cell.token,
  WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
  fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
})
const guide = elsewhere.open({ kind: 'doc', graphId: GRAPH, docId: 'guide' }, undefined)
const workspace = elsewhere.open({ kind: 'workspace', graphId: GRAPH }, undefined)
await Promise.all([guide.whenSynced, workspace.whenSynced])
const blocks = (): Y.XmlElement[] => (guide.doc as Y.Doc).getXmlFragment('content').toArray() as Y.XmlElement[]
const headingNamed = (text: string): Y.XmlElement => blocks().find((block) => block.nodeName === 'heading' && (block.get(0) as Y.XmlText).toString() === text)!
/** Another client gives a heading other words. */
function reword(from: string, to: string): void {
  const text = headingNamed(from).get(0) as Y.XmlText
  ;(guide.doc as Y.Doc).transact(() => { text.delete(0, text.length); text.insert(0, to) })
}
// A second document with headings, so that a switch has two sets of them to confuse.
await call('create_document', { documentId: 'kit', title: 'Kit list' })
await call('write_document', { documentId: 'kit', format: 'xml', awaitDurable: true, content: `<heading level="1">Boots</heading>${'<paragraph>Waxed the night before.</paragraph>'.repeat(20)}<heading level="1">Rope</heading>${'<paragraph>Ten metres of it.</paragraph>'.repeat(20)}` })
const idsOf = async (documentId: string): Promise<string[]> =>
  [...(await call('read_document', { documentId, format: 'xml' })).matchAll(/data-block-id=\\?"([^"\\]+)/g)].map(([, id]) => id!)
const board = /"documentId"\s*:\s*"([^"]+)"/.exec(await call('whiteboard_create', { title: 'Creek food web' }))![1]!

const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable]').first()
const outline = (page: Page): Locator => page.locator('[data-layout-node-id="workspace-panel:left:outline"] mn-document-outline')
const leftTab = (page: Page, id: string): Locator => page.locator(`sh-pane-tabs[data-pane="left"] [data-tab="${id}"]`)
const headings = (panel: Locator): Promise<string[]> => panel.locator('[data-heading-id]').evaluateAll((rows) => rows.map((row) => row.textContent ?? ''))
const marked = (panel: Locator): Promise<string[]> => panel.locator('[aria-current="true"]').evaluateAll((rows) => rows.map((row) => row.textContent ?? ''))
const commands = (panel: Locator, enabled = false): Promise<string[]> => panel.locator('[data-outline-command]').evaluateAll((buttons, only) =>
  buttons.filter((button) => !only || !(button as HTMLElement & { disabled: boolean }).disabled).map((button) => button.getAttribute('data-outline-command')!), enabled)
const channel = (page: Page, name: string): Promise<Record<string, unknown> | null> => page.evaluate((id) =>
  (window as unknown as { __shrubberyShell: { context: { get(name: string): Record<string, unknown> | null } } }).__shrubberyShell.context.get(id), name)
/** The text of the block the caret is in, when the editor has the keyboard. */
const caretBlock = (page: Page): Promise<string | null> => page.evaluate(() => {
  const root = document.activeElement?.shadowRoot
  if (document.activeElement?.localName !== 'sh-editor-host' || !root?.activeElement) return null
  const { view } = (document.activeElement as unknown as { _editor: { view: { state: { selection: { $from: { parent: { textContent: string } } } } } } })._editor
  return view.state.selection.$from.parent.textContent
})

/** Ask the page to go to a block, as every caller but the outline does. */
const go = (page: Page, at: { blockId: string; caret?: boolean }, documentId = 'guide'): Promise<string> => page.evaluate(async ([graphId, documentId, at]) => {
  const { navigation } = (window as unknown as { __shrubberyShell: { navigation: { open(request: unknown): Promise<{ status: string }> } } }).__shrubberyShell
  return (await navigation.open({ target: { kind: 'document', graphId, documentId }, at })).status
}, [GRAPH, documentId, at] as const)
const pulsing = (page: Page): Promise<(string | null)[]> => editor(page).locator('[data-wire-highlighted="true"]').evaluateAll((all) => all.map((block) => block.getAttribute('data-block-id')))
const caretAt = (page: Page): Promise<number> => page.evaluate(() =>
  (document.querySelector('sh-editor-host:not([aria-hidden="true"])') as unknown as { _editor: { state: { selection: { from: number } } } })._editor.state.selection.from)
const inView = (block: Locator): Promise<boolean> => block.evaluate((element) => {
  const { top, bottom } = element.getBoundingClientRect()
  return bottom > top && top > 0 && bottom < innerHeight
})
/** The first section under one folded heading, or as it was. */
function foldFirstSection(on: boolean): void {
  const [from, to] = [blocks().indexOf(headingNamed('Before you go')), blocks().indexOf(headingNamed('On the marsh'))]
  ;(guide.doc as Y.Doc).transact(() => {
    for (const block of blocks().slice(from + 1, to)) block.setAttribute('indent', (on ? 1 : 0) as unknown as string)
    headingNamed('Before you go').setAttribute('collapsed', on as unknown as string)
  })
}

interface App {
  readonly page: Page
  readonly errors: string[]
}

async function show(page: Page, documentId: string): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
  await comes(async () => (await channel(page, 'active-document'))?.documentId, documentId, 'the open document')
}

/** The app with a document open in its editor, and the Outline view of its left panel shown. */
async function appWith(documentId: string | null = 'guide'): Promise<App> {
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
  await leftTab(page, 'outline').click()
  await outline(page).waitFor()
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
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(folder, `${name}.png`) })
}

const scene = (name: string) => LEAF_SCENES.find((candidate) => candidate.name === name)!

const steps: [string, () => Promise<void>][] = [
  ['the Outline view is a leaf: it lists the open document\'s headings, fills its pane and offers its commands', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings')
    await comes(() => commands(outline(page), true), ALL_COMMANDS, 'the commands that can be used')
    const [box, pane] = await Promise.all([outline(page).boundingBox(), page.locator('sh-surface-leaf').first().boundingBox()])
    equal(box, pane, 'it fills the leaf')
    assert(box!.height > 600, `the leaf fills the pane: ${box!.height}`)
    await picture(page, 'outline-guide')
    await done(app)
  }],

  ['it follows the open document, with no frame that lacks the panel or says what is not so, and is itself for a board or for nothing', async () => {
    const app = await appWith(null)
    const { page } = app
    await outline(page).getByText('No document open').waitFor()
    equal([(await commands(outline(page))).length, await commands(outline(page), true)], [9, []], 'the commands with nothing open')
    await picture(page, 'outline-nothing-open')
    await show(page, 'guide')
    await comes(() => headings(outline(page)), HEADINGS, 'the first document')
    await page.evaluate(() => {
      const frames: string[] = []
      Object.assign(window, { __frames: frames })
      const look = (): void => {
        const root = document.querySelector('mn-document-outline')?.shadowRoot
        const now = `${root?.querySelectorAll('[data-outline-command]').length ?? 'no panel'}: ${root?.querySelector('mn-empty-state')?.getAttribute('title') ?? root?.querySelectorAll('[data-heading-id]').length}`
        if (frames.at(-1) !== now) frames.push(now)
        requestAnimationFrame(look)
      }
      look()
    })
    await show(page, 'year')
    await outline(page).getByText('No headings yet').waitFor()
    await show(page, 'guide')
    await comes(() => headings(outline(page)), HEADINGS, 'the first document again')
    const frames = await page.evaluate(() => (window as unknown as { __frames: string[] }).__frames)
    // `9: 0` is the panel with its commands while the headings are still being read.
    const wrong = frames.filter((frame) => !['9: 6', '9: No headings yet', '9: 0'].includes(frame))
    equal(wrong, [], `frames without the panel or its commands, or saying what is not so, among ${frames.join(' | ')}`)
    await show(page, board)
    await outline(page).getByText('No document open').waitFor()
    await comes(() => commands(outline(page), true), [], 'the commands for a board')
    await done(app)
  }],

  ['a heading edited, added and folded away by another client shows, and typing in a paragraph draws nothing', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings to begin with')
    reword('Tides', 'Tides and wind')
    await comes(() => headings(outline(page)), HEADINGS.map((text) => (text === 'Tides' ? 'Tides and wind' : text)), 'with other words')
    reword('Tides and wind', 'Tides')
    await comes(() => headings(outline(page)), HEADINGS, 'with its own again')
    // Everything from the second heading to the next of the first level goes under the first, which is folded.
    foldFirstSection(true)
    await comes(() => headings(outline(page)), ['Before you go', ...HEADINGS.slice(3)], 'with a section folded')
    foldFirstSection(false)
    await comes(() => headings(outline(page)), HEADINGS, 'unfolded')

    await editor(page).locator('p').first().click()
    await page.evaluate(() => {
      Object.assign(window, { __changes: 0 })
      new MutationObserver((records) => { (window as unknown as { __changes: number }).__changes += records.length })
        .observe(document.querySelector('mn-document-outline')!.shadowRoot!, { subtree: true, childList: true, characterData: true, attributes: true })
    })
    await page.keyboard.press(LINE_END)
    await page.keyboard.type(' Bring boots.')
    await page.waitForTimeout(600)
    equal(await page.evaluate(() => (window as unknown as { __changes: number }).__changes), 0, 'changes in the panel while a paragraph is typed in')
    await done(app)
  }],

  ['a heading takes the person to it: the caret is there, it is in view, it is marked, and the editor is the same', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings')
    await page.evaluate(() => Object.assign(window, { __editor: document.querySelector('sh-editor-host')!.shadowRoot!.querySelector('.ProseMirror') }))
    await outline(page).locator('[data-heading-id]').nth(3).click()
    await comes(() => caretBlock(page), 'On the marsh', 'the block the caret is in')
    const heading = editor(page).locator('h1', { hasText: 'On the marsh' })
    await comes(() => heading.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect()
      return top > 0 && bottom < innerHeight
    }), true, 'it is in view')
    equal((await channel(page, 'active-document'))?.documentId, 'guide', 'the open document')
    equal(await page.evaluate(() => document.querySelector('sh-editor-host')!.shadowRoot!.querySelector('.ProseMirror') === (window as unknown as { __editor: Element }).__editor), true, 'the same editor')
    await done(app)
  }],

  ['anyone else who goes to a block of the open document scrolls to it and leaves the keyboard and the caret alone', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings')
    await editor(page).locator('p').nth(1).click()
    const caret = await caretAt(page)
    await page.evaluate(() => {
      const field = Object.assign(document.createElement('textarea'), { id: 'elsewhere' })
      field.style.cssText = 'position:fixed;left:0;bottom:0;z-index:9'
      document.body.append(field)
      field.focus()
    })
    const id = headingNamed('Walking the transect').getAttribute('data-block-id')!
    equal(await go(page, { blockId: id }), 'opened', 'the answer')
    await comes(() => pulsing(page), [id], 'the block that pulses')
    await comes(() => inView(editor(page).locator('h2', { hasText: 'Walking the transect' })), true, 'it is in view')
    await page.keyboard.type('still here')
    equal(await page.locator('#elsewhere').inputValue(), 'still here', 'what was typed where the keyboard was')
    equal(await caretAt(page), caret, 'the caret')
    await comes(() => pulsing(page), [], 'the pulse is over', 3_000)

    // The outline's own way asks for the caret, and its pulse ends too.
    equal(await go(page, { blockId: id, caret: true }), 'opened', 'the answer with the caret')
    // The editor takes the keyboard in the next frame.
    await comes(() => caretBlock(page), 'Walking the transect', 'the block the caret is in when it is asked for')
    await comes(() => pulsing(page), [id], 'the block that pulses')
    await comes(() => pulsing(page), [], 'that pulse is over', 3_000)
    await done(app)
  }],

  ['a block that is folded away is shown by the heading it is under, never with the caret', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings')
    await editor(page).locator('h1', { hasText: 'Afterwards' }).click()
    const caret = await caretBlock(page)
    equal(caret, 'Afterwards', 'the block the caret is in')
    const hidden = headingNamed('Tides').getAttribute('data-block-id')!
    const above = headingNamed('Before you go').getAttribute('data-block-id')!
    foldFirstSection(true)
    await comes(() => headings(outline(page)), ['Before you go', ...HEADINGS.slice(3)], 'folded')
    for (const asked of [false, true]) {
      equal(await go(page, { blockId: hidden, caret: asked }), 'opened', `the answer, caret ${asked}`)
      await comes(() => pulsing(page), [above], `the block that pulses, caret ${asked}`)
      equal(await caretBlock(page), caret, `the block the caret is in, caret ${asked}`)
      await comes(() => pulsing(page), [], 'the pulse is over', 3_000)
    }
    await comes(() => inView(editor(page).locator('h1', { hasText: 'Before you go' })), true, 'the heading is in view')
    foldFirstSection(false)
    await comes(() => headings(outline(page)), HEADINGS, 'unfolded')
    await done(app)
  }],

  ['going to a block makes its document the inspector\'s subject again', async () => {
    const app = await appWith()
    const { page } = app
    await leftTab(page, 'files').click()
    await page.locator('mn-sidebar-panel [role="treeitem"][data-node-id="year"]').click({ button: 'right' })
    await page.locator('mn-context-menu [data-menu-item-id="document.inspect"]').click()
    await comes(async () => (await channel(page, 'selection'))?.documentId, 'year', 'what is inspected')
    await go(page, { blockId: headingNamed('Tides').getAttribute('data-block-id')! })
    await comes(() => channel(page, 'selection'), { kind: 'document', graphId: GRAPH, documentId: 'guide' }, 'what is inspected after')
    await done(app)
  }],

  ['with Contested or Parked work over the document, going to a block of it closes them, drawn already or not', async () => {
    const app = await appWith()
    const { page } = app
    const blockId = headingNamed('On the marsh').getAttribute('data-block-id')!
    const heading = editor(page).locator('h1', { hasText: 'On the marsh' })
    /** Ask for these one after another in the same breath. The answers are left on the page, where they can be asked for. */
    const ask = (...requests: unknown[]): Promise<void> => page.evaluate((all) => {
      const { navigation } = (window as unknown as { __shrubberyShell: { navigation: { open(request: unknown): Promise<{ status: string }> } } }).__shrubberyShell
      const answers: string[] = []
      Object.assign(window, { __answers: answers })
      all.forEach((request, at) => { void navigation.open(request).then(({ status }) => { answers[at] = status }) })
    }, requests)
    const answers = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __answers: string[] }).__answers)
    const toBlock = { target: { kind: 'document', graphId: GRAPH, documentId: 'guide' }, at: { blockId } }
    await comes(() => headings(outline(page)), HEADINGS, 'the headings')
    for (const place of ['contested', 'parked-work']) {
      for (const drawn of [true, false]) {
        const toPlace = { target: { kind: 'place', place, graphId: GRAPH } }
        if (drawn) {
          await ask(toPlace)
          await editor(page).waitFor({ state: 'detached' })
          await ask(toBlock)
        } else await ask(toPlace, toBlock)
        await comes(answers, drawn ? ['opened'] : ['opened', 'opened'], `the answers, ${place} drawn: ${drawn}`)
        // Long enough for a place that was left open to be drawn over the document.
        await page.waitForTimeout(500)
        await comes(() => heading.count(), 1, `the document is on screen again, ${place} drawn: ${drawn}`, 5_000)
        await comes(() => inView(heading), true, `the block is in view, ${place} drawn: ${drawn}`)
      }
    }
    await done(app)
  }],

  ['no value of the active block names a document that does not have it, however the documents are switched', async () => {
    const app = await appWith()
    const { page } = app
    const known: Record<string, string[]> = { guide: await idsOf('guide'), kit: await idsOf('kit'), year: await idsOf('year') }
    assert(known.guide!.length > 20 && known.kit!.length > 20, `the blocks could be read: ${JSON.stringify(known)}`)
    await page.evaluate(() => {
      const { context } = (window as unknown as { __shrubberyShell: { context: { get(name: string): unknown; subscribe(name: string, listener: () => void): unknown } } }).__shrubberyShell
      const heard: unknown[] = []
      Object.assign(window, { __heard: heard })
      context.subscribe('active-block', () => heard.push(context.get('active-block')))
    })
    const current = async (documentId: string, text: string): Promise<void> => {
      await editor(page).locator('h1', { hasText: text }).evaluate((element) => element.scrollIntoView({ block: 'start' }))
      await comes(async () => (await channel(page, 'active-block'))?.documentId, documentId, `a current heading in ${documentId}`)
    }
    await current('guide', 'On the marsh')
    for (const [documentId, text] of [['kit', 'Rope'], ['guide', 'On the marsh'], ['kit', 'Rope'], ['year', null], ['guide', 'Afterwards']] as const) {
      await show(page, documentId)
      await page.waitForTimeout(400)
      if (text) await current(documentId, text)
    }
    const heard = await page.evaluate(() => (window as unknown as { __heard: ({ documentId: string; blockId: string } | null)[] }).__heard)
    assert(heard.length >= 6, `the channel was heard: ${JSON.stringify(heard)}`)
    equal(heard.filter((value) => value && !known[value.documentId]?.includes(value.blockId)), [], 'values that pair a document with a block it does not have')
    await done(app)
  }],

  ['scrolling the document moves the mark, through the channel, and the mark goes with the document', async () => {
    const app = await appWith()
    const { page } = app
    const scrollTo = (text: string): Promise<void> => editor(page).locator('h1, h2', { hasText: text }).evaluate((element) => element.scrollIntoView({ block: 'start' }))
    const id = (text: string): Promise<string | null> => outline(page).locator('[data-heading-id]', { hasText: text }).getAttribute('data-heading-id')
    for (const text of ['On the marsh', 'Tides']) {
      await scrollTo(text)
      await comes(() => marked(outline(page)), [text], `the mark at “${text}”`)
      equal(await channel(page, 'active-block'), { kind: 'block', graphId: GRAPH, documentId: 'guide', blockId: await id(text) }, 'the channel')
    }
    await picture(page, 'outline-marked')
    await show(page, 'year')
    equal(await channel(page, 'active-block'), null, 'the channel for a document without headings')
    await done(app)
  }],

  ['while the editor is zoomed into a section the outline is of that section', async () => {
    const app = await appWith()
    const { page } = app
    await outline(page).locator('[data-heading-id]').nth(1).click()
    await comes(() => caretBlock(page), 'Tides', 'the block the caret is in')
    await outline(page).locator('[data-outline-command="zoomIn"]').click()
    await comes(() => headings(outline(page)), ['Tides'], 'zoomed in')
    await outline(page).locator('[data-outline-command="zoomOut"]').click()
    await comes(() => headings(outline(page)), HEADINGS, 'zoomed out')
    await done(app)
  }],

  ['in a second place too, following and fixed, with the left panel showing Files', async () => {
    const app = await appWith()
    const { page } = app
    await comes(() => headings(outline(page)), HEADINGS, 'the headings on the left')
    await leftTab(page, 'files').click()
    await outline(page).waitFor({ state: 'detached' })
    await page.evaluate((graphId) => {
      const place = document.createElement('div')
      place.style.cssText = 'position:absolute;inset:0;z-index:5;display:flex;background:#fff'
      for (const [id, resource] of [['following', { kind: 'channel', channel: 'active-document' }], ['fixed', { kind: 'document', graphId, documentId: 'guide' }]] as const) {
        const leaf = Object.assign(document.createElement('sh-surface-leaf'), { leaf: { id: `elsewhere:${id}`, descriptor: { schemaVersion: 1, faceId: 'doc.outline', resource } } })
        place.append(leaf)
      }
      document.querySelector('[data-layout-node-id="workspace-panel:right"]')!.append(place)
    }, GRAPH)
    const there = (id: string): Locator => page.locator(`[data-layout-node-id="elsewhere:${id}"] mn-document-outline`)
    for (const id of ['following', 'fixed']) await comes(() => headings(there(id)), HEADINGS, `the headings, ${id}`)
    await editor(page).locator('h1', { hasText: 'On the marsh' }).evaluate((element) => element.scrollIntoView({ block: 'start' }))
    for (const id of ['following', 'fixed']) await comes(() => marked(there(id)), ['On the marsh'], `the mark, ${id}`)
    reword('Afterwards', 'After the walk')
    for (const id of ['following', 'fixed']) await comes(async () => (await headings(there(id))).at(-1), 'After the walk', `another client’s words, ${id}`)
    reword('After the walk', 'Afterwards')
    await there('following').locator('[data-heading-id]').nth(4).click()
    await comes(() => caretBlock(page), 'Walking the transect', 'the block the caret is in')
    await picture(page, 'outline-second-place')

    await show(page, 'year')
    await there('following').getByText('No headings yet').waitFor()
    await comes(() => headings(there('fixed')), HEADINGS, 'the fixed one keeps its document')
    equal(await commands(there('fixed'), true), [], 'the commands of a document that is not in the editor')
    await there('fixed').locator('[data-heading-id]').nth(3).click()
    await comes(async () => (await channel(page, 'active-document'))?.documentId, 'guide', 'the document it opened')
    await editor(page).locator('h1', { hasText: 'On the marsh' }).waitFor()
    await done(app)
  }],

  ['a document whose text may not be changed is offered nothing that writes', async () => {
    const entry = (workspace.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('guide')!
    const app = await appWith()
    try {
      entry.set('readOnly', true)
      await comes(() => commands(outline(app.page)), ['selectParent', 'selectAll', 'zoomIn', 'zoomOut'], 'the commands')
      await comes(() => headings(outline(app.page)), HEADINGS, 'the headings')
      await picture(app.page, 'outline-read-only')
      // Nor is one run that is asked for past the buttons.
      const before = blocks().map((block) => block.getAttribute('data-block-id'))
      await editor(app.page).locator('h1', { hasText: 'On the marsh' }).click()
      await outline(app.page).evaluate((panel) => {
        for (const command of ['moveUp', 'collapseAll']) panel.dispatchEvent(new CustomEvent('mn-outline-command', { detail: { command }, bubbles: true, composed: true }))
      })
      await app.page.waitForTimeout(500)
      equal(blocks().map((block) => block.getAttribute('data-block-id')), before, 'the order of the blocks')
      equal(blocks().filter((block) => Boolean(block.getAttribute('collapsed'))).length, 0, 'folded blocks')
    } finally {
      entry.set('readOnly', false)
    }
    await comes(() => commands(outline(app.page)), ALL_COMMANDS, 'the commands once it may be changed')
    await done(app)
  }],

  ['alone at an address, with no editor and no sidebar, it lists the headings and hears what is done elsewhere', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('outline'))
    const panel = page.locator('mn-document-outline')
    await comes(() => headings(panel), HEADINGS, 'the headings')
    equal(await page.evaluate(() => [window.__leaf!.header?.title, window.__leaf!.header?.status]), ['Outline', '6 headings'], 'the header')
    equal(await page.evaluate(`(() => {
      const found = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /tiptap|prosemirror|editor-kernel|hoja/i.test(name))
      const walk = (root) => root.querySelectorAll('*').forEach((element) => {
        if (element.matches('[contenteditable], .ProseMirror, hoja-editor, sh-editor-host, sh-file-pane, mn-sidebar-panel')) found.push(element.tagName)
        if (element.shadowRoot) walk(element.shadowRoot)
      })
      walk(document)
      return found
    })()`), [], 'editors and sidebars on the page')
    equal(await commands(panel), [], 'commands, which need an editor')
    await picture(page, 'outline-alone')
    reword('Tides', 'Tides and wind')
    await comes(async () => (await headings(panel))[1], 'Tides and wind', 'another client’s words')
    reword('Tides and wind', 'Tides')
    await comes(() => headings(panel), HEADINGS, 'the words put back')
    await panel.locator('[data-heading-id]').nth(3).click()
    equal(await page.evaluate(() => window.__leaf!.navigations.map(({ target, at }) => ({ target, at }))), [
      { target: { kind: 'document', graphId: GRAPH, documentId: 'guide' }, at: { blockId: headingNamed('On the marsh').getAttribute('data-block-id'), caret: true } },
    ], 'what it asked the page to go to')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['alone, for a document that is not there, it says so and makes none', async () => {
    const { page } = await openScene(browser, server.origin, scene('outline-unknown-document'))
    await page.locator('mn-document-outline').getByText('This graph has no such document.').waitFor()
    equal(await page.locator('mn-document-outline').getAttribute('aria-busy'), 'false', 'whether it is still loading')
    await picture(page, 'outline-unknown-document')
    assert(!(await call('list_documents', {})).includes('estuary'), 'looking for a document made one')
    await page.context().close()
  }],

  ['alone, it follows the open document, and says so when there is none', async () => {
    const { page, errors } = await openScene(browser, server.origin, scene('outline-following'))
    await comes(() => headings(page.locator('mn-document-outline')), HEADINGS, 'the headings of the first')
    await page.evaluate((graphId) => window.__leaf!.setContext('active-document', { kind: 'document', graphId, documentId: 'year' }), GRAPH)
    await page.getByText('No headings yet').waitFor()
    await page.evaluate(() => window.__leaf!.setContext('active-document', null))
    await settled(page, 'empty')
    assert((await pageText(page)).includes('Open a document to see its outline.'), await pageText(page))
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
      // A case that stopped halfway leaves its changes: the next one begins with the headings as they were.
      const now = blocks().filter((block) => block.nodeName === 'heading')
      ;(guide.doc as Y.Doc).transact(() => {
        for (const block of blocks()) { block.setAttribute('indent', 0 as unknown as string); block.setAttribute('collapsed', false as unknown as string) }
        now.forEach((block, at) => {
          const text = block.get(0) as Y.XmlText
          if (HEADINGS[at] && text.toString() !== HEADINGS[at]) { text.delete(0, text.length); text.insert(0, HEADINGS[at]!) }
        })
      })
    }
  }
} finally {
  guide.destroy()
  workspace.destroy()
  await browser.close()
  await server.close()
}
console.log(`${chosen.length - failed} of ${chosen.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
