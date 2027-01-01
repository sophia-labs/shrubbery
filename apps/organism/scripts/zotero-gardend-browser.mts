/**
 * zotero-gardend-browser.mts: a person cites, reads, copies and opens a Zotero source in the whole app, by keyboard,
 * in a real browser on a real gardend that runs the real Zotero service. Zotero's own side of the wire is a stand-in
 * with an invented library (tests/support/zotero-stand-in.ts); nobody's own Zotero is asked or opened.
 *   GARDEN_BIN=<gardend> pnpm -C apps/organism test:zotero-gardend     (SHRUBBERY_BROWSER_ENGINE=webkit)
 *   SHOTS_DIR=<folder>   also write pictures
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import { startZoteroStandIn } from '../tests/support/zotero-stand-in.js'
import { GRAPH } from './leaf-scenes.mjs'
import { startLeafServer } from './leaf-server.mjs'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}
function equal(got: unknown, wanted: unknown, what: string): void {
  assert(JSON.stringify(got) === JSON.stringify(wanted), `${what}\n  wanted ${JSON.stringify(wanted)}\n  got    ${JSON.stringify(got)}`)
}
async function until(what: string, done: () => Promise<boolean>, ms = 20_000): Promise<void> {
  for (const end = Date.now() + ms; !(await done());) {
    assert(Date.now() < end, `waited too long: ${what}`)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

const engine = process.env.SHRUBBERY_BROWSER_ENGINE === 'webkit' ? webkit : chromium
const shots = process.env.SHOTS_DIR
const LINE_END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End'
const CHIP = '[data-citation-chip]'

const zotero = await startZoteroStandIn()
process.env.GARDEN_SERVICES_DIR = zotero.servicesDir
let server = await startLeafServer()
const browser = await engine.launch()
const errors: string[] = []
let passed = 0
let failed = 0

async function open(language: 'en' | 'ja' = 'en', theme = 'light'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', colorScheme: theme as 'light' })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.stack ?? error.message))
  await page.addInitScript('window.__name = (f) => f') // tsx names inner functions with a helper the page does not have
  await page.addInitScript(([chosen, lang]) => {
    localStorage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ theme: chosen }))
    localStorage.setItem('shrubbery.locale', lang!)
  }, [theme, language])
  await enter(page)
  return page
}
async function enter(page: Page): Promise<void> {
  await page.goto(`${server.origin}/g/${GRAPH}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.dataset.organismMode === 'local-cell', undefined, { timeout: 90_000 })
  await page.locator('mn-document-switcher').waitFor({ state: 'attached' })
}

const editor = (page: Page): Locator => page.locator('sh-editor-host:not([aria-hidden="true"]) .editor-mount [contenteditable="true"]')
const picker = (page: Page): Locator => page.locator('mn-citation-picker [data-citation-picker]')
const source = (page: Page): Locator => page.locator('mn-zotero-source-workbench')
const notice = (at: Locator): Locator => at.locator('[data-zotero-notice]')

async function openDocument(page: Page, documentId: string, says: string): Promise<void> {
  await page.evaluate(([id, graphId]) => {
    document.querySelector('mn-document-switcher')!.dispatchEvent(new CustomEvent('mn-document-switcher-open-document', { detail: { graphId, documentId: id } }))
  }, [documentId, GRAPH] as const)
  await editor(page).getByText(says).first().waitFor({ timeout: 60_000 })
}

/** Put the caret at the end of the first paragraph, by typing there until the editor takes it. */
async function type(page: Page, text: string): Promise<void> {
  for (let attempt = 0; !(await editor(page).innerText()).includes(text.trim()); attempt += 1) {
    assert(attempt < 20, 'the editor took no typing')
    await editor(page).locator('p').first().click({ position: { x: 60, y: 10 } })
    await page.waitForTimeout(300)
    if (await page.evaluate(() => !!document.querySelector('sh-editor-host')?.shadowRoot?.activeElement)) {
      await page.keyboard.press(LINE_END)
      await page.keyboard.type(text)
    }
  }
}

