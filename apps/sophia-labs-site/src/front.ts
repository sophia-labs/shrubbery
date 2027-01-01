/** The front page. The printed examples use the reader's own records at build time. */
import { folio } from '@shrubbery/nucleus/folio'
import { signSvg } from '@shrubbery/nucleus/signs'
import { letterCard } from './letters.js'
import { plate } from './plates.js'
import { FOOTNOTE_ANSWER, FOOTNOTE_QUERY } from './footnote.js'
import { darwin, letters, quartos, titles, exampleContext } from './sources.js'
import { BROCHURES, CITATION, DESKTOP_VERSION, ENGINE_VERSION, HERO, REVISED } from './content.js'
import { arrow, e, header, footer } from './furniture.js'
import type { SiteConfig } from './config.js'

/** The numbered sections, in order: the anchor and the heading. The contents list prints the same words. */
export const SECTIONS = [
  ['cases', 'Hamlet in two editions'],
  ['dates', 'Darwin’s two dates'],
  ['letters', 'Five letters, three paths'],
  ['collections', 'Your own material'],
  ['handoff', 'Sharing a finding'],
  ['limits', 'Data and limits'],
  ['colophon', 'Colophon'],
] as const
const examples = ['Compare passages', 'Check a citation', 'Trace a correspondence'] as const
const signs = {
  cases: 'hamlet', dates: 'calendar', letters: 'mail', collections: 'folder',
  handoff: 'share', limits: 'scale', colophon: 'sprout',
} as const

type Section = (typeof SECTIONS)[number][0]

/** Anchors the page had before the tools moved to /tools/. Each still resolves, in the index at the end. */
export const MOVED = ['install', 'next', 'components', 'services', ...BROCHURES.map(({ id }) => id)] as const

