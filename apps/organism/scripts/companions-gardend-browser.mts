/**
 * companions-gardend-browser.mts: Version history docked inside the live app, in a real browser on a real gardend:
 * beside the document and under the right panel, alone and together. Both are opened from the command palette, as a
 * person opens them.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:companions-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   SHOTS_DIR=<folder>   also write a picture of each arrangement
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Browser, type Locator, type Page } from 'playwright'
import { cellHistory, GRAPH, writeDocument } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}

type Slot = 'centre' | 'right'
const COMMAND = { centre: 'companion.history.centre', right: 'companion.history.right' } as const
const YEAR = 'The salt marsh through a year'
const TRANSECT = 'Transect protocol'

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
/** The end of the line: a Mac's End scrolls and leaves the caret where it is. */
const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const server = await startLeafServer()
const browser: Browser = await engine.launch()

const node = (page: Page, id: string): Locator => page.locator(`sh-workspace-surface [data-layout-node-id="${id}"]`)
const head = (page: Page, slot: Slot): Locator => node(page, `companion:${slot}:head`)
const panel = (page: Page, slot: Slot): Locator => node(page, `companion:${slot}`).locator('mn-doc-history-panel')
const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const composer = (page: Page): Locator => page.locator('sh-chat-panel hoja-editor [contenteditable="true"]')

/** The leaf that has the keyboard, by id; null when nothing has it. */
const focusedLeaf = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.activeElement?.closest('[data-layout-node-kind="leaf"]')?.getAttribute('data-layout-node-id') ?? null)
const editorHasKeys = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.activeElement?.localName === 'sh-editor-host' && !!document.activeElement.shadowRoot?.activeElement)

interface App {
  readonly page: Page
  readonly errors: string[]
  /** The address of every room this page has opened a socket to. */
  readonly sockets: string[]
}

async function openDocument(page: Page, documentId: string, says: string, graph = GRAPH): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, graph] as const)
  await editor(page).getByText(says).first().waitFor({ timeout: 60_000 })
}

/** The app on the seeded graph, with "The salt marsh through a year" open in its editor. */
async function appWith({ width = 1440, height = 900, document: opened = 'year' as 'year' | null, inside = browser } = {}): Promise<App> {
  const context = await inside.newContext({ viewport: { width, height }, reducedMotion: 'reduce', colorScheme: 'light' })
  const page = await context.newPage()
  const errors: string[] = []
  const sockets: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('websocket', (socket) => sockets.push(socket.url()))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(() => localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: 'light' })))
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
  if (opened) await openDocument(page, opened, 'A salt marsh is a meadow')
  return { page, errors, sockets }
}

/** What the command palette offers for `query`, by id. It is left open. */
async function palette(page: Page, query: string): Promise<string[]> {
  await page.keyboard.press('Control+k')
  const switcher = page.locator('mn-document-switcher')
  await switcher.locator('input.input').fill(query)
  await page.waitForTimeout(300)
  return switcher.locator('[data-action-id]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-action-id')!))
}

async function offered(page: Page, query: string): Promise<string[]> {
  const ids = await palette(page, query)
  await page.keyboard.press('Escape')
  await page.locator('mn-document-switcher .container').waitFor({ state: 'detached' })
  return ids
}

/** Dock from the palette, and wait until its first comparison is drawn. */
async function dock(page: Page, slot: Slot): Promise<void> {
  const ids = await palette(page, 'Version history')
  assert(ids.includes(COMMAND[slot]), `the palette offers ${COMMAND[slot]}: ${ids.join(', ')}`)
  await page.locator(`mn-document-switcher [data-action-id="${COMMAND[slot]}"]`).click()
  await settled(page, slot)
}

async function settled(page: Page, slot: Slot): Promise<void> {
  await panel(page, slot).locator('.rail-row').first().waitFor({ timeout: 30_000 })
  await panel(page, slot).locator('.diff-line').or(panel(page, slot).getByText('No changes')).first().waitFor({ timeout: 30_000 })
}