async function palette(page: Page, query: string): Promise<string[]> {
  await page.keyboard.press('Control+k')
  const switcher = page.locator('mn-document-switcher')
  await switcher.locator('input.input').fill(query)
  await page.waitForTimeout(300)
  return (await switcher.locator('[data-action-id]').evaluateAll(rows => rows.map(row => row.getAttribute('data-action-id')!))).filter(id => id.startsWith('zotero.'))
}
const run = (page: Page, id: string): Promise<void> => page.locator(`mn-document-switcher [data-action-id="${id}"]`).click()

async function shoot(page: Page, name: string): Promise<void> {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: join(shots, `${name}.png`) })
}

async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body()
    equal(errors.splice(0), [], 'errors on the page')
    passed += 1
    console.log(`ok   ${name}`)
  } catch (error) {
    failed += 1
    errors.length = 0
    console.log(`FAIL ${name}\n${(error as Error).stack}`)
    console.log(`     the picker then: ${await page.evaluate(() => {
      const { open, query, loading, error, notice, results } = (document.querySelector('mn-citation-picker') ?? {}) as Record<string, unknown>
      return JSON.stringify({ open, query, loading, error, notice, results: (results as unknown[] | undefined)?.length, text: document.querySelector('sh-editor-host')?.shadowRoot?.querySelector('.ProseMirror')?.textContent?.slice(-200) })
    }).catch(String)}`)
    await shoot(page, `failed-${failed}`).catch(() => {})
  }
}

const wires = async (documentId: string): Promise<string> => JSON.stringify(await server.mcp.toolsCall('get_wires', { graphId: GRAPH, documentId }))

let page = await open()
await openDocument(page, 'year', 'A salt marsh is a meadow')

await check('the toolbar, the palette and the / menu each offer to cite', async () => {
  await page.locator('mn-editor-toolbar [data-citation-command]').first().waitFor({ state: 'attached', timeout: 20_000 })
  equal((await palette(page, 'zotero')).sort(), ['zotero.cite', 'zotero.open-source', 'zotero.settings'], 'commands')
  await shoot(page, '01-palette')
  await page.keyboard.press('Escape')
  await type(page, ' As others found /cite')
  await page.getByText('Cite a source from Zotero').first().waitFor()
  await shoot(page, '02-slash-menu')
  await page.keyboard.press('Enter')
  await picker(page).waitFor()
  assert(!(await editor(page).innerText()).includes('/cite'), 'the typed command is gone from the text')
})

await check('a source is found and cited with the keyboard alone', async () => {
  await picker(page).getByText('Changed most recently').waitFor()
  await page.keyboard.type('okonkwo')
  await until('one result', async () => await picker(page).locator('[data-citation-row]').count() === 1)
  await shoot(page, '03-picker')
  await page.keyboard.press('Enter')
  await editor(page).locator(CHIP).first().waitFor()
  equal(await editor(page).locator(CHIP).first().innerText(), 'Okonkwo and Lind (2019)', 'the chip')
  await until('the wire', async () => (await wires('zot-TIDEPOOL')).includes('citesEvidence'))
})

await check('Mod+Shift+C cites too, and a second citation in the paragraph makes no second wire', async () => {
  await type(page, ' and again')
  await page.keyboard.press('ControlOrMeta+Shift+c')
  await picker(page).waitFor()
  await page.keyboard.type('salt')
  await until('one result', async () => await picker(page).locator('[data-citation-row]').count() === 1)
  await page.keyboard.press('Enter')
  await until('two chips', async () => await editor(page).locator(CHIP).count() === 2)
  await page.waitForTimeout(1_500)
  equal((await wires('zot-TIDEPOOL')).match(/"count":\d+/g), ['"count":1'], 'wires')
})

