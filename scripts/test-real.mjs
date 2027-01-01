#!/usr/bin/env node
// test-real.mjs — `pnpm test:real`: the suites that need a REAL gardend, in a real browser, in one command.
//
//   pnpm test:real                    # the real-gardend suites, Chromium and WebKit
//   pnpm test:real --engine webkit    # one engine
//   pnpm test:real --only find        # suites whose name contains "find"
//   pnpm test:real --list             # what would run
//   pnpm test:real --integration      # also the vitest *.integration suites that spawn a real gardend (not green yet)
//   pnpm test:real --all              # also the long existing browser harnesses (test:browser, test:browser-verified)
//   pnpm test:real --no-install       # skip the Playwright browser check
//
// Which gardend: the first that exists of
//   1. GARDEN_BIN                       a gardend you built or downloaded
//   2. the prebuilt for the pinned sha  scripts/gardend.pin (one line: a full commit sha of sophia-labs/gardend), or
//                                       GARDEND_REV; with neither, the newest prebuilt on the `main-latest` prerelease.
//                                       Fetched once into .gardend-cache/ (gitignored). GitHub builds one for every
//                                       commit on gardend's main (gardend-<sha>-<target>).
//   3. a sibling build                  ../gardend (or ../garden) /src-tauri/target/release/examples/gardend
// No Rust toolchain is needed for 2. Each suite starts its own gardend on a scratch profile and a random port, and
// removes it afterwards. Nothing here touches ~/sophia or a gardend you already have running.
//
// No mocks: every suite here drives the real binary. A missing gardend is an error with the way to get one, never a skip.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(ROOT, '.gardend-cache')
const GARDEND_REPO = 'sophia-labs/gardend'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const engines = (() => {
  const wanted = option('--engine') ?? 'both'
  if (wanted === 'both') return ['chromium', 'webkit']
  if (wanted === 'chromium' || wanted === 'webkit') return [wanted]
  throw new Error('--engine must be chromium, webkit or both')
})()

