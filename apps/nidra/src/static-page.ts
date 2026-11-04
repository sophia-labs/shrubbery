/**
 * static-page.ts — the same graph, drawn without JavaScript: each page's
 * sections as plain, escaped HTML (the build puts it in the page's <noscript>,
 * so a reader without scripts, a link preview or a crawler gets the words and a
 * waitlist form that posts without script), and the whole site as llms.txt
 * for agents. One source: the graph and its layouts, in the layouts' order.
 */

import { LEGAL_LINE } from './content.js'
import { escapeHtml, inlineHtml, paragraphs } from './inline.js'
import { NIDRA_FACE_IDS, type NidraLayouts, type NidraRouteName } from './layout.js'
import { formatBytes, type SiteModel, type SiteSection } from './model.js'
import { PRODUCT_IRI } from './vocab.js'

interface Cell {
  readonly faceId: string
  readonly iri: string
}

/** A page's cells, in layout order. */
export function pageCells(layouts: NidraLayouts, route: NidraRouteName): Cell[] {
  const doc = layouts.docs[route]
  const root = doc.nodes[doc.rootNodeId]
  if (root?.kind !== 'grid' || root.children.kind !== 'fixed') return []
  return root.children.cells.flatMap((c) => (c.descriptor.resource.kind === 'iri' ? [{ faceId: c.descriptor.faceId, iri: c.descriptor.resource.iri }] : []))
}

const prose = (body: string): string => paragraphs(body).map((p) => `<p>${inlineHtml(p)}</p>`).join('\n')

function sectionHtml(model: SiteModel, cell: Cell): string {
  const F = NIDRA_FACE_IDS
  const p = model.product
  if (cell.iri === PRODUCT_IRI && cell.faceId === F.hero) {
    return `<section class="static-hero">
<h1>${escapeHtml(p.title)}</h1>
<p class="static-tagline">${escapeHtml(p.pitch)}</p>
<p><a href="${escapeHtml(p.ctaHref || '#run')}">${escapeHtml(p.cta || 'Run Nidra')}</a></p>
<p>${escapeHtml(p.platformNote)}</p>
</section>`
  }
  if (cell.iri === PRODUCT_IRI) {
    return `<section>
<p class="static-kicker">What Nidra is</p>
<h2>${escapeHtml(p.tagline)}</h2>
<p>${escapeHtml(p.description)}</p>
<p>${escapeHtml(p.statusNote)} <a href="#waitlist">Join the waitlist</a>.</p>${p.licenseNote ? `\n<p>${inlineHtml(p.licenseNote)}</p>` : ''}
</section>`
  }
  const page = model.pages.find((candidate) => candidate.iri === cell.iri)
  if (page) return `<section><h1>${escapeHtml(page.title)}</h1>${page.lede ? `\n<p>${inlineHtml(page.lede)}</p>` : ''}</section>`
  const s: SiteSection | undefined = model.sectionByIri.get(cell.iri)
  if (!s) return ''
  const parts: string[] = []
  if (s.kicker) parts.push(`<p class="static-kicker">${escapeHtml(s.kicker)}</p>`)
  if (s.title) parts.push(`<h2>${inlineHtml(s.title)}</h2>`)
  if (s.body && cell.faceId !== F.run) parts.push(prose(s.body))
  for (const item of s.items) {
    if (item.title) parts.push(`<h3>${inlineHtml(item.title)}</h3>`)
    if (item.body) parts.push(`<p>${inlineHtml(item.body)}</p>`)
    if (item.code) parts.push(`<pre><code>${escapeHtml(item.code)}</code></pre>`)
  }
  if (cell.faceId === F.run && s.body) parts.push(`<ul>\n${paragraphs(s.body).map((line) => `<li>${inlineHtml(line)}</li>`).join('\n')}\n</ul>`)
  if (cell.faceId === F.downloads) {
    parts.push('<ul>')
    for (const f of model.downloads) {
      parts.push(`<li><a href="${escapeHtml(f.href)}">${escapeHtml(f.fileName)}</a> (${escapeHtml(formatBytes(f.bytes))}): ${escapeHtml(f.description)}<br>License: ${inlineHtml(f.license)}<br>SHA-256 <code>${escapeHtml(f.sha256)}</code></li>`)
    }
    parts.push('</ul>')
    if (p.checksumsHref) parts.push(`<p>Both sums: <a href="${escapeHtml(p.checksumsHref)}">${escapeHtml(p.checksumsHref.split('/').pop() ?? '')}</a></p>`)
  }
  if (cell.faceId === F.waitlist) {
    parts.push(`<form method="post" action="/api/waitlist">
<p><label>Email <input name="email" type="email" autocomplete="email" required maxlength="254"></label></p>
<p><label>Note (optional) <input name="note" type="text" maxlength="500"></label></p>
<p class="static-trap" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></p>
<p><button type="submit">Join the waitlist</button> No cookies. Cloudflare’s cookieless analytics counts visits; the waitlist address is used for nothing else.</p>
</form>
<p>${escapeHtml(p.contactLabel)} <a href="mailto:${escapeHtml(p.contactEmail)}?subject=${encodeURIComponent(p.contactSubject)}">${escapeHtml(p.contactEmail)}</a></p>`)
  }
  const id = cell.faceId === F.waitlist ? ' id="waitlist"' : cell.faceId === F.downloads ? ' id="download"' : cell.faceId === F.run ? ' id="run"' : ''
  return `<section${id}>\n${parts.join('\n')}\n</section>`
}

