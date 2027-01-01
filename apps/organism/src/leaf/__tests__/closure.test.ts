import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const app = resolve(here, '../../..')
const packages = resolve(app, '../../packages')

/** The file an import names, or null for something outside this repository's source. */
function locate(specifier: string, from: string): string | null {
  const own = /^@shrubbery\/([^/]+)(\/.+)?$/.exec(specifier)
  if (own) {
    // An app that is built into the shell (Koch) keeps its own place under apps/.
    const root = [packages, resolve(app, '..')].map((place) => resolve(place, own[1]!)).find((place) => existsSync(resolve(place, 'package.json')))
    if (!root) throw new Error(`${specifier} is nowhere in this repository (from ${from})`)
    const { exports } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { exports: Record<string, string> }
    const target = exports[`.${own[2] ?? ''}`]
    if (!target) throw new Error(`${specifier} is not exported (from ${from})`)
    return resolve(root, target)
  }
  if (!specifier.startsWith('.')) return null
  const path = resolve(dirname(from), specifier.replace(/\?.*$/, ''))
  return [path, path.replace(/\.js$/, '.ts'), `${path}.ts`].find((candidate) => existsSync(candidate)) ?? null
}

/** What a file loads: always `static`, and `dynamic` for an `import()`. Types load nothing. */
function importsOf(file: string): { specifier: string; dynamic: boolean }[] {
  const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const found = [...source.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)]
    .filter(([statement]) => !/^\s*(?:import|export)\s*\{\s*(?:type\s+\w+(?:\s+as\s+\w+)?\s*,?\s*)+\}\s*from/.test(statement))
    .map(([, specifier]) => ({ specifier: specifier!, dynamic: false }))
  const dynamic = [...source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map(([, specifier]) => ({ specifier: specifier!, dynamic: true }))
  return [...found, ...dynamic]
}

function closure(entry: string, follow: (from: string, dynamic: boolean) => boolean): Map<string, string> {
  /** Each file, and the one that brought it in. */
  const seen = new Map([[entry, '']])
  for (const file of seen.keys()) {
    if (!file.endsWith('.ts')) continue
    for (const { specifier, dynamic } of importsOf(file)) {
      if (!follow(file, dynamic)) continue
      const target = locate(specifier, file)
      if (target && !seen.has(target)) seen.set(target, file)
    }
  }
  return seen
}

const BARRELS = [
  resolve(app, 'src/main.ts'),
  resolve(packages, 'runtime/src/index.ts'),
  resolve(packages, 'runtime/src/layout/index.ts'),
  resolve(packages, 'components/src/index.ts'),
]
const path = (seen: Map<string, string>, file: string): string[] => {
  const steps = [file]
  while (seen.get(steps[0]!)) steps.unshift(seen.get(steps[0]!)!)
  return steps.map((step) => step.slice(resolve(app, '../..').length + 1))
}

describe('what a leaf page loads', () => {
  const entry = resolve(app, 'src/leaf/main.ts')
  // The faces are loaded by the catalogue's own import(), so those count: one is always taken.
  const loaded = closure(entry, (from, dynamic) => !dynamic || from === resolve(app, 'src/leaf/catalogue.ts'))

  it.each(BARRELS.map((file) => [file.slice(resolve(app, '../..').length + 1), file]))('is not %s', (_name, file) => {
    expect(loaded.has(file!) ? path(loaded, file!) : []).toEqual([])
  })

  it('is no editor', () => {
    expect([...loaded.keys()].filter((file) => /packages\/(editor-kernel|hoja)\//.test(file))).toEqual([])
  })

  it('is what this test can see', () => {
    // A walk that silently stopped following would pass the tests above.
    expect([...loaded.keys()]).toEqual(expect.arrayContaining([
      resolve(packages, 'runtime/src/layout/layout-interpreter.ts'),
      resolve(packages, 'runtime/src/layout/faces/doc-history-face.ts'),
      resolve(packages, 'nucleus/src/index.ts'),
    ]))
    const shell = closure(resolve(app, 'src/cell/gardend-contract.ts'), (_from, dynamic) => !dynamic)
    for (const barrel of ['runtime/src/index.ts', 'components/src/index.ts']) expect([...shell.keys()]).toContain(resolve(packages, barrel))
  })
})

describe('what the reading room loads', () => {
  const loaded = closure(resolve(app, 'src/read/main.ts'), (_from, dynamic) => !dynamic)

  it.each(BARRELS.map((file) => [file.slice(resolve(app, '../..').length + 1), file]))('is not %s', (_name, file) => {
    expect(loaded.has(file!) ? path(loaded, file!) : []).toEqual([])
  })

  it('is no editor, and what this test can see', () => {
    expect([...loaded.keys()].filter((file) => /packages\/(editor-kernel|hoja)\//.test(file))).toEqual([])
    expect([...loaded.keys()]).toEqual(expect.arrayContaining([
      resolve(app, 'src/cell/reader/mn-reader.ts'), resolve(packages, 'runtime/src/editor-services/document-comments.ts'),
    ]))
  })
})