// A suite is a package script that reads SHRUBBERY_BROWSER_ENGINE (or runs one engine only).
const SUITES = [
  { name: 'editor-arrow-across-blocks', filter: '@shrubbery/organism', script: 'test:editor-arrow-across-blocks', engines: ['chromium', 'webkit'] },
  { name: 'explorer', filter: '@shrubbery/organism', script: 'test:explorer', engines: ['chromium', 'webkit'] },
  // The Reader in a window of its own, at the sizes of an iPad and with touch; and the same behind the hosted sign-in.
  { name: 'reader-room', filter: '@shrubbery/organism', script: 'test:reader-room', engines: ['chromium', 'webkit'] },
  // The Reader in a pane of the app: every kind of file from Files, and documents in the editor's place.
  { name: 'reader-in-app', filter: '@shrubbery/organism', script: 'test:reader-in-app', engines: ['chromium', 'webkit'] },
  { name: 'reader-room-hosted', filter: '@shrubbery/organism', script: 'test:reader-room-hosted', engines: ['chromium', 'webkit'] },
  { name: 'night-plates', filter: '@shrubbery/organism', script: 'test:night-plates', engines: ['chromium', 'webkit'] },
  { name: 'appearance', filter: '@shrubbery/organism', script: 'test:appearance', engines: ['chromium', 'webkit'] },
  { name: 'painted-contrast', filter: '@shrubbery/organism', script: 'test:painted-contrast', engines: ['chromium'] },
  { name: 'editor-find', filter: '@shrubbery/organism', script: 'test:editor-find', engines: ['chromium', 'webkit'] },
  { name: 'whiteboard-drop-persist', filter: '@shrubbery/organism', script: 'test:whiteboard-drop-persist', engines: ['chromium', 'webkit'] },
  { name: 'value-gutter-zone', filter: '@shrubbery/organism', script: 'test:value-gutter-zone', engines: ['chromium', 'webkit'] },
  { name: 'value-gutter-renew', filter: '@shrubbery/organism', script: 'test:value-gutter-renew', engines: ['chromium', 'webkit'] },
  // The dev server sends no CSP, so the app's own is checked twice: the style policy on the dev server, and the
  // built SPA served with the whole policy in apps/organism/scripts/strict-policy.txt.
  { name: 'app-csp-styles', filter: '@shrubbery/organism', script: 'test:app-csp-styles', engines: ['chromium', 'webkit'] },
  { name: 'files-after-workflow', filter: '@shrubbery/organism', script: 'test:files-after-workflow-gardend', engines: ['chromium'] },
  // The tree is the cell's workspace: writes made elsewhere show without a reload, on a graph past source_pull's
  // capacity too, and a reload never draws an older tree after a newer one (Sophia.app, `drama`, 2026-12-09).
  { name: 'sidebar-truth', filter: '@shrubbery/organism', script: 'test:sidebar-truth', engines: ['chromium', 'webkit'] },
  // The row marked as open is what is open, however it was opened; rows selected on purpose stay selected.
  { name: 'sidebar-marks', filter: '@shrubbery/organism', script: 'test:sidebar-marks-gardend', engines: ['chromium', 'webkit'] },
  // What an id is, what it is called and where it sits, known with the sidebar closed and on a page that has none.
  { name: 'graph-index', filter: '@shrubbery/organism', script: 'test:graph-index-gardend', engines: ['chromium', 'webkit'] },
  // cloud-4: a real browser's sockets sleep with a hidden tab and take the door's bearer subprotocol.
  { name: 'hosted-sleep', filter: '@shrubbery/organism', script: 'test:hosted-sleep', engines: ['chromium', 'webkit'] },
  // Tags are read from what gardend stores (no browser engine of its own: vitest against a spawned cell).
  { name: 'tags', filter: '@shrubbery/organism', script: 'test:tags-gardend', engines: ['chromium'] },
  // An outbox a mixed push had stuck, images pasted, dropped and older than a day, and Sophia.app's right-click menu.
  { name: 'page-menu-images', filter: '@shrubbery/organism', script: 'test:page-menu-images-gardend', engines: ['chromium', 'webkit'] },
  // What Version history is built on, and then the leaf itself, alone at an address with no shell around it.
  { name: 'document-history', filter: '@shrubbery/organism', script: 'test:history-gardend', engines: ['chromium'] },
  { name: 'leaf', filter: '@shrubbery/organism', script: 'test:leaf-gardend', engines: ['chromium', 'webkit'] },
  { name: 'leaf-built', filter: '@shrubbery/organism', script: 'test:leaf-built', engines: ['chromium', 'webkit'] },
  // A Sophia with Sophia Compute, and one without: where /choreograph leads, and what Run and Runs say while it is off.
  { name: 'self-host-routes', filter: '@shrubbery/organism', script: 'test:self-host-routes', engines: ['chromium', 'webkit'] },
  // Settings, Services: real small services turned on and off, across a restart of gardend, and a member who may not.
  { name: 'settings-services', filter: '@shrubbery/organism', script: 'test:settings-services', engines: ['chromium', 'webkit'] },
  // What only the old Garden desktop app could do: the example graph, the model keys, its chats.
  { name: 'one-app', filter: '@shrubbery/organism', script: 'test:one-app', engines: ['chromium', 'webkit'] },
  // The address says which app and which document: a reload stays, Back returns, a copied link opens the same.
  { name: 'app-address', filter: '@shrubbery/organism', script: 'test:app-address', engines: ['chromium', 'webkit'] },
  // The vocabularies: a graph's own beside the built-in ones, as a page and beside a document.
  { name: 'emporium', filter: '@shrubbery/organism', script: 'test:emporium', engines: ['chromium', 'webkit'] },
  { name: 'shell-extensions', filter: '@shrubbery/organism', script: 'test:shell-extensions', engines: ['chromium', 'webkit'] },
  // Opening Koch writes nothing; the first run writes the course, the learner and itself; an older Koch's runs are shown.
  // The same steps on Koch's own page and on its page in Sophia.
  { name: 'koch-page', filter: '@shrubbery/koch', script: 'test:browser', engines: ['chromium', 'webkit'] },
  { name: 'koch', filter: '@shrubbery/organism', script: 'test:koch', engines: ['chromium', 'webkit'] },
  // The same leaf as the app docks it beside a document, by each way a person can ask for Version history.
  { name: 'history-docked', filter: '@shrubbery/organism', script: 'test:history-docked-gardend', engines: ['chromium', 'webkit'] },
  // The wires of a document as the engine has them, and the panel that shows them: in the app, and alone.
  { name: 'document-wires', filter: '@shrubbery/organism', script: 'test:wires-gardend', engines: ['chromium'] },
  { name: 'wires-leaf', filter: '@shrubbery/organism', script: 'test:wires-leaf-gardend', engines: ['chromium', 'webkit'] },
  // The comments of a document as its room has them, and the panel that shows them: in the app, and alone.
  { name: 'document-comments', filter: '@shrubbery/organism', script: 'test:comments-gardend', engines: ['chromium'] },
  { name: 'comments-leaf', filter: '@shrubbery/organism', script: 'test:comments-leaf-gardend', engines: ['chromium', 'webkit'] },
  // The headings of a document as its room has them, and the panel that shows them: in the app, elsewhere in it, and alone.
  { name: 'document-outline', filter: '@shrubbery/organism', script: 'test:outline-gardend', engines: ['chromium'] },
  { name: 'outline-leaf', filter: '@shrubbery/organism', script: 'test:outline-leaf-gardend', engines: ['chromium', 'webkit'] },
  // What is selected, or the open document: in the app's right panel, where it takes turns with the chat, and alone.
  { name: 'inspector-leaf', filter: '@shrubbery/organism', script: 'test:inspector-leaf-gardend', engines: ['chromium', 'webkit'] },
  // Deleting the board on screen takes it off the screen.
  { name: 'board-delete', filter: '@shrubbery/organism', script: 'test:board-delete-gardend', engines: ['chromium', 'webkit'] },
  // Citing, reading and copying from a Zotero source, and every way Zotero can be out of reach.
  { name: 'zotero', filter: '@shrubbery/organism', script: 'test:zotero-gardend', engines: ['chromium', 'webkit'] },
  // And docked: beside the document and under the right panel, which must not disturb the editor or the chat.
  { name: 'companions', filter: '@shrubbery/organism', script: 'test:companions-gardend', engines: ['chromium', 'webkit'] },
  // Export graph and Import graph in Settings. The engine from before the archive is checked when
  // GARDEN_BIN_BEFORE_ARCHIVE names one; the suite's last line says whether it was.
  { name: 'settings-graph-archive', filter: '@shrubbery/organism', script: 'test:settings-graph-archive', engines: ['chromium'] },
  { name: 'app-csp-built', filter: '@shrubbery/organism', script: 'test:app-csp-built', engines: ['webkit', 'chromium'] },
]
const ALL_SUITES = [
  { name: 'organism-browser', filter: '@shrubbery/organism', script: 'test:browser', engines: ['chromium'] },
  { name: 'organism-browser-verified', filter: '@shrubbery/organism', script: 'test:browser-verified', engines: ['chromium'] },
  { name: 'hoja-browser', filter: '@shrubbery/hoja-app', script: 'test:browser', engines: ['chromium'] },
]
// The vitest suites that spawn a real gardend (the *.integration.test.ts files).
const INTEGRATION = { name: 'integration', command: ['pnpm', ['-r', '--no-bail', 'exec', 'node', '../../scripts/vitest-if-present.mjs', 'run', 'integration.test', '--passWithNoTests']] }

