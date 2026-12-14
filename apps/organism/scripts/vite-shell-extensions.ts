/**
 * vite-shell-extensions.ts — compiles a build's shell extensions in
 * (src/cell/shell-extensions.ts says what an extension may register).
 *
 * `SHRUBBERY_EXTENSIONS` is a comma-separated list of absolute directories, each
 * holding a `shrubbery-extension.mjs` descriptor:
 *
 *   export default {
 *     entry: './src/index.ts',   // the module that exports register(host), relative to the directory
 *     vite: { resolve: { alias: { … }, dedupe: [ … ] } },   // optional: merged into this build's config
 *   }
 *
 * The descriptor runs in Node at build time, so it may read the environment (a
 * path to assets the extension does not vendor, say). An extension imports
 * packages by name as Shrubbery's runtime package would, or else as one of the
 * `@shrubbery/*` packages the runtime depends on would (the editor kernel holds
 * @tiptap/pm, say): lit, yjs, TipTap and `@shrubbery/*` resolve to the very
 * copies the shell uses, never to anything in the extension's directory, so a
 * TipTap extension it builds is one the shell's editor accepts.
 *
 * `virtual:shrubbery-shell-extensions` imports each entry statically and exports
 * the module namespaces, in the order the list names them. Unset, the list is
 * empty and the build is exactly the build without this plugin.
 */

import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type Plugin, searchForWorkspaceRoot, type UserConfig } from 'vite'

const VIRTUAL_ID = 'virtual:shrubbery-shell-extensions'
const RESOLVED_ID = `\0${VIRTUAL_ID}`
const DESCRIPTOR = 'shrubbery-extension.mjs'

/** An extension's bare imports resolve as if this package (or a `@shrubbery/*` package it depends on) imported them. */
const ANCHOR_PACKAGE = '@shrubbery/runtime'
const isBare = (id: string) => !/^(\.{1,2}\/|\/|\0|[a-zA-Z]:)/.test(id) && !id.startsWith('virtual:')

export interface ShellExtensionDescriptor {
  readonly entry: string
  readonly vite?: UserConfig
}

export interface ResolvedShellExtension {
  readonly dir: string
  readonly entry: string
  readonly vite: UserConfig
}

/** The directories `SHRUBBERY_EXTENSIONS` names; each must be absolute and hold a descriptor. */
export function shellExtensionDirs(value: string | undefined): string[] {
  const dirs = (value ?? '').split(',').map(part => part.trim()).filter(Boolean)
  for (const dir of dirs) {
    if (!isAbsolute(dir)) throw new Error(`SHRUBBERY_EXTENSIONS: "${dir}" is not an absolute path`)
    if (!existsSync(join(dir, DESCRIPTOR))) throw new Error(`SHRUBBERY_EXTENSIONS: ${dir} has no ${DESCRIPTOR}`)
  }
  return dirs
}

export async function loadShellExtension(dir: string): Promise<ResolvedShellExtension> {
  // Real paths: the importers Vite hands resolveId are real paths, and they are matched against this.
  dir = realpathSync(dir)
  const module = await import(pathToFileURL(join(dir, DESCRIPTOR)).href) as { default?: ShellExtensionDescriptor }
  const descriptor = module.default
  if (!descriptor || typeof descriptor.entry !== 'string')
    throw new Error(`${join(dir, DESCRIPTOR)} must export default { entry }`)
  const entry = resolve(dir, descriptor.entry)
  if (!existsSync(entry)) throw new Error(`${join(dir, DESCRIPTOR)}: entry ${entry} does not exist`)
  return { dir, entry, vite: descriptor.vite ?? {} }
}

/** The directory holding the package.json of the package `file` belongs to. */
function packageDir(file: string): string {
  let dir = dirname(file)
  while (!existsSync(join(dir, 'package.json')) && dirname(dir) !== dir) dir = dirname(dir)
  return dir
}

/** Where an extension's bare imports are resolved from: the anchor package, then its `@shrubbery/*` dependencies. */
export function anchorImporters(anchorFile: string): string[] {
  const dir = packageDir(anchorFile)
  const shrubbery = join(dir, 'node_modules', '@shrubbery')
  const dependencies = existsSync(shrubbery) ? readdirSync(shrubbery).sort().map(name => join(shrubbery, name, 'package.json')) : []
  return [join(dir, 'package.json'), ...dependencies]
}

/** The virtual module's source: one static import per extension, in order. */
export function shellExtensionsModule(extensions: readonly Pick<ResolvedShellExtension, 'entry'>[]): string {
  const imports = extensions.map((extension, index) => `import * as extension${index} from ${JSON.stringify(extension.entry)}`)
  return [...imports, `export default [${extensions.map((_, index) => `extension${index}`).join(', ')}]`, ''].join('\n')
}

export function shellExtensions(env: NodeJS.ProcessEnv = process.env): Plugin {
  let extensions: ResolvedShellExtension[] = []
  let root = process.cwd()
  let importers: Promise<string[]> | null = null
  return {
    name: 'shrubbery-shell-extensions',
    enforce: 'pre',
    async config() {
      extensions = await Promise.all(shellExtensionDirs(env.SHRUBBERY_EXTENSIONS).map(loadShellExtension))
      if (!extensions.length) return {}
      const fragments = extensions.map(extension => extension.vite)
      return {
        resolve: {
          dedupe: fragments.flatMap(fragment => fragment.resolve?.dedupe ?? []),
          alias: fragments.flatMap(fragment => {
            const alias = fragment.resolve?.alias
            if (!alias) return []
            return Array.isArray(alias)
              ? alias
              : Object.entries(alias as Record<string, string>).map(([find, replacement]) => ({ find, replacement }))
          }),
        },
        // Setting `allow` replaces Vite's default, so the workspace root stays on the list.
        server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), ...extensions.map(extension => extension.dir)] } },
      }
    },
    configResolved(config) {
      root = config.root
    },
    async resolveId(id, importer, options) {
      if (id === VIRTUAL_ID) return RESOLVED_ID
      if (!importer || !isBare(id) || !extensions.some(extension => importer.startsWith(`${extension.dir}${sep}`))) return null
      importers ??= this.resolve(ANCHOR_PACKAGE, join(root, 'index.html'), { skipSelf: true }).then(found => {
        if (!found) throw new Error(`Shell extensions: ${ANCHOR_PACKAGE} does not resolve from ${root}`)
        return anchorImporters(found.id)
      })
      for (const from of await importers) {
        const found = await this.resolve(id, from, { ...options, skipSelf: true })
        if (found) return found
      }
      return null
    },
    load(id) {
      return id === RESOLVED_ID ? shellExtensionsModule(extensions) : null
    },
  }
}
