import { sign, type SignName } from './sign.js'
import { chooseFindings } from './share.js'
import { evidenceBlocks, parseRun, type RecordedQuery } from './query-record.js'
import { report, type Inspect } from './evidence.js'
import { readFiles } from './inputs.js'
import type { Dataset } from './source.js'
import { sourceURL } from './collection.js'
export type Reference = { citation: string; url: string; text: string }
export interface Finding {
  dataset: string
  title: string
  scope: string
  partial: string
  quads: string[]
  note: string
  references?: Reference[]
  run?: RecordedQuery
}
export type StorageConfirmation = 'published' | 'journaled' | 'unconfirmed'
export interface Destination {
  label: string
  preview: (entries: Finding[]) => string
  create: (
    entries: Finding[],
    title: string,
  ) => Promise<{ href: string; title: string; storage: StorageConfirmation }>
}
const VERSION = 'sophia.notebook/1'
const WITH_RUNS = 'sophia.notebook/2'
const maxSize = 16_000_000
const pageSize = 12
const maxReferences = 128
// Attach a navigation warning only while there is unsaved work. No local
// persistence or identity is needed and a saved notebook can use the bfcache.
const sessions = new WeakMap<Finding[], (dirty: boolean) => void>()
export function trackNotebook(book: Finding[], onDirty?: (dirty: boolean) => void) {
  const warn = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    event.returnValue = true
  }
  const change = (dirty: boolean) => {
    onDirty?.(dirty && book.length > 0)
    if (dirty && book.length) window.addEventListener('beforeunload', warn)
    else window.removeEventListener('beforeunload', warn)
  }
  sessions.set(book, change)
  return () => {
    change(false)
    sessions.delete(book)
  }
}
export function notebookChanged(book: Finding[]) {
  sessions.get(book)?.(true)
}
export function escapeText(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
export function saveFile(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
function field(v: unknown) {
  if (typeof v !== 'string') throw Error('Invalid notebook field.')
  return v
}
function checkReferences(value: Finding) {
  if (
    value.references !== undefined &&
    (!Array.isArray(value.references) || value.references.length > maxReferences)
  )
    throw Error('Expected up to ' + maxReferences + ' source references in a finding.')
}
export function pack(entries: Finding[]) {
  entries.forEach(checkReferences)
  const format = entries.some((entry) => !!entry.run) ? WITH_RUNS : VERSION
  const s = JSON.stringify({ format, entries }, null, 2)
  if (new Blob([s]).size > maxSize)
    throw Error('This notebook exceeds 16 MB. Download the text or keep fewer findings.')
  return s
}
export async function readNotebook(file: File) {
  if (file.size > maxSize) throw Error('Choose a notebook under 16 MB.')
  return unpack(await file.text())
}
export function unpack(s: string): Finding[] {
  if (new Blob([s]).size > maxSize) throw Error('Choose a notebook under 16 MB.')
  const data = JSON.parse(s)
  if (
    (data?.format !== VERSION && data?.format !== WITH_RUNS) ||
    !Array.isArray(data.entries) ||
    !data.entries.length
  )
    throw Error('Choose a notebook saved by Sophia Explorer.')
  return data.entries.map((value: Finding) => {
    const run = data.format === WITH_RUNS && value?.run ? parseRun(value.run) : undefined
    if (!value || !Array.isArray(value.quads) || (run ? value.quads.length !== 0 : !value.quads.length))
      throw Error('A finding has no recorded evidence.')
    checkReferences(value)
    const references = value.references?.map((r) => ({
      citation: field(r?.citation),
      url: sourceURL(field(r.url)),
      text: field(r.text),
    }))
    return {
      title: field(value.title),
      dataset: field(value.dataset),
      scope: field(value.scope),
      partial: field(value.partial),
      quads: value.quads.map(field),
      note: field(value.note),
      ...(references ? { references } : {}),
      ...(run ? { run } : {}),
    }
  })
}
export function mergeFindings(book: Finding[], incoming: Finding[]) {
  // Reopening a file must not silently replace a local annotation.
  const key = (f: Finding) =>
    JSON.stringify([f.dataset, f.title, f.scope, f.partial, f.quads, f.note, f.references, f.run])
  const existing = new Set(book.map(key))
  let added = 0
  for (const entry of incoming) {
    const k = key(entry)
    if (existing.has(k)) continue
    book.push(entry)
    existing.add(k)
    added++
  }
  return added
}
export function plainNotes(entries: Finding[]) {
  return entries
    .map((e, i) =>
      [
        'Finding ' + (i + 1) + ' · ' + e.dataset + ' · ' + e.scope,
        e.partial,
        e.title,
        ...(e.references || []).map((r) => [r.citation, r.url, r.text].filter(Boolean).join('\n')),
        ...(e.note ? ['Notes', e.note] : []),
        ...evidenceBlocks(e).flat(),
      ].join('\n'),
    )
    .join('\n\n')
}
// Exports may contain imported text. Keep it inert when read by a Markdown renderer.
const prose = (s: string) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/[\\&*<>\[\]^_\x60|~]/g, (c) => '\\' + c)
    .replace(
      /^([ \t]*)([#=+!-]|\d+[.)])/gm,
      (_, space, marker: string) =>
        space + (marker.length === 1 ? '\\' + marker : marker.slice(0, -1) + '\\' + marker.slice(-1)),
    )
const quote = (s: string) =>
  prose(s)
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n')
export function markdownNotes(entries: Finding[]) {
  return (
    '# Research notes\n\n' +
    entries
      .map((f, i) => {
        const parts = [
          '## ' + (i + 1) + '. ' + prose(f.title.replace(/\s+/g, ' ')),
          prose(f.dataset + ' · ' + f.scope),
        ]
        if (f.partial) parts.push('*' + prose(f.partial) + '*')
        for (const ref of f.references || []) {
          parts.push(prose(ref.citation) + (sourceURL(ref.url) ? ' · [Source](<' + sourceURL(ref.url) + '>)' : ''))
          if (ref.text) parts.push(quote(ref.text))
        }
        if (f.note) parts.push('**Note**\n\n' + prose(f.note))
        // Indentation keeps arbitrary quotes and fence sequences inside a literal block.
        for (const [heading, body] of evidenceBlocks(f)) {
          parts.push(
            '**' +
              heading +
              '**\n\n' +
              body
                .split(/\r\n?|\n/)
                .map((line) => '    ' + line)
                .join('\n'),
          )
        }
        return parts.join('\n\n')
      })
      .join('\n\n') +
    '\n'
  )
}
const h = escapeText

/** Text can include pasted titles. Escape it separately from the optional icon. */
export function buttonLabel(text: string, glyph?: SignName): string {
  if (!glyph) return h(text)
  return glyph === 'arrow-left' ? sign(glyph) + ' ' + h(text) : h(text) + ' ' + sign(glyph)
}
type Options = {
  changed: () => void
  destination?: Destination
  loaded?: { data: Dataset; title: string; inspect?: Inspect }
  openEvidence?: (data: Dataset, index: number) => void
}
export function openNotebook(host: HTMLElement, book: Finding[], options: Options) {
  const dialog = document.createElement('dialog')
  dialog.className = 'notebook'
  dialog.setAttribute('aria-label', 'Research notebook')
  host.append(dialog)
  const button = (act: string, text: string, primary = false, glyph?: SignName) =>
    '<button data-act="' + act + '" class="' + (primary ? 'primary' : 'plain') + '">' +
    buttonLabel(text, glyph) + '</button>'
  let saving = false
  let parsing: AbortController | undefined
  let checks = Promise.resolve()
  let latestCheck: HTMLElement | undefined
  dialog.oncancel = (e) => {
    if (saving) e.preventDefault()
  }
  const close = button('close', 'Close', false, 'x')
  const feedback = (text: string) => {
    const p = dialog.querySelector('[role=status]')
    if (p) p.textContent = text
  }
  let page = 0
  let copy: (() => Finding[]) | undefined
  let returnTo: 'sendNote' | 'shareNotes' = 'shareNotes'
  function render(message = '') {
    parsing?.abort()
    copy = undefined
    const total = Math.ceil(book.length / pageSize)
    page = Math.max(0, Math.min(page, total - 1))
    const start = page * pageSize
    const paging =
      total > 1
        ? '<div class="row wrap">' +
          (page ? button('pageBack', 'Previous', false, 'arrow-left') : '') +
          '<span class="caption">Findings ' +
          (start + 1) +
          '–' +
          Math.min(book.length, start + pageSize) +
          ' of ' +
          book.length +
          '</span>' +
          (page < total - 1 ? button('pageNext', 'Next', false, 'arrow-right') : '') +
          '</div>'
        : ''
    dialog.innerHTML =
      '<div class="row"><h2>Notebook</h2><div class="spacer"></div>' +
      close +
      '</div>' +
      '<p class="caption">Kept in this tab. Save a file to reopen it later. Notes and evidence can contain private text.</p>' +
      '<div class="row wrap">' +
      (book.length
        ? button('saveNotes', 'Save notebook file', true) +
          button('exportMarkdown', 'Markdown') +
          button('exportNotes', 'Plain text') +
          button('shareNotes', 'Share a copy…')
        : '') +
      button('openNotes', 'Open notebook') +
      (book.length && options.destination ? button('sendNote', 'Save to Garden…') : '') +
      '<input id="notesFile" type="file" hidden accept=".json"></div><p role="status">' +
      h(message) +
      '</p>' +
      paging +
      (book.length
        ? book
            .slice(start, start + pageSize)
            .map((entry, idx) => {
              const i = start + idx
              return (
                '<article class="linkcard" data-finding="' +
                i +
                '"><div class="meta">' +
                h(entry.dataset + ' · ' + entry.scope) +
                '</div>' +
                (entry.partial ? '<p class="caption">' + h(entry.partial) + '</p>' : '') +
                '<p class="kept">' +
                h(entry.title) +
                '</p>' +
                (entry.references || [])
                  .map(
                    (ref) =>
                      '<div class="citation">' +
                      h(ref.citation) +
                      (sourceURL(ref.url)
                        ? ' <a href="' +
                          h(sourceURL(ref.url)) +
                          '" target="_blank" rel="noopener noreferrer">Source ' + sign('arrow-up-right') + '</a>'
                        : '') +
                      (ref.text ? '<blockquote>' + h(ref.text) + '</blockquote>' : '') +
                      '</div>',
                  )
                  .join('') +
                '<textarea class="memo" aria-label="Note ' +
                (i + 1) +
                '" placeholder="Observation, doubt or next question…" data-note="' +
                i +
                '">' +
                h(entry.note) +
                '</textarea>' +
                (entry.run
                  ? '<details><summary>Query and displayed result</summary><pre>' +
                    h(entry.run.text) +
                    '</pre><pre>' +
                    h(entry.run.result) +
                    '</pre></details>' +
                    '<div class="row wrap evidence">' +
                    button('copyRequest', 'Copy query') +
                    button('saveRequest', 'Query .rq', false, 'download') +
                    button('saveAnswer', 'Results .srj', false, 'download')
                  : '<details><summary>Evidence · ' +
                    entry.quads.length +
                    '</summary><pre>' +
                    h(entry.quads.join('\n')) +
                    '</pre></details>' +
                    '<div class="row wrap evidence">' +
                    (options.loaded ? button('checkEvidence', 'Check against loaded data') : '') +
                    (options.openEvidence ? button('openEvidence', 'Explore these statements') : '') +
                    button('saveKept', 'N-Quads', false, 'download') +
                    button('copyKept', 'Copy N-Quads')) +
                button('removeKept', 'Remove') +
                '</div><div class="proof-status" role="status"></div></article>'
              )
            })
            .join('')
        : '<p class="empty">Choose Keep on a passage, a route or a statement. Open an existing .sophia.json file to continue an investigation.</p>')
    options.changed()
  }
  dialog.addEventListener(
    'close',
    () => {
      parsing?.abort()
      dialog.remove()
    },
    { once: true },
  )
  dialog.addEventListener('input', (e) => {
    const el = e.target as HTMLTextAreaElement
    if (el.dataset.note != null) {
      book[Number(el.dataset.note)].note = el.value
      notebookChanged(book)
    }
    e.stopPropagation()
  })
  dialog.addEventListener('change', async (e) => {
    e.stopPropagation()
    const input = e.target as HTMLInputElement
    const f = input.files?.[0]
    if (!f) return
    try {
      const entries = await readNotebook(f)
      if (!input.isConnected || !dialog.open) return
      const added = mergeFindings(book, entries)
      render(
        added ? 'Added ' + added + ' of ' + entries.length + ' findings.' : 'These findings are already open.',
      )
    } catch (err) {
      if (input.isConnected) feedback(err instanceof Error ? err.message : 'Could not open the notebook.')
    }
  })
  dialog.addEventListener('click', async (e) => {
    e.stopPropagation()
    const target = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')
    if (!target || saving) return
    const i = Number(target.closest<HTMLElement>('[data-finding]')?.dataset.finding)
    try {
      switch (target.dataset.act) {
        case 'pageBack':
        case 'pageNext':
          page += target.dataset.act === 'pageNext' ? 1 : -1
          render()
          dialog.scrollTop = 0
          dialog.querySelector<HTMLElement>('textarea')?.focus({ preventScroll: true })
          break
        case 'close':
          dialog.close()
          break
        case 'saveNotes':
          saveFile(pack(book), 'Research.sophia.json', 'application/json')
          sessions.get(book)?.(false)
          feedback('Open this .sophia.json file in Notebook to continue.')
          break
        case 'exportNotes':
          saveFile(plainNotes(book), 'Explorer notebook.txt', 'text/plain')
          break
        case 'exportMarkdown':
          saveFile(markdownNotes(book), 'Research notes.md', 'text/markdown')
          break
        case 'openNotes':
          dialog.querySelector<HTMLInputElement>('#notesFile')?.click()
          break
        case 'saveRequest':
          saveFile(book[i].run!.text, 'Query ' + (i + 1) + '.rq', 'application/sparql-query')
          break
        case 'saveAnswer':
          saveFile(book[i].run!.result, 'Displayed results ' + (i + 1) + '.srj', 'application/sparql-results+json')
          break
        case 'copyRequest':
          await navigator.clipboard.writeText(book[i].run!.text)
          target.textContent = 'Copied'
          break
        case 'saveKept':
          saveFile(book[i].quads.join('\n') + '\n', 'Evidence ' + (i + 1) + '.nq', 'application/n-quads')
          break
        case 'checkEvidence':
        case 'openEvidence': {
          // Let readers request several checks in succession without
          // cancelling an earlier finding or spawning parallel WASM workers.
          if (target.ariaDisabled === 'true') break
          const panel = target.closest<HTMLElement>('[data-finding]')!.querySelector<HTMLElement>('.proof-status')!
          if (target.dataset.act === 'openEvidence') parsing?.abort()
          if (!parsing || parsing.signal.aborted) parsing = new AbortController()
          const task = parsing
          latestCheck = panel
          target.ariaDisabled = 'true'
          panel.textContent = 'Waiting to check…'
          checks = checks
            .then(async () => {
              if (task.signal.aborted || !target.isConnected || !dialog.open) return
              panel.textContent = 'Reading the evidence in this tab…'
              const local = new File([book[i].quads.join('\n') + '\n'], 'Evidence.nq', {
                type: 'application/n-quads',
              })
              const { dataset } = await readFiles([local], task.signal)
              if (task.signal.aborted || !target.isConnected || !dialog.open) return
              if (target.dataset.act === 'openEvidence' && options.openEvidence) {
                dialog.close()
                options.openEvidence(dataset, i)
              } else if (options.loaded) {
                const { data, title, inspect } = options.loaded
                panel.replaceChildren(
                  report(
                    dataset,
                    data,
                    title,
                    inspect &&
                      ((rows, kind) => {
                        dialog.close()
                        inspect(rows, kind)
                      }),
                  ),
                )
                if (panel === latestCheck) panel.scrollIntoView({ block: 'nearest' })
              }
            })
            .catch(() => {
              panel.textContent = task.signal.aborted
                ? 'Cancelled.'
                : 'Could not read this evidence as N-Quads. Check the original statements or download them to inspect.'
            })
            .finally(() => {
              target.removeAttribute('aria-disabled')
            })
          break
        }
        case 'copyKept':
          await navigator.clipboard.writeText(book[i].quads.join('\n'))
          target.textContent = 'Copied'
          break
        case 'removeKept':
          if (!book[i].note || window.confirm('Remove this note and its evidence from the notebook?')) {
            book.splice(i, 1)
            notebookChanged(book)
            render()
          }
          break
        case 'return':
          render()
          dialog.querySelector<HTMLButtonElement>('[data-act=' + returnTo + ']')?.focus()
          break
        case 'shareNotes':
        case 'sendNote': {
          returnTo = target.dataset.act
          const garden = returnTo === 'sendNote'
          const destination = garden ? options.destination : undefined
          if (!book.length || (garden && !destination)) return
          parsing?.abort()
          dialog.scrollTop = 0
          dialog.innerHTML =
            '<div class="row"><h2>' +
            (garden ? 'Save to Garden' : 'Share a copy') +
            '</h2><div class="spacer"></div>' +
            close +
            '</div>' +
            (destination
              ? '<p>Create a new document in <strong>' +
                h(destination.label) +
                '</strong>. Members with access to that workspace can read the selected evidence.</p>' +
                '<label>Document title<input id="noteTitle" value="Research notes" maxlength="140"></label>'
              : '<p>Send the downloaded .sophia.json file to a colleague. In Explorer, they can choose <strong>Open notebook file</strong> to inspect the evidence.</p>') +
            '<p class="caption">Check for private text, links and queries below. Your notebook stays intact.</p>' +
            '<div class="choose-findings"></div>' +
            '<details open><summary>Preview · <span class="copy-count" aria-live="polite"></span></summary>' +
            '<pre class="preview" tabindex="0"></pre></details>' +
            '<p role="status"></p><div class="row wrap">' +
            '<button class="primary confirm-copy" data-act="' +
            (garden ? 'confirmCreate' : 'downloadCopy') +
            '">' +
            (garden ? 'Create document' : 'Download copy') +
            '</button>' +
            button('return', 'Back') +
            '</div>'
          copy = chooseFindings(dialog, book, destination?.preview ?? plainNotes)
          const title = dialog.querySelector<HTMLInputElement>('#noteTitle')
          if (title) title.select()
          else dialog.querySelector<HTMLElement>('input, .preview')?.focus({ preventScroll: true })
          break
        }
        case 'downloadCopy': {
          const entries = copy?.()
          if (!entries?.length || returnTo !== 'shareNotes') return
          saveFile(pack(entries), 'Findings.sophia.json', 'application/json')
          feedback('To keep the whole notebook, go back and choose Save notebook file.')
          break
        }
        case 'confirmCreate': {
          const entries = copy?.()
          if (!entries?.length || returnTo !== 'sendNote') return
          const title = dialog.querySelector<HTMLInputElement>('#noteTitle')?.value.trim()
          if (!options.destination || !title) {
            feedback('Give the document a title.')
            return
          }
          saving = true
          dialog.setAttribute('aria-busy', 'true')
          for (const el of dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button'))
            el.disabled = true
          feedback('Creating document…')
          const result = await options.destination.create(entries, title)
          if (!dialog.isConnected) return
          dialog.innerHTML =
            '<h2>Document created</h2><p>Checked the text in ' +
            h(options.destination.label) +
            '. ' +
            (result.storage === 'journaled'
              ? 'Garden confirmed the save in its cloud journal.'
              : result.storage === 'published'
                ? 'Cloud storage confirmed.'
                : 'Cloud storage has not been confirmed yet. Keep a notebook file as a backup.') +
            '</p><div class="row wrap"><a class="primary" href="' +
            h(result.href) +
            '" target="_blank" rel="noopener noreferrer">Open ' +
            h(result.title) +
            ' ' + sign('arrow-up-right') + '</a> ' +
            button('return', 'Back to notebook') +
            ' ' +
            close +
            '</div>'
          dialog.scrollTop = 0
          dialog.querySelector<HTMLAnchorElement>('a.primary')?.focus()
          break
        }
      }
    } catch (err) {
      feedback(err instanceof Error ? err.message : 'Could not complete this action.')
    } finally {
      if (saving && target.dataset.act === 'confirmCreate') {
        saving = false
        dialog.removeAttribute('aria-busy')
        for (const el of dialog.querySelectorAll<HTMLButtonElement>(
          'button[data-act="return"],button[data-act="close"]',
        ))
          el.disabled = false
      }
    }
  })
  render()
  dialog.showModal()
  return dialog
}