async function close(page: Page, slot: Slot): Promise<void> {
  await head(page, slot).getByRole('button', { name: 'Close Version history' }).click()
  await node(page, `companion:${slot}`).waitFor({ state: 'detached' })
  equal(await page.locator('[data-layout-node-id^="companion:"], [data-layout-divider^="companion:"]').evaluateAll(
    (left, name) => left.map((element) => element.getAttribute('data-layout-node-id') ?? element.getAttribute('data-layout-divider')).filter((id) => id!.startsWith(name)),
    `companion:${slot}`,
  ), [], 'nothing of a closed companion is left')
}

const status = (page: Page, slot: Slot): Promise<string> => head(page, slot).locator('.leaf-status').innerText()

/** Type at the end of the document's first paragraph. */
async function type(page: Page, text: string): Promise<void> {
  for (let attempt = 0; !(await editor(page).innerText()).includes(text.trim()); attempt += 1) {
    // The editor takes keys once its room has synced; until then a click lands on nothing.
    assert(attempt < 20, `the editor took no typing: ${await editor(page).innerText()}`)
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.waitForTimeout(300)
    if (await page.evaluate(() => !!document.querySelector('sh-editor-host')?.shadowRoot?.activeElement)) {
      await page.keyboard.press(LINE_END)
      await page.keyboard.type(text)
    }
  }
}

/** Hold the nodes that docking must not replace, so that they can be asked for by identity. */
const holdNodes = (page: Page): Promise<void> => page.evaluate(() => {
  const host = document.querySelector('sh-editor-host')!
  Object.assign(window, { __held: { host, text: host.shadowRoot!.querySelector('.editor-mount [contenteditable="true"]'), chat: document.querySelector('sh-chat-host') } })
})
const sameNodes = (page: Page): Promise<Record<string, boolean>> => page.evaluate(() => {
  const { __held: held } = window as unknown as { __held: Record<'host' | 'text' | 'chat', Element | null> }
  const host = document.querySelector('sh-editor-host')
  return {
    'the editor': held.host !== null && held.host === host,
    'the text being edited': held.text !== null && held.text === host?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]'),
    'the chat': held.chat !== null && held.chat === document.querySelector('sh-chat-host'),
  }
})
const SAME = { 'the editor': true, 'the text being edited': true, 'the chat': true }

async function picture(page: Page, name: string): Promise<void> {
  const folder = process.env.SHOTS_DIR
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  await page.mouse.move(0, 0)
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(folder, `${name}.png`) })
}

/** The comparison as drawn in one companion. */
const comparison = async (page: Page, slot: Slot) => ({
  pair: (await panel(page, slot).locator('.side-pill').allInnerTexts()).map((text) => text.trim()),
  lines: await panel(page, slot).locator('.diff-line').allInnerTexts(),
})

const docksAndCloses = (slot: Slot): [string, () => Promise<void>] => [
  `${slot === 'centre' ? 'beside the document' : 'under the panel'}, history docks and closes, and what was being written stays`,
  async () => {
    const { page, errors, sockets } = await appWith()
    // The seeded document is written on by each step, so each step's words are its own.
    const [before, during, after] = ['before', 'during', 'after'].map((when) => `Typed ${when} the ${slot} one.`) as [string, string, string]
    equal(await page.locator('[data-layout-node-id^="companion:"], sh-leaf-head').count(), 0, 'companions before one is asked for')
    await composer(page).click()
    await page.keyboard.type('A question not yet asked')
    await type(page, ` ${before}`)
    await holdNodes(page)
    const roomsBefore = sockets.length

    await dock(page, slot)
    equal(await sameNodes(page), SAME, 'the same nodes after docking')
    equal(await status(page, slot), YEAR, 'the document its head names')
    equal(sockets.slice(roomsBefore), [], 'sockets opened by a leaf on a document that is already open')
    assert((await editor(page).innerText()).includes(before), 'the text is still there')
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the chat draft after docking')
    await type(page, ` ${during}`)
    await panel(page, slot).locator('.diff-line', { hasText: during }).first().waitFor({ timeout: 15_000 })
    await picture(page, `companion-${slot}`)

    await close(page, slot)
    equal(await sameNodes(page), SAME, 'the same nodes after closing')
    await type(page, ` ${after}`)
    const text = await editor(page).innerText()
    for (const part of [before, during, after]) assert(text.includes(part), `the document has “${part}”: ${text}`)
    equal((await composer(page).innerText()).trim(), 'A question not yet asked', 'the chat draft after closing')
    equal(errors, [], 'errors')
    await page.context().close()
  },
]

