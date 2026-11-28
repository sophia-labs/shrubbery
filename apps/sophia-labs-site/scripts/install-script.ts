/**
 * install-script.ts — the install script the page serves, and its checks.
 *
 * public/install.sh is a byte-identical copy of sophia-mcp's
 * scripts/install.sh. `checkInstallScript` refuses (throws) when:
 *   - its sha256 differs from the pin in install-source.json, or
 *   - SOPHIA_MCP_DIR is set and its scripts/install.sh differs byte for byte.
 * The build (vite.config.ts) and the tests both call it, so neither can pass
 * with a script that is not the one the pin names.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { InstallScript } from '../src/page.ts'

export const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SCRIPT_FILE = join(APP_DIR, 'public', 'install.sh')
export const PIN_FILE = join(APP_DIR, 'install-source.json')

export interface InstallPin {
  readonly repository: string
  readonly path: string
  readonly commit: string
  readonly sha256: string
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

export function readPin(): InstallPin {
  return JSON.parse(readFileSync(PIN_FILE, 'utf8')) as InstallPin
}

export function checkInstallScript(env: Readonly<Record<string, string | undefined>> = process.env): InstallScript {
  const bytes = readFileSync(SCRIPT_FILE)
  const have = sha256(bytes)
  const pin = readPin()
  if (have !== pin.sha256) {
    throw new Error(`public/install.sh has sha256 ${have}, but install-source.json pins ${pin.sha256} (${pin.repository} ${pin.path} at ${pin.commit}). Run pnpm sync:install <sophia-mcp checkout>.`)
  }
  const upstreamDir = env.SOPHIA_MCP_DIR
  if (upstreamDir) {
    const upstream = join(upstreamDir, pin.path)
    if (!existsSync(upstream)) throw new Error(`SOPHIA_MCP_DIR is set but ${upstream} does not exist`)
    const theirs = readFileSync(upstream)
    if (!theirs.equals(bytes)) {
      throw new Error(`public/install.sh (sha256 ${have}) differs from ${upstream} (sha256 ${sha256(theirs)}). Run pnpm sync:install ${upstreamDir}.`)
    }
  }
  return { path: '/install.sh', sha256: have, bytes: bytes.length }
}
