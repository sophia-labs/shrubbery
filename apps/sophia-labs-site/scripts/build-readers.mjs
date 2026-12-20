/** Publish only the guest entry point and the three named archive members. */
import { execFileSync } from 'node:child_process'
import { pack } from './reader/package.mjs'
import { mkdtemp, readFile, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const site = fileURLToPath(new URL('../', import.meta.url))
const build = resolve(site, 'scripts/reader/build.mjs')
const reader = resolve(site, 'dist/try')
const scratch = await mkdtemp(resolve(tmpdir(), 'sophia-reader-'))
const engine = process.env.GARDEND_BROWSER_DIR
const args = engine ? ['--gardend', resolve(engine)] : []
try {
  execFileSync(process.execPath, [build, '--out', reader, ...args], { stdio: 'inherit' })
  const nested = await readFile(resolve(reader, '_headers'), 'utf8')
  const headers = await readFile(resolve(site, 'dist/_headers'), 'utf8')
  const rules = headers.split('/try/*\n')[1]?.split('\n\n')[0].split('\n')
  for (const line of nested.trim().split('\n').slice(1)) {
    if (line.includes('X-Content-Type-Options: nosniff') && headers.includes(line)) continue
    if (!rules?.includes(line)) throw Error('Check the /try/* response header in public/_headers. Expected ' + line.trim())
  }
  await unlink(resolve(reader, '_headers'))
  execFileSync(process.execPath, [build, '--file', '--out', scratch, ...args], { stdio: 'inherit' })
  await pack(resolve(site, 'dist'), scratch)
} finally {
  await rm(scratch, { recursive: true, force: true })
}
