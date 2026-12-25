/** The printed examples use the Explorer records at build time. */
import { correspondenceQuestion } from '../../organism/src/explorer/correspondence.ts'
import { letterCard } from './letters.js'
import { quartos, question } from '../../organism/src/explorer/quartos.ts'
import { sources, dateQuestion } from '../../organism/src/explorer/darwin-sources.ts'
import { HERO, SITE_NAME } from './content.js'
import type { SiteConfig } from './config.js'

const plates = {
  keeper: [1400, 1120], yorick: [560, 560], 'yorick-night': [560, 560], post: [720, 572], swift: [788, 370],
  shelves: [480, 288], quill: [480, 288], meridian: [480, 288], lyre: [540, 430], gate: [960, 592],
} as const

/** The cuts are ornamental. The source records below own all of the text. */
function plate(name: keyof typeof plates) {
  const [width, height] = plates[name]
  const priority = name === 'keeper' ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"'
  return `<img class="plate ${name}" alt="" src="/plates/${name}.webp" width="${width}" height="${height}" ${priority}>`
}

const mark = '<img src="/sophialabslogo.png" alt="" width="44" height="44">'
const arrow = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>`

export function readerHtml(config: SiteConfig, e: (s: string) => string) {
  const { links } = config
  const action = (href: string | null, title: string, kind = 'turn', icon = true) =>
    href ? `<a href="${e(href)}" class="${kind}">${e(title)}${icon ? arrow : ''}</a>` : ''
  const readings = quartos.map(({ code, title, year, text }) => {
    const prefix = 'To be, or not to be, '
    if (!text.startsWith(prefix)) throw new Error('Check the new quarto text before marking the difference.')
    return `<div class="slip">
      <div class="edition"><span>${e(title)} · ${e(year)}</span><span>${e(code)}</span></div>
      <blockquote>${e(prefix)}<br><mark>${e(text.slice(prefix.length))}</mark></blockquote>
    </div>`
  }).join('')
  return `<a class="skip" href="#main">Skip to the research workspace</a>
    <header class="bar">
      <a class="wordmark" href="/">${mark}${e(SITE_NAME)}</a>
      <nav aria-label="Page">
        <a href="#cases">Examples</a>
        <a href="#collections">Your sources</a>
        <a href="#install">Install</a>
        <a href="#components">Components</a>
      </nav>
      ${action(links.garden, 'Open Garden', 'garden')}
    </header>
    <main id="main">
      <section class="hero" aria-labelledby="hero-title">
        <div class="invitation">
          <p class="kicker">A workspace for historians and editors</p>
          <h1 id="hero-title">${e(HERO.headline)} <em>${e(HERO.continuation)}</em></h1>
          <p class="lede">${e(HERO.lede)}</p>
          <div class="buttons">
            ${action(links.hamlet, 'Try the comparison', 'primary')}
            ${action(links.reader, 'Open a file', 'secondary', false)}
          </div>
          <p class="small">No account needed. Files open in this browser tab. <a href="#offline">Work offline</a></p>
        </div>
        ${plate('keeper')}
      </section>
      <figure class="proof" id="cases">
        <figcaption>${links.hamlet ? '<a href="' + e(links.hamlet) + '">' + e(question) + '</a>' : e(question)}</figcaption>
        ${plate('yorick')}
        ${plate('yorick-night')}
        ${readings}
        <p class="credit">${e(quartos[0].source)} · TLN 1710</p>
      </figure>
      <section class="casebook" aria-labelledby="case-title">
        <div class="specimen">
          ${plate('post')}
          <div class="journal">
            <div class="headnote"><span>Darwin to Gray</span><span>1857</span></div>
            ${sources.slice(0, 2).map(({ name, date }) =>
            `<p class="record"><span>${e(name)}</span><strong>${e(date)}</strong></p>`).join('')}
            <div class="line-art" aria-hidden="true"><svg width="42" height="104" viewBox="0 0 42 104" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M34 20C7 20 39 52 7 52C39 52 7 84 34 84"/><circle cx="35" cy="20" r="3"/><circle cx="35" cy="84" r="3"/></svg></div>
          </div>
        </div>
        <div class="casecopy">
          <p class="kicker">A date worth checking</p>
          <h2 id="case-title">${e(dateQuestion)}</h2>
          <p>Page 45 says October. Five pages later, the same journal gives September 5. Compare both records with the letter, then save the dates and your judgment together.</p>
          ${action(links.darwin, 'Check the letter')}
        </div>
      </section>
      <section class="casebook correspondence" aria-labelledby="letter-title">
        <div class="casecopy">
          <p class="kicker">Follow the correspondence</p>
          <h2 id="letter-title">${e(correspondenceQuestion)}</h2>
          <p>A letter can name you without bearing your signature. Follow senders and recipients, then include mentions. What happens to the shortest path?</p>
          ${action(links.letters,'Explore the five letters',links.mentions?'turn follow-mail':'turn')}
          ${action(links.letters?links.mentions:null,'Inspect the shorter path','turn follow-mentions')}
        </div>
        <div class="specimen">
          ${plate('swift')}
          ${letterCard(e)}
        </div>
      </section>
      <section class="collections" id="collections" aria-labelledby="sources-title">
        <div class="band">
          <div>
            <p class="kicker">Your own material</p>
            <h2 id="sources-title">Begin with a collection.</h2>
          </div>
          ${action(links.reader, 'Open in Explorer', 'secondary')}
        </div>
        <div class="routes">
          <article>
            ${plate('shelves')}
            <h3>Zotero library</h3>
            <p>${links.odyssey ? '<a href="' + e(links.odyssey) + '">Which R. F. translated this <i>Odyssey</i>?</a> ' : ''}Compare translators, editors and editions in one or two CSL JSON exports. Find repeated titles and read abstracts side by side.</p>
          </article>
          <article>
            ${plate('quill')}
            <h3>Passages from two editions</h3>
            <p>${links.passages ? '<a href="' + e(links.passages) + '">Paste two passages</a>' : 'Paste two passages'} to see what changed. For a longer list, open a CSV or TSV with columns for title, passage, page and URL.</p>
          </article>
          <article>
            ${plate('meridian')}
            <h3>Linked data</h3>
            <p>${links.claims ? '<a href="' + e(links.claims) + '">Which date does the catalogue use?</a> ' : ''}Compare RDF files or named graphs. Check claims with SPARQL.</p>
          </article>
        </div>
        <p class="small">Up to 16 MB per file and 120,000 statements in total. Zotero imports use selected metadata and abstracts. Attachments stay in Zotero.</p>
        ${links.nietzsche ? `<aside class="title-note" aria-label="A study in linked data">
          ${plate('lyre')}
          <p><strong>Nietzsche’s <i>Birth of Tragedy</i>.</strong> The cover names the spirit of music. On the title page the music disappears. Eighteen scans later it returns.</p>
          ${action(links.nietzsche, 'Compare the titles')}
        </aside>` : ''}
      </section>
      <section class="handoff" aria-labelledby="handoff-title">
        <div>
          <p class="kicker">From a reading to a research note</p>
          <h2 id="handoff-title">Give a colleague something they can check.</h2>
          <p>Keep a finding and add a note. Export Markdown for a draft. With <strong>Share a copy</strong>, choose which findings to send and whether to include notes. Your colleague can check the statements against their own sources.</p>
          <div class="portable" id="offline">
            ${action('/Sophia-reader.zip', 'Download the offline reader', 'turn', false)}
            <p>Unzip and open <strong>Sophia.html</strong> in your browser. Save a notebook before you close the tab. Links to original sources need a connection.</p>
          </div>
        </div>
        <div class="shared">
          ${plate('gate')}
          <h3>Working together in Garden</h3>
          <p>In a workspace you can edit, choose Explore. Open your notebook file and choose <strong>Save to Garden</strong>. Review it before creating a document everyone in the workspace can read.</p>
          <p>Working on your own? In SPARQL, choose <strong>In this tab</strong> to question just the statements you loaded. Keep a selection on a private device to revisit from Home.</p>
          ${action(links.garden, 'Open Garden')}
          <span class="small">Account required</span>
        </div>
      </section>`
}
