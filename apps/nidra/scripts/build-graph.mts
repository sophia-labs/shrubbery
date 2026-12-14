/**
 * build-graph.mts — write the `nidra-site` graph's fossils into public/graph/.
 *
 *   pnpm --filter @shrubbery/nidra graph            # write them
 *   pnpm --filter @shrubbery/nidra graph --check    # fail if the committed files are not what the source gives
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DATA_FOSSIL, UX_FOSSIL, dataFossil, uxFossil } from '../src/fossils.ts'

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const check = process.argv.includes('--check')
let stale = 0
for (const [file, text] of [[DATA_FOSSIL, dataFossil()], [UX_FOSSIL, uxFossil()]] as const) {
  const path = join(PUBLIC, file)
  if (check) {
    const have = existsSync(path) ? readFileSync(path, 'utf8') : ''
    if (have !== text) {
      console.error(`${file} is not what src/content.ts and src/layout.ts give: run \`pnpm --filter @shrubbery/nidra graph\``)
      stale++
    }
    continue
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  console.log(`${file}: ${text.split('\n').filter((l) => l && !l.startsWith('#')).length} triples`)
}
if (stale) process.exit(1)
