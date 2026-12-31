import { signSvg } from '@shrubbery/nucleus/signs'
import { readPublicDocument } from './public-shell.js'
import { saveFile } from '../explorer/notebook.js'

export interface SavedDocument {
  readonly documentId: string
  readonly revision: number
  readonly title: string
  /** Rechecks the snapshot's authority. Never fetches or joins a room. */
  read(): Uint8Array | undefined
}

/** Share the public shell's text projection. A URL, query, or HTML inside
 * a document is never interpreted by this reader. */
export function savedText(item: SavedDocument): string | undefined {
  const bytes = item.read()
  if (!bytes) return
  if (!bytes.length) return ''
  const doc = readPublicDocument(item.documentId, bytes, item.title)
  return (doc.blocks ?? []).map(block => {
    const text = block.content ?? ''
    switch (block.type) {
      case 'todo': return (block.checked ? '☑ ' : '☐ ') + text
      case 'bullet': return '• ' + text
      case 'quote': return '› ' + text
      case 'divider': return '⁂'
      case 'image': return block.alt ? '[Image · ' + block.alt + ']' : '[Image]'
      case 'table': return (block.rows ?? []).map(row => row.cells.map(cell => cell.content).join('\t')).join('\n')
      default: return text
    }
  }).join('\n\n')
}

function excerpt(text: string, match: RegExpExecArray) {
  const start = Math.max(0, match.index - 52)
  const end = match.index + match[0].length + 90
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

function highlight(node: HTMLElement, text: string, pattern: RegExp | undefined, limit: number) {
  if (!pattern) {
    node.textContent = text
    return
  }
  let end = 0
  for (const hit of text.matchAll(new RegExp(pattern.source, 'giu'))) {
    const mark = document.createElement('mark')
    mark.textContent = hit[0]
    node.append(text.slice(end, hit.index), mark)
    end = hit.index + hit[0].length
    if (--limit <= 0) break
  }
  node.append(text.slice(end))
}

interface Match { item: SavedDocument; snippet?: string }

/** Decode one document at a time during a search. A list of titles never
 * reads a body. Results retain only a short passage and a scoped reader. */
export function showSavedDocuments(
  root: HTMLElement, sources: SavedDocument[], current: () => boolean, close: () => void,
): () => void {
  const items = sources.slice().sort((a, b) => a.title.localeCompare(b.title) || a.documentId.localeCompare(b.documentId))
  root.innerHTML = [
    '<div class="tools"><button type="button" id="copyBack">' + signSvg('arrow-left') + ' Saved copy</button>',
    '<span>Saved text · Excludes drafts, media and comments</span></div>',
    '<section id="documentList">',
    '<form role="search"><input type="search" maxlength="200" aria-label="Find a title or phrase" placeholder="Find a title or phrase">',
    '<button type="submit">Find</button><button id="resetSearch" type="button" hidden>Clear</button></form>',
    '<p role="status" id="matches"></p><ul></ul><button type="button" hidden id="moreDocuments">Show more</button></section>',
    '<article hidden><div class="tools"><button type="button" id="listBack">' + signSvg('arrow-left') + ' Documents</button>',
    '<button type="button" id="saveText">Download text</button></div>',
    '<h3 tabindex="-1" dir="auto"></h3><small></small><div class="page" dir="auto"></div></article>',
  ].join('')
  const button = (id: string) => root.querySelector<HTMLButtonElement>('#' + id)!
  const input = root.querySelector('input')!
  const list = root.querySelector<HTMLElement>('#documentList')!
  const rows = list.querySelector('ul')!
  const count = list.querySelector<HTMLElement>('#matches')!
  const article = root.querySelector('article')!
  const heading = article.querySelector('h3')!
  const body = article.querySelector<HTMLElement>('.page')!
  const more = button('moreDocuments')
  const reset = button('resetSearch')
  const changed = 'The saved copy changed. Close and reopen it.'
  let version = 0
  let selected: HTMLButtonElement | undefined
  let results: Match[] = []
  let shown = 0
  let pattern: RegExp | undefined

  function display(item: SavedDocument, from: HTMLButtonElement) {
    if (!current()) return
    let text: string | undefined
    try { text = savedText(item) } catch {
      count.textContent = 'This document could not be read. Open the live workspace to check it.'
      return
    }
    if (text === undefined) {
      count.textContent = changed
      return
    }
    selected = from
    heading.textContent = item.title
    article.querySelector('small')!.textContent = 'Saved document revision ' + item.revision + ' · ' + item.documentId
    body.replaceChildren()
    highlight(body, text || 'No readable text in this copy.', pattern, 250)
    const save = button('saveText')
    save.disabled = !text
    save.onclick = () => {
      if (current() && text) saveFile(item.title + '\n\n' + text + '\n', 'Saved document ' + item.revision + '.txt', 'text/plain')
    }
    list.hidden = true
    article.hidden = false
    heading.focus()
    body.querySelector('mark')?.scrollIntoView({ block: 'center' })
  }
  function appendRows() {
    for (const { item, snippet } of results.slice(shown, shown + 30)) {
      const row = document.createElement('li')
      const open = document.createElement('button')
      open.type = 'button'
      open.dir = 'auto'
      highlight(open, item.title, pattern, 8)
      if (snippet) {
        const span = document.createElement('span')
        highlight(span, snippet, pattern, 12)
        open.append(span)
      }
      open.onclick = () => display(item, open)
      row.append(open)
      rows.append(row)
      shown++
    }
    more.hidden = shown >= results.length
  }
  async function search() {
    const id = ++version
    if (!current()) return
    const term = input.value.trim()
    reset.hidden = !input.value
    const find = term ? new RegExp(term.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'iu') : undefined
    rows.replaceChildren()
    more.hidden = true
    const hits: Match[] = []
    let skipped = 0
    let slice = performance.now()
    for (const item of items) {
      if (!find) {
        hits.push({ item })
        continue
      }
      if (performance.now() - slice >= 12) {
        count.textContent = 'Searching saved documents…'
        await new Promise(resolve => setTimeout(resolve, 0))
        if (version !== id || !current()) return
        slice = performance.now()
      }
      try {
        const text = savedText(item)
        if (text === undefined) {
          count.textContent = changed
          return
        }
        const hit = find.exec(text)
        if (hit) hits.push({ item, snippet: excerpt(text, hit) })
        else if (find.test(item.title)) hits.push({ item })
      } catch {
        skipped++
        if (find.test(item.title)) hits.push({ item })
      }
    }
    if (version !== id || !current()) return
    results = hits
    pattern = find
    count.textContent = (find ? hits.length + ' of ' : '') + items.length +
      (items.length === 1 ? ' document' : ' documents') + (find ? ' for “' + term + '”' : ' on this device') +
      (skipped ? ' · ' + skipped + ' could only be searched by title' : '')
    shown = 0
    appendRows()
  }
  button('copyBack').onclick = close
  button('listBack').onclick = () => {
    article.hidden = true
    list.hidden = false
    button('saveText').onclick = null
    body.replaceChildren()
    selected?.focus()
  }
  more.onclick = () => {
    const previous = shown
    appendRows()
    rows.children[previous]?.querySelector('button')?.focus()
  }
  list.querySelector('form')!.onsubmit = event => { event.preventDefault(); void search() }
  input.oninput = () => {
    reset.hidden = !input.value
    if (!input.value) void search()
  }
  reset.onclick = () => { input.value = ''; void search(); input.focus() }
  void search()
  button('copyBack').focus()
  return () => {
    version++
    root.replaceChildren()
  }
}
