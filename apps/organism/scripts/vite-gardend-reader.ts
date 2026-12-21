import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Opt in only for a build with a verified Gardend distribution. The
 * editor still needs the published RDF/JS API for its offline overlay.
 * Replace only the adapter imported by Explorer's dedicated worker.
 */
export function gardendReader(root: string, directory?: string): Plugin | undefined {
  if (!directory) return
  const entry = resolve(directory, 'gardend_browser.js')
  const wasm = readFileSync(resolve(directory, 'gardend_browser_bg.wasm'))
  const notice = readFileSync(resolve(directory, 'NOTICE.txt'), 'utf8')
  if (!notice.startsWith('Gardend browser RDF engine\n') ||
      !readFileSync(entry, 'utf8').includes('export class Pages'))
    throw Error('Use a Gardend browser build with result pages and its original notices.')
  if (['/Users/', '/home/', '\\Users\\'].some(path => wasm.includes(path)))
    throw Error('Private build path in the Gardend module. Rebuild it with scripts/buildbox browser.')
  return {
    name: 'gardend-reader',
    apply: 'build',
    config() {
      return { resolve: { alias: [
        { find: './worker-oxigraph.js', replacement: resolve(root, 'src/explorer/worker-gardend.js') },
        { find: 'gardend-browser', replacement: entry },
        { find: './reader-module.js', replacement: resolve(directory, 'gardend_browser_bg.wasm') + '?url' },
      ] } }
    },
    buildStart() {
      this.emitFile({ type: 'asset', fileName: 'try/NOTICE.txt', source: notice })
    },
    writeBundle(_options, bundle) {
      const assets = Object.values(bundle)
        .filter(chunk => /\/gardend_browser_bg-[\w-]+\.wasm$/.test(chunk.fileName))
      const file = assets[0]
      if (assets.length !== 1 || file?.type !== 'asset' || typeof file.source === 'string' ||
          !wasm.equals(file.source))
        this.error('Expected the exact Gardend WebAssembly module in the Explorer build.')
    },
  }
}