const selected = (flag('--all') ? [...SUITES, ...ALL_SUITES] : SUITES).filter((s) => {
  const only = option('--only')
  return !only || s.name.includes(only)
})
const plan = []
// The vitest integration suites are opt-in (--integration) until they are green: several still need files that are not in
// this repository (the VRM avatar fixtures) or a newer gardend. See plans/release-queue.md.
if (flag('--integration') && (!option('--only') || INTEGRATION.name.includes(option('--only')))) plan.push({ ...INTEGRATION, engine: null })
for (const suite of selected) for (const engine of engines) if (suite.engines.includes(engine)) plan.push({ ...suite, engine })

// A recursive filtered pnpm command may exit successfully without running
// anything when the package script is absent. Validate each requested suite.
const packages = new Map()
for (const item of readdirSync(join(ROOT, 'apps'))) {
  const manifest = join(ROOT, 'apps', item, 'package.json')
  if (!existsSync(manifest)) continue
  const { name, scripts } = JSON.parse(readFileSync(manifest, 'utf8'))
  packages.set(name, scripts)
}
for (const suite of selected) {
  if (!packages.get(suite.filter)?.[suite.script]) throw Error(`Missing command ${suite.filter} ${suite.script}`)
}

if (flag('--list')) {
  for (const p of plan) console.log(`${p.name}${p.engine ? ` (${p.engine})` : ''}`)
  process.exit(0)
}

// ---- the gardend binary ----------------------------------------------------------------------------------------------

function targetTriple() {
  const { platform, arch } = process
  if (platform === 'darwin' && arch === 'arm64') return 'aarch64-apple-darwin'
  if (platform === 'darwin' && arch === 'x64') return 'x86_64-apple-darwin'
  if (platform === 'linux' && arch === 'x64') return 'x86_64-unknown-linux-gnu'
  return null
}

function pinnedRev() {
  if (process.env.GARDEND_REV) return process.env.GARDEND_REV.trim()
  const pin = join(ROOT, 'scripts', 'gardend.pin')
  if (!existsSync(pin)) return null
  const line = readFileSync(pin, 'utf8').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'))
  return line || null
}

