/**
 * leaf-gardend-browser.mts: a leaf alone at an address, in a real browser on a
 * real gardend. The states are those of leaf-scenes.mts.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:leaf-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Page } from 'playwright'
import WebSocket from 'ws'
import type * as Y from 'yjs'
import { locatorKey } from '@shrubbery/runtime/layout/resource-key'
import { LoopbackCrdtBackend } from '../src/cell/loopback-crdt-backend.js'
import { encodeViewState } from '../src/leaf/address.js'
import { cellHistory, GRAPH, LEAF_SCENES, writeDocument, type LeafScene } from './leaf-scenes.mjs'
import { openScene, pageText, settled, startLeafServer, type OpenedScene } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
const equal = (actual: unknown, expected: unknown, message: string): void => {
  const [a, b] = [JSON.stringify(actual, null, 1), JSON.stringify(expected, null, 1)]
  assert(a === b, `${message}\n  is ${a}\n  not ${b}`)
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const server = await startLeafServer()
const browser = await engine.launch()

const scene = (name: string): LeafScene => LEAF_SCENES.find((candidate) => candidate.name === name)!
const open = (name: string): Promise<OpenedScene> => openScene(browser, server.origin, scene(name))
const panel = (page: Page) => page.locator('mn-doc-history-panel')
const status = (page: Page): Promise<string | undefined> => page.evaluate(() => window.__leaf?.header?.status)

/** The comparison as drawn: each side's marked lines, without their numbers. */
const comparison = async (page: Page) => ({
  pair: (await panel(page).locator('.side-pill').allInnerTexts()).map((text) => text.trim()),
  removed: await panel(page).locator('[data-side="older"] .diff-line:is([data-kind="removed"], [data-kind="changed"]) .line-text').allInnerTexts(),
  added: await panel(page).locator('[data-side="newer"] .diff-line:is([data-kind="added"], [data-kind="changed"]) .line-text').allInnerTexts(),
  same: await panel(page).locator('[data-side="newer"] .diff-line[data-kind="same"]').count(),
})

/** An editor anywhere on the page, shadow roots included, or the code of one. */
const editors = (page: Page): Promise<string[]> => page.evaluate(`(() => {
  const found = performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => /tiptap|prosemirror|editor-kernel|hoja/i.test(name))
  const walk = (root) => root.querySelectorAll('*').forEach((element) => {
    if (element.matches('[contenteditable], .ProseMirror, hoja-editor, sh-editor-host')) found.push(element.tagName)
    if (element.shadowRoot) walk(element.shadowRoot)
  })
  walk(document)
  return found
})()`)

