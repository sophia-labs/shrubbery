/** Composed local organism review; --baseline loads the exact shipped host. */
import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const baseline = process.argv.includes('--baseline')
const phase = baseline ? 'before' : 'after'
const output = process.env.OUTLINER_EVIDENCE_DIR ?? '/tmp/outliner-focus-evidence'
const root = resolve(import.meta.dirname, '../../..')
await mkdir(output, { recursive: true })
const server = await createServer({
  root: resolve(root, 'apps/organism'), configFile: resolve(root, 'apps/organism/vite.config.ts'),
  cacheDir: resolve(output, `${phase}-vite-cache`),
  optimizeDeps: { exclude: ['oxigraph'] },
  server: { host: '127.0.0.1', port: baseline ? 5196 : 5197, strictPort: true, hmr: false },
  plugins: baseline ? [{ name: 'shipped-outliner', enforce: 'pre', load(id) {
    if (id === resolve(root, 'packages/runtime/src/editor-host.ts')) {
      return execFileSync('git', ['show', '90c506069e7c24b925fe9d76da6e230427add659:packages/runtime/src/editor-host.ts'], { cwd: root, encoding: 'utf8' })
    }
  } }] : [],
})
await server.listen()
const browser = await chromium.launch({ headless: true })
const checks: string[] = []
const check = (value: unknown, description: string) => {
  if (!value) throw new Error(description)
  checks.push(description)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`http://127.0.0.1:${baseline ? 5196 : 5197}/browser-harness.html`)
  await page.locator('mn-sidebar-panel [data-node-id="research-notes"]').click()
  const host = page.locator('sh-editor-host')
  const editor = host.locator('.ProseMirror')
  await editor.waitFor()
  await host.evaluate((h: any) => h._editor.commands.setContent({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1, 'data-block-id': 'title' }, content: [{ type: 'text', text: 'A place for unfinished thoughts' }] },
    ...[
      ['parent', 0, 'Keep the thought and its context together.'],
      ['child', 1, 'A nested detail belongs to the same thought.'],
      ['deep', 2, 'Even a small detail deserves a stable place.'],
      ['long', 0, 'A longer note wraps across lines so its controls stay anchored to the beginning, quietly available while the text remains the main thing to read and edit.'],
      ['last', 0, 'Leave room for the next connection.'],
    ].map(([id, indent, text]) => ({ type: 'paragraph', attrs: { indent, 'data-block-id': id }, content: [{ type: 'text', text }] })),
  ] }))
  await host.evaluate((h: any) => { h.wireBundle = {
    outgoingWires: [{ id: 'fixture-wire', localBlockId: 'parent', predicate: 'relatedTo', predicateLabel: 'related to', otherDocumentId: 'architecture', otherGraphId: 'browser-harness', otherTitle: 'Architecture', otherSnippet: 'Context.', bidirectional: false }],
    incomingWires: [], wiredBlockIds: ['parent'],
  } })
  const child = editor.locator('[data-block-id="child"]')
  const parent = editor.locator('[data-block-id="parent"]')
  await child.click({ position: { x: 130, y: 18 } })
  await page.keyboard.press('End')
  const settle = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const screenshot = async (name: string) => { await settle(); await page.screenshot({ path: `${output}/${phase}-${name}.png` }) }
  const geometry = () => host.evaluate((h: HTMLElement) => {
    const mount = h.shadowRoot!.querySelector<HTMLElement>('.editor-mount')!
    const origin = mount.getBoundingClientRect()
    const points = Array.from(mount.querySelectorAll<HTMLElement>('.outliner-node-button'))
      .filter(el => el.getClientRects().length)
      .map(el => {
        const rect = el.getBoundingClientRect()
        const parent = el.closest<HTMLElement>('.ProseMirror > *')!
        return {
          x: rect.x + rect.width / 2 - origin.x + mount.scrollLeft - mount.clientLeft,
          y: rect.y + rect.height / 2 - origin.y + mount.scrollTop - mount.clientTop,
          bottom: parent.getBoundingClientRect().bottom - origin.y + mount.scrollTop - mount.clientTop,
          indent: Number(parent.dataset.indent || 0),
        }
      })
    const path = mount.querySelector<SVGPathElement>('.outliner-gutter path')
    const d = path?.getAttribute('d') ?? ''
    const guides = [...d.matchAll(/M ([\d.-]+) ([\d.-]+) V ([\d.-]+)/g)].map(m => m.slice(1).map(Number))
    const parents = points.filter((p, i) => points[i + 1]?.indent > p.indent)
    const connected = !d.includes('H') && guides.length === parents.length && parents.every(parent => {
      const tail = points.slice(points.indexOf(parent) + 1)
      const stop = tail.findIndex(p => p.indent <= parent.indent)
      const last = stop < 0 ? tail.at(-1)! : tail[stop - 1]
      return guides.some(([x, from, to]) =>
        Math.abs(x - parent.x) <= 0.51 && from > parent.y + 5 && from < tail[0].y &&
        to >= last.y && to <= last.bottom && (stop < 0 || to < tail[stop].y - 5))
    })
    return { points, d, connected, guides }
  })
  await screenshot('desktop')
  const initial = await geometry()
  if (!baseline) check(initial.connected && initial.guides.length === 2 && initial.points.length === 6, 'each visible parent guides only its own descendants')
  await parent.locator('.outliner-node-button').hover()
  await screenshot('hover')
  await parent.locator('.outliner-fold-button').click()
  await screenshot('collapsed')
  check(!await child.isVisible(), 'fold still hides nested descendants')
  if (!baseline) {
    const folded = await geometry()
    check(folded.connected && folded.d === '' && folded.points.length === 4, 'folding the last branch leaves peers with no connecting lines')
    const saved = await host.evaluate((h: any) => JSON.stringify(h.liveEditor.getJSON()))
    await host.evaluate((h: any) => h.liveEditor.setEditable(false))
    await settle()
    check(!await child.isVisible(), 'a temporary editing lock preserves the current outline')
    await host.evaluate((h: any) => { h.documentAccess = { readOnly: true } })
    await settle()
    check(await child.isVisible() && !await parent.locator('.outliner-collapsed-count').isVisible(),
      'read-only notes reveal saved folds for reading')
    await host.evaluate((h: any) => {
      h.liveEditor.runOutlinerCommand('expandAll')
      h.documentAccess = { readOnly: false }
      h.liveEditor.setEditable(true)
    })
    await settle()
    check(!await child.isVisible() && await host.evaluate((h: any) => JSON.stringify(h.liveEditor.getJSON())) === saved,
      'restoring edit access retains the original document and saved folds')
  }
  await parent.locator('.outliner-fold-button').focus()
  await page.keyboard.press('Enter')
  await screenshot('keyboard-focus')
  check(await child.isVisible(), 'keyboard fold restores the subtree')
  check(await parent.locator('.outliner-fold-button:focus').count() === 1, 'keyboard focus survives fold widget replacement')
  await child.click({ position: { x: 130, y: 18 } })
  await page.keyboard.press('End')
  const beforeType = await child.innerText()
  await page.keyboard.type('!')
  check((await child.innerText()) === `${beforeType}!`, 'typing remains in the active nested block')
  if (!baseline) {
    const menu = host.locator('.outliner-menu')
    const bullet = child.locator('.outliner-node-button')
    await bullet.click({ button: 'right' })
    await screenshot('actions')
    check(await menu.isVisible() && await menu.locator('[data-outliner-action="fold"] kbd').isVisible(),
      'the block context menu opens on right click and shows keyboard shortcuts')
    await page.keyboard.press('Escape')
    check(await bullet.evaluate(node => node.matches(':focus')), 'Escape restores the invoking bullet')
    await page.keyboard.press('Shift+F10')
    await page.keyboard.press('End')
    check(await menu.locator('[data-outliner-action="collapse-all"]:focus').count() === 1,
      'keyboard menu navigation skips unavailable commands')
    await page.keyboard.press('Enter')
    await settle()
    check(!await child.isVisible() && await host.evaluate((h: any) =>
      h._editor.state.selection.$from.parent.attrs['data-block-id'] === 'parent'), 'collapse all leaves a visible typing target')
    await parent.locator('.outliner-node-button').focus()
    await page.keyboard.press('ContextMenu')
    await menu.locator('[data-outliner-action="expand-all"]').click()
    check(await child.isVisible(), 'the keyboard context menu can restore the entire outline')
  }
  await child.locator('.outliner-node-button').click()
  await host.locator('[data-outliner-action="zoom"]').click()
  await screenshot('zoom')
  if (!baseline) {
    const zoomed = await geometry()
    check(zoomed.connected && zoomed.points.length === 2, 'zoom bounds linework to its visible subtree')
    check(await host.evaluate((h: any) => h._editor.state.selection.$from.parent.attrs['data-block-id'] === 'child'),
      'zoom from a different block moves the caret inside the visible branch')
  }
  await host.locator('.zoom-breadcrumb-crumb').first().click()
  await settle()
  await page.setViewportSize({ width: 900, height: 700 })
  await screenshot('narrow')
  if (!baseline) check((await geometry()).connected, 'linework follows reflow in a narrow composed editor')
  const savedContent = await host.evaluate((h: any) => h._editor.getJSON())
  await host.evaluate((h: any) => h._editor.commands.insertContentAt(h._editor.state.doc.content.size,
    Array.from({ length: 24 }, (_, index) => ({ type: 'paragraph', content: [{ type: 'text', text: `A further thought ${index + 1}.` }] }))))
  await settle()
  const beforeScroll = await geometry()
  const scrollTop = await host.evaluate((h: HTMLElement) => {
    const mount = h.shadowRoot!.querySelector('.editor-mount')!
    mount.scrollTop = 160
    return mount.scrollTop
  })
  await screenshot('scrolled')
  if (!baseline) check(scrollTop > 0 && (await geometry()).connected && (await geometry()).d === beforeScroll.d, 'actual scrolling preserves content-relative stations')
  await host.evaluate((h: any, content) => h._editor.commands.setContent(content), savedContent)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'))
  await child.click({ position: { x: 130, y: 18 } })
  await screenshot('dark')
  if (!baseline) check((await geometry()).connected, 'dark theme retains connected geometry')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'))
  await screenshot('phone')
  if (!baseline) check((await geometry()).connected, 'linework follows nested wrapping at phone width')
  await host.evaluate((h: any) => h._editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One thought.' }] }] }))
  await settle()
  if (!baseline) check((await geometry()).d === '', 'a lone station has no dangling line')
  await host.evaluate((h: any) => h._editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }))
  await settle()
  if (!baseline) {
    check((await geometry()).d === '', 'an empty document has no dangling line')
    await page.setViewportSize({ width: 2000, height: 900 })
    await settle()
    await editor.blur()
    const mount = host.locator('.editor-mount')
    const margin = await mount.evaluate(node => node.querySelector('.ProseMirror')!.getBoundingClientRect().left - node.getBoundingClientRect().left)
    check(margin > 20, 'the wide editor has a blank margin')
    await mount.click({ position: { x: 12, y: 70 } })
    await page.keyboard.insertText('Review exhibits')
    check(await editor.innerText() === 'Review exhibits', 'a click beside an empty continuous sheet starts writing')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    const childId = await editor.locator(':scope > p').nth(1).getAttribute('data-block-id')
    await page.keyboard.press('/')
    // Keep the host clipboard untouched. ProseMirror receives a real paste event.
    await editor.evaluate(el => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', 'todo')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })
    const actions = page.locator('[data-slash-command]')
    check(await actions.count() === 1 && await actions.first().getAttribute('data-command-id') === 'taskList',
      'a pasted query filters the slash menu immediately')
    await page.keyboard.press('Enter')
    const task = editor.locator('li[data-list-type="task"][data-indent="1"]')
    await task.waitFor()
    await page.keyboard.insertText('Check dates')
    check(await task.getAttribute('data-block-id') === childId && (await geometry()).points.length === 2,
      'the new task keeps the child id, indentation and exactly two visible blocks')
    await page.keyboard.press('ControlOrMeta+Enter')
    check(await task.locator('input').isChecked(), 'the keyboard can complete a task')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('Next')
    check(await editor.locator(':scope > p').last().innerText() === 'Next' && await task.count() === 1,
      'Enter twice leaves the checklist and continues writing in the same outline')

    await host.evaluate((h: any) => h.liveEditor.restoreHtml(
      '<h2 data-block-id="case">Case</h2><p data-block-id="date" data-indent="1">Dates</p>'))
    await settle()
    const heading = editor.locator('[data-block-id="case"]')
    const enterAtHeading = async () => {
      await heading.click({ position: { x: 115, y: 16 } })
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await settle()
    }
    await enterAtHeading()
    await page.keyboard.insertText('Evidence')
    check(await editor.locator(':scope > p[data-indent="1"]').first().innerText() === 'Evidence'
      && await editor.locator('[data-block-id="date"]').isVisible(),
      'Enter adds the first child under an expanded heading')
    await heading.locator('.outliner-fold-button').click()
    await enterAtHeading()
    await page.keyboard.insertText('Court')
    const court = editor.locator(':scope > p').filter({ hasText: 'Court' })
    check(await court.isVisible() && await court.getAttribute('data-indent') === null
      && !await editor.locator('[data-block-id="date"]').isVisible(),
      'Enter adds a sibling after a folded heading without opening it')
    await page.keyboard.press('Tab')
    await page.keyboard.insertText(' filing')
    await settle()
    check(await court.isVisible() && await court.innerText() === 'Court filing'
      && await court.getAttribute('data-indent') === '1' && await editor.locator('[data-block-id="date"]').isVisible(),
      'Tab reveals a receiving fold and keeps typing on the indented child')

    await host.evaluate((h: any) => {
      h.liveEditor.restoreHtml('<h2 data-block-id="case">Case file</h2><p data-block-id="date" data-indent="1">Dates</p>')
      h._editor.commands.zoomIntoBlock('case')
    })
    await settle()
    await heading.click({ position: { x: 115, y: 16 } })
    await page.keyboard.press('End')
    await settle()
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
    // Keep setup outside the room UndoManager's 500ms typing group.
    await page.waitForTimeout(550)
    await page.keyboard.press('Enter')
    await settle()
    await page.keyboard.press('ControlOrMeta+z')
    await settle()
    check(await heading.innerText() === 'Case file' && await host.evaluate((h: any) => {
      const { $from } = h._editor.state.selection
      return $from.parent.attrs['data-block-id'] === 'case' && $from.parentOffset === 5
    }), 'Undo restores the heading contents and caret at the split point')
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await settle()
    await page.keyboard.insertText('new ')
    await settle()
    const firstChild = editor.locator(':scope > p').first()
    check((await heading.innerText()).trim() === 'Case' && await firstChild.innerText() === 'new file'
      && await firstChild.isVisible() && await firstChild.getAttribute('data-indent') === '1'
      && await editor.locator('[data-block-id="date"]').isVisible(),
      'splitting a focused heading keeps the suffix visible before the previous first child')

    for (const key of ['Home', 'End']) {
      await host.evaluate((h: any) => {
        h._editor.commands.zoomOut()
        h.liveEditor.restoreHtml('<p data-block-id="hearing">Hearing</p><p data-block-id="date" data-indent="1">Dates</p>')
        h._editor.commands.setTextSelection(4)
        h._editor.view.focus()
      })
      await settle()
      // No frame between these keys. Chromium may still be queuing the
      // native selectionchange when Enter reaches the editor.
      await page.keyboard.press(key)
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Added')
      await settle()
      const rows = await editor.locator(':scope > p').allInnerTexts()
      check(rows.join('|') === (key === 'Home' ? 'Added|Hearing|Dates' : 'Hearing|Added|Dates')
        && await editor.locator('[data-block-id="hearing"]').innerText() === 'Hearing',
        key + ' followed immediately by Enter preserves the original block')
    }
    await page.keyboard.press('Shift+Home')
    await settle()
    check(await host.evaluate((h: any) => !h._editor.state.selection.empty),
      'Shift+Home still selects text')

    await host.evaluate((h: any) => {
      h.liveEditor.restoreHtml('<p data-block-id="case" data-collapsed="true">Case</p>' +
        '<p data-block-id="child" data-indent="1">Date</p><p data-block-id="next">Next</p>')
      h._editor.commands.setTextSelection(13)
      h._editor.view.focus()
    })
    await settle()
    await page.keyboard.press('Backspace')
    await settle()
    check(await host.evaluate((h: any) => {
      const { doc, selection } = h._editor.state
      return selection.from === 5 && doc.firstChild.textContent === 'CaseNext' && doc.firstChild.attrs.collapsed
        && doc.child(1).textContent === 'Date' && doc.child(1).attrs['data-block-id'] === 'child'
    }), 'Backspace joins a plain sibling to its visible folded parent and preserves the hidden child')
    await page.keyboard.press('End')
    await page.keyboard.press('Delete')
    await settle()
    check(await editor.locator('[data-block-id="child"]').isVisible()
      && await editor.locator('[data-block-id="case"]').textContent() === 'CaseNext'
      && await editor.locator('[data-block-id="child"]').textContent() === 'Date',
      'Delete reveals a fold before joining any hidden text')

    await host.evaluate((h: any) => {
      h.liveEditor.restoreHtml('<li data-list-type="task" data-block-id="task"><p>Review</p></li>')
      h._editor.commands.setTextSelection(8)
      h._editor.view.focus()
    })
    await settle()
    await page.keyboard.press('Delete')
    await settle()
    check(await editor.locator('[data-block-id="task"] p').innerText() === 'Review' && !errors.length,
      'Delete at the end of a final task is safe and the editor has no page errors' + (errors.length ? ' (' + errors.join(', ') + ')' : ''))
  }
  await writeFile(`${output}/${phase}-checks.json`, JSON.stringify({ phase, checks, initial }, null, 2))
  console.log(JSON.stringify({ phase, checks, output }))
} finally {
  await browser.close()
  await server.close()
}
