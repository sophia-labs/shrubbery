/**
 * faces.ts — what each section of a Nidra page draws, as LayoutInterpreter faces.
 *
 * Each face is a pure function of the value the shell binds to its cell: the
 * site model (read from the graph), the IRI the layout names, and the
 * waitlist's state and submit. The shell owns every effect (the graph read,
 * the route, the POST); a face only draws what the graph says, with
 * Shrubbery's components (mn-button, mn-card, mn-code-block), and says so when
 * the graph does not say it.
 */

import { html, nothing, svg, type TemplateResult } from 'lit'
import { icon } from '@shrubbery/components/site'
import { NIDRA_CRESCENT_PATH } from '@shrubbery/components/nidra-mark'
import type { ResourceLocator } from '@shrubbery/nucleus/layout'
import type { WorkspaceBoundFaceDefinition } from '@shrubbery/runtime/layout/surface'
import { inline, paragraphs, prose } from './inline.js'
import { NIDRA_FACE_IDS } from './layout.js'
import { formatBytes, type SiteModel, type SiteSection } from './model.js'
import { PRODUCT_IRI, SITE_ORIGIN } from './vocab.js'

export type WaitlistStatus = 'idle' | 'sending' | 'joined' | 'error'

export interface WaitlistState {
  readonly status: WaitlistStatus
  /** The address the list took (joined), or the reason it did not (error). */
  readonly message: string
}

export interface FaceValue {
  readonly model: SiteModel
  readonly iri: string
  readonly waitlist: WaitlistState
  readonly onWaitlistSubmit: (form: HTMLFormElement) => void
  /** Which way to run Nidra the run block shows (an item index), and how to choose another. */
  readonly runTab: number
  readonly onRunTab: (index: number) => void
}

/** The crescent and two stars (the mark), at a size, in currentColor. */
export function mark(size: number, className = 'mark'): TemplateResult {
  return html`<svg class=${className} viewBox="0 0 24 24" width=${size} height=${size} aria-hidden="true" focusable="false">${svg`
    <path d=${NIDRA_CRESCENT_PATH} fill="currentColor"></path>
    <circle cx="18.75" cy="6" r="1.1" fill="currentColor"></circle>
    <circle cx="21.4" cy="10.5" r="0.7" fill="currentColor"></circle>`}</svg>`
}

function absent(what: string): TemplateResult {
  return html`<section class="face"><div class="wrap"><p class="absent">The graph does not say ${what}.</p></div></section>`
}

function sectionOf(v: FaceValue): SiteSection | null {
  return v.model.sectionByIri.get(v.iri) ?? null
}

function head(s: SiteSection, level: 'h1' | 'h2' = 'h2'): TemplateResult {
  return html`<header class="section-head">
    ${s.kicker ? html`<p class="kicker">${s.kicker}</p>` : nothing}
    ${s.title ? (level === 'h1' ? html`<h1 class="display">${inline(s.title)}</h1>` : html`<h2 class="heading">${inline(s.title)}</h2>`) : nothing}
  </header>`
}

// ── The faces ───────────────────────────────────────────────────────────────

/** The opening: the name, one line, one Download button, where it runs. */
function heroFace(v: FaceValue): TemplateResult {
  const p = v.model.product
  return html`<section class="face band hero" data-face="hero" aria-labelledby="nidra-name">
    <div class="wrap">
      <div class="hero-copy">
        <h1 class="wordmark" id="nidra-name">${mark(56, 'wordmark-mark')}<span>${p.title}</span></h1>
        <p class="pitch">${p.pitch}</p>
        <div class="actions">
          <mn-button href=${p.ctaHref || '/#run'} variant="primary" size="xl" icon="terminal" label=${p.cta || 'Run Nidra'}></mn-button>
        </div>
        ${p.platformNote ? html`<p class="platform-note">${p.platformNote}</p>` : nothing}
      </div>
    </div>
  </section>`
}

/**
 * The run block: one way to run Nidra per item (macOS and Linux, Windows,
 * Docker only), as tabs, each a copyable command; under it the section's
 * paragraphs as one line each (what it needs, the key, the first start, the
 * size, what is inside, the licenses). The shell keeps which tab is shown.
 */
function runFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  const tabs = s.items
  const current = Math.min(Math.max(v.runTab, 0), Math.max(tabs.length - 1, 0))
  const id = (i: number, part: string) => `run-${part}-${i}`
  const keys = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step || tabs.length === 0) return
    event.preventDefault()
    const next = (current + step + tabs.length) % tabs.length
    v.onRunTab(next)
    const list = event.currentTarget as HTMLElement
    requestAnimationFrame(() => list.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus())
  }
  const item = tabs[current]
  return html`<section class="face run" data-face="run" id="run">
    <div class="wrap narrow">
      ${head(s)}
      <div class="run-panel">
        <div class="run-tabs" role="tablist" aria-label="How to run Nidra" @keydown=${keys}>
          ${tabs.map((t, i) => html`<button type="button" role="tab" id=${id(i, 'tab')} aria-controls=${id(i, 'panel')}
            aria-selected=${i === current ? 'true' : 'false'} tabindex=${i === current ? '0' : '-1'}
            @click=${() => v.onRunTab(i)}>${inline(t.title)}</button>`)}
        </div>
        ${item
          ? html`<div class="run-body" role="tabpanel" id=${id(current, 'panel')} aria-labelledby=${id(current, 'tab')}>
              <mn-code-block .code=${item.code} label=${item.codeLabel} language=${item.language} ?prompt=${item.language === 'sh'}></mn-code-block>
              ${item.body ? html`<p class="run-after">${inline(item.body)}</p>` : nothing}
            </div>`
          : nothing}
      </div>
      ${s.body ? html`<ul class="run-notes">${paragraphs(s.body).map((line) => html`<li>${inline(line)}</li>`)}</ul>` : nothing}
    </div>
  </section>`
}

/** What Nidra is: the tagline, the description, and where hosted Nidra stands. */
function aboutFace(v: FaceValue): TemplateResult {
  const p = v.model.product
  return html`<section class="face" data-face="about">
    <div class="wrap narrow">
      <header class="section-head">
        <p class="kicker">What Nidra is</p>
        <h2 class="heading">${p.tagline}</h2>
      </header>
      <p class="prose">${p.description}</p>
      <p class="prose">${p.statusNote} <a href="/#waitlist">Join the waitlist</a>.</p>
      ${p.licenseNote ? html`<p class="prose license-note">${inline(p.licenseNote)}</p>` : nothing}
    </div>
  </section>`
}

function pageHeadFace(v: FaceValue): TemplateResult {
  const page = v.model.pages.find((candidate) => candidate.iri === v.iri)
  if (!page) return absent(`which page <${v.iri}> is`)
  return html`<section class="face band page-head" data-face="page-head">
    <div class="wrap">
      ${page.kicker ? html`<p class="kicker">${page.kicker}</p>` : nothing}
      <h1 class="display">${page.title}</h1>
      ${page.lede ? html`<p class="lede">${inline(page.lede)}</p>` : nothing}
    </div>
  </section>`
}

function proseFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  return html`<section class="face" data-face="prose">
    <div class="wrap narrow">
      ${head(s)}
      ${s.body ? prose(s.body) : nothing}
      ${s.items.length
        ? html`<dl class="terms">${s.items.map((item) => html`<div class="term">
            <dt>${inline(item.title)}</dt>
            <dd>${item.body ? inline(item.body) : nothing}</dd>
          </div>`)}</dl>`
        : nothing}
    </div>
  </section>`
}

function cardsFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  return html`<section class="face" data-face="cards">
    <div class="wrap">
      ${head(s)}
      ${s.body ? prose(s.body) : nothing}
      <div class="cards">
        ${s.items.map((item) => html`<mn-card class="card">
          <div class="card-body">
            ${item.icon ? html`<span class="card-icon" aria-hidden="true">${icon(item.icon, { size: 20 })}</span>` : nothing}
            <h3 class="card-title">${inline(item.title)}</h3>
            ${item.body ? html`<p class="card-text">${inline(item.body)}</p>` : nothing}
          </div>
        </mn-card>`)}
      </div>
    </div>
  </section>`
}

function pipelineFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  return html`<section class="face" data-face="pipeline">
    <div class="wrap">
      ${head(s)}
      <ol class="pipeline" aria-label=${s.title || 'Stages'}>
        ${s.items.map((item, i) => html`<li class="stage">
          <div class="stage-top">
            <span class="stage-n" aria-hidden="true">${i + 1}</span>
            ${item.icon ? html`<span class="stage-icon" aria-hidden="true">${icon(item.icon, { size: 18 })}</span>` : nothing}
            <h3 class="stage-title">${inline(item.title)}</h3>
          </div>
          ${item.body ? html`<p class="stage-text">${inline(item.body)}</p>` : nothing}
        </li>`)}
      </ol>
      <div class="graph-floor" role="note">
        ${mark(18, 'floor-mark')}
        <span><strong>The Sophia graph</strong> (gardend): catalog, glossary, SQL attributes and vector index in one RDF graph. Every stage reads and writes it.</span>
      </div>
    </div>
  </section>`
}

function commandsFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  return html`<section class="face" data-face="commands">
    <div class="wrap narrow">
      ${head(s)}
      ${s.body ? prose(s.body) : nothing}
      <div class="steps">
        ${s.items.map((item) => html`<div class="step">
          ${item.title ? html`<h3 class="step-title">${inline(item.title)}</h3>` : nothing}
          ${item.body ? html`<p class="prose">${inline(item.body)}</p>` : nothing}
          ${item.code
            ? html`<mn-code-block .code=${item.code} label=${item.codeLabel} language=${item.language} ?prompt=${item.language === 'sh'}></mn-code-block>`
            : nothing}
        </div>`)}
      </div>
    </div>
  </section>`
}

function downloadsFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  const files = v.model.downloads
  return html`<section class="face" data-face="downloads" id="download">
    <div class="wrap">
      ${head(s)}
      ${s.body ? prose(s.body) : nothing}
      ${files.length === 0
        ? html`<p class="absent">The graph names no downloads.</p>`
        : html`<ul class="files">
            ${files.map((f) => html`<li class="file">
              <mn-card>
                <div slot="header" class="file-head">
                  <span class="file-icon" aria-hidden="true">${icon(f.fileName.includes('gardend') ? 'hard-drive' : 'download', { size: 18 })}</span>
                  <span class="file-name">${f.fileName}</span>
                  <span class="file-size">${formatBytes(f.bytes)}</span>
                </div>
                <div class="file-body">
                  <p class="file-text">${f.description}</p>
                  ${f.license ? html`<p class="file-license"><span class="sha-label">License</span><span>${inline(f.license)}</span></p>` : nothing}
                  <p class="sha"><span class="sha-label">SHA-256</span><code class="sha-value"><span>${f.sha256.slice(0, 32)}</span><span>${f.sha256.slice(32)}</span></code></p>
                </div>
                <div slot="footer" class="file-foot">
                  <mn-button href=${f.href} variant="primary" icon="download" label=${`Download ${f.fileName}`}></mn-button>
                </div>
              </mn-card>
            </li>`)}
          </ul>
          ${v.model.product.checksumsHref
            ? html`<p class="quiet">Both sums in one file: <a href=${v.model.product.checksumsHref}>${v.model.product.checksumsHref.split('/').pop()}</a>.</p>`
            : nothing}`}
    </div>
  </section>`
}