const steps: [string, () => Promise<void>][] = [
  ['alone and cold, the comparison is right without a Refresh', async () => {
    // The address names both sides, so nothing on the page has been touched when it is read.
    const { snapshots } = await cellHistory(server).list(GRAPH, 'year', 50)
    const subjectKey = locatorKey({ kind: 'document', graphId: GRAPH, documentId: 'year' })
    const state = encodeViewState({ subjectKey, state: { olderId: snapshots.find(({ label }) => label === 'After the June visit')!.id, newerId: 'live', diffStyle: 'split' } })
    const { page, errors } = await openScene(browser, server.origin, { ...scene('history'), url: `${scene('history').url}&state=${state}`, act: undefined })
    const { pair, removed, added, same } = await comparison(page)
    equal(pair, ['After the June visit', 'Live (now)'], 'the two sides')
    equal([same, removed.length, added.length], [4, 1, 1], 'paragraphs kept, and one replaced by another')
    assert(/Visits were made at low water/.test(removed[0]!), `removed: ${removed[0]}`)
    assert(/Evaporation leaves salt behind/.test(added[0]!), `added: ${added[0]}`)
    equal(await status(page), 'The salt marsh through a year', 'the header names the document')
    equal(await editors(page), [], 'no editor is on the page')
    const { stage, box } = await page.evaluate(() => ({
      stage: document.querySelector('#stage')!.getBoundingClientRect().height,
      box: document.querySelector('mn-doc-history-panel')!.getBoundingClientRect().height,
    }))
    equal(box, stage, 'the panel fills its leaf')
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['demonstration A: a chosen comparison returns after a reload', async () => {
    const { page, errors } = await open('history-diff')
    await page.waitForFunction(() => location.search.includes('state='))
    const before = await comparison(page)
    equal(before.pair, ['First walk', 'After the June visit'], 'the two versions chosen')
    assert(before.added.length === 2 && before.removed.length === 1, `one paragraph was added and one changed: ${JSON.stringify(before)}`)
    await page.reload()
    await settled(page)
    await panel(page).locator('.diff-line').first().waitFor()
    equal(await comparison(page), before, 'the comparison after a reload')

    // The same address, in a browser that has never seen it.
    const copied = await openScene(browser, server.origin, { ...scene('history'), url: page.url(), act: undefined })
    await panel(copied.page).locator('.diff-line').first().waitFor()
    equal(await comparison(copied.page), before, 'the comparison at a copied address')
    equal([...errors, ...copied.errors], [], 'errors')
    await copied.page.context().close()
    await page.context().close()
  }],

  ['a write from elsewhere shows without a Refresh', async () => {
    const { page, errors } = await open('history-narrow')
    const started = Date.now()
    await writeDocument(server.mcp, 'year', 'A salt marsh is a meadow that the sea visits twice a day.', 'The gauge failed in the night.')
    await panel(page).getByText('The gauge failed in the night.').waitFor({ timeout: 15_000 })
    console.log(`  shown ${Date.now() - started} ms after the write began`)
    equal(errors, [], 'errors')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    equal(overflow, 0, 'a 360 px leaf does not scroll sideways')
    await page.context().close()
  }],

  ['a follower changes with the open document, and a fixed leaf beside it does not', async () => {
    const fixed = await open('history')
    const { page, errors } = await open('history-following')
    equal(await status(page), 'Transect protocol', 'it starts on the document in its address')
    for (const { page: each } of [fixed, { page }]) {
      await each.evaluate((graphId) => window.__leaf!.setContext('active-document', { kind: 'document', graphId, documentId: 'questions' }), GRAPH)
    }
    await page.waitForFunction(() => window.__leaf!.header?.status === 'Open questions')
    await settled(page)
    assert((await page.locator('[data-following]').innerText()).includes('questions'), 'the frame says what is open')
    equal(await status(fixed.page), 'The salt marsh through a year', 'the fixed leaf keeps its subject')

    await page.evaluate(() => window.__leaf!.setContext('active-document', null))
    await settled(page, 'empty')
    assert(!/Open questions/.test(await pageText(page)), 'nothing of the last document is left')
    equal([...errors, ...fixed.errors], [], 'errors')
    await fixed.page.context().close()
    await page.context().close()
  }],

  ['restoring asks first, in words, and restores exactly', async () => {
    const { page, errors } = await open('history')
    equal((await page.evaluate(() => window.__leaf!.commands().map(({ id }) => id))).sort(), ['history.refresh', 'history.restore', 'history.save-version'], 'the leaf’s commands')
    await page.getByRole('button', { name: 'Commands' }).click()
    await page.getByRole('menuitem', { name: /restore/i }).click()
    const dialog = page.locator('mn-confirmation-dialog')
    const question = await dialog.locator('[role="dialog"], [role="alertdialog"], dialog').first().innerText()
    const { snapshots } = await cellHistory(server).list(GRAPH, 'year', 50)
    const chosen = snapshots.find(({ label }) => label === 'First walk')!
    assert(!question.includes(chosen.id), `the question names a raw id: ${question}`)
    assert(/\d{4}|\d:\d\d/.test(question), `the question names no time: ${question}`)
    await dialog.getByRole('button', { name: /restore/i }).click()
    await page.waitForFunction(() => document.body.dataset.leaf === 'ready')
    for (let attempt = 0; ; attempt += 1) {
      const { text } = await cellHistory(server).text(GRAPH, 'year', 'live')
      if (text === (await cellHistory(server).text(GRAPH, 'year', chosen.id)).text) break
      assert(attempt < 50, `the document was not restored: ${text}`)
      await page.waitForTimeout(200)
    }
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a version with no stored document goes back through an editor', async () => {
    const { page, errors } = await openScene(browser, server.origin, { ...scene('history'), act: undefined })
    const sources = new URL('../../../packages/runtime/src/', import.meta.url).pathname
    await page.evaluate(`(async () => {
      const [{ restoreHtmlThroughEditor }, { EditorRoomPool }, { LoopbackCrdtBackend }] = await Promise.all([
        import('/@fs${sources}layout/faces/doc-history-html-restore.ts'),
        import('/@fs${sources}collab/editor-room-pool.ts'),
        import('/src/cell/loopback-crdt-backend.ts'),
      ])
      const room = await new EditorRoomPool(new LoopbackCrdtBackend({ mcpUrl: '/cell/mcp' })).acquire({ kind: 'doc', graphId: '${GRAPH}', docId: 'questions' }, 'test')
      await restoreHtmlThroughEditor(document.body, room, { graphId: '${GRAPH}', documentId: 'questions', html: '<p>Asked first.</p><ul><li><p>And then this.</p></li></ul>', mayWrite: async () => true })
      window.__room = room
    })()`)
    for (let attempt = 0; ; attempt += 1) {
      const { text } = await cellHistory(server).text(GRAPH, 'questions', 'live')
      if (/Asked first\.[\s\S]*And then this\./.test(text) && !/pannes/.test(text)) break
      assert(attempt < 50, `the document was not replaced: ${text}`)
      await page.waitForTimeout(200)
    }
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['through the editor too, a write that came while it was loading is not overwritten', async () => {
    // A version as an old engine kept it: its file, without the stored document.
    const documentId = 'aged'
    await server.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: 'Aged' })
    await writeDocument(server.mcp, documentId, 'As it was long ago.')
    const history = cellHistory(server)
    const [version] = (await history.list(GRAPH, documentId, 1)).snapshots
    const file = join(server.cell.profileDir, 'graphs', GRAPH, 'documents', documentId, 'history', 'snapshots', `${version!.id}.json`)
    const { tiptapXml, ...aged } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    assert(tiptapXml, 'the version had a stored document')
    writeFileSync(file, JSON.stringify(aged))
    await writeDocument(server.mcp, documentId, 'As it is.')

    const { page, errors } = await openScene(browser, server.origin, { ...scene('history'), url: scene('history').url.replace('=year', `=${documentId}`), act: undefined })
    await page.evaluate((olderId) => document.querySelector('mn-doc-history-panel')!.dispatchEvent(
      new CustomEvent('mn-doc-history-cursor-change', { detail: { olderId, newerId: 'live', focusedSide: 'older' } }),
    ), version!.id)
    await panel(page).getByText('As it was long ago.').first().waitFor()
    const confirm = async (): Promise<void> => {
      await page.evaluate(() => void window.__leaf!.run('history.restore'))
      await page.locator('mn-confirmation-dialog').getByRole('button', { name: /restore/i }).click()
    }
    const live = async (): Promise<string> => (await history.text(GRAPH, documentId, 'live')).text

    // The page's timers stop once the editor is there, so it cannot become ready before the write below has landed.
    await page.evaluate(() => {
      const wait = window.setTimeout
      const held: (() => void)[] = []
      Object.assign(window, { __release: () => { window.setTimeout = wait; held.splice(0).forEach((run) => run()) } })
      window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) =>
        (document.querySelector('sh-editor-host') ? held.push(run) : wait(run, ms, ...rest))) as typeof window.setTimeout
    })
    await confirm()
    await page.locator('sh-editor-host').waitFor({ state: 'attached' })
    await writeDocument(server.mcp, documentId, 'Written elsewhere.')
    await page.evaluate('window.__release()')
    await page.locator('sh-editor-host').waitFor({ state: 'detached' })
    await page.waitForTimeout(1_500) // longer than the engine takes to store what an editor writes
    equal(await live(), 'Written elsewhere.', 'the document after a refused restore')
    await panel(page).getByText('The document changed after you opened its history.').waitFor()
    await panel(page).getByText('Written elsewhere.').first().waitFor()

    await confirm()
    for (let attempt = 0; await live() !== 'As it was long ago.'; attempt += 1) {
      assert(attempt < 50, `the document was not restored: ${await live()}`)
      await page.waitForTimeout(200)
    }
    equal(errors, [], 'errors')
    await page.context().close()
  }],

  ['a read-only document offers nothing that writes', async () => {
    const room = new LoopbackCrdtBackend({
      mcpUrl: server.cell.mcpUrl,
      token: server.cell.token,
      WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
      fetchWorkspaceSnapshot: (graphId) => server.mcp.workspaceSnapshot(graphId),
    }).open({ kind: 'workspace', graphId: GRAPH }, undefined)
    await room.whenSynced
    const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('transect')!
    entry.set('readOnly', true)
    try {
      for (let attempt = 0; ; attempt += 1) {
        const { page, errors } = await openScene(browser, server.origin, { ...scene('history'), url: scene('history').url.replace('=year', '=transect'), act: undefined })
        const text = await pageText(page)
        const commands = await page.evaluate(() => window.__leaf!.commands().map(({ id }) => id))
        const writes = await panel(page).getByRole('button', { name: /save|restore|delete|bookmark/i }).count()
        equal(errors, [], 'errors')
        await page.context().close()
        if (writes === 0) {
          equal(commands, ['history.refresh'], 'its commands')
          assert(/As first planned/.test(text), 'its versions can still be read')
          break
        }
        assert(attempt < 20, `still offered: ${text}`)
      }
    } finally {
      entry.set('readOnly', false)
      room.destroy()
    }
  }],

  ['what is wrong is said in a sentence', async () => {
    const absent = await open('history-unknown-document')
    assert(/This graph has no such document\. \(document not found: estuary\)/.test(await pageText(absent.page)), await pageText(absent.page))
    equal(await absent.page.getByRole('button', { name: 'Refresh' }).count(), 1, 'a leaf whose first list failed offers Refresh')
    equal(await absent.page.getByRole('button', { name: 'Commands' }).count(), 1, 'and its commands')
    await absent.page.context().close()
    const listed = JSON.stringify(await server.mcp.toolsCall('list_documents', { graphId: GRAPH }))
    assert(listed.includes('transect') && !listed.includes('estuary'), 'looking for a document made one')

    const graph = await open('history-unknown-graph')
    assert(/There is no graph “heath-notebook” here/.test(await pageText(graph.page)), await pageText(graph.page))
    equal(graph.errors, [], 'errors')
    await graph.page.context().close()

    const base = scene('history').url
    for (const [parameter, url] of [
      ['document', scene('bad-address').url],
      ['face', base.replace('doc.history', 'weather.map')],
      ['resource', '/leaf.html?face=doc.history&resource=iri&iri=urn%3Aa'],
      ['follow', '/leaf.html?face=doc.history&follow=selection'],
      ['params', `${base}&params=${encodeURIComponent('{"colour":"red"}')}`],
      ['state', `${base}&state=nonsense`],
    ] as const) {
      const { page, errors } = await openScene(browser, server.origin, { ...scene('bad-address'), url })
      equal(await page.locator('#message code').first().innerText(), parameter, `the parameter named for ${url}`)
      equal(errors, [], 'errors')
      await page.context().close()
    }
  }],

  ['with no face, the page lists what it has, and its example opens', async () => {
    const { page, errors } = await open('faces')
    await page.locator('[data-face="doc.history"] a').click()
    await page.waitForURL(/face=doc\.history/)
    await settled(page)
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
      for (const context of browser.contexts()) await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(`${steps.length - failed} of ${steps.length} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
