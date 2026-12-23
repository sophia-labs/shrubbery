/**
 * leaf-shot.mts: a picture of a leaf, and beside it what the page says.
 *   pnpm -C apps/organism leaf:shot history-diff [more scenes]    (none: every scene)
 *   pnpm -C apps/organism leaf:shot --url http://127.0.0.1:5360/leaf.html?... [--width 480] [--height 720]
 *   --out <dir>, default a folder in the system's temporary directory
 * A named scene starts its own engine and server. `--url` uses the one running there.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { LEAF_SCENES, type LeafScene } from './leaf-scenes.mjs'
import { openScene, pageText, startLeafServer, type LeafServer } from './leaf-server.mjs'

const { values, positionals } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    url: { type: 'string' },
    width: { type: 'string', default: '900' },
    height: { type: 'string', default: '720' },
    out: { type: 'string', default: join(tmpdir(), 'leaf-shots') },
  },
})
// pnpm runs this in the app's folder; a relative path is about where the person is.
const out = resolve(process.env.INIT_CWD ?? '.', values.out)

function named(name: string): LeafScene {
  const scene = LEAF_SCENES.find((candidate) => candidate.name === name)
  if (!scene) throw new Error(`There is no scene “${name}”. There is ${LEAF_SCENES.map((candidate) => candidate.name).join(', ')}.`)
  return scene
}

const scenes: readonly LeafScene[] = values.url
  ? [{ name: positionals[0] ?? 'leaf', about: '', url: values.url, width: Number(values.width), height: Number(values.height), settles: 'ready' }]
  : positionals.length > 0 ? positionals.map(named) : LEAF_SCENES

mkdirSync(out, { recursive: true })
let server: LeafServer | null = null
const browser = await chromium.launch()
try {
  if (!values.url) server = await startLeafServer()
  for (const scene of scenes) {
    const { page, errors } = await openScene(browser, server?.origin ?? values.url!, scene)
    await page.waitForLoadState('networkidle')
    const picture = join(out, `${scene.name}.png`)
    await page.screenshot({ path: picture, animations: 'disabled', caret: 'hide' })
    const said = await page.evaluate('({ header: window.__leaf?.header ?? null, commands: window.__leaf?.commands() ?? [], state: document.body.dataset.leaf })')
    writeFileSync(join(out, `${scene.name}.json`), `${JSON.stringify({ url: scene.url, ...said as object, errors, text: await pageText(page) }, null, 2)}\n`)
    console.log(picture)
    await page.context().close()
  }
} finally {
  await browser.close()
  await server?.close()
}
process.exit(0)
