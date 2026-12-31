/**
 * Full production-entry proof for the Surface-owned dual-document center.
 *
 * This is deliberately stronger than the isolated center-panes specimen: it
 * boots a fresh real Gardend, seeds the real UX graph and four documents,
 * launches Organism's normal `?source=cell` entry, and drives the file pane,
 * document chooser, two live CRDT editors, history, Surface divider, and
 * close/reopen behavior in Chromium. Set SHRUBBERY_HEADED=1 to watch the same
 * journey.
 */

import { createRequire } from 'node:module'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync } from 'node:fs'
import { chromium, type Locator, type Page } from 'playwright'
import { createServer } from 'vite'
import {
  createGraphAndSeedUxConfig,
  resolveGardendBin,
  spawnGardend,
  type GardendCell,
} from '../src/cell/spawn-gardend.js'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const graphId = 'center-panes-gardend-proof'
const port = Number(process.env.SHRUBBERY_CENTER_PANES_GARDEND_PORT ?? 5215)
const headed = process.env.SHRUBBERY_HEADED === '1'
const selectAllShortcut = process.platform === 'darwin' ? 'Meta+a' : 'Control+a'
const undoShortcut = process.platform === 'darwin' ? 'Meta+z' : 'Control+z'
const redoShortcut = process.platform === 'darwin' ? 'Shift+Meta+z' : 'Shift+Control+z'
const require_ = createRequire(import.meta.url)
const nucleusEntry = require_.resolve('@shrubbery/nucleus')
const seedPath = resolve(dirname(nucleusEntry), 'workspace/__generated__/garden-default.ux.nt')

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`center-panes Gardend assertion failed: ${message}`)
}

async function waitForTagMaterial(locator: Locator): Promise<{
  readonly connected: boolean
  readonly display: string
  readonly radius: string
  readonly cursor: string
  readonly tag: string
  readonly className: string
}> {
  const deadline = Date.now() + 2_000
  let latest = {
    connected: false,
    display: '',
    radius: '',
    cursor: '',
    tag: '',
    className: '',
  }
  while (Date.now() < deadline) {
    try {
      latest = await locator.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          connected: element.isConnected,
          display: style.display,
          radius: style.borderRadius,
          cursor: style.cursor,
          tag: element.tagName,
          className: element.className,
        }
      })
      if (
        latest.connected
        && latest.display === 'inline-flex'
        && latest.radius !== '0px'
        && latest.cursor === 'pointer'
      ) return latest
    } catch {
      // ProseMirror may replace the just-inserted node while synchronizing the
      // parent block's derived tag attributes. Re-resolve the Locator instead
      // of treating that short detached-node window as missing material.
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 20))
  }
  return latest
}

async function seedDocuments(cell: GardendCell): Promise<void> {
  const mcp = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl,
    healthUrl: `${cell.apiUrl}/health`,
    token: cell.token,
    origin: 'http://127.0.0.1',
  })
  for (const [documentId, title] of [
    ['doc-alpha', 'Alpha notebook'],
    ['doc-beta', 'Beta notebook'],
    ['doc-gamma', 'Gamma notebook'],
  ] as const) {
    await mcp.toolsCall('create_document', { graphId, documentId, title })
  }
  await mcp.toolsCall('create_document', { graphId, documentId: 'doc-tasks', title: 'Checklist for Willow' })
  await mcp.toolsCall('write_document', {
    graphId, documentId: 'doc-tasks', format: 'markdown',
    content: '# Checklist for Willow\n\n- [ ] Verify index\n\n- [x] Review signature\n\nNo task #todo\n\nSee Alpha notebook for context.',
  })
}

async function collectEditorDiagnostic(page: Page, selector: string): Promise<unknown> {
  return page.evaluate((hostSelector) => {
    const host = document.querySelector(hostSelector) as (HTMLElement & {
      binding?: { get?: () => unknown }
      liveEditor?: unknown
      renderRoot?: ShadowRoot
    }) | null
    const bindingState = host?.binding?.get?.() as {
      centerMode?: unknown
      graphId?: unknown
      documentId?: unknown
      status?: unknown
      error?: unknown
      provider?: unknown
    } | null | undefined
    const surface = document.querySelector('sh-workspace-surface') as (HTMLElement & {
      surfaceDocument?: () => {
        rootNodeId: string
        nodes: Record<string, { kind: string; descriptor?: { resource?: unknown } }>
      } | null
    }) | null
    const surfaceDocument = surface?.surfaceDocument?.() ?? null
    const secondaryWrapper = document.querySelector<HTMLElement>(
      '[data-layout-node-id="center-secondary"]',
    )
    const secondaryRect = secondaryWrapper?.getBoundingClientRect()
    return {
      selector: hostSelector,
      hostFound: Boolean(host),
      connected: host?.isConnected ?? false,
      binding: bindingState ? {
        centerMode: bindingState.centerMode,
        graphId: bindingState.graphId,
        documentId: bindingState.documentId,
        status: bindingState.status,
        error: String(bindingState.error ?? ''),
        provider: Boolean(bindingState.provider),
      } : null,
      liveEditor: Boolean(host?.liveEditor),
      shadowText: host?.renderRoot?.textContent?.trim().slice(0, 500) ?? null,
      bodyMode: document.body.dataset.organismMode ?? null,
      output: document.querySelector('#output')?.textContent?.trim().slice(-1000) ?? null,
      editorHosts: Array.from(document.querySelectorAll('sh-editor-host')).map(candidate => ({
        pane: candidate.getAttribute('data-center-pane-host'),
        connected: candidate.isConnected,
      })),
      secondaryWrapper: secondaryWrapper ? {
        connected: secondaryWrapper.isConnected,
        dataset: { ...secondaryWrapper.dataset },
        childTags: Array.from(secondaryWrapper.children).map(child => child.tagName.toLowerCase()),
        text: secondaryWrapper.textContent?.trim().slice(0, 500) ?? '',
        innerHtml: secondaryWrapper.innerHTML.slice(0, 1_000),
        rect: secondaryRect ? {
          x: secondaryRect.x,
          y: secondaryRect.y,
          width: secondaryRect.width,
          height: secondaryRect.height,
        } : null,
      } : null,
      surface: surfaceDocument ? {
        rootNodeId: surfaceDocument.rootNodeId,
        nodes: Object.fromEntries(Object.entries(surfaceDocument.nodes).map(([id, node]) => [
          id,
          { kind: node.kind, resource: node.descriptor?.resource ?? null },
        ])),
      } : null,
      centerPaneSession: Object.entries(window.sessionStorage)
        .filter(([key]) => key.startsWith('shrubbery:center-panes:v1:')),
    }
  }, selector)
}