async function fetchPrebuilt() {
  const target = targetTriple()
  if (!target) return null
  const rev = pinnedRev()
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'shrubbery-test-real' }
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN
  if (token) headers.authorization = `Bearer ${token}`
  const res = await fetch(`https://api.github.com/repos/${GARDEND_REPO}/releases/tags/main-latest`, { headers })
  if (!res.ok) throw new Error(`could not list the main-latest prebuilts (HTTP ${res.status})`)
  const release = await res.json()
  const assets = (release.assets ?? []).filter((a) => a.name.endsWith(`-${target}`) && a.name.startsWith('gardend-'))
  const asset = rev
    ? assets.find((a) => a.name === `gardend-${rev}-${target}`)
    : assets.sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  if (!asset) {
    throw new Error(rev
      ? `no prebuilt gardend-${rev}-${target} on ${GARDEND_REPO} main-latest (it keeps the newest few dozen; bump scripts/gardend.pin)`
      : `no prebuilt gardend for ${target} on ${GARDEND_REPO} main-latest`)
  }
  const dest = join(CACHE, asset.name)
  if (existsSync(dest)) return dest
  mkdirSync(CACHE, { recursive: true })
  console.log(`[test:real] fetching ${asset.name} (${Math.round(asset.size / 1e6)} MB)`)
  const dl = await fetch(asset.browser_download_url, { headers: { 'user-agent': headers['user-agent'] } })
  if (!dl.ok) throw new Error(`download failed (HTTP ${dl.status})`)
  const tmp = `${dest}.part`
  writeFileSync(tmp, Buffer.from(await dl.arrayBuffer()))
  chmodSync(tmp, 0o755)
  renameSync(tmp, dest)
  return dest
}

async function resolveGardend() {
  if (process.env.GARDEN_BIN) {
    if (!existsSync(process.env.GARDEN_BIN)) throw new Error(`GARDEN_BIN does not exist: ${process.env.GARDEN_BIN}`)
    return process.env.GARDEN_BIN
  }
  let fetchError = null
  try {
    const fetched = await fetchPrebuilt()
    if (fetched) return fetched
  } catch (error) {
    fetchError = error
  }
  for (const sibling of ['gardend', 'garden']) {
    const candidate = resolve(ROOT, '..', sibling, 'src-tauri/target/release/examples/gardend')
    if (existsSync(candidate)) return candidate
  }
  throw new Error([
    `no gardend to test against${fetchError ? ` (${fetchError.message})` : ''}.`,
    'Any one of these fixes it:',
    '  - set GARDEN_BIN=/path/to/gardend',
    `  - let this script fetch the prebuilt (needs network access to github.com/${GARDEND_REPO})`,
    '  - build it beside this checkout: git clone git@github.com:sophia-labs/gardend.git ../gardend, then in ../gardend:',
    '      cargo build --release --manifest-path src-tauri/Cargo.toml --no-default-features --features headless --example gardend',
    '    (or use the local build service described in gardend\'s CONTRIBUTING.md, which keeps a warm cargo cache)',
  ].join('\n'))
}

// ---- run -------------------------------------------------------------------------------------------------------------

function run(command, commandArgs, env = {}) {
  const started = Date.now()
  const result = spawnSync(command, commandArgs, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } })
  return { ok: result.status === 0, seconds: Math.round((Date.now() - started) / 1000) }
}

const bin = await resolveGardend().catch((error) => {
  console.error(`[test:real] ${error.message}`)
  process.exit(2)
})
const version = spawnSync(bin, ['--version'], { encoding: 'utf8' })
console.log(`[test:real] gardend: ${bin}${version.status === 0 ? ` (${version.stdout.trim()})` : ''}`)

if (!flag('--no-install')) {
  const needed = [...new Set(plan.flatMap((p) => (p.engine ? [p.engine] : [])))]
  if (needed.length > 0) {
    const install = ['--filter', '@shrubbery/organism', 'exec', 'playwright', 'install', ...(process.env.CI ? ['--with-deps'] : []), ...needed]
    console.log(`[test:real] playwright install ${needed.join(' ')}`)
    if (!run('pnpm', install).ok) {
      console.error('[test:real] could not install the Playwright browsers')
      process.exit(2)
    }
  }
}

const results = []
for (const item of plan) {
  const label = `${item.name}${item.engine ? ` (${item.engine})` : ''}`
  console.log(`\n[test:real] ---- ${label}`)
  const env = { GARDEN_BIN: bin, ...(item.engine ? { SHRUBBERY_BROWSER_ENGINE: item.engine } : {}) }
  const outcome = item.command
    ? run(item.command[0], item.command[1], env)
    : run('pnpm', ['--filter', item.filter, 'run', item.script], env)
  results.push({ label, ...outcome })
}

console.log('\n[test:real] summary')
for (const r of results) console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.label}  ${r.seconds}s`)
const failed = results.filter((r) => !r.ok)
console.log(`[test:real] ${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length === 0 ? 0 : 1)
