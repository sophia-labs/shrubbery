/**
 * postbuild.ts — after `vite build`: prove what dist/ serves.
 *
 * Refuses a dist/install.sh that is not byte for byte public/install.sh (and
 * so the pinned sophia-mcp script), checks the tools page carries the install
 * command and the script's sha256 as text, then prints every file with its
 * size.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { installCommand, resolveConfig } from '../src/config.ts'
import { escapeHtml } from '../src/page.ts'
import { APP_DIR, SCRIPT_FILE, checkInstallScript } from './install-script.ts'

const DIST = join(APP_DIR, 'dist')
const script = checkInstallScript()
if (!readFileSync(join(DIST, 'install.sh')).equals(readFileSync(SCRIPT_FILE))) throw new Error('dist/install.sh is not byte-identical to public/install.sh')

const config = resolveConfig(JSON.parse(readFileSync(join(APP_DIR, 'site.config.json'), 'utf8')), process.env)
const html = readFileSync(join(DIST, 'tools/index.html'), 'utf8')
for (const needle of [escapeHtml(installCommand(config)), script.sha256]) {
  if (!html.includes(needle)) throw new Error(`dist/tools/index.html does not carry ${needle}`)
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}
const files = walk(DIST).sort()
let total = 0
for (const file of files) {
  const size = statSync(file).size
  total += size
  console.log(`${String(size).padStart(9)}  ${relative(DIST, file)}`)
}
console.log(`${String(total).padStart(9)}  total, ${files.length} files`)
console.log(`install command: ${installCommand(config)}`)
console.log(`install.sh sha256 ${script.sha256} (${script.bytes} bytes), byte-identical to the pin`)
