/**
 * page-menu-images-gardend-browser.mts: three things a person met in Sophia.app on 2026-12-29, in the real app against a
 * real gardend.
 *
 * 1. Notes said Pending for days. The page's outbox held a folder-canvas placement among its other operations, and
 *    gardend refuses a push that mixes the two. The outbox is put into the page's IndexedDB as it was found; after a
 *    reload it must drain, the note must be in the engine, and no row may say Pending.
 * 2. A pasted or dropped image did nothing, and an image older than a day did not load (its address is signed for a day).
 * 3. The browser's own right-click menu. In the native window (its shell's key is given here, as the shell gives it)
 *    Sophia's menu opens, says what fits the thing under the pointer, and always ends with Inspect. Without the key the
 *    browser's menu stays.
 *
 *   SHRUBBERY_BROWSER_ENGINE=webkit pnpm -C apps/organism run test:page-menu-images-gardend
 */
import { writeFileSync } from 'node:fs'
import { createServer as createSocketServer, type AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, crc32 } from 'node:zlib'
import { chromium, webkit, type Page } from 'playwright'
import { createServer } from 'vite'
import { FOLDER_VIEW_VOCAB, folderObjectId, folderObjectWireRecord } from '../src/cell/folder-view-source-port.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend } from '../src/cell/spawn-gardend.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const GRAPH = 'page-menu'
const KEY = 'f'.repeat(32)

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`page-menu-images assertion failed: ${message}`)
}

/** A 40 by 40 red PNG. */
function png(): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data])
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(40, 0); head.writeUInt32BE(40, 4); head[8] = 8; head[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(120, Buffer.from([200, 60, 60]))])
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(40).fill(row)))), chunk('IEND', Buffer.alloc(0))])
}

/** A thing moved on the root folder's canvas, as the page queues it. */
async function placement(graphIncarnation: string): Promise<{ readonly operationId: string }> {
  const record = {
    kind: 'FilePlacement', schemaVersion: 1,
    scope: { ownerId: 'local', graphId: GRAPH, graphIncarnation, folderId: null, viewId: 'files-default', audience: { kind: 'shared' } },
    file: { kind: 'document', id: 'words', ownerId: 'local', graphId: GRAPH, graphIncarnation }, coordinateSpace: 'folder-canvas', x: 299, y: 166,
  } as unknown as Parameters<typeof folderObjectId>[0]
  return {
    kind: 'currentState', operationId: 'file-layout:stuck', vocab: FOLDER_VIEW_VOCAB, class: 'FilePlacement',
    objectId: await folderObjectId(record), baseVersion: 'root', record: await folderObjectWireRecord(record),
  } as { readonly operationId: string }
}

const freePort = (): Promise<number> => new Promise((found, fail) => {
  const probe = createSocketServer().once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => found(port))
  })
})

