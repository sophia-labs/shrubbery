/**
 * sync-install.ts — copy install.sh from a sophia-mcp checkout and re-pin it.
 *
 *   pnpm sync:install <sophia-mcp checkout>
 *
 * Copies <checkout>/scripts/install.sh to public/install.sh byte for byte and
 * writes its sha256 and the checkout's last commit touching it into
 * install-source.json.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PIN_FILE, SCRIPT_FILE, readPin, sha256 } from './install-script.ts'

const dir = process.argv[2]
if (!dir) {
  console.error('usage: pnpm sync:install <sophia-mcp checkout>')
  process.exit(2)
}
const checkout = resolve(dir)
const pin = readPin()
const source = join(checkout, pin.path)
copyFileSync(source, SCRIPT_FILE)
const commit = execFileSync('git', ['-C', checkout, 'log', '-1', '--format=%H', '--', pin.path], { encoding: 'utf8' }).trim()
const next = { ...JSON.parse(readFileSync(PIN_FILE, 'utf8')), commit, sha256: sha256(readFileSync(SCRIPT_FILE)) }
writeFileSync(PIN_FILE, `${JSON.stringify(next, null, 2)}\n`)
console.log(`install.sh ${next.sha256} from ${pin.path} at ${commit}`)