await check('after a reload the citation is there, and Enter on it opens the source with its notes and backlink', async () => {
  await enter(page)
  await openDocument(page, 'year', 'A salt marsh is a meadow')
  await until('both chips', async () => await editor(page).locator(CHIP).count() === 2)
  await editor(page).locator(CHIP).first().focus()
  await page.keyboard.press('Enter')
  await source(page).getByRole('heading', { level: 1, name: 'Salt and patience in the upper marsh' }).waitFor()
  await source(page).getByText('The pannes were saltiest in the driest week.').waitFor()
  await source(page).getByText('Two wells per plot & one spare.').waitFor()
  equal(await source(page).locator('[data-zotero-incoming]').count(), 1, 'backlinks')
  equal(await page.evaluate(() => (window as unknown as { __zoteroNoteRan?: boolean }).__zoteroNoteRan ?? false), false, 'a note runs nothing')
  await shoot(page, '04-source')
})

await check('Open in Zotero and a PDF go through the computer Sophia runs on', async () => {
  zotero.opened.length = 0
  await source(page).locator('[data-zotero-open]').first().focus()
  await page.keyboard.press('Enter')
  await until('the item', async () => zotero.opened.length === 1)
  await source(page).locator('[data-zotero-pdf]').first().focus()
  await page.keyboard.press('Enter')
  await until('the PDF', async () => zotero.opened.length === 2)
  equal(zotero.opened, [['zotero://select/library/items/TIDEPOOL'], ['zotero://open-pdf/library/items/TIDEFILE']], 'what was opened')
})

await check('a passage is copied to today’s note with its citation, once', async () => {
  await source(page).locator('[data-zotero-annotation-key="TIDEMARK"] [data-zotero-promote]').focus()
  await page.keyboard.press('Enter')
  await editor(page).getByText('The pannes were saltiest in the driest week.').waitFor({ timeout: 30_000 })
  await editor(page).locator(CHIP).first().waitFor()
  await until('its wire', async () => (await wires('zot-TIDEPOOL')).includes('quotesFrom'))
  equal(await editor(page).getByText('The pannes were saltiest in the driest week.').count(), 1, 'passages')
  await shoot(page, '05-todays-note')
})

await check('a source opens from the palette without being cited', async () => {
  await palette(page, 'zotero')
  await run(page, 'zotero.open-source')
  await picker(page).waitFor()
  await page.keyboard.type('ferns')
  await until('one result', async () => await picker(page).locator('[data-citation-row]').count() === 1)
  await page.keyboard.press('Enter')
  await source(page).getByRole('heading', { level: 1, name: 'A Field Guide to Patient Ferns' }).waitFor()
  equal(await source(page).locator('[data-zotero-incoming]').count(), 0, 'backlinks')
})

await check('words typed while Zotero is still being checked are searched once, so a row that is shown stays for Enter', async () => {
  const isZotero = (url: URL): boolean => url.pathname.includes('/services/zotero')
  const searches: string[] = []
  let answered = 0
  // The check on a slow machine: its two answers come after the words are typed and would have been searched.
  await page.route(isZotero, async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/search')) searches.push(url.searchParams.get('q') ?? '')
    else {
      await new Promise(resolve => setTimeout(resolve, 800))
      answered += 1
    }
    await route.continue()
  })
  await palette(page, 'zotero')
  await run(page, 'zotero.open-source')
  await picker(page).waitFor()
  await page.keyboard.type('ferns')
  await until('one result', async () => await picker(page).locator('[data-citation-row]').count() === 1)
  await until('the check', async () => answered === 2)
  await page.waitForTimeout(1_000)
  equal(searches, ['ferns'], 'searches')
  await page.unrouteAll({ behavior: 'wait' })
  await page.keyboard.press('Enter')
  await source(page).getByRole('heading', { level: 1, name: 'A Field Guide to Patient Ferns' }).waitFor()
})