const cell = await spawnGardend({ bin: resolveGardendBin(), readyTimeoutMs: 45_000 })
const closers: (() => Promise<unknown>)[] = [() => cell.kill()]
try {
  const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
  await mcp.toolsCall('create_graph', { graph_id: GRAPH, title: 'Page menu' })
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(png())], { type: 'image/png' }), 'old.png')
  const upload = await fetch(`${cell.apiUrl}/artifacts/${GRAPH}/images/upload`, { method: 'POST', headers: { authorization: `Bearer ${cell.token}` }, body: form })
  assert(upload.ok, `seed image upload returned HTTP ${upload.status}`)
  const stored = await upload.json() as { imageId: string }
  assert(stored.imageId, 'the seed image has a stored id')
  const expired = `/artifacts/${GRAPH}/images/${stored.imageId}?token=gone&exp=1000&fn=old.png`
  assert((await fetch(cell.apiUrl + expired)).status === 401, 'gardend refuses the address whose day is over')
  for (const [documentId, content] of [
    ['words', '<p>Words to choose from, and <a href="https://example.com/read">a link</a>.</p><p></p>'],
    ['old-image', `<p>An image from last week.</p><image src="${expired.replaceAll('&', '&amp;')}" alt="old"></image>`],
  ] as const) {
    await mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: documentId })
    await mcp.toolsCall('write_document', { graphId: GRAPH, documentId, content })
  }

  const manifest = join(cell.profileDir, 'page-menu-loopback.json')
  writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: GRAPH }))
  process.env.GARDEND_LOOPBACK_MANIFEST = manifest
  const port = await freePort()
  const vite = await createServer({ root: appDir, configFile: resolve(appDir, 'vite.config.ts'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, logLevel: 'error' })
  closers.unshift(() => vite.close())
  await vite.listen()
  const browser = await engine.launch()
  closers.unshift(() => browser.close())

  const open = async (native: boolean): Promise<Page> => {
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 850 } })).newPage()
    page.on('pageerror', error => console.log('page error:', error.message.slice(0, 200)))
    await page.addInitScript('window.__name = (f) => f')
    if (native) await page.addInitScript(`window.__SOPHIA_SHELL__ = Object.freeze({ key: '${KEY}' })`)
    await page.goto(`http://127.0.0.1:${port}/g/${GRAPH}`)
    await page.locator('mn-sidebar-panel [data-node-id="words"]').waitFor({ timeout: 60_000 })
    return page
  }
  const show = async (page: Page, documentId: string, has: string): Promise<void> => {
    await page.locator(`mn-sidebar-panel [data-node-id="${documentId}"]`).first().click()
    await page.locator('sh-editor-host .editor-mount [contenteditable="true"]', { hasText: has }).waitFor({ timeout: 30_000 })
  }

  const page = await open(true)

  // 1. The outbox as it was found.
  const readIncarnation = (): Promise<string | null> => page.evaluate(({ graph }) => new Promise<string | null>((done) => {
    const request = indexedDB.open('shrubbery-source-mirror-v1')
    request.onerror = () => done(null)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('mirrors')) { db.close(); done(null); return }
      const all = db.transaction('mirrors').objectStore('mirrors').getAll()
      all.onsuccess = () => { db.close(); done((all.result as { graphId: string; graphIncarnation: string }[]).find(row => row.graphId === graph)?.graphIncarnation ?? null) }
    }
  }), { graph: GRAPH })
  let incarnation: string | null = null
  for (let tries = 0; !incarnation && tries < 100; tries++) {
    incarnation = await readIncarnation()
    if (!incarnation) await page.waitForTimeout(200)
  }
  assert(incarnation, 'the page has a local copy of the graph')
  await page.evaluate(({ graph, incarnation, placement }) => new Promise<void>((done, fail) => {
    const request = indexedDB.open('shrubbery-source-mirror-v1')
    request.onsuccess = () => {
      const db = request.result
      const read = db.transaction('mirrors').objectStore('mirrors').getAll()
      read.onsuccess = () => {
        const mirrorKey = (read.result as { key: string; graphId: string }[]).find(row => row.graphId === graph)!.key
        const write = db.transaction('outbox', 'readwrite')
        const operations = [
          placement,
          { kind: 'documentLifecycle', operationId: 'tool:create_document:stuck', action: 'create', documentId: 'stuck-note', title: 'Stuck note', newDocumentIncarnation: crypto.randomUUID() },
        ]
        operations.forEach((operation, at) => write.objectStore('outbox').put({
          key: `${mirrorKey}\u001f${operation.operationId}`, mirrorKey, graphIncarnation: incarnation, operation,
          status: 'pending', createdAt: at + 1, updatedAt: at + 1, attempts: 201,
          error: 'garden-file-views operations are stored outside the source ledger; push them in a batch of their own',
        }))
        write.oncomplete = () => { db.close(); done() }
        write.onerror = () => fail(write.error)
      }
    }
  }), { graph: GRAPH, incarnation, placement: await placement(incarnation) })
  await page.reload()
  const row = page.locator('mn-sidebar-panel [data-node-id="stuck-note"]').first()
  await row.waitFor({ timeout: 30_000 })
  await page.waitForFunction(() => {
    const row = document.querySelector('mn-sidebar-panel')?.shadowRoot?.querySelector('[data-node-id="stuck-note"]')
    return row && !/pending/i.test(row.textContent ?? '') && !row.querySelector('mn-badge, [data-source-state]')
  }, undefined, { timeout: 20_000 })
  assert(JSON.stringify(await mcp.toolsCall('list_documents', { graphId: GRAPH })).includes('stuck-note'), 'the note reached the engine')
  console.log('ok: a stuck outbox drains, and the note is in the engine')

  // 2. Images.
  const loaded = (count: number): Promise<unknown> => page.waitForFunction((count) => {
    const images = document.querySelector('sh-editor-host')?.shadowRoot?.querySelectorAll<HTMLImageElement>('.editor-mount .image-block img') ?? []
    return images.length === count && Array.from(images).every(image => image.naturalWidth === 40)
  }, count, { timeout: 15_000 })
  await show(page, 'old-image', 'An image from last week')
  await loaded(1)
  console.log('ok: an image whose address has expired still loads')
  await show(page, 'words', 'Words to choose from')
  const editor = page.locator('sh-editor-host .editor-mount [contenteditable="true"]')
  await editor.locator('p').last().click()
  for (const [at, kind] of (['paste', 'drop'] as const).entries()) {
    await page.evaluate(({ kind, bytes }) => {
      const target = document.querySelector('sh-editor-host')!.shadowRoot!.querySelector('.editor-mount [contenteditable="true"] p')!
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], `${kind}.png`, { type: 'image/png' }))
      const box = target.getBoundingClientRect()
      const init = { bubbles: true, cancelable: true, composed: true, clientX: box.x + 40, clientY: box.y + box.height / 2 }
      const event = kind === 'paste' ? new ClipboardEvent('paste', init) : new DragEvent('drop', init)
      Object.defineProperty(event, kind === 'paste' ? 'clipboardData' : 'dataTransfer', { value: data })
      target.dispatchEvent(event)
    }, { kind, bytes: [...png()] })
    await loaded(at + 1)
    console.log(`ok: ${kind} puts an image into the page`)
  }

  // 3. The menu.
  await page.evaluate(() => {
    const asked: string[] = []
    ;(window as unknown as { asked: string[] }).asked = asked
    new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
      if (node instanceof HTMLIFrameElement && node.src.startsWith('sophia-shell:')) asked.push(node.src)
    }))).observe(document.body, { childList: true })
  })
  const items = page.locator('mn-context-menu[data-page-menu] [data-menu-item-id]')
  const ids = async (): Promise<string> => (await items.evaluateAll(all => all.map(item => item.getAttribute('data-menu-item-id')))).join(' ')
  const asked = (): Promise<string[]> => page.evaluate(() => (window as unknown as { asked: string[] }).asked.splice(0))
  await editor.locator('p').first().dblclick({ position: { x: 20, y: 12 } })
  await editor.locator('p').first().click({ button: 'right', position: { x: 20, y: 12 } })
  assert(await ids() === 'cut copy paste paste-plain select-all inspect', `text being edited: ${await ids()}`)
  assert(await items.nth(1).isEnabled(), 'Copy is on when a word is chosen')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await items.nth(1).click()
  await page.waitForTimeout(100)
  assert((await asked()).join() === `sophia-shell:copy?${KEY}`, 'Copy asks the shell, with its key')
  const kept = await page.evaluate(() => {
    const host = document.querySelector('sh-editor-host')!
    const root = host.shadowRoot as ShadowRoot & { getSelection?: () => Selection | null }
    return { focused: Boolean(root.activeElement?.closest('[contenteditable="true"]')), text: (root.getSelection?.() ?? getSelection())?.toString() ?? '' }
  })
  assert(kept.focused, 'the editor has the focus again when the shell copies')
  console.log(`   selection after the menu: "${kept.text}"`)
  await editor.locator('a, [href]').first().click({ button: 'right' })
  assert((await ids()).startsWith('open-link copy-link cut'), `a link: ${await ids()}`)
  await page.keyboard.press('Escape')
  await editor.locator('.image-block img').first().click({ button: 'right' })
  assert((await ids()).startsWith('copy-image save-image'), `an image: ${await ids()}`)
  await page.keyboard.press('Escape')
  await page.locator('mn-sidebar-panel input').first().click({ button: 'right' })
  assert(await ids() === 'cut copy paste paste-plain select-all inspect', `a field: ${await ids()}`)
  await items.last().click()
  await page.waitForTimeout(100)
  assert((await asked()).join() === `sophia-shell:inspect?${KEY}`, 'Inspect asks the shell')
  await page.locator('mn-sidebar-panel [data-node-id="words"]').first().click({ button: 'right' })
  await page.waitForTimeout(200)
  assert(await items.count() === 0, 'a row of the sidebar keeps its own menu, alone')
  console.log('ok: the menu says what fits, and ends with Inspect')

  const plain = await open(false)
  assert(await plain.locator('mn-context-menu[data-page-menu]').count() === 0, 'in a browser the browser’s menu stays')
  console.log('ok: a browser keeps its own menu\npage-menu-images: passed')
} finally {
  for (const close of closers) await close().catch(() => undefined)
}
