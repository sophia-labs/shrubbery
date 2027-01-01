import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function notices(root, gardend) {
  const text = path => readFile(resolve(root, path), 'utf8')
  const version = async name => name + ' ' + JSON.parse(await text('node_modules/' + name + '/package.json')).version
  return [
    'Sophia Reader',
    'Copyright Veronica Chambers (https://github.com/sophia-labs/shrubbery)',
    await text('../../LICENSE'),
    gardend
      ? await readFile(resolve(gardend, 'NOTICE.txt'), 'utf8')
      : [await version('oxigraph'), 'https://github.com/oxigraph/oxigraph', await text('scripts/reader/OXIGRAPH-MIT.txt')].join('\n'),
    await version('cytoscape'),
    await text('node_modules/cytoscape/LICENSE'),
    await version('vite'),
    (await text('node_modules/vite/LICENSE.md')).split('# Licenses of bundled dependencies')[0],
  ].map(s => s.trim()).join('\n\n') + '\n'
}
