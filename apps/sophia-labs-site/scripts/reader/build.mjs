// Build only the guest research workspace. No auth shell, proxy, public/
// directory, cookies, API configuration, server or development middleware.
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'
import { notices } from './notices.mjs'
import { gzipSync } from 'node:zlib'

const site = fileURLToPath(new URL('../../', import.meta.url))
const root = resolve(site, '../organism')
const { values } = parseArgs({ options: {
  out: { type: 'string' }, gardend: { type: 'string' }, file: { type: 'boolean' },
} })
if (!values.out) throw Error('Choose an empty directory with --out. Use --gardend for a built Gardend browser directory.')
const outDir = resolve(values.out)
await mkdir(outDir, { recursive: true })
if ((await readdir(outDir)).length) throw Error('Output must be empty. Choose a new directory.')
// The homepage also builds in a filtered install without the full editor.
const alias = [
  { find: 'cytoscape', replacement: fileURLToPath(import.meta.resolve('cytoscape')) },
  { find: 'oxigraph', replacement: resolve(site, 'node_modules/oxigraph/web.js') },
]
if (values.gardend) {
  const entry = resolve(values.gardend, 'gardend_browser.js')
  await access(entry)
  const module = await readFile(resolve(values.gardend, 'gardend_browser_bg.wasm'))
  if (module.includes('/Users/') || module.includes('/home/') || module.includes('\\Users\\')) {
    throw Error('Private source paths in WASM. Rebuild the browser module with path remapping.')
  }
  alias.push(
    { find: './worker-oxigraph.js', replacement: resolve(root, 'src/explorer/worker-gardend.js') },
    { find: 'gardend-browser', replacement: entry },
    { find: './reader-module.js', replacement: resolve(values.gardend, 'gardend_browser_bg.wasm') + '?url' },
  )
}
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; form-action 'none'"
const license = await notices(site, values.gardend)
const garden = 'https://garden.sophia-labs.com/home'
const links = text => text.replaceAll('href="/home"', 'href="' + garden + '"')
if (values.file) {
  const { fileReader } = await import('./file.mjs')
  await fileReader({ root, alias, links, outDir, license })
} else await staticReader()

async function staticReader() {
  await build({
    configFile: false, envFile: false, publicDir: false, root: resolve(root, 'try'), base: './',
    build: { outDir, emptyOutDir: false, assetsInlineLimit: 0, sourcemap: false },
    resolve: { alias },
    worker: { format: 'es' },
    plugins: [{
      name: 'portable-reader',
      transform(source, id) {
        if (id.endsWith('/explorer/home.ts')) return links(source)
      },
      transformIndexHtml: { order: 'pre', handler(html) {
        return links(html)
          .replace('src="/src/explorer/guest.ts"', 'src="../src/explorer/guest.ts"')
          .replace('Guest session · Files stay in this tab', 'Local reader · Files stay in this tab')
          .replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="' + policy + '">')
      } },
    }],
  })
  await writeFile(resolve(outDir, 'NOTICE.txt'), license)
  const files = await readdir(resolve(outDir, 'assets'))
  const modules = files.filter(f => f.endsWith('.wasm'))
  if (modules.length !== 1 || modules[0].startsWith('gardend_browser_bg-') !== Boolean(values.gardend)) {
    throw Error('The build must contain exactly the chosen WASM engine.')
  }
  let raw = 0, compressed = 0
  for (const name of ['index.html', ...files.map(f => 'assets/' + f)]) {
    const buffer = await readFile(resolve(outDir, name))
    raw += buffer.length
    compressed += gzipSync(buffer).length
  }
  await writeFile(resolve(outDir, '_headers'), '/*\n  Content-Security-Policy: ' + policy + "; frame-ancestors 'none'\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n")
  console.log(JSON.stringify({ engine: modules[0], appFiles: files.length + 1, raw, compressed }))
}