/** The page as no-script HTML: a nav, its sections, the legal footer. */
export function staticPageHtml(model: SiteModel, layouts: NidraLayouts, route: NidraRouteName): string {
  const nav = model.pages.map((page) => `<a href="${escapeHtml(page.path)}">${escapeHtml(page.navLabel)}</a>`).join(' · ')
  const p = model.product
  return `<div class="static">
<nav aria-label="Site">${nav}</nav>
<main>
${pageCells(layouts, route).map((cell) => sectionHtml(model, cell)).filter(Boolean).join('\n')}
</main>
<footer>
<p>${escapeHtml(LEGAL_LINE)}</p>
<p>${escapeHtml(p.copyright)} · ${escapeHtml(p.contactLabel)} <a href="mailto:${escapeHtml(p.contactEmail)}?subject=${encodeURIComponent(p.contactSubject)}">${escapeHtml(p.contactEmail)}</a>${p.source ? ` · <a href="${escapeHtml(p.source)}">Source</a>` : ''}</p>
</footer>
</div>`
}

function sectionMarkdown(model: SiteModel, cell: Cell): string {
  const p = model.product
  if (cell.iri === PRODUCT_IRI && cell.faceId === NIDRA_FACE_IDS.hero) return `> ${p.pitch}\n\n${p.platformNote}`
  if (cell.iri === PRODUCT_IRI) return `### ${p.tagline}\n\n${p.description}\n\nHosted Nidra: ${p.status}. ${p.statusNote}${p.licenseNote ? `\n\n${p.licenseNote}` : ''}`
  const page = model.pages.find((candidate) => candidate.iri === cell.iri)
  if (page) return page.lede
  const s = model.sectionByIri.get(cell.iri)
  if (!s) return ''
  const out: string[] = []
  if (s.title) out.push(`### ${s.title}`)
  if (s.body) out.push(paragraphs(s.body).join('\n\n'))
  for (const item of s.items) {
    if (item.title) out.push(`**${item.title}**${item.body ? ` ${item.body}` : ''}`)
    else if (item.body) out.push(item.body)
    if (item.code) out.push(`\`\`\`${item.language}\n${item.code}\n\`\`\``)
  }
  if (cell.faceId === NIDRA_FACE_IDS.downloads) {
    for (const f of model.downloads) out.push(`- [${f.fileName}](https://nidra.computer${f.href}) (${formatBytes(f.bytes)}), SHA-256 \`${f.sha256}\`: ${f.description} License: ${f.license}`)
  }
  if (cell.faceId === NIDRA_FACE_IDS.waitlist) out.push(`The waitlist: POST https://nidra.computer/api/waitlist with JSON {"email": "...", "note": "..."}. ${p.contactLabel} ${p.contactEmail}`)
  return out.join('\n\n')
}

/** The whole site as one markdown document for agents (llms.txt). */
export function llmsTxt(model: SiteModel, layouts: NidraLayouts, routes: readonly NidraRouteName[]): string {
  const p = model.product
  const out = [`# ${p.title}`]
  for (const route of routes) {
    const page = model.pageBySlug.get(route)
    if (!page) continue
    out.push(`## ${route === 'home' ? 'Home' : page.title} (https://nidra.computer${page.path === '/' ? '/' : page.path})`)
    for (const cell of pageCells(layouts, route)) {
      const md = sectionMarkdown(model, cell)
      if (md) out.push(md)
    }
  }
  out.push(LEGAL_LINE)
  return `${out.join('\n\n')}\n`
}
