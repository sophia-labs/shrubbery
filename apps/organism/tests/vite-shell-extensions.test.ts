import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, UserConfig } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  loadShellExtension,
  shellExtensionDirs,
  shellExtensions,
  shellExtensionsModule,
} from '../scripts/vite-shell-extensions.js'

// Under this app, not the system temp dir: vitest loads modules only from the dev server's allowed roots.
const FIXTURES = join(process.cwd(), 'node_modules', '.cache', 'shell-extension-tests')
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function extensionDir(descriptor: string, entry = 'src/index.ts'): string {
  mkdirSync(FIXTURES, { recursive: true })
  const dir = mkdtempSync(join(FIXTURES, 'extension-'))
  made.push(dir)
  mkdirSync(join(dir, 'src'), { recursive: true })
  writeFileSync(join(dir, entry), 'export function register() {}\n')
  writeFileSync(join(dir, 'shrubbery-extension.mjs'), descriptor)
  return dir
}

type Hook = (...args: unknown[]) => unknown
const hook = (plugin: Plugin, name: 'config' | 'resolveId' | 'load') => plugin[name] as unknown as Hook

describe('vite-shell-extensions', () => {
  it('names nothing when SHRUBBERY_EXTENSIONS is unset, and the module exports an empty list', async () => {
    const plugin = shellExtensions({})
    expect(await hook(plugin, 'config')()).toEqual({})
    expect(hook(plugin, 'resolveId')('virtual:shrubbery-shell-extensions')).toBe('\0virtual:shrubbery-shell-extensions')
    expect(hook(plugin, 'load')('\0virtual:shrubbery-shell-extensions')).toBe('export default []\n')
  })

  it('refuses a relative path and a directory without a descriptor', () => {
    expect(() => shellExtensionDirs('relative/dir')).toThrow(/not an absolute path/)
    mkdirSync(FIXTURES, { recursive: true })
    const empty = mkdtempSync(join(FIXTURES, 'empty-'))
    made.push(empty)
    expect(() => shellExtensionDirs(empty)).toThrow(/has no shrubbery-extension\.mjs/)
  })

  it('refuses a descriptor whose entry is missing', async () => {
    const dir = extensionDir("export default { entry: './src/absent.ts' }\n")
    await expect(loadShellExtension(dir)).rejects.toThrow(/does not exist/)
  })

  it('imports each entry statically, in order', () => {
    expect(shellExtensionsModule([{ entry: '/a/index.ts' }, { entry: '/b/index.ts' }])).toBe(
      'import * as extension0 from "/a/index.ts"\nimport * as extension1 from "/b/index.ts"\nexport default [extension0, extension1]\n',
    )
  })

  it('merges each descriptor into the build: shared packages deduped, aliases kept, its directory served', async () => {
    const one = extensionDir(
      "export default { entry: './src/index.ts', vite: { resolve: { alias: { '@machine': '/opt/machine' }, dedupe: ['codemirror'] } } }\n",
    )
    const two = extensionDir("export default { entry: './src/index.ts' }\n")
    const plugin = shellExtensions({ SHRUBBERY_EXTENSIONS: `${one}, ${two}` })
    const config = (await hook(plugin, 'config')()) as UserConfig
    expect(config.resolve?.dedupe).toEqual(expect.arrayContaining(['lit', 'yjs', '@tiptap/pm', 'codemirror']))
    expect(config.resolve?.alias).toEqual([{ find: '@machine', replacement: '/opt/machine' }])
    expect(config.server?.fs?.allow).toEqual(expect.arrayContaining([one, two]))
    expect(hook(plugin, 'load')('\0virtual:shrubbery-shell-extensions')).toBe(
      `import * as extension0 from ${JSON.stringify(join(one, 'src/index.ts'))}\nimport * as extension1 from ${JSON.stringify(join(two, 'src/index.ts'))}\nexport default [extension0, extension1]\n`,
    )
  })
})
