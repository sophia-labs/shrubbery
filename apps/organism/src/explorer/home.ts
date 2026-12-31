import { signInk } from '@shrubbery/nucleus/signs'
import { sign } from './sign.js'
import { folio } from './engraving.js'
import { accept } from './inputs.js'
import { dateQuestion } from './darwin-sources.js'
import { correspondenceQuestion } from './correspondence.js'
import { question } from './quartos.js'
import { escapeText } from './notebook.js'

const paths = {
  search: 'search', book: 'book', upload: 'upload', layers: 'layers', compare: 'compare',
  query: 'terminal', trail: 'network', route: 'route', arrow: 'arrow-right', eye: 'eye',
} as const
export const icon = (name: keyof typeof paths) =>
  '<svg class="glyph" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">' +
  signInk(paths[name]) + '</svg>'

const way = (id: string, name: keyof typeof paths, label: string, help: string) =>
  '<button class="way" id="' +
  id +
  '" aria-label="' +
  label +
  '"><span class="glass-icon">' +
  icon(name) +
  '</span><span><strong>' +
  label +
  '</strong><small>' +
  help +
  '</small></span>' +
  icon('arrow') +
  '</button>'

export function homeLayout(title: string, live: boolean, guest: boolean, client = false) {
  const local = !live
  return (
    '<div class="desk"><div class="home-heading">' +
    '<div class="home-top"><span class="eyebrow">' +
    icon(live ? 'layers' : 'eye') +
    (live ? '<span>Read-only<span class="homeWide"> browsing</span></span>' : 'Local to this tab') +
    '</span>' +
    folio() +
    '<div class="spacer"></div><button class="soft" id="homeNotebook">' +
    icon('book') +
    '<span>Notebook</span></button>' +
    (live ? '<button class="soft" id="quickFile">' + icon('upload') + 'Open file</button>' : '') +
    '</div>' +
    '<div class="home-title"><h1 id="explorerTitle">' +
    (live ? 'Explore <em>' + escapeText(title) + '</em>' : 'Explore your sources') +
    '</h1>' +
    (local
      ? '<p>Compare passages, follow a citation, or see which sources share an author. Files open in your browser.</p>'
      : '') +
    '</div></div>' +
    (live
      ? '<section class="lookup">' +
        '<div class="entry-actions">' +
        icon('search') +
        '<input type="search" autocomplete="off" maxlength="320" aria-label="Find a resource or passage" placeholder="Name, title or text"><kbd>/</kbd><button class="primary" id="find" disabled>Search</button></div>' +
        '<details id="scopes"><summary>Choose graphs</summary><div class="scope-controls"><div class="row wrap">' +
        '<button class="plain" id="preferred">Data and types</button><button class="plain" id="docLayers" hidden>Documents</button><button class="plain" id="all">All</button><button class="plain" id="none">None</button>' +
        '<input type="search" id="filter" placeholder="Filter graph names" aria-label="Filter named graphs"></div>' +
        '<div class="layers"></div><button class="link" id="defaultGraph">Open the default graph separately</button></div></details><button class="link" id="blankGraphs" hidden></button><button class="link" id="documents" hidden>' +
        icon('book') +
        '<span>Garden documents</span></button></section>'
      : '') +
    '<div id="notice"><span role="status"></span><button class="plain" id="cancel" hidden>Cancel</button><button id="retry" class="plain" hidden>Retry</button></div>' +
    '<div id="result" class="glass" hidden><div class="row wrap"><h2></h2><div class="spacer"></div><button class="plain" id="fullText" hidden>Search all text and IRIs</button><button class="plain" id="dismiss">Close ' + sign('x') + '</button></div><div class="matches"></div></div>' +
    '<div class="recent" hidden></div>' +
    (live
      ? '<div id="directories" class="dirShortcuts" hidden></div><div class="widgets">' +
        '<section class="glass inventory"><div class="row wrap"><h2>In this collection</h2><div class="spacer"></div><div class="switch" role="group" aria-label="Browse by">' +
        '<button data-kind="types" aria-pressed="true">Types</button><button data-kind="links" aria-pressed="false">Relationships</button><button data-kind="graphs" aria-pressed="false">Graphs</button>' +
        '</div></div><div id="buckets" aria-live="polite"></div><div id="graphCounts" class="row wrap" hidden><button class="plain" id="countGraphs">Count statements</button><span class="caption" aria-live="polite"></span></div><div class="inventory-foot"><span class="caption"></span><div class="spacer"></div><button id="fresh" title="Refresh graph names and summary" aria-label="Refresh graph names and summary" disabled>' + sign('refresh') + '</button><button id="prevBucket" aria-label="Previous group">' + sign('arrow-left') + '</button><button id="nextBucket" aria-label="Next group">' + sign('arrow-right') + '</button></div></section>' +
        '<section class="glass paths"><h2>Investigate</h2>' +
        way('browse', 'trail', 'Browse connections', 'Group records by what they share.') +
        way('trace', 'route', 'Find a path', 'See how two people or records connect.') +
        way('compare', 'compare', 'Compare graphs', 'Find added, shared, and missing statements.') +
        '<div id="pickPair" hidden><label>Baseline<select id="from"></select></label><label>Comparison<select id="to"></select></label><button class="primary" id="compareNow">Compare these two</button></div>' +
        way('query', 'query', 'SPARQL', client ? 'Run a query and take it to Jupyter.' : 'Run a query in the live workspace.') +
        '</section></div>'
      : '') +
    '<div class="supplements">' +
    '<section class="glass bring"><div class="eyebrow">' +
    icon('upload') +
    'From your device</div><h2>Open a collection</h2>' +
    '<p>Drop a Zotero CSL JSON export, a CSV or TSV table, or an RDF file. Choose two files to compare them. Up to 16 MB each.</p>' +
    '<div class="row wrap"><button id="filePick" class="primary">Zotero or table</button><button id="rdfPick" class="plain">Open local RDF</button><button class="link" id="sampleCSV">CSV template ' + sign('download') + '</button></div>' +
    '<input type="file" id="file" hidden multiple accept="' +
    accept +
    '">' +
    '<details class="how"><summary>Preparing a file</summary><p>In Zotero, right-click a collection, choose Export Collection, then CSL JSON. This imports bibliographic fields and abstracts. Notes, PDFs and attachments stay in Zotero.</p><button class="link" id="odyssey">Try two editions of the Odyssey ' + sign('arrow-right') + '</button><p>In a table, include a title column. Add author, editor, translator, year, edition, language, ISBN, passage, locator, publication, source, subjects and url where available. Use semicolons to separate names or subjects. Other columns are ignored.</p><p>RDF formats include Turtle, TriG, N-Triples and N-Quads. Open two RDF files, or mix two tables and bibliographies. The total limit is 120,000 statements. Local files stay in this tab unless you explicitly save or export findings.</p></details>' +
    '<button id="paste" class="link pasteLink">Paste two passages ' +
    icon('arrow') +
    '</button>' +
    '<div class="resume"><div class="eyebrow">' +
    icon('book') +
    'Research notebook</div>' +
    '<h2 id="resumeHeading">Pick up a thread</h2><p id="resumeDescription">Reopen a .sophia.json notebook to read your notes and explore the statements behind each finding. You can check them against a new copy of your sources.</p>' +
    '<div class="row wrap"><button id="continueNotebook" class="primary" hidden>Review findings</button><button id="restoreNotebook" class="plain">Open notebook file</button></div></div></section>' +
    '<section class="glass specimen"><div class="eyebrow">Worked examples</div>' +
    '<h2>' +
    question +
    '</h2><p>Put a line from two early editions side by side. Check the difference against the edition’s pages.</p>' +
    '<button id="example" class="link">Compare the quartos ' +
    icon('arrow') +
    '</button><h2>' +
    dateQuestion +
    '</h2><p>One journal, two dates. Which goes in the catalogue?</p>' +
    '<div class="row wrap"><button id="dates" class="link">Compare the records ' +
    icon('arrow') +
    '</button><button id="claims" class="link">Check the claims ' +
    icon('arrow') +
    '</button></div><h2>How many titles does one book have?</h2>' +
    '<p>Nietzsche’s title changes twice within a single copy.</p>' +
    '<button id="titles" class="link">Check the title pages ' +
    icon('arrow') +
    '</button><h2>' +
    correspondenceQuestion +
    '</h2><p>Five letters. What changes if a mention counts as a link?</p>' +
    '<button id="letters" class="link">Trace the correspondence ' +
    icon('arrow') +
    '</button></section>' +
    '</div>' +
    (live
      ? '<p class="caption home-foot">Search starts with titles and names. Browse loads up to 100,000 statements from your selection. SPARQL runs against the whole workspace.</p>'
      : guest
        ? '<p class="caption home-foot">For a shared workspace, <a href="/home" target="_blank" rel="noopener noreferrer">open Garden ' + sign('arrow-up-right') + '</a>. Local files and notebooks stay separate.</p>'
        : '<p class="caption home-foot"><a href="/home">Choose a Garden workspace</a> to explore its graphs.</p>') +
    '</div>'
  )
}