await check('closed, switched off, too old, empty: the picker says which, and opens a closed Zotero', async () => {
  const says = async (title: string, name: string): Promise<void> => {
    await openDocument(page, 'year', 'A salt marsh is a meadow')
    await type(page, ` ${name}`)
    await page.keyboard.press('ControlOrMeta+Shift+c')
    await notice(picker(page)).getByText(title).waitFor()
    equal(await picker(page).locator('[data-citation-row]').count(), 0, 'rows')
    await shoot(page, name)
  }
  for (const [mode, title, name] of [
    ['off', 'Zotero does not let Sophia read it yet', '06-api-off'],
    ['old', 'This Zotero is too old', '07-too-old'],
    ['empty', 'Your Zotero library is empty', '08-empty'],
  ] as const) {
    zotero.mode = mode
    await says(title, name)
    await page.keyboard.press('Escape')
    await picker(page).waitFor({ state: 'detached' })
  }
  zotero.mode = 'ok'
  await zotero.stop()
  zotero.installed(false)
  await says('Zotero is not on this Mac', '09-not-installed')
  await page.keyboard.press('Escape')
  zotero.installed(true)
  await says('Zotero is not open', '10-not-open')
  // Reached with Tab, pressed with Enter; the list comes back by itself.
  for (let i = 0; i < 4 && !(await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.hasAttribute('data-zotero-notice-action'))); i += 1) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await picker(page).locator('[data-citation-row]').first().waitFor()
  await page.keyboard.press('Escape')
})

await check('a source that was cited stays readable while Zotero is closed', async () => {
  await zotero.stop()
  await openDocument(page, 'year', 'A salt marsh is a meadow')
  await editor(page).locator(CHIP).first().click()
  await source(page).getByRole('heading', { level: 1, name: 'Salt and patience in the upper marsh' }).waitFor()
  await notice(source(page)).getByText('Zotero is not open').waitFor()
  assert(await source(page).locator('[data-zotero-incoming]').count() >= 1, 'its backlinks are shown')
  await shoot(page, '11-source-closed')
  await notice(source(page)).getByRole('button', { name: 'Open Zotero' }).click()
  await source(page).locator('[data-zotero-annotation-key="TIDEMARK"]').waitFor()
})

const settings = (at: Page): Locator => at.locator('mn-settings-page')
await check('Settings shows the connection, and turns it on when it is off', async () => {
  await palette(page, 'zotero')
  await run(page, 'zotero.settings')
  await settings(page).getByText('Sources in My Library').waitFor()
  await settings(page).getByText('Connected', { exact: true }).waitFor()
  await shoot(page, '12-settings')
  const stopped = await fetch(`${server.cell.apiUrl}/api/services/zotero/stop`, { method: 'POST', headers: { Authorization: `Bearer ${server.cell.token}` } })
  assert(stopped.ok, 'the service was stopped')
  await settings(page).getByRole('button', { name: 'Check again' }).click()
  await settings(page).getByText('The Zotero connection is turned off').first().waitFor()
  await shoot(page, '13-settings-off')
  await settings(page).getByRole('button', { name: 'Turn it on' }).click()
  await settings(page).getByText('Connected', { exact: true }).waitFor({ timeout: 40_000 })
})

await check('in Japanese, and dark, the same page has no English of ours left', async () => {
  const other = await open('ja', 'dark')
  await openDocument(other, 'year', 'A salt marsh is a meadow')
  await editor(other).locator(CHIP).first().click()
  await source(other).getByText('The pannes were saltiest in the driest week.').first().waitFor()
  const words = await source(other).innerText()
  for (const english of ['Open in Zotero', 'From your reading', 'In your graph', 'Abstract', 'Journal article']) assert(!words.includes(english), `“${english}” is not translated`)
  await shoot(other, '14-source-ja-dark')
  await other.context().close()
})

await check('a Sophia built without the service has no button to press, and Settings says why', async () => {
  await page.context().close()
  await server.close()
  process.env.GARDEN_SERVICES_DIR = join(zotero.servicesDir, 'none')
  server = await startLeafServer()
  page = await open()
  await openDocument(page, 'year', 'A salt marsh is a meadow')
  await page.waitForTimeout(2_000)
  equal(await page.locator('mn-editor-toolbar [data-citation-command]').count(), 0, 'citation buttons')
  equal(await palette(page, 'zotero'), ['zotero.settings'], 'commands')
  await run(page, 'zotero.settings')
  await settings(page).getByText('This Sophia has no Zotero connection').first().waitFor()
  await shoot(page, '15-settings-missing')
})

await browser.close()
await server.close()
await zotero.close()
console.log(`${passed} of ${passed + failed} passed (${engine.name()})`)
process.exit(failed ? 1 : 0)
