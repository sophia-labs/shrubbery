/** Privacy and paging across a real module worker. Check browser downloads
 * after editing a draft, losing authorization and cancelling a query. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Store } from 'oxigraph'
import type { Browser, Page } from 'playwright'

export async function sampleAndExport(browser: Browser, base: string, configure: (page: Page) => void) {
  const page = await browser.newPage()
  const downloads: string[] = []
  const external: string[] = []
  configure(page)
  page.on('download', d => downloads.push(d.suggestedFilename()))
  page.on('request', r => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base + '/')) external.push(r.url())
  })
  const act = (id: string) => page.locator('button[data-act="' + id + '"]:visible').first().click()
  const target = (id: string) => page.locator('[data-act=queryTarget][data-id=' + id + ']')
  const read = async () => JSON.parse(await page.locator('#history').textContent() || '[]') as string[]
  const editor = page.locator('#query')
  const out = page.locator('#results')
  const download = async (id: string) => {
    const [item] = await Promise.all([page.waitForEvent('download'), act(id)])
    return readFileSync((await item.path())!, 'utf8')
  }
  try {
    await page.goto(base + '/scripts/explorer-harness.html', { waitUntil: 'domcontentloaded' })
    await editor.waitFor()
    const live = 'SELECT ?witness WHERE { GRAPH <urn:example:other> { ?s ?p ?witness } }'
    assert.equal(await target('live').getAttribute('aria-pressed'), 'true')
    assert.match(await page.locator('.rdf-client').textContent() || '', /user:john\/g\/archive\/sparql/)
    assert.equal(await out.locator('[data-act=jupyter]').count(), 0)
    await editor.fill(live)
    await act('run')
    await out.filter({ hasText: 'A private result' }).waitFor()
    await editor.fill('ASK { <urn:new> ?p ?o }')
    const notebook = await download('jupyter')
    assert.deepEqual(downloads, ['Sophia query.ipynb'])
    assert(JSON.parse(notebook).cells[1].source.includes(live))
    assert.doesNotMatch(notebook, /urn:new|A private result/)
    await page.locator('#workspace').evaluate(el => el.setAttribute('data-expired', ''))
    await act('jupyter')
    await page.locator('#toast').filter({ hasText: 'workspace changed' }).waitFor()
    await editor.fill('SELECT WHERE {')
    await act('run')
    await out.filter({ hasText: /error/i }).waitFor()
    assert.equal(await out.locator('[data-act=jupyter]').count(), 0)
    await editor.fill(live)
    await target('loaded').click()
    assert.equal(await editor.inputValue(), live)
    assert.match(await page.locator('#main').innerText(), /Sample only/)
    assert.equal(await page.locator('[data-act=keepSelection]').count(), 0)

    // Start a local query and leave in the same turn. A reply made in the
    // other realm must never reappear after crossing back to this draft.
    const local = 'ASK { GRAPH ?g { ?s <urn:only-here> ?o } }'
    await editor.fill(local)
    await page.locator('#workspace').evaluate(el => {
      const root = el.shadowRoot!
      root.querySelector<HTMLButtonElement>('button[data-act=run]')!.click()
      root.querySelector<HTMLButtonElement>('[data-act=queryTarget][data-id=live]')!.click()
    })
    assert.equal(await editor.inputValue(), live)
    assert.equal(await out.textContent(), '')
    await act('run')
    await out.filter({ hasText: 'A private result' }).waitFor()
    await target('loaded').click()
    assert.equal(await editor.inputValue(), local)
    const saved = await download('saveSelection')
    assert.match(saved, /^# Sophia \| Partial sample/)
    assert.doesNotMatch(saved, /only-here|A private result/)
    const store = new Store()
    store.load(saved, { format: 'application/n-quads' })
    assert.equal(store.size, 7)
    await act('run')
    await out.filter({ hasText: 'false · loaded sample only' }).waitFor()
    assert.equal(await out.locator('[data-act=jupyter]').count(), 0)
    const count = page.workers().length

    // A nonce per binding distinguishes a retained answer from a rerun.
    const values = Array.from({ length: 1041 }, (_, i) => i + 1).join(' ')
    await editor.fill('SELECT ?n (UUID() AS ?id) WHERE { VALUES ?n { ' + values + ' } } ORDER BY ?n')
    await act('run')
    const number = page.locator('#pageNumber')
    const go = () => page.locator('#goToPage').evaluate((el: HTMLFormElement) => el.requestSubmit())
    const range = page.locator('#pageRange')
    const first = out.locator('tbody tr').first()
    await number.waitFor()
    const original = await first.innerText()
    assert.equal(await number.getAttribute('max'), '11')
    for (const invalid of ['12', '3.5']) {
      await number.fill(invalid)
      await go()
      assert.equal(await first.innerText(), original)
    }
    await editor.fill('ASK {}')
    assert(await number.isDisabled())
    await act('restoreRun')
    assert(await number.isEnabled())
    await number.fill('11')
    await go()
    await range.filter({ hasText: /1,?001–1,?041/ }).waitFor()
    assert.equal(await number.inputValue(), '11')
    assert.equal(await out.locator('tbody tr').count(), 41)
    await number.fill('1')
    await go()
    await range.filter({ hasText: 'Rows 1–100' }).waitFor()
    assert.equal(await first.innerText(), original)
    assert.equal(page.workers().length, count)

    await editor.fill('SELECT WHERE {')
    await act('run')
    await out.filter({ hasText: /error/i }).waitFor()
    assert.equal(await target('loaded').getAttribute('aria-pressed'), 'true')
    await editor.fill(local)
    await act('run')
    await out.filter({ hasText: 'false · loaded sample only' }).waitFor()
    await act('keepAnswer')
    await page.locator('#workspace').dispatchEvent('record')
    const findings = JSON.parse((await page.locator('#findings').textContent())!)
    assert.equal(findings.length, 1)
    assert.equal(findings[0].run.text, local)
    assert.match(findings[0].scope, /7 statements loaded here/)
    assert.match(findings[0].partial, /Preview only/)
    assert.deepEqual(await read(), [live, 'SELECT WHERE {', live])
    assert.deepEqual(downloads, ['Sophia query.ipynb', 'Loaded sample.nq'])
    assert.deepEqual(external, [])
  } finally {
    await page.close()
  }
}