export function frontHtml(config: SiteConfig): string {
  const { links } = config
  const turn = (href: string | null, words: string, kind = 'turn') =>
    href ? `<a href="${e(href)}" class="${kind}">${e(words)}${arrow}</a>` : ''
  /** `name` is what a screen reader's list of links says, where the words alone would not be enough. */
  const out = (href: string | null, words: string, name = '') => href ? `<a href="${e(href)}"${name ? ` aria-label="${e(name)}"` : ''}>${e(words)}</a>` : e(words)
  const head = (id: Section, device = '') => {
    const at = SECTIONS.findIndex(([name]) => name === id)
    return `<header class="head">
          <a href="#examples" class="number" aria-label="Section ${at + 1}, back to contents">${signSvg(signs[id], 26)} § ${at + 1}</a>
          <h2 id="${id}-title">${e(SECTIONS[at][1])}</h2>${device}
        </header>`
  }
  const part = (id: Section, body: string, { classes = '', device = '' } = {}) => `
      <section class="part${classes}" id="${id}" aria-labelledby="${id}-title">
        ${head(id, device)}
        ${body}
      </section>`

  /** What each address serves. The Q2 page modernizes the spelling, although the edition's menu calls it a transcription. */
  const served = { Q1: 'old-spelling transcription', Q2: 'modern-spelling text' }
  const readings = quartos.map((q) => {
    const prefix = 'To be, or not to be, '
    if (!q.text.startsWith(prefix)) throw new Error('Check the new quarto text before marking the difference.')
    return `<div class="slip">
            <p class="edition"><span>${e(q.title)}, ${e(q.year)}</span><span>${e(q.code)}</span></p>
            <blockquote>${e(prefix)}<br><mark>${e(q.text.slice(prefix.length))}</mark></blockquote>
            <p class="cite">${e(q.author)}, <cite>${e(q.publication)}</cite>, ${e(q.title.toLowerCase())} (${e(q.year)}). ${e(q.locator)}. ${out(q.url, q.source)}, ${served[q.code]}.</p>
          </div>`
  }).join('')

  const [cover, heading, letter] = darwin
  const [weimarCover, weimarTitle, weimarHeading, basel] = titles

  return `${header(config, 'front')}
    <main id="main">
      <section class="hero" aria-labelledby="hero-title">
        <div class="invitation">
          <p class="kicker">${e(HERO.kicker)}</p>
          <h1 id="hero-title">${e(HERO.headline)} <em>${e(HERO.continuation)}</em></h1>
          <p class="lede">${e(HERO.lede)}</p>
          <div class="buttons">
            ${turn(links.reader, 'Open the reader', 'primary')}
            ${links.desktop ? `<a href="${e(links.desktop)}" class="secondary">Download the desktop app</a>` : ''}
          </div>
          <p class="small">${links.desktop ? e(HERO.small) : ''} <a href="#offline" aria-label="Work offline: download the reader">Work offline</a></p>
        </div>
        <svg class="plate folio" aria-hidden="true" viewBox="0 0 1200 960" width="1200" height="960">
          <path fill="currentColor" fill-rule="evenodd" d="${folio}"/>
        </svg>
      </section>
      <nav id="examples" class="contents" aria-label="Contents">
        <ol class="examples">${examples.map((label, i) => {
          const [id, title] = SECTIONS[i]
          return `
          <li><a href="#${id}">
            ${signSvg(signs[id], 54)}
            <span><span class="number">§ ${i + 1} &nbsp; ${e(label)}</span><strong>${e(title)}</strong></span>
            ${signSvg('arrow-down', 22)}
          </a></li>`
        }).join('')}
        </ol>
        <ol class="reference" start="${examples.length + 1}">${SECTIONS.slice(examples.length).map(([id, title], i) => `
          <li><a href="#${id}"><span class="number">§ ${i + 1 + examples.length}</span> ${e(title)}</a></li>`).join('')}
        </ol>
      </nav>${part('cases', `<div class="matter">
          <p>The first quarto of <cite>Hamlet</cite> (1603) and the second (${e(quartos[1].year)}) agree through the second “be”, then part. “I” is a usual spelling of the time for the word we write “ay”. The difference alone cannot tell us which reading came first, or how Q1’s came to be printed.</p>
        </div>
        <div class="facing">
          ${plate('yorick')}
          ${readings}
        </div>
        <h3 class="aside">The footnote, queried</h3>
        <div class="matter">
          <p>In the reader each citation above is data as well as text. This SPARQL query searches the two excerpts for the word “question” and returns the title and the place of each one that has it.</p>
          <pre class="query" role="region" tabindex="0" aria-label="SPARQL query"><code>${e(FOOTNOTE_QUERY)}</code></pre>
          <table class="ledger answer">
            <caption>The answer</caption>
            <thead><tr><th scope="col">?text</th><th scope="col">?place</th></tr></thead>
            <tbody>${FOOTNOTE_ANSWER.map(({ text, place }) => `<tr><th scope="row">${e(text)}</th><td>${e(place)}</td></tr>`).join('')}</tbody>
          </table>
          <p class="cite">TLN is the through line number, taken from the First Folio of 1623 and used here for all the texts. It is not a page number. The Q1 and Q2 line numbers are the edition’s. Its page for Q2 modernizes the spelling, so the words above are evidence for the reading and not for how the quarto spells it. We did not consult a surviving copy.</p>
          ${turn(links.hamlet, 'Open the comparison')}
        </div>`)}${part('dates', `<div class="matter">
          <p>In 1858 the journal of the Linnean Society printed an abstract that Darwin had enclosed in a letter to Asa Gray the year before. The covering letter on page 45 lists it under October. The heading on page 50 dates the letter to 5 September, and so does the letter; its editors supply the year.</p>
          <table class="ledger records">
            <caption>Three records of the letter’s date</caption>
            <thead><tr><th scope="col">Record</th><th scope="col">Date given</th></tr></thead>
            <tbody>
              <tr><th scope="row">${out(cover.url, cover.name)}<span>Lyell and Hooker, covering letter</span></th><td class="reading">${e(cover.date)}</td></tr>
              <tr><th scope="row">${out(heading.url, heading.name)}<span>Heading over the abstract</span></th><td class="reading">${e(heading.date)}</td></tr>
              <tr><th scope="row">${out(letter.url, letter.name)}<span>Darwin to Asa Gray</span></th><td class="reading">5 September [1857]</td></tr>
            </tbody>
          </table>
          <p>The example puts the three records side by side. You can keep both dates, write down which one you would cite and why, and save the note with the citations.</p>
          <p>The editors of the <cite>Correspondence</cite> explain the October date. Lyell and Hooker took it from Darwin’s note on the back of his draft of the abstract; Darwin then wrote to Gray to find the right one; the printed text was not corrected (${out(letters[4].url, 'letter 2299', 'Letter 2299, note 6, Darwin Correspondence Project')}, note 6).</p>
          ${turn(links.darwin, 'Open the three records')}
          <p>A second version separates what a passage reports from what a catalogue asserts. Two of its graphs describe the printed pages; the third is a catalogue entry we wrote for the exercise, and only that one asserts a date.</p>
          ${turn(links.claims, 'Open the catalogue exercise')}
        </div>`)}${part('letters', `<div class="matter">
          <p>Among five letters of 1857 and 1858, four link Darwin to the Linnean Society. If only senders and recipients count, there are three shortest paths, each through two letters: one by way of Hooker, two by way of Lyell. If mentions count too, there is one path, and it is shorter: letter 2299, from Lyell and Hooker to the Society, names Darwin. The fifth letter, 2136 to Asa Gray, is on no path. It is the letter dated in § 2.</p>
          ${letterCard(e)}
          <p>The question is one of method: whether being named in a letter is the same kind of link as writing or receiving one. The reader keeps the two relations apart and lists the statements each path rests on. The five letters, and the mentions we recorded in them, are our selection from the Darwin Correspondence Project, not a complete register. Paths through your own letters need them as linked data: from a Zotero export the reader takes no recipients.</p>
          ${turn(links.letters, 'Open the five letters', links.mentions ? 'turn follow-mail' : 'turn')}
          ${turn(links.letters ? links.mentions : null, 'Open the shorter path', 'turn follow-mentions')}
        </div>`, { classes: ' correspondence', device: `
          ${plate('swift')}` })}${part('collections', `<div class="matter">
          <h3>A Zotero library</h3>
          <p>The reader opens a collection exported from Zotero as CSL JSON, or two of them together. It lists repeated titles, DOIs and ISBNs, and records with no year, no link, or a passage with no page or line. It never merges two records because their titles match. The example holds two translators of the <cite>Odyssey</cite> with the initials R. F.: Robert Fitzgerald (Everyman’s Library, 1992) and Robert Fagles (Penguin Classics, 2006). The years are those of these editions, not of the translations.</p>
          ${turn(links.odyssey, 'Open the two Odysseys')}
          <h3>Passages from two editions</h3>
          <p>Paste two excerpts; each can carry its edition, its page or line, and a link. The reader aligns the words and the punctuation and marks where they differ. It compares excerpts and does not collate whole editions. A longer list can come as a CSV or TSV table with a title column.</p>
          ${turn(links.passages, 'Paste two passages')}
          <h3>Linked data</h3>
          <p>RDF files open with their named graphs intact, and SPARQL runs over them in the tab. The example is a Weimar copy (C 4577) of the new edition of Nietzsche’s <cite lang="de">Geburt der Tragödie</cite>, catalogued as [1886]. The cover has the words <i lang="de">aus dem Geiste der Musik</i>, the title page does not, and the heading eighteen scans later has them again.</p>
          ${turn(links.nietzsche, 'Open the title pages')}
          <table class="ledger limits">
            <caption>What the reader takes in, and what it does not</caption>
            <tbody>
              <tr><th scope="row">Files</th><td>One or two at a time, up to 16 MB each</td></tr>
              <tr><th scope="row">Statements</th><td>120,000 in total</td></tr>
              <tr><th scope="row">Bibliographies and tables</th><td>40,000 records at most, but the limit on statements usually comes first. An ordinary article makes about twelve, so about 10,000 articles</td></tr>
              <tr><th scope="row">Pasted passages</th><td>32,000 characters a side. Differences are marked up to 1,600 words, spaces and marks a side; above that the two texts are shown unmarked</td></tr>
              <tr><th scope="row">Imported from Zotero</th><td>Title, type, authors, editors, translators, edition, year, journal or book title, publisher, pages, language, DOI, ISBN, link and abstract</td></tr>
              <tr><th scope="row">Not imported from Zotero</th><td>Month and day, place of publication, volume, issue, series number, call number and location in an archive, recipients and other roles, Extra, tags, notes, attachments and PDFs</td></tr>
              <tr><th scope="row">Queries</th><td>Stopped after 16 seconds</td></tr>
            </tbody>
          </table>
        </div>`)}${part('handoff', `<div class="matter">
          <p>A finding is something you chose to keep: a passage, a path or a statement, with its citation where the source gives one, the statements behind it and your note. The <cite>Hamlet</cite> comparison, kept, holds both readings and both citations. A query can be kept with the answer on screen, up to 100 rows; it has no statements behind it to check.</p>
          <h3>The notebook file</h3>
          <p>Findings are kept in a notebook, which you save as a file ending in <code>.sophia.json</code>. The tab keeps no copy once it is closed. For a draft, the same findings export as Markdown or plain text.</p>
          <h3>A copy for someone else</h3>
          <p><strong>Share a copy</strong> writes a second file with only the findings you pick. Your notes are left out unless you include them. Your colleague opens the file, loads the same data files, unchanged and in the same order, and has the reader look for each statement in them. It reports a different value, a missing statement and a missing graph as separate things, and says when a statement cannot be compared. A Zotero export made from another library is a different file, so its statements are reported as a missing graph and not as a disagreement. The reader does not check the citations, and cannot tell either of you whether a source is right.</p>
          <h3 id="offline">The offline reader</h3>
          <p>The reader also comes as a ZIP. Unzip it and open <code>Sophia.html</code>; it needs no connection, except to follow a link to a source.</p>
          <a href="/Sophia-reader.zip" class="turn">Download the offline reader (ZIP)${arrow}</a>
          <h3>Garden</h3>
          <p>Garden is the hosted workspace, for people who share one. It needs an account. The reader inside a Garden workspace that you can edit has one more button, <strong>Save to Garden</strong>, which turns the findings you pick into a document that every member can read. The reader on this site and the offline copy do not have it.</p>
        </div>`)}${part('limits', `<div class="matter">
          <table class="ledger where" role="table">
            <caption>Where files are kept, and what is sent</caption>
            <thead role="rowgroup"><tr role="row"><td role="cell"></td><th scope="col" role="columnheader">Where your files are</th><th scope="col" role="columnheader">What leaves your machine</th></tr></thead>
            <tbody role="rowgroup">
              <tr role="row"><th scope="row" role="rowheader">The reader, here or offline</th><td role="cell"><span class="cell-label" aria-hidden="true">Where your files are</span> In the memory of the tab. Nothing is stored unless you save a file, and there is no account.</td><td role="cell"><span class="cell-label" aria-hidden="true">What leaves your machine</span> Nothing you open or type. Here, the page fetches its own code from this site, and its security policy blocks requests to any other.</td></tr>
              <tr role="row"><th scope="row" role="rowheader">The desktop app</th><td role="cell"><span class="cell-label" aria-hidden="true">Where your files are</span> In a folder called <code>sophia</code> in your home folder, unless Sophia already keeps one elsewhere on this computer. There is no account.</td><td role="cell"><span class="cell-label" aria-hidden="true">What leaves your machine</span> These, when you use them, and nothing else that we know of. Chat, and the agents in a Sophia Compute workflow, send your messages or the workflow’s instructions, and what the model reads, to the model provider (OpenRouter). The image tools send it the image, if there is one, and the instruction. Setting up semantic search downloads a model. Importing a web page fetches it.</td></tr>
              <tr role="row"><th scope="row" role="rowheader">Garden</th><td role="cell"><span class="cell-label" aria-hidden="true">Where your files are</span> On hosted servers, under your account.</td><td role="cell"><span class="cell-label" aria-hidden="true">What leaves your machine</span> Everything you put in it.</td></tr>
              <tr role="row"><th scope="row" role="rowheader">This site</th><td role="cell"><span class="cell-label" aria-hidden="true">Where your files are</span> It has no forms and no accounts.</td><td role="cell"><span class="cell-label" aria-hidden="true">What leaves your machine</span> The request for the page. There is no analytics script.</td></tr>
            </tbody>
          </table>
          <h3>Language models</h3>
          <p>The reader uses none. Its comparisons, paths and queries are ordinary programs, and they do not guess. In the desktop app these call a model on the provider’s servers: chat, the agents of Sophia Compute, and the tools that make or edit an image. Each needs a model key of your own. Chat starts with the app. Sophia Compute starts when a workflow is run, or with the app once you enable it. Semantic search uses a small model that runs on your own machine.</p>
          <h3>Formats</h3>
          <p>The reader opens CSL JSON, CSV, TSV, Turtle, TriG, N-Triples and N&#8209;Quads. It writes notebooks as JSON, findings as Markdown or plain text, statements as N&#8209;Quads, queries as SPARQL text, and their answers as SPARQL Results JSON.</p>
          <h3>If the project ends</h3>
          <p>The offline reader is a file you have, and it opens your notebooks without this site. A notebook is JSON with its statements inside as N&#8209;Quads, which other RDF software reads. The source of the reader, the desktop app and the engine is public, and its license lets you change it for noncommercial use.</p>
          <h3>A known fault</h3>
          <p class="caution">Keep backups. Engine ${e(ENGINE_VERSION)} can overwrite an existing document when it retries a failed creation. ${links.repair ? `<a href="${e(links.repair)}">The fix is in the source</a>` : 'The fix is in the source'} but not yet in an engine release. This is the engine the <a href="/tools/#install">command-line tools</a> install. The desktop app ${e(DESKTOP_VERSION)} was built from later source that has the fix.</p>
        </div>`)}${part('colophon', `<dl class="matter imprint">
          <dt>Made by</dt>
          <dd>Sophia Labs.</dd>${config.contactEmail ? `
          <dt>Contact</dt>
          <dd><a href="mailto:${e(config.contactEmail)}">${e(config.contactEmail)}</a></dd>` : ''}
          <dt>License</dt>
          <dd>${out(links.license, 'PolyForm Noncommercial 1.0.0')} for the reader, the desktop app and the engine. The source is public. Anyone may use it for noncommercial purposes, and an educational institution or public research organization may use it whatever its funding. Commercial use needs a separate agreement. Under the MIT license instead: the command-line tools, and two services that come with the app and the engine, chat (Vehicle) and Sophia Compute.</dd>
          <dt>To cite</dt>
          <dd>${e(CITATION).replace(/https:\S+$/, '<span class="address">$&</span>')}</dd>
          <dt>Sources</dt>
          <dd><ul class="works">
            <li><cite>Hamlet</cite>, Internet Shakespeare Editions: ${out(quartos[0].url, 'Q1', 'Q1 of Hamlet, old-spelling transcription')} (1603), ${served.Q1}; ${out(quartos[1].url, 'Q2', 'Q2 of Hamlet, modern-spelling text')} (${e(quartos[1].year)}), ${served.Q2}; ${out(exampleContext, 'textual introduction', 'Hamlet, textual introduction')}.</li>
            <li>Darwin Correspondence Project, letters ${letters.map(({ url }) => url.replace(/^.*-/, '')).map((number, i) => out(letters[i].url, number, `Letter ${number}, Darwin Correspondence Project`)).join(', ')}.</li>
            <li>Darwin and Wallace, <cite>Journal of the Proceedings of the Linnean Society</cite>, Zoology 3 (1858), pp. 45 and 50. ${out(cover.url, 'Darwin Online, F350')}.</li>
            <li>Nietzsche, <cite lang="de">Die Geburt der Tragödie</cite>. <span lang="de">Herzogin Anna Amalia Bibliothek</span>, Weimar, C 4577, catalogued as [1886], scans ${out(weimarCover.url, '3', 'Scan 3, the cover, Weimar C 4577')}, ${out(weimarTitle.url, '8', 'Scan 8, the title page, Weimar C 4577')} and ${out(weimarHeading.url, '26', 'Scan 26, the inner heading, Weimar C 4577')}. <span lang="de">Universitätsbibliothek Basel</span>, if 260, ${out(basel.url, 'title page', 'Basel copy, title page')} (Leipzig: Fritzsch, 1872).</li>
          </ul></dd>
          <dt>Type</dt>
          <dd>Literata and Public Sans, with JetBrains Mono for code.</dd>
          <dt>This revision</dt>
          <dd>${e(REVISED)}. Desktop app ${e(DESKTOP_VERSION)}${config.releaseVersion ? `, command-line tools ${e(config.releaseVersion)}` : ''}, engine ${e(ENGINE_VERSION)}.</dd>
        </dl>`)}
      <section class="part index" id="install" aria-labelledby="index-title">
        <header class="head"><h2 id="index-title">Index to the tools page</h2></header>
        <div class="matter">
          <p>The desktop app’s first run, the command-line install and the parts of the engine are on a <a href="/tools/">page of their own</a>. Trying the reader needs none of them.</p>
          <ul>
            <li><a href="/tools/#install">Command-line install</a></li>
            <li id="next"><a href="/tools/#next">A local project</a></li>
            <li id="components"><a href="/tools/#components">Components</a></li>${BROCHURES.map(({ id, name }) => `
            <li id="${id}"><a href="/tools/#${id}">${e(name)}</a></li>`).join('')}
            <li id="services"><a href="/tools/#services">Services</a></li>
          </ul>
        </div>
      </section>
      <div class="tailpiece">${plate('shelves')}</div>
    </main>
    ${footer(config)}`
}