function waitlistFace(v: FaceValue): TemplateResult {
  const s = sectionOf(v)
  if (!s) return absent(`what <${v.iri}> says`)
  const p = v.model.product
  const w = v.waitlist
  const mail = `mailto:${p.contactEmail}?subject=${encodeURIComponent(p.contactSubject)}`
  const submit = (event: Event): void => {
    event.preventDefault()
    v.onWaitlistSubmit(event.currentTarget as HTMLFormElement)
  }
  const enterSubmits = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    ;(event.currentTarget as HTMLInputElement).form?.requestSubmit()
  }
  return html`<section class="face waitlist" data-face="waitlist" id="waitlist">
    <div class="wrap narrow">
      <div class="waitlist-panel">
        <header class="section-head">
          <div class="panel-head">
            ${s.kicker ? html`<p class="kicker">${s.kicker}</p>` : nothing}
            <span class="status-pill quiet-pill"><span class="pill-dot" aria-hidden="true"></span>${p.status}</span>
          </div>
          ${s.title ? html`<h2 class="heading">${inline(s.title)}</h2>` : nothing}
        </header>
        ${s.body ? prose(s.body) : nothing}
        ${w.status === 'joined'
          ? html`<p class="joined" role="status">${icon('check', { size: 16 })} You are on the list. We will write to <strong>${w.message}</strong> when hosted Nidra opens.</p>`
          : html`<form class="waitlist-form" method="post" action="/api/waitlist" @submit=${submit} novalidate>
              <label class="field">
                <span class="field-label">Email</span>
                <input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@company.com" @keydown=${enterSubmits} />
              </label>
              <label class="field">
                <span class="field-label">Note <span class="optional">(optional: your warehouse, your team)</span></span>
                <input name="note" type="text" maxlength="500" @keydown=${enterSubmits} />
              </label>
              <label class="trap" aria-hidden="true">Website <input name="website" type="text" tabindex="-1" autocomplete="off" /></label>
              <div class="form-row">
                <mn-button variant="primary" icon="mail" label=${w.status === 'sending' ? 'Sending…' : 'Join the waitlist'} ?loading=${w.status === 'sending'}
                  @click=${(e: Event) => (e.currentTarget as HTMLElement).closest('form')?.requestSubmit()}></mn-button>
                <span class="form-note">No cookies. Cloudflare’s cookieless analytics counts visits; the waitlist address is used for nothing else.</span>
              </div>
              ${w.status === 'error' ? html`<p class="form-error" role="alert">${w.message}</p>` : nothing}
            </form>`}
        <p class="contact">${p.contactLabel} <a href=${mail}>${p.contactEmail}</a></p>
      </div>
    </div>
  </section>`
}

// ── The catalogue ────────────────────────────────────────────────────────────

const acceptsIri = (prefix: string) => (locator: ResourceLocator): boolean => locator.kind === 'iri' && locator.iri.startsWith(prefix)

function face(faceId: string, accepts: (locator: ResourceLocator) => boolean, render: (value: FaceValue) => TemplateResult): WorkspaceBoundFaceDefinition {
  return {
    faceId,
    persistence: 'persistent-relocatable',
    accepts,
    constraints: () => ({ minWidth: 240, minHeight: 1, overflow: 'clip' }),
    render: (_target, value) => render(value as FaceValue),
  }
}

const SECTION = `${SITE_ORIGIN}/id/section/`
const PAGE = `${SITE_ORIGIN}/id/page/`

export const NIDRA_FACE_CATALOGUE: readonly WorkspaceBoundFaceDefinition[] = [
  face(NIDRA_FACE_IDS.hero, acceptsIri(PRODUCT_IRI), heroFace),
  face(NIDRA_FACE_IDS.about, acceptsIri(PRODUCT_IRI), aboutFace),
  face(NIDRA_FACE_IDS.run, acceptsIri(SECTION), runFace),
  face(NIDRA_FACE_IDS.pageHead, acceptsIri(PAGE), pageHeadFace),
  face(NIDRA_FACE_IDS.prose, acceptsIri(SECTION), proseFace),
  face(NIDRA_FACE_IDS.cards, acceptsIri(SECTION), cardsFace),
  face(NIDRA_FACE_IDS.pipeline, acceptsIri(SECTION), pipelineFace),
  face(NIDRA_FACE_IDS.commands, acceptsIri(SECTION), commandsFace),
  face(NIDRA_FACE_IDS.downloads, acceptsIri(SECTION), downloadsFace),
  face(NIDRA_FACE_IDS.waitlist, acceptsIri(SECTION), waitlistFace),
]
