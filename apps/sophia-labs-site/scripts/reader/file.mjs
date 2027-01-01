// Two library builds. Inline dynamic imports in each so opening the
// result from file: needs neither a server nor network access. Keep
// all parsing and query processing in a separately terminable module.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'

export async function fileReader({ root, alias, links, outDir, license }) {
  const explorer = resolve(root, 'src/explorer')
  async function library(file, plugins = [], classic = false) {
    const result = await build({
      root, configFile: false, envFile: false, publicDir: false, resolve: { alias },
      plugins: classic ? [{
        name: 'offline-worker-url',
        resolveImportMeta(property) { if (property === 'url') return 'self.location.href' },
      }] : plugins,
      build: {
        write: false, sourcemap: false,
        lib: { entry: resolve(explorer, file), name: 'SophiaReader', formats: [classic ? 'iife' : 'es'] },
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    })
    const outputs = Array.isArray(result) ? result.flatMap(item => item.output) : result.output
    if (outputs.length !== 1 || outputs[0].type !== 'chunk' ||
        outputs[0].imports.length || outputs[0].dynamicImports.length) {
      throw Error('The single-file reader must have no external imports or companion assets.')
    }
    return outputs[0].code
  }
  // An opaque file origin can start a classic blob worker even in browsers
  // that refuse to load an ES module worker from that same origin.
  const worker = await library('local-worker.js', [], true)
  if (!/data:application\/wasm;base64,/.test(worker)) throw Error('Missing embedded WASM')
  const app = await library('guest.ts', [{
    name: 'offline-reader',
    enforce: 'pre',
    resolveId(id) { if (id === './start-worker.ts') return '\0embedded-worker' },
    load(id) {
      if (id !== '\0embedded-worker') return
      // Hold the script URL for the life of this document. Browser
      // teardown revokes it, including on navigation or refresh.
      return 'let url; export function startWorker(){ return new Worker(url ??= URL.createObjectURL(new Blob([' +
        JSON.stringify(worker) + '], {type:"text/javascript"})), {type:"classic"}) }'
    },
    transform(text, id) { if (id.endsWith('/explorer/home.ts')) return links(text) },
  }])
  const body = app.replace(/<\/script/gi, str => '\\x3c' + str.slice(1)).replaceAll('\r\n', '\n')
  const digest = createHash('sha256').update(body).digest('base64')
  const policy = "default-src 'none'; script-src 'sha256-" + digest +
    "' 'wasm-unsafe-eval'; worker-src blob:; connect-src data:; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"
  const template = await readFile(resolve(root, 'try/index.html'), 'utf8')
  const script = '<script type="module" src="/src/explorer/guest.ts"></script>'
  if (!template.includes(script)) throw Error('Check the guest entry point')
  const legal = license.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const html = links(template)
    .replace('Guest session · Files stay in this tab', 'Offline reader · Files stay in this tab')
    .replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="' + policy + '">')
    .replace(script, () => '<template id="software-notices"><pre>' + legal + '</pre></template>\n<script type="module">' + body + '</script>')
  await writeFile(resolve(outDir, 'Sophia.html'), html)
  console.log(JSON.stringify({ files: 1, raw: Buffer.byteLength(html), compressed: gzipSync(html).length }))
}