/**
 * The window really loses its focus here, so this needs Chromium: Playwright makes every page believe it is in front,
 * only Chromium's protocol can turn that off, and only the full browser (not its headless shell) then moves the focus
 * when another page comes to the front.
 */
const windowSwitch: [string, () => Promise<void>] = ['with nothing docked, going to another window and back leaves the caret in the document', async () => {
  const full = await chromium.launch({ channel: 'chromium' })
  try {
    const { page, errors } = await appWith({ inside: full })
    await type(page, ' Its room has synced.')
    await page.getByRole('tab', { name: 'Outline' }).first().click()
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.keyboard.press(LINE_END)
    await page.locator('mn-document-outline [data-outline-command="collapseAll"]').click()
    assert(await editorHasKeys(page), `the outline's button leaves the caret in the document, not in ${await focusedLeaf(page)}`)

    await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: false })
    const other = await page.context().newPage()
    await other.bringToFront()
    await page.waitForFunction(() => !document.hasFocus())
    await page.waitForTimeout(300)
    await page.bringToFront()
    await page.waitForFunction(() => document.hasFocus())
    assert(await editorHasKeys(page), `the caret is still in the document, not in ${await focusedLeaf(page)}`)
    await page.keyboard.type(' Back again.')
    assert((await editor(page).innerText()).includes('Back again.'), `and what is typed arrives: ${await editor(page).innerText()}`)
    equal(errors, [], 'errors')
  } finally {
    await full.close()
  }
}]

