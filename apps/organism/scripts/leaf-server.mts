/**
 * leaf-server.mts: a real gardend on a throwaway profile, seeded, with Vite in
 * front of it, in one process. And a page opened on it, the same way for a
 * picture and for a test.
 */
import { writeFileSync } from 'node:fs'
import { createServer as createSocketServer, type AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Browser, Page } from 'playwright'
import { createServer } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend } from '../src/cell/spawn-gardend.js'
import { GRAPH, seedMarshComments, seedMarshGuide, seedMarshHistory, seedMarshWires, type LeafScene, type SeededCell } from './leaf-scenes.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export interface LeafServer extends SeededCell {
  readonly origin: string
  close(): Promise<void>
}

/** Vite reads port 0 as its own default, so a free one is found first. */
const freePort = (): Promise<number> => new Promise((found, fail) => {
  const probe = createSocketServer().once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => found(port))
  })
})

/** `port` 0 takes any free one. */
export async function startLeafServer({ port = 0, liveReload = false } = {}): Promise<LeafServer> {
  const cell = await spawnGardend({ bin: resolveGardendBin(), readyTimeoutMs: 45_000 })
  try {
    const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
    await seedMarshHistory({ cell, mcp })
    await seedMarshWires({ cell, mcp })
    await seedMarshComments({ cell, mcp })
    await seedMarshGuide({ cell, mcp })
    // Vite's proxy to the cell reads this. It lives and goes with the profile.
    const manifest = join(cell.profileDir, 'leaf-loopback.json')
    writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: GRAPH }))
    process.env.GARDEND_LOOPBACK_MANIFEST = manifest
    process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS = '20000'
    const vite = await createServer({
      root: appDir,
      configFile: resolve(appDir, 'vite.config.ts'),
      server: { host: '127.0.0.1', port: port || await freePort(), strictPort: true, ...(liveReload ? {} : { hmr: false }) },
      logLevel: 'error',
    })
    await vite.listen()
    const bound = vite.httpServer!.address()
    if (!bound || typeof bound === 'string') throw new Error('Vite did not say where it listens')
    return {
      cell,
      mcp,
      origin: `http://127.0.0.1:${bound.port}`,
      async close() {
        await vite.close()
        await cell.kill()
      },
    }
  } catch (error) {
    await cell.kill()
    throw error
  }
}

export interface OpenedScene {
  readonly page: Page
  /** Everything the page reported as an error since it opened. */
  readonly errors: readonly string[]
}

export async function openScene(browser: Browser, origin: string, scene: LeafScene): Promise<OpenedScene> {
  const context = await browser.newContext({
    viewport: { width: scene.width, height: scene.height },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.goto(new URL(scene.url, origin).href)
  await settled(page, scene.settles)
  await scene.act?.(page)
  return { page, errors }
}

/** Wait until the leaf says it has reached `state`. */
export async function settled(page: Page, state: LeafScene['settles'] = 'ready'): Promise<void> {
  await page.locator(`body[data-leaf="${state}"]`).waitFor({ timeout: 60_000 }).catch(async (error: Error) => {
    throw new Error(`the leaf is “${await page.evaluate('document.body.dataset.leaf')}”, not “${state}”: ${await pageText(page)}\n${error.message}`)
  })
}

/** What can be read on the page, shadow roots included. */
export const pageText = (page: Page): Promise<string> => page.evaluate(`(() => {
  const out = []
  const walk = (node) => {
    if (node.nodeType === 3) { if (node.data.trim()) out.push(node.data.trim().replace(/\\s+/g, ' ')); return }
    if (node.nodeType === 1) {
      if (/^(STYLE|SCRIPT|TEMPLATE|SVG)$/i.test(node.tagName) || getComputedStyle(node).display === 'none') return
      if (node.tagName === 'SLOT') { node.assignedNodes({ flatten: true }).forEach(walk); return }
    }
    (node.shadowRoot ?? node).childNodes.forEach(walk)
  }
  walk(document.body)
  return out.join('\\n')
})()`)
