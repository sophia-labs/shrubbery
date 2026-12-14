/**
 * postbuild.mts — after `vite build`: one HTML file per page of the site.
 *
 * Each page gets its own <title>, description, canonical URL and Open Graph
 * lines, and its sections drawn without script inside <noscript> (static-page.ts),
 * all from the graph the build ships (dist/graph). Writes index.html,
 * how-it-works.html, run-locally.html, download.html (the host serves /download
 * from download.html), 404.html and llms.txt.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseNT } from '@shrubbery/nucleus'
import { escapeHtml } from '../src/inline.ts'
import { ROUTE_NAMES, layoutsFrom, type NidraRouteName } from '../src/layout.ts'
import { parseSite } from '../src/model.ts'
import { llmsTxt, staticPageHtml } from '../src/static-page.ts'
import { DATA_FOSSIL, UX_FOSSIL } from '../src/fossil-paths.ts'
import { LEGAL_LINE } from '../src/content.ts'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const ORIGIN = 'https://nidra.computer'
const shell = readFileSync(join(DIST, 'index.html'), 'utf8')
for (const marker of ['<!--nidra:meta-->', '<!--nidra:static-->']) {
  if (!shell.includes(marker)) throw new Error(`dist/index.html lost its ${marker} marker`)
}
const model = parseSite(parseNT(readFileSync(join(DIST, DATA_FOSSIL), 'utf8')))
const layouts = layoutsFrom(parseNT(readFileSync(join(DIST, UX_FOSSIL), 'utf8')))

function page(title: string, description: string, path: string, body: string): string {
  const meta = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${ORIGIN}${path}" />`,
    `<meta property="og:site_name" content="Nidra" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${ORIGIN}${path}" />`,
    `<meta property="og:type" content="website" />`,
  ].join('\n    ')
  return shell.replace('<!--nidra:meta-->', meta).replace('<!--nidra:static-->', body)
}

const written: string[] = []
for (const route of ROUTE_NAMES as readonly NidraRouteName[]) {
  const p = model.pageBySlug.get(route)
  if (!p) throw new Error(`the graph has no page ${route}`)
  const file = route === 'home' ? 'index.html' : `${route}.html`
  writeFileSync(join(DIST, file), page(route === 'home' ? 'Nidra' : `${p.title} · Nidra`, p.description, p.path, staticPageHtml(model, layouts, route)))
  written.push(file)
}
const home = model.pageBySlug.get('home')!
writeFileSync(join(DIST, '404.html'), page('Not found · Nidra', home.description, '/404', `<div class="static"><h1>Not found</h1><p><a href="/">Go to the home page</a></p><footer><p>${escapeHtml(LEGAL_LINE)}</p></footer></div>`))
written.push('404.html')
writeFileSync(join(DIST, 'llms.txt'), llmsTxt(model, layouts, ROUTE_NAMES))
written.push('llms.txt')
console.log(`postbuild: ${written.join(', ')} (${model.tripleCount} triples)`)