async function editorReady(page: Page, selector: string): Promise<void> {
  try {
    await page.waitForFunction((hostSelector) => {
      const host = document.querySelector(hostSelector) as (HTMLElement & {
        liveEditor?: { getText?: () => string }
      }) | null
      return Boolean(host?.liveEditor?.getText)
    }, selector, { timeout: 30_000 })
  } catch (error) {
    const initial = await collectEditorDiagnostic(page, selector)
    let afterResize: unknown = null
    let afterRerender: unknown = null
    if (selector.includes('center-secondary')) {
      const viewport = page.viewportSize()
      if (viewport) {
        await page.setViewportSize({ width: viewport.width - 1, height: viewport.height })
        await page.setViewportSize(viewport)
        await page.locator('sh-workspace-surface').evaluate(async (element) => {
          await (element as HTMLElement & { whenReady?: () => Promise<void> }).whenReady?.()
        })
        await page.waitForTimeout(100)
        afterResize = await collectEditorDiagnostic(page, selector)
      }
      const primaryTitle = page.locator(
        'sh-workspace-surface [data-pane-id="center-primary"][data-surface-part="pane-header"] .pane-title',
      )
      if (await primaryTitle.count() > 0) {
        await primaryTitle.click()
        await page.locator('sh-workspace-surface').evaluate(async (element) => {
          await (element as HTMLElement & { whenReady?: () => Promise<void> }).whenReady?.()
        })
        await page.waitForTimeout(100)
        afterRerender = await collectEditorDiagnostic(page, selector)
      }
    }
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${JSON.stringify({
      initial,
      afterResize,
      afterRerender,
    }, null, 2)}`)
  }
}

async function centerPanesSessionProjection(page: Page): Promise<{
  readonly activePaneId: string
  readonly dividerPercent: number
  readonly posture: string
  readonly panes: readonly {
    readonly id: string
    readonly documentId: string | null
    readonly backLength: number
    readonly forwardLength: number
  }[]
}> {
  return page.evaluate((sessionGraphId) => {
    const key = `shrubbery:center-panes:v1:${encodeURIComponent(sessionGraphId)}`
    const raw = window.sessionStorage.getItem(key)
    if (!raw) throw new Error(`missing center-pane session at ${key}`)
    const envelope = JSON.parse(raw) as {
      state: {
        activePaneId: string
        dividerPercent: number
        posture: string
        primary: {
          id: string
          current: { kind: string; documentId?: string }
          back: unknown[]
          forward: unknown[]
        }
        secondary: {
          id: string
          current: { kind: string; documentId?: string }
          back: unknown[]
          forward: unknown[]
        } | null
      }
    }
    const state = envelope.state
    return {
      activePaneId: state.activePaneId,
      dividerPercent: state.dividerPercent,
      posture: state.posture,
      panes: [state.primary, state.secondary]
        .filter((pane): pane is NonNullable<typeof pane> => pane !== null)
        .map(pane => ({
          id: pane.id,
          documentId: pane.current.documentId ?? null,
          backLength: pane.back.length,
          forwardLength: pane.forward.length,
        })),
    }
  }, graphId)
}

async function openSecondaryDocumentSwitcher(page: Page): Promise<void> {
  await page.locator('sh-workspace-surface [data-split-command]').click()
  const secondaryHeader = page.locator(
    'sh-workspace-surface [data-pane-id="center-secondary"][data-surface-part="pane-header"]',
  )
  await secondaryHeader.waitFor({ state: 'visible' })
  await secondaryHeader.locator('[data-pane-open="center-secondary"]').click()
}

let cell: GardendCell | null = null
let server: Awaited<ReturnType<typeof createServer>> | null = null
let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
const pageErrors: string[] = []
const consoleErrors: string[] = []
const requestFailures: string[] = []
const navigationAborts: string[] = []
let reloading = false

try {
  const bin = resolveGardendBin()
  assert(existsSync(bin), `real Gardend binary exists at ${bin}`)
  console.log(`[center-panes:gardend] spawning ${bin}`)
  cell = await spawnGardend({ bin, readyTimeoutMs: 30_000 })
  console.log(`[center-panes:gardend] cell ready at ${cell.apiUrl}`)
  await createGraphAndSeedUxConfig(cell, graphId, readFileSync(seedPath, 'utf8'))
  await seedDocuments(cell)
  console.log('[center-panes:gardend] UX graph and four documents seeded')
  // Vite can read the disposable engine's own manifest. Never overwrite
  // a developer's active loopback file or copy credentials into the repo.
  process.env.GARDEND_LOOPBACK_MANIFEST = join(cell.profileDir, 'loopback.json')

  server = await createServer({
    root: appDir,
    configFile: resolve(appDir, 'vite.config.ts'),
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    logLevel: 'warn',
  })
  await server.listen()
  console.log(`[center-panes:gardend] Organism listening on ${port}`)

  browser = await chromium.launch({ headless: !headed })
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } })
  page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  page.on('console', message => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text())
      console.error(`[browser console] ${message.text()}`)
    }
  })
  page.on('requestfailed', request => {
    const failure = `${request.method()} ${request.url()} — ${request.failure()?.errorText ?? 'failed'}`
    if (reloading && request.failure()?.errorText === 'net::ERR_ABORTED') {
      navigationAborts.push(failure)
      return
    }
    requestFailures.push(failure)
  })

  await page.goto(`http://127.0.0.1:${port}/?source=cell&graph=${graphId}`, {
    waitUntil: 'domcontentloaded',
  })
  console.log('[center-panes:gardend] production entry loaded')
  await page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]').waitFor({ state: 'visible' })
  await page.locator('.app-container[data-workspace-renderer="surface"]').waitFor({ state: 'visible' })
  assert(await page.locator('sh-center-panes').count() === 0, 'legacy center-panes host is absent')
  assert(await page.locator('sl-split-panel').count() === 0, 'legacy Shoelace split spine is absent')
  assert(await page.locator('.boot-placeholder').count() === 0, 'static boot placeholder is retired')
  console.log('[center-panes:gardend] file pane loaded')
  const homeSearch = page.locator('mn-home-view .search-graph')
  await homeSearch.click({ timeout: 10000 })
  const search = page.locator('mn-document-switcher input[aria-label="Search graph"]')
  await search.fill('Verify index', { timeout: 8000 })
  await page.locator('mn-document-switcher [role=option]').filter({ hasText: 'Verify index' })
    .filter({ hasNotText: 'New document' }).first().waitFor({ state: 'visible', timeout: 10000 })
  await page.keyboard.press('Escape')
  await homeSearch.waitFor({ state: 'visible' })
  console.log('[center-panes:gardend] Home → passage search passed')
  const tasksButton = page.locator('mn-sidebar-panel .open-tasks')
  const tasks = page.locator('mn-tag-view')
  await tasksButton.click({ timeout: 8000 })
  await tasks.locator('[data-filter="open"]').waitFor({ state: 'visible', timeout: 8000 }).catch(async error => {
    console.log('[tasks]', pageErrors, await tasks.count(), await page.locator('mn-home-view').count())
    throw error
  })
  assert(await tasks.locator('.block-row').count() === 1, 'one open checkbox, ignoring tag text')
  await tasks.locator('[data-filter="all"]').click()
  assert(await tasks.locator('.block-row').count() === 2, 'both task states visible')
  const taskFilter = tasks.locator('input[type="search"]')
  await taskFilter.fill('signature')
  await taskFilter.press('Enter')
  await editorReady(page, '#mn-editor-host')
  assert((await page.locator('#mn-editor-host .ProseMirror').innerText()).includes('Review signature'),
    'task opens originating document')
  await page.locator('button[aria-label^="Go back in Checklist for Willow"]').click({ timeout: 5000 })
  await taskFilter.waitFor({ state: 'visible', timeout: 8000 })
  assert(await taskFilter.inputValue() === 'signature', 'task query restored on Back')
  assert(await tasks.locator('[data-filter=all]').getAttribute('aria-pressed') === 'true',
    'task status filter restored')
  assert(await tasks.locator('.block-row').count() === 1, 'restored query filters reloaded tasks')
  await tasks.locator('button[aria-label="Go back"]').click({ timeout: 5000 })
  await page.locator('sh-workspace-surface mn-home-view').waitFor({ state: 'visible', timeout: 5000 })
  console.log('[center-panes:gardend] Home → Tasks → filter → source → filtered Tasks → Home passed')
  const alphaTree = page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]')
  const alphaPin = page.locator('mn-sidebar-panel [data-pin-id="doc-alpha"]')
  await alphaTree.click({ button: 'right' })
  await page.locator('[data-menu-item-id="document.pin"]:visible').click({ timeout: 5000 })
  await alphaPin.waitFor({ state: 'visible', timeout: 5000 })
  assert(await alphaTree.count() === 1, 'pin keeps one file tree row')
  await page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]').click()
  await page.locator('sh-workspace-surface').waitFor({ state: 'visible' })
  await editorReady(page, '#mn-editor-host')
  console.log('[center-panes:gardend] primary editor ready')
  const mentions = page.locator('#mn-editor-host details.mentions')
  await mentions.locator('summary').click({ timeout: 12000 })
  const mention = mentions.locator('[data-mention]')
  await mention.waitFor({ state: 'visible', timeout: 10000 })
  assert(await mention.locator('mark').textContent() === 'Alpha notebook', 'literal mention highlighted')
  assert((await mention.innerText()).includes('Checklist for Willow'), 'source title displayed')
  await mention.click()
  const sourceEditor = page.locator('#mn-editor-host .ProseMirror').filter({ hasText: 'See Alpha notebook' })
  await sourceEditor.waitFor({ state: 'visible', timeout: 10000 })
  await editorReady(page, '#mn-editor-host')
  // A body edit doesn't change the workspace tree. A pre-existing mirror may
  // still consider itself current, even after the cell can find the new text.
  await sourceEditor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Another Alpha notebook observation')
  const client = new LoopbackMcpClient({
    mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token,
    origin: 'http://127.0.0.1',
  })
  const deadline = Date.now() + 10000
  for (;;) {
    const response = await client.toolsCall('read_document', { graphId, documentId: 'doc-tasks' })
    if (JSON.stringify(response).includes('Another Alpha notebook observation')) break
    assert(Date.now() < deadline, 'the new reference reached the engine')
    await page.waitForTimeout(100)
  }
  await alphaTree.click()
  await editorReady(page, '#mn-editor-host')
  await mentions.locator('summary').waitFor({ state: 'visible', timeout: 10000 })
  assert(!await mentions.evaluate(el => el.hasAttribute('open')), 'another document clears search')
  await mentions.locator('summary').click()
  await mention.filter({ hasText: 'Another Alpha notebook observation' })
    .waitFor({ state: 'visible', timeout: 10000 })
  assert(await mention.count() === 2, 'new and seeded references are both visible')
  await mentions.locator('summary').click()
  console.log('[center-panes:gardend] unlinked references → source → fresh edit passed')

  const primary = page.locator('#mn-editor-host .ProseMirror')
  const primaryHost = page.locator('#mn-editor-host')
  const primaryCaretAnchor = () => primaryHost.evaluate((element) => {
    const host = element as HTMLElement & {
      liveEditor?: {
        getOverlayAnchorRect?: () => {
          left: number
          right: number
          top: number
          bottom: number
        } | null
      }
    }
    return host.liveEditor?.getOverlayAnchorRect?.() ?? null
  })
  const assertAnchoredOverlay = (
    label: string,
    box: { x: number; y: number; width: number; height: number } | null,
    anchor: { left: number; right: number; top: number; bottom: number } | null,
  ): void => {
    assert(box, `${label} has physical geometry`)
    assert(anchor, `${label} received a real editor caret anchor`)
    assert(box.x > 8 && box.y > 8, `${label} does not render at the viewport origin`)
    assert(box.x + box.width <= 1492, `${label} stays inside the right viewport edge`)
    assert(box.y + box.height <= 972, `${label} stays inside the bottom viewport edge`)
    assert(Math.abs(box.x - anchor.left) <= 2, `${label} aligns to the caret x coordinate`)
    assert(
      Math.abs(box.y - (anchor.bottom + 8)) <= 2,
      `${label} prefers the shared eight-pixel below-caret gap`,
    )
  }

  // Semantic-node material is an editor-host responsibility: extension CSS
  // must cross the Shadow DOM boundary with the real TipTap node. Exercise the
  // quote node through the ordinary toolbar and inspect Chromium's paint model.
  await primary.click()
  await primary.fill('Quoted source')
  await page.locator('#mn-editor-host mn-editor-toolbar [data-block-select] button.trigger').click()
  await page.locator('#mn-editor-host mn-editor-toolbar [data-block-select] [data-menu-item-id="blockquote"]').click()
  const quote = page.locator('#mn-editor-host .ProseMirror > blockquote')
  await quote.waitFor({ state: 'visible' })
  const quoteMaterial = await quote.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      position: style.position,
      borderLeftWidth: style.borderLeftWidth,
      fontStyle: style.fontStyle,
      paddingLeft: Number.parseFloat(style.paddingLeft),
    }
  })
  assert(quoteMaterial.position === 'relative', 'quote gutter marker owns a local containing block')
  assert(quoteMaterial.borderLeftWidth === '3px', 'quote material has its semantic left rule')
  assert(quoteMaterial.fontStyle === 'italic', 'quote material has prose emphasis')
  assert(quoteMaterial.paddingLeft >= 20, 'quote material reserves a readable gutter')
  await page.locator('#mn-editor-host mn-editor-toolbar [data-block-select] button.trigger').click()
  await page.locator('#mn-editor-host mn-editor-toolbar [data-block-select] [data-menu-item-id="paragraph"]').click()

  // The shared popup contract covers every editor transient, not only the
  // wikilink dialog. Slash and tag suggestions anchor before first paint.
  await primary.click()
  await page.keyboard.press(selectAllShortcut)
  await page.keyboard.press('Backspace')
  const slashAnchorBefore = await primaryCaretAnchor()
  await page.keyboard.type('/')
  const slashMenu = page.locator('[data-slash-command-menu]')
  await slashMenu.waitFor({ state: 'visible' })
  assertAnchoredOverlay('slash-command popup', await slashMenu.boundingBox(), slashAnchorBefore)
  await page.keyboard.press('Escape')
  await slashMenu.waitFor({ state: 'detached' })

  await primary.click()
  await page.keyboard.press(selectAllShortcut)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('#t')
  await page.keyboard.type('o')
  const tagPopover = page.locator('mn-tag-autocomplete-popover')
  await tagPopover.waitFor({ state: 'visible' })
  assertAnchoredOverlay(
    'tag autocomplete popup',
    await tagPopover.boundingBox(),
    await primaryCaretAnchor(),
  )
  await page.keyboard.press('Enter')
  const tagChip = page.locator('#mn-editor-host .ProseMirror .tag-chip')
  await tagChip.waitFor({ state: 'visible' })
  const tagMaterial = await waitForTagMaterial(tagChip)
  assert(
    tagMaterial.display === 'inline-flex',
    `tag chip extension material crosses the host shadow boundary (${JSON.stringify(tagMaterial)})`,
  )
  assert(tagMaterial.radius !== '0px', 'tag chip retains its semantic pill shape')
  assert(tagMaterial.cursor === 'pointer', 'tag chip remains visibly interactive')

  await primary.click()
  await page.keyboard.press(selectAllShortcut)
  await page.keyboard.press('Backspace')
  await page.keyboard.type('[[')
  const wikilinkPicker = page.locator('mn-wikilink-picker .container')
  await wikilinkPicker.waitFor({ state: 'visible' })
  assertAnchoredOverlay(
    'wikilink picker',
    await wikilinkPicker.boundingBox(),
    await primaryCaretAnchor(),
  )
  await page.locator('mn-wikilink-picker [data-doc-id="doc-beta"]').click()
  const wikilink = page.locator('#mn-editor-host .ProseMirror .wikilink')
  await wikilink.waitFor({ state: 'visible' })
  const wikilinkMaterial = await wikilink.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      cursor: style.cursor,
      decoration: style.textDecorationStyle,
      paddingLeft: Number.parseFloat(style.paddingLeft),
    }
  })
  assert(wikilinkMaterial.cursor === 'pointer', 'wikilink is visibly interactive')
  assert(wikilinkMaterial.decoration === 'dotted', 'wikilink retains its semantic dotted underline')
  assert(wikilinkMaterial.paddingLeft > 0, 'wikilink retains its inline material spacing')
  console.log('[center-panes:gardend] editor semantics and anchored transient surfaces proved')

  await primary.click()
  // Playwright fill() replaces editable text, but can leave a leading
  // contenteditable=false link atom. Use the editor's own selection/deletion.
  await page.keyboard.press(selectAllShortcut)
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('alpha survives its own pane')
  assert(await primary.textContent() === 'alpha survives its own pane', 'select all replaces the inline link and its surrounding text')
  const primaryHostIdentity = await page.locator('#mn-editor-host').evaluate((element) => {
    ;(window as unknown as { __primaryCenterHost?: Element }).__primaryCenterHost = element
    return element.getAttribute('data-center-pane-host')
  })
  assert(primaryHostIdentity === 'center-primary', 'primary host has stable pane identity')

  await openSecondaryDocumentSwitcher(page)
  await page.locator('mn-document-switcher [data-item-id="doc-beta"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-beta"]').click()
  const secondaryHost = 'sh-editor-host[data-center-pane-host="center-secondary"]'
  await editorReady(page, secondaryHost)
  console.log('[center-panes:gardend] secondary editor ready')
  assert(await page.locator('sh-workspace-surface sh-editor-host').count() === 2, 'two live editor hosts render')

  const secondary = page.locator(`${secondaryHost} .ProseMirror`)
  await secondary.click()
  await secondary.fill('beta remains independent')
  await page.locator(secondaryHost).evaluate((element) => {
    ;(window as unknown as { __secondaryCenterHost?: Element }).__secondaryCenterHost = element
  })
  await page.locator('sh-workspace-surface [data-pane-id="center-primary"][data-surface-part="pane-header"] .pane-title').click()
  assert(
    await page.locator('sh-workspace-surface [data-pane-id="center-primary"][data-surface-part="pane-header"]').getAttribute('data-active') === 'true',
    'pointer focus makes primary active',
  )
  assert(await primary.textContent() === 'alpha survives its own pane', 'primary content is independent')
  assert(await secondary.textContent() === 'beta remains independent', 'secondary content is independent')

  await page.locator('sh-workspace-surface [data-pane-id="center-secondary"][data-surface-part="pane-header"] .pane-title').click()
  await page.locator('sh-workspace-surface [data-pane-open="center-primary"]').click()
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').click()
  await editorReady(page, '#mn-editor-host')
  assert(
    await page.locator('sh-workspace-surface [data-pane-id="center-primary"][data-surface-part="pane-header"]').getAttribute('data-active') === 'true',
    'an inactive pane command targets and activates that pane',
  )
  await page.locator('sh-workspace-surface [data-pane-back="center-primary"]').click()
  await editorReady(page, '#mn-editor-host')
  assert(await primary.textContent() === 'alpha survives its own pane', 'primary history restores its CRDT document')
  assert(
    await page.locator('#mn-editor-host').evaluate(element =>
      element === (window as unknown as { __primaryCenterHost?: Element }).__primaryCenterHost,
    ),
    'primary pane host survives inactive-command navigation',
  )

  await page.locator('sh-workspace-surface [data-pane-id="center-secondary"][data-surface-part="pane-header"] .pane-title').click()
  await page.locator('sh-workspace-surface [data-pane-open="center-secondary"]').click()
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').click()
  await editorReady(page, secondaryHost)
  assert(
    await page.locator(secondaryHost).evaluate(element =>
      element === (window as unknown as { __secondaryCenterHost?: Element }).__secondaryCenterHost,
    ),
    'secondary pane host survives forward document navigation',
  )
  await page.locator('sh-workspace-surface [data-pane-back="center-secondary"]').click()
  await editorReady(page, secondaryHost)
  assert(
    await page.locator(secondaryHost).evaluate(element =>
      element === (window as unknown as { __secondaryCenterHost?: Element }).__secondaryCenterHost,
    ),
    'secondary pane host survives document history round-trip',
  )
  assert((await secondary.textContent())?.includes('beta remains independent'), 'beta CRDT content survives round-trip')

  const divider = page.locator('sh-workspace-surface [data-layout-divider="center-root-split"]')
  // History restores the editor before the surface finishes arranging its
  // divider. Wait for that element, then measure the same physical hit target.
  // Surface refreshes can replace the node between waitFor and boundingBox.
  // Resolve its current DOM rectangle in one frame, including after the drag.
  const measureDivider = async () => (await page.waitForFunction(() => {
    const element = document.querySelector('sh-workspace-surface [data-layout-divider="center-root-split"]')
    const bounds = element?.getBoundingClientRect()
    return bounds && bounds.width > 0 && bounds.height > 120
      ? { x: bounds.x, y: bounds.y, width: bounds.width }
      : null
  }, undefined, { timeout: 5000 })).jsonValue()
  const dividerBefore = await measureDivider()
  assert(dividerBefore, 'divider has physical geometry')
  const separatorRule = await divider.locator(':scope > span').evaluate(rule => {
    const rect = rule.getBoundingClientRect()
    return {
      width: rect.width, height: rect.height, color: getComputedStyle(rule).backgroundColor,
      visible: !!document.elementFromPoint(rect.left + .5, rect.top + 120)?.closest('[data-layout-divider]'),
    }
  })
  assert(separatorRule.width >= 1 && separatorRule.height > 120 && separatorRule.visible
    && separatorRule.color !== 'rgba(0, 0, 0, 0)', `visible draggable separator: ${JSON.stringify(separatorRule)}`)
  await page.mouse.move(dividerBefore.x + dividerBefore.width / 2, dividerBefore.y + 120)
  await page.mouse.down()
  await page.mouse.move(dividerBefore.x + 140, dividerBefore.y + 120, { steps: 6 })
  await page.mouse.up()
  const dividerAfter = await measureDivider()
  assert(dividerAfter, 'divider remains measurable after drag')
  assert(Math.abs(dividerAfter.x - dividerBefore.x) > 80, 'divider drag changes physical pane geometry')
  assert(
    await page.locator('#mn-editor-host').evaluate(element =>
      element === (window as unknown as { __primaryCenterHost?: Element }).__primaryCenterHost,
    ),
    'primary Class-B host survives split resize',
  )

  await page.locator('sh-workspace-surface [data-pane-close="center-secondary"]').click()
  await page.locator(secondaryHost).waitFor({ state: 'detached' })
  assert(await page.locator('sh-workspace-surface sh-editor-host').count() === 1, 'secondary host closes')
  assert(await primary.textContent() === 'alpha survives its own pane', 'primary survives secondary close')

  // Multiplexer room ownership: two pane-local TipTap views of the SAME Garden
  // document must share one ProviderHandle/Y.Doc/awareness/socket. A pane is a
  // view, not another local presence session.
  await openSecondaryDocumentSwitcher(page)
  await page.locator('mn-document-switcher [data-item-id="doc-alpha"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-alpha"]').click()
  await editorReady(page, secondaryHost)
  await page.waitForFunction(() => {
    const host = document.querySelector('sh-editor-host[data-center-pane-host="center-secondary"]')
    return host?.shadowRoot?.querySelector('.ProseMirror')?.textContent?.includes('alpha survives its own pane')
  })
  const sharedRoomIdentity = await page.evaluate(() => {
    const primaryHost = document.querySelector(
      'sh-editor-host[data-center-pane-host="center-primary"]',
    ) as (HTMLElement & { binding?: { get?: () => { provider?: unknown } }; liveEditor?: unknown }) | null
    const secondaryHostElement = document.querySelector(
      'sh-editor-host[data-center-pane-host="center-secondary"]',
    ) as (HTMLElement & { binding?: { get?: () => { provider?: unknown } }; liveEditor?: unknown }) | null
    const primaryProvider = primaryHost?.binding?.get?.().provider
    const secondaryProvider = secondaryHostElement?.binding?.get?.().provider
    ;(window as unknown as { __sharedRoomProvider?: unknown }).__sharedRoomProvider = primaryProvider
    return {
      sameProvider: Boolean(primaryProvider) && primaryProvider === secondaryProvider,
      differentViews: Boolean(primaryHost?.liveEditor)
        && Boolean(secondaryHostElement?.liveEditor)
        && primaryHost?.liveEditor !== secondaryHostElement?.liveEditor,
    }
  })
  assert(sharedRoomIdentity.sameProvider, 'same-document attachments share one ProviderHandle')
  assert(sharedRoomIdentity.differentViews, 'same-document attachments retain distinct TipTap views')

  // Room-owned history proof. Create two normal capture groups from different
  // views, then alternate the physical pane issuing each keyboard shortcut.
  // The former per-EditorView managers lost the second redo branch here.
  await secondary.click()
  await secondary.fill('shared room history first step')
  await page.waitForFunction(() => {
    const host = document.querySelector('sh-editor-host[data-center-pane-host="center-primary"]')
    return host?.shadowRoot?.querySelector('.ProseMirror')?.textContent === 'shared room history first step'
  })
  await page.waitForTimeout(550)
  await primary.click()
  await primary.press('End')
  await primary.pressSequentially(' + second step')
  await page.waitForFunction(() => {
    const host = document.querySelector('sh-editor-host[data-center-pane-host="center-secondary"]')
    return host?.shadowRoot?.querySelector('.ProseMirror')?.textContent
      === 'shared room history first step + second step'
  })
  assert(
    await primary.textContent() === 'shared room history first step + second step',
    'shared room converges across both views',
  )

  await secondary.click()
  await page.keyboard.press(undoShortcut)
  assert(await primary.textContent() === 'shared room history first step', 'secondary-view undo removes second step')
  assert(await secondary.textContent() === 'shared room history first step', 'undo converges to secondary view')

  await primary.click()
  await page.keyboard.press(undoShortcut)
  assert(await primary.textContent() === 'alpha survives its own pane', 'primary-view undo removes first step')
  assert(await secondary.textContent() === 'alpha survives its own pane', 'second undo converges to secondary view')

  await secondary.click()
  await page.keyboard.press(redoShortcut)
  assert(await primary.textContent() === 'shared room history first step', 'secondary-view redo restores first step')
  assert(await secondary.textContent() === 'shared room history first step', 'first redo converges to secondary view')

  await primary.click()
  await page.keyboard.press(redoShortcut)
  assert(
    await primary.textContent() === 'shared room history first step + second step',
    'primary-view redo restores the complete second step',
  )
  assert(
    await secondary.textContent() === 'shared room history first step + second step',
    'alternating redo preserves and converges the complete branch',
  )

  await page.locator('sh-workspace-surface [data-pane-close="center-secondary"]').click()
  await page.locator(secondaryHost).waitFor({ state: 'detached' })
  assert(
    await page.locator('#mn-editor-host').evaluate((element) => {
      const host = element as HTMLElement & { binding?: { get?: () => { provider?: unknown } } }
      return host.binding?.get?.().provider
        === (window as unknown as { __sharedRoomProvider?: unknown }).__sharedRoomProvider
    }),
    'releasing one shared-room attachment leaves the survivor provider attached',
  )
  await primary.click()
  await primary.fill('shared provider survives secondary detach')
  await page.locator('sh-workspace-surface [data-pane-open="center-primary"]').click()
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-gamma"]').click()
  await editorReady(page, '#mn-editor-host')
  await page.locator('sh-workspace-surface [data-pane-back="center-primary"]').click()
  await editorReady(page, '#mn-editor-host')
  await page.waitForFunction(() => {
    const host = document.querySelector('sh-editor-host[data-center-pane-host="center-primary"]')
    return host?.shadowRoot?.querySelector('.ProseMirror')?.textContent
      === 'shared provider survives secondary detach'
  })

  // A mux session is browser-tab state, not only a live component tree. Restore
  // the two pane addresses, their independent history, focus, and divider after
  // a hard production-entry reload; EditorViews/providers are honestly rebuilt.
  await openSecondaryDocumentSwitcher(page)
  await page.locator('mn-document-switcher [data-item-id="doc-beta"]').waitFor({ state: 'visible' })
  await page.locator('mn-document-switcher [data-item-id="doc-beta"]').click()
  await editorReady(page, secondaryHost)
  const savedMuxSession = await centerPanesSessionProjection(page)
  assert(savedMuxSession.panes.length === 2, 'split session is present before reload')

  reloading = true
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(50)
  reloading = false
  await page.locator('mn-sidebar-panel [data-node-id="doc-alpha"]').waitFor({ state: 'visible' })
  await page.locator('sh-workspace-surface').waitFor({ state: 'visible' })
  await editorReady(page, '#mn-editor-host')
  await editorReady(page, secondaryHost)
  await alphaPin.waitFor({ state: 'visible', timeout: 5000 })
  await alphaTree.click({ button: 'right' })
  await page.locator('[data-menu-item-id="document.unpin"]:visible').click({ timeout: 5000 })
  await alphaPin.waitFor({ state: 'detached', timeout: 5000 })
  assert(await alphaTree.count() === 1, 'unpin leaves the original tree row intact')
  const restoredMuxSession = await centerPanesSessionProjection(page)
  assert(
    JSON.stringify(restoredMuxSession) === JSON.stringify(savedMuxSession),
    `reload restores exact mux projection: ${JSON.stringify({ savedMuxSession, restoredMuxSession })}`,
  )
  assert(
    (await page.locator('#mn-editor-host .ProseMirror').textContent()) === 'shared provider survives secondary detach',
    'primary CRDT content is present in the restored attachment',
  )
  assert(
    (await page.locator(`${secondaryHost} .ProseMirror`).textContent())?.includes('beta remains independent'),
    'secondary CRDT content is present in the restored attachment',
  )

  // From one note, open only the selected branch in its neighbour. Each pane
  // should keep its own zoom even though both editors share a Y.Doc.
  await primary.locator('p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Review the dated copy')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Compare the cover with the index and note any difference in dates')
  const reviewBlock = primary.locator('p').filter({ hasText: 'Review the dated copy' })
  await reviewBlock.locator('.outliner-node-button').click({ button: 'right' })
  await primaryHost.locator('[data-outliner-action="split"]').click()
  const branch = page.locator(`${secondaryHost} .zoom-breadcrumb-current`)
  await branch.waitFor({ state: 'visible', timeout: 8000 })
  assert((await branch.textContent())?.includes('Review the dated copy'), 'split opens the requested block')
  assert(!await primaryHost.locator('.zoom-breadcrumb').isVisible(), 'source pane stays unzoomed')
  // Both views must repaint the parent guide at their own indent and scroll offset.
  for (const pane of [primaryHost, page.locator(secondaryHost)]) {
    const parent = pane.locator('.ProseMirror > p').filter({ hasText: 'Review the dated copy' })
    const child = pane.locator('.ProseMirror > p').filter({ hasText: 'Compare the cover with the index' })
    await child.waitFor({ state: 'visible' })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const dot = await parent.locator('.outliner-node-button').boundingBox()
    const end = await child.boundingBox()
    const line = await pane.locator('.outliner-gutter path').boundingBox()
    assert(dot && end && line && Math.abs(line.x - (dot.x + dot.width / 2)) < 1 &&
      line.y > dot.y && line.y < end.y + 5 && line.y + line.height >= end.y + end.height - 6,
      'parent guide follows the child in each split ' + JSON.stringify({ dot, end, line }))
  }
  await primary.locator('p').first().click()
  assert(!new URL(page.url()).searchParams.has('b'), 'source pane clears block address')
  assert(await branch.isVisible(), 'background pane retains its zoom')
  await secondary.locator('p').filter({ hasText: 'Review the dated copy' }).click()
  assert(await branch.isVisible(), 'returning to the second pane retains the zoom')
  assert(new URL(page.url()).searchParams.has('b'), 'active branch restores its block address')

  assert(pageErrors.length === 0, `page errors: ${pageErrors.join('\n')}`)
  assert(consoleErrors.length === 0, `console errors: ${consoleErrors.join('\n')}`)
  assert(requestFailures.length === 0, `request failures: ${requestFailures.join('\n')}`)

  console.log(JSON.stringify({
    ok: true,
    browser: 'chromium',
    headed,
    backend: 'real-gardend',
    productionEntry: true,
    semanticEditorMaterial: true,
    collaborativeTextTriggers: true,
    anchoredEditorPopovers: true,
    twoLiveEditors: true,
    independentCrdtContent: true,
    navigationRoundTrip: true,
    dividerDeltaPx: Math.round(Math.abs(dividerAfter.x - dividerBefore.x) * 100) / 100,
    classBIdentity: true,
    closeLifecycle: true,
    sharedRoomProvider: true,
    distinctSharedRoomViews: true,
    sharedRoomConvergence: true,
    roomOwnedAlternatingUndoRedo: true,
    lastAttachmentOwnership: true,
    reloadSessionRestore: true,
    independentBlockFocus: true,
    pinnedDocumentRoundTrip: true,
    navigationAbortCount: navigationAborts.length,
    pageErrors,
    consoleErrors,
    requestFailures,
  }, null, 2))
} catch (error) {
  console.error('[center-panes:gardend] FAILED', error instanceof Error ? error.stack ?? error.message : error)
  console.error('[center-panes:gardend] browser diagnostics', JSON.stringify({
    pageErrors,
    consoleErrors,
    requestFailures,
    navigationAborts,
  }, null, 2))
  throw error
} finally {
  await browser?.close().catch(() => undefined)
  await server?.close().catch(() => undefined)
  await cell?.kill().catch(() => undefined)
}

// As in the daily note harness, a Vite watcher can keep this one-shot process
// alive on Windows after Chromium, Vite and gardend have all closed. A thrown
// assertion above skips this point and retains its normal failure status.
process.exit(process.exitCode ?? 0)