const steps: [string, () => Promise<void>][] = [
  ...(engine === chromium ? [windowSwitch] : []),
  docksAndCloses('centre'),
  docksAndCloses('right'),

  ['one stays on its document while the other follows what is open', async () => {
    const { page, errors } = await appWith()
    await composer(page).click()
    await page.keyboard.type('Still thinking')
    await holdNodes(page)
    await dock(page, 'centre')
    await dock(page, 'right')
    equal(await sameNodes(page), SAME, 'the same nodes with both docked')
    equal([await status(page, 'centre'), await status(page, 'right')], [YEAR, YEAR], 'both on the open document')

    const centre = panel(page, 'centre')
    await centre.locator('.rail-row', { hasText: 'First walk' }).click()
    await centre.getByRole('button', { name: 'Focus newer' }).click()
    await centre.locator('.rail-row', { hasText: 'After the June visit' }).click()
    await centre.locator('.side-pill[data-side="newer"]', { hasText: 'After the June visit' }).waitFor()
    await centre.locator('.diff-line', { hasText: 'soil with almost no oxygen' }).first().waitFor()
    const chosen = await comparison(page, 'centre')
    assert(chosen.pair.some((side) => side.includes('First walk')), `the older side: ${chosen.pair.join(' | ')}`)
    await picture(page, 'companions-both')

    await openDocument(page, 'transect', 'Nine stakes at ten metre intervals')
    await head(page, 'right').locator('.leaf-status', { hasText: TRANSECT }).waitFor({ timeout: 30_000 })
    await settled(page, 'right')
    await panel(page, 'right').locator('.rail-row', { hasText: 'As first planned' }).waitFor()
    equal(await status(page, 'centre'), YEAR, 'the document of the fixed one')
    equal(await comparison(page, 'centre'), chosen, 'its chosen versions')
    const { 'the text being edited': _otherDocument, ...kept } = await sameNodes(page)
    equal(kept, { 'the editor': true, 'the chat': true }, 'the same nodes after another document opened')
    equal((await composer(page).innerText()).trim(), 'Still thinking', 'the chat draft')
    await picture(page, 'companions-fixed-and-following')

    await holdNodes(page)
    await close(page, 'right')
    equal(await comparison(page, 'centre'), chosen, 'the fixed one after the other closed')
    await close(page, 'centre')
    equal(await sameNodes(page), SAME, 'the same nodes after both closed')
    equal((await composer(page).innerText()).trim(), 'Still thinking', 'the chat draft after both closed')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a leaf\'s commands are offered while it is the one being worked in, and its head has its controls', async () => {
    const { page, errors } = await appWith()
    await dock(page, 'centre')
    await panel(page, 'centre').locator('.rail-row').first().click()
    assert((await offered(page, 'Restore the selected')).includes('history.restore'), 'Restore is offered inside the leaf')
    await editor(page).locator('p').first().click()
    equal(await offered(page, 'Restore the selected'), [], 'and not from the document')
    const refresh = head(page, 'centre').getByRole('button', { name: 'Refresh' })
    await refresh.click()
    await settled(page, 'centre')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a version is restored from a docked leaf, after the app has asked, and the editor shows it', async () => {
    const history = cellHistory(server)
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'stakes', title: 'Stakes' })
    await writeDocument(server.mcp, 'stakes', 'Nine stakes.')
    const [version] = (await history.list(GRAPH, 'stakes', 1)).snapshots
    await history.bookmark(GRAPH, 'stakes', version!.id, 'As first set out')
    await writeDocument(server.mcp, 'stakes', 'Nine stakes, and a tenth at the creek.')

    const { page, errors } = await appWith()
    await openDocument(page, 'stakes', 'a tenth at the creek')
    await dock(page, 'centre')
    const leaf = panel(page, 'centre')
    await leaf.locator('.rail-row', { hasText: 'As first set out' }).first().click()
    await leaf.locator('.side-pill[data-side="older"]', { hasText: 'As first set out' }).waitFor()
    await leaf.locator('.diff-line', { hasText: 'a tenth at the creek' }).first().waitFor()
    await leaf.getByRole('button', { name: /restore older/i }).first().click()
    await page.locator('mn-confirmation-dialog').getByRole('button', { name: /restore/i }).click()
    await page.waitForFunction(
      () => document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.editor-mount [contenteditable="true"]')?.textContent?.trim() === 'Nine stakes.',
      undefined,
      { timeout: 20_000 },
    )
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['closing one gives the keyboard to the document, or to what is there instead', async () => {
    const { page, errors } = await appWith()
    for (const slot of ['centre', 'right'] as const) {
      await dock(page, slot)
      await panel(page, slot).locator('.rail-row').first().click()
      await head(page, slot).getByRole('button', { name: 'Close Version history' }).focus()
      await page.keyboard.press('Enter')
      await node(page, `companion:${slot}`).waitFor({ state: 'detached' })
      assert(await editorHasKeys(page), `the editor has the keyboard after closing the ${slot} one, not ${await focusedLeaf(page)}`)
      await page.keyboard.type(`Typed on from ${slot}.`)
      assert((await editor(page).innerText()).includes(`Typed on from ${slot}.`), `and takes what is typed: ${await editor(page).innerText()}`)
    }
    equal(errors, [], 'errors')
    await page.context().close()

    const home = await appWith({ document: null })
    await palette(home.page, 'Version history')
    await home.page.locator(`mn-document-switcher [data-action-id="${COMMAND.right}"]`).click()
    await head(home.page, 'right').locator('[data-leaf-close]').focus()
    await home.page.keyboard.press('Enter')
    await node(home.page, 'companion:right').waitFor({ state: 'detached' })
    assert(await home.page.evaluate(() => !!document.activeElement?.closest('[role="main"]')), `with no document open the centre has the keyboard, not ${await focusedLeaf(home.page)}`)
    equal(home.errors, [], 'errors')
    await home.page.context().close()
  }],

  ['deleting the document closes the companion that is fixed on it, and opening another does not', async () => {
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'driftwood', title: 'Driftwood' })
    await writeDocument(server.mcp, 'driftwood', 'What the tide leaves.')
    const { page, errors } = await appWith()
    await openDocument(page, 'driftwood', 'What the tide leaves.')
    await dock(page, 'centre')
    await openDocument(page, 'transect', 'Nine stakes at ten metre intervals')
    equal(await status(page, 'centre'), 'Driftwood', 'the document of the fixed one, once another is open')
    // What a gesture on the row asks of the shell: the row's own event.
    await page.evaluate(() => document.querySelector('mn-sidebar-panel')!.dispatchEvent(new CustomEvent('mn-sidebar-action', {
      bubbles: true,
      composed: true,
      detail: { action: 'delete', nodeId: 'driftwood', node: { id: 'driftwood', label: 'Driftwood', kind: 'document', parentId: null, section: 'documents' } },
    })))
    await page.locator('mn-confirmation-dialog').getByRole('button', { name: /delete/i }).click()
    await node(page, 'companion:centre').waitFor({ state: 'detached', timeout: 20_000 })
    equal(await head(page, 'centre').count(), 0, 'its head')
    await page.waitForTimeout(4_000)
    assert(!JSON.stringify(await server.mcp.toolsCall('list_documents', { graphId: GRAPH })).includes('driftwood'), 'and the document stays deleted')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  // The unseen editor once took the focus: in Safari's engine at once, in Chromium not before it was gone again.
  ['restoring a version that needs an editor takes no keys from someone who is typing', async () => {
    // A version as an old engine kept it: its file, without the stored document.
    const documentId = 'aged'
    const history = cellHistory(server)
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: 'Aged' })
    await writeDocument(server.mcp, documentId, 'As it was long ago.')
    const [version] = (await history.list(GRAPH, documentId, 1)).snapshots
    await history.bookmark(GRAPH, documentId, version!.id, 'Long ago')
    const kept = (await history.list(GRAPH, documentId, 10)).snapshots.find(({ label }) => label?.includes('Long ago'))!
    const file = join(server.cell.profileDir, 'graphs', GRAPH, 'documents', documentId, 'history', 'snapshots', `${kept.id}.json`)
    const { tiptapXml, ...aged } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    assert(tiptapXml, 'the version had a stored document')
    writeFileSync(file, JSON.stringify(aged))
    await writeDocument(server.mcp, documentId, 'As it is.')

    // Its own page to type on: the other steps read the seeded ones.
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'field-notes', title: 'Field notes' })
    await writeDocument(server.mcp, 'field-notes', 'Written in the field.')

    const { page, errors } = await appWith()
    await openDocument(page, documentId, 'As it is.')
    await dock(page, 'centre')
    await openDocument(page, 'field-notes', 'Written in the field.')
    await type(page, ' Now.') // its room has synced
    await page.evaluate(() => {
      const seen = { mounted: false, focused: false }
      Object.assign(window, { __hidden: seen })
      const hidden = 'sh-editor-host[aria-hidden="true"]'
      new MutationObserver(() => { seen.mounted ||= !!document.querySelector(hidden) }).observe(document.body, { childList: true, subtree: true })
      document.addEventListener('focusin', (event) => { seen.focused ||= (event.target as Element).matches(hidden) }, true)
    })
    const leaf = panel(page, 'centre')
    await leaf.locator('.rail-row', { hasText: 'Long ago' }).first().click()
    await leaf.locator('.diff-line', { hasText: 'As it was long ago.' }).first().waitFor()
    await leaf.getByRole('button', { name: /restore older/i }).first().click()
    await page.locator('mn-confirmation-dialog').getByRole('button', { name: /restore/i }).click()
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.keyboard.press(LINE_END)
    let typed = ''
    for (let count = 0; (await history.text(GRAPH, documentId, 'live')).text !== 'As it was long ago.'; count += 1) {
      assert(count < 200, `the document was not restored: ${(await history.text(GRAPH, documentId, 'live')).text}`)
      typed += `${count},`
      await page.keyboard.type(`${count},`, { delay: 20 })
    }
    typed += 'end'
    await page.keyboard.type('end')
    await page.locator('sh-editor-host[aria-hidden="true"]').waitFor({ state: 'detached' })
    equal(await page.evaluate(() => (window as unknown as { __hidden: unknown }).__hidden), { mounted: true, focused: false }, 'the editor that restores')
    assert(await editorHasKeys(page), `the keyboard is where it was, not in ${await focusedLeaf(page)}`)
    assert((await editor(page).innerText()).includes(typed), `every key arrived: ${typed} in ${await editor(page).innerText()}`)
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['in another graph, the one that follows goes along and the one that was fixed closes', async () => {
    const heath = 'heath-notebook'
    await server.mcp.toolsCall('create_graph', { graph_id: heath, title: 'Heath notebook' })
    await server.mcp.toolsCall('create_document', { graphId: heath, documentId: 'gorse', title: 'Gorse' })
    await server.mcp.toolsCall('write_document', { graphId: heath, documentId: 'gorse', content: '<paragraph>Gorse flowers in every month.</paragraph>', format: 'xml', awaitDurable: true })

    const { page, errors } = await appWith()
    await dock(page, 'centre')
    await dock(page, 'right')
    await openDocument(page, 'gorse', 'Gorse flowers in every month.', heath)
    await head(page, 'right').locator('.leaf-status', { hasText: 'Gorse' }).waitFor({ timeout: 30_000 })
    await settled(page, 'right')
    equal(await node(page, 'companion:centre').count(), 0, 'a companion on a document of the graph that was left')
    await type(page, ' And in frost.')
    await panel(page, 'right').locator('.diff-line', { hasText: 'And in frost.' }).first().waitFor({ timeout: 15_000 })
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['the divider moves, and what it leaves lasts through the next render', async () => {
    const { page, errors } = await appWith()
    await dock(page, 'right')
    const divider = page.locator('[data-layout-divider="companion:right:split"]')
    const heightOf = async () => (await node(page, 'companion:right').boundingBox())!.height
    const before = await heightOf()
    await divider.focus()
    for (let press = 0; press < 5; press += 1) await page.keyboard.press('ArrowUp')
    await page.waitForTimeout(500)
    const after = await heightOf()
    assert(after > before + 20, `the companion grew: ${before} to ${after}`)
    await openDocument(page, 'transect', 'Nine stakes at ten metre intervals')
    await settled(page, 'right')
    assert(Math.abs(await heightOf() - after) < 2, `and kept its height: ${await heightOf()}, not ${after}`)
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['zen mode shows only the page, and the companion is there again after it', async () => {
    const { page, errors } = await appWith()
    await dock(page, 'centre')
    await holdNodes(page)
    const toggle = async (): Promise<void> => {
      await palette(page, 'Zen Mode')
      await page.locator('mn-document-switcher [data-action-id="view.zen"]').click()
    }
    await toggle()
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-zen'))
    await page.waitForTimeout(500)
    equal(await page.locator('[data-layout-node-id^="companion:"], [data-layout-divider^="companion:"]').evaluateAll(
      (all) => all.filter((element) => element.checkVisibility()).length,
    ), 0, 'parts of a companion that can be seen in zen mode')
    const box = (await page.locator('sh-editor-host').boundingBox())!
    assert(box.width > 1400, `the page takes the window: ${JSON.stringify(box)}`)
    await toggle()
    await panel(page, 'centre').waitFor({ state: 'visible' })
    const { 'the chat': _hiddenInZen, ...kept } = await sameNodes(page)
    equal(kept, { 'the editor': true, 'the text being edited': true }, 'the same nodes after zen mode')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a narrow window has room for both, and a tablet\'s is not offered them', async () => {
    const { page, errors } = await appWith({ width: 1100, height: 800 })
    await dock(page, 'centre')
    await dock(page, 'right')
    await picture(page, 'companions-both-narrow')
    for (const slot of ['centre', 'right'] as const) {
      const box = (await panel(page, slot).boundingBox())!
      assert(box.width >= 200 && box.height >= 200 && box.x + box.width <= 1101, `the ${slot} one can be read: ${JSON.stringify(box)}`)
    }
    assert((await editor(page).boundingBox())!.width >= 160, `the document can be read: ${JSON.stringify(await editor(page).boundingBox())}`)
    await page.setViewportSize({ width: 900, height: 800 })
    await page.waitForTimeout(500)
    equal((await offered(page, 'Version history')).filter((id) => id.startsWith('companion.')), [], 'commands in a one-pane window')
    equal(errors, [], 'errors')
    await page.context().close()
  }],
]

let failed = 0
try {
  for (const [name, run] of steps) {
    try {
      await run()
      console.log(`ok   ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}\n${(error as Error).stack}`)
      const [page] = browser.contexts().at(-1)?.pages() ?? []
      if (page) await picture(page, `failed-${failed}`)
      for (const context of browser.contexts()) await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(`${steps.length - failed} of ${steps.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
