// node --import tsx scripts/selection-storage-browser.mts
// Build just the adapter and run it against both browsers' actual IndexedDB.
// Browser traffic is denied except the loopback HTML shell and module.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium, webkit } from 'playwright'
import { build } from 'vite'
import type { selectionStore } from '../src/cell/saved-selection.ts'

const output = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false, minify: false, target: 'es2022',
    lib: { entry: fileURLToPath(new URL('../src/cell/saved-selection.ts', import.meta.url)), formats: ['es'] },
  },
})
if ('close' in output) throw Error('Unexpected watcher')
const js = (Array.isArray(output) ? output[0] : output).output[0]
assert.equal(js.type, 'chunk')

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    const origin = 'http://127.0.0.1:3940'
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.name))
    await page.route('**/*', route => {
      const target = route.request().url()
      if (target === origin + '/') return route.fulfill({ contentType: 'text/html', body: '<title>Test</title>' })
      if (target === origin + '/selection.js') return route.fulfill({ contentType: 'text/javascript', body: js.code })
      errors.push('external request')
      return route.abort()
    })
    // tsx names functions in serialized page.evaluate callbacks with this helper.
    await page.addInitScript('globalThis.__name = fn => fn')
    await page.goto(origin)
    const passed = await page.evaluate(async () => {
      const path = '/selection.js'
      const make: typeof selectionStore = (await import(path)).selectionStore
      const scope = { account: 'A,"a', owner: 'user:B', graphId: 'letters', generation: 4 }
      let active = true
      let accept = false
      window.confirm = () => accept
      const store = make(scope, () => active)
      const data = (value: string) => '# Sophia | Partial sample of the loaded graphs | 1 statements | opened 2026-12-20\n<urn:a> <urn:b> "' + value + '" <urn:c> .\n'
      const expectRejection = async (p: Promise<unknown>) => {
        try { await p } catch { return true }
        return false
      }
      const checks: Record<string, boolean> = {}
      checks.empty = !await store.read()
      const firstCancel = !await store.keep(data('one'), 1) && !await store.read()
      accept = true
      checks.saved = await store.keep(data('one'), 1)
      const old = (await store.read())!
      accept = false
      checks.cancel = firstCancel && !await store.keep(data('two'), 1) && (await store.read())?.checksum === old.checksum
      accept = true
      checks.sample = old.data === data('one') && old.count === 1
      for (const [key, value] of Object.entries({ account: 'user:B', owner: 'A,"a', graphId: 'other', generation: 5 })) {
        checks[key] = !await make({ ...scope, [key]: value }, () => true).read()
      }
      active = false
      checks.closed = await expectRejection(store.read()) && await expectRejection(store.remove(old)) &&
        await expectRejection(store.keep(data('two'), 1))
      active = true
      checks.expired = await expectRejection(make(scope, () => false).read())
      const second = make(scope, () => active)
      await second.keep(data('another'), 1)
      checks.race = await expectRejection(store.remove(old)) && (await store.read())!.data === data('another')
      checks.limit = await expectRejection(store.keep(data('not stored'), 120_001))
      checks.malformed = await expectRejection(store.keep('<bad>', 1))
      const current = (await second.read())!
      checks.retained = current.data === data('another')
      const request = indexedDB.open('sophia-explorer-selections')
      await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('selections', 'readwrite')
          tx.objectStore('selections').put({ ...current, data: data('modified') }, current.key)
          tx.oncomplete = () => { db.close(); resolve() }
          tx.onabort = () => reject(tx.error)
        }
        request.onerror = () => reject(request.error)
      })
      checks.damaged = await expectRejection(store.read())
      await store.keep(data('repaired'), 1)
      const final = (await store.read())!
      checks.replaced = final.data === data('repaired')
      await second.remove(final)
      checks.removed = !await store.read()
      return checks
    })
    for (const [name, ok] of Object.entries(passed)) assert(ok, name)
    assert.deepEqual(errors, [])
    console.log(engine.name(), Object.keys(passed).length, 'selection checks passed')
  } finally { await browser.close() }
}
