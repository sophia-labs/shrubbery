import type { AuthProvider } from '@shrubbery/nucleus'
import type { SourceMirrorRuntime } from './source-mirror-runtime.js'
import { selectionStore, type SelectionScope, type SavedSelection } from './saved-selection.js'
import { savedSample } from '../explorer/loaded-selection.js'
import { showSavedDocuments } from './saved-documents.js'
import { linkableDocumentId } from './notebook-links.js'
import { saveFile } from '../explorer/notebook.js'
import { readFiles } from '../explorer/inputs.js'
import { startExplorer } from '../explorer/workspace.js'
import styles from './device-copy.css?inline'

export interface CopyOptions {
  name: string
  graphId: string
  scope: SelectionScope
  auth: Pick<AuthProvider, 'onChange'>
  mirror: Pick<SourceMirrorRuntime, 'savedProjection' | 'sync'>
  documentHref(documentId: string): string
  current(): boolean
}

/** Exploring and checking for offline writing are local. Refresh visits the
 * graph. A document link leaves this dialog for the normal, authenticated editor. */
export function showDeviceCopy({ name, graphId, auth, mirror, scope, documentHref, current }: CopyOptions): void {
  if (!current() || document.querySelector('dialog[data-saved-graph]')) return
  if (scope.graphId !== graphId) return
  const selections = selectionStore(scope, current)
  const dialog = document.createElement('dialog')
  dialog.dataset.savedGraph = ''
  dialog.setAttribute('aria-label', 'Saved copy of ' + name)
  const style = document.createElement('style')
  style.textContent = styles
  const frame = document.createElement('section')
  frame.innerHTML = `
    <header><div><small>On this device</small><h2></h2></div>
    <button id="dismiss" type="button" autofocus>Close</button></header>
    <div id="copy">
      <div id="kept" hidden>
        <p id="choice" role="status"></p>
        <div class="actions">
          <button id="revisit" type="button" class="primary">Explore selection</button>
          <button id="forget" type="button">Remove selection</button>
        </div>
        <hr>
      </div>
      <p id="state" role="status">Checking this browser…</p>
      <div class="actions">
        <button id="open" class="primary" type="button" hidden>Explore saved copy</button>
        <button id="texts" type="button" hidden>Read documents</button>
        <button id="export" type="button" hidden>Download N-Quads</button>
      </div>
      <hr>
      <div id="writing" role="status" hidden>
        <strong>Written offline</strong>
        <p>These documents may have unsent changes. Open each online to sync.</p>
        <ul></ul>
      </div>
      <p id="refreshHelp">Use a private device. Reading and exploring stay in this browser. Refresh sends queued workspace changes and saves the latest copy. Offline writing syncs in the editor.</p>
      <button type="button" id="sync" aria-describedby="refreshHelp" disabled>Refresh copy</button>
      <p id="notice" role="alert" hidden></p>
    </div>
    <div id="textsPane" hidden></div>
    <div id="reader" hidden></div>`
  dialog.append(style, frame)
  document.body.append(dialog)
  const el = (id: string) => dialog.querySelector<HTMLElement>('#' + id)!
  const button = (id: string) => el(id) as HTMLButtonElement
  const open = button('open'), download = button('export'), sync = button('sync')
  const texts = button('texts'), textsPane = el('textsPane')
  const reader = el('reader')
  const controller = new AbortController()
  let selection: SavedSelection | undefined
  let stop: (() => void) | undefined
  let dirty = false
  let finished = false
  let unsubscribe: (() => void) | undefined
  let copy: Awaited<ReturnType<CopyOptions['mirror']['savedProjection']>>
  frame.querySelector('h2')!.textContent = name
  function dispose() {
    if (finished) return
    finished = true
    controller.abort()
    unsubscribe?.()
    stop?.()
    dialog.close()
    dialog.remove()
  }
  function canUse() {
    if (!current()) dispose()
    return !finished
  }
  function close() {
    if (dirty && !window.confirm('Close without downloading your unsaved notebook?')) return
    dispose()
  }
  button('dismiss').onclick = close
  dialog.oncancel = e => { e.preventDefault(); close() }
  dialog.onclose = dispose
  dialog.showModal()
  unsubscribe = auth.onChange(() => { canUse() })

  function note(message: string) {
    el('notice').hidden = !message
    el('notice').textContent = message
  }
  function busy(value: boolean) {
    button('revisit').disabled = button('forget').disabled = value
    open.disabled = texts.disabled = download.disabled = sync.disabled = value
    sync.textContent = value ? 'Working…' : 'Refresh copy'
  }
  function describe() {
    const saved = copy?.projection
    open.hidden = !saved?.data
    texts.hidden = !copy?.documents
    download.hidden = !saved
    el('state').textContent = saved && copy
      ? 'Saved revision ' + saved.sourceRevision + ' · ' + saved.quadCount.toLocaleString() +
        ' statements · ' + copy.documents.toLocaleString() + ' documents. Saved here ' +
        new Date(copy.committedAt).toLocaleString() + '. This historical copy can differ from the live graph.' +
        (copy.pending ? ' It excludes edits waiting for confirmation.' : '') +
        (copy.conflicts ? ' Open the workspace to review conflicts.' : '')
      : (selection ? 'No full workspace copy is available.' :
        'No verified copy is available here. Refresh to get one. For large workspaces, open Explorer and choose SPARQL → In this tab → Keep on this device.')
  }
  const writing = el('writing')
  async function checkWriting(saved: NonNullable<typeof copy>) {
    const hints = await saved.checkWriting().catch(() => undefined)
    if (!hints?.length || !canUse() || copy !== saved || sync.disabled) return
    const list = writing.querySelector('ul')!
    for (const { documentId, title } of hints) {
      const row = document.createElement('li')
      if (linkableDocumentId(documentId)) {
        const link = document.createElement('a')
        link.href = documentHref(documentId)
        link.textContent = title
        link.onclick = e => { if (!canUse() || copy !== saved) e.preventDefault() }
        row.append(link)
      } else {
        row.textContent = title + ' · open from the workspace'
      }
      list.append(row)
    }
    writing.hidden = false
  }
  async function check(refresh: boolean) {
    if (!canUse()) return
    busy(true)
    writing.hidden = true
    writing.querySelector('ul')!.replaceChildren()
    note('')
    if (refresh) el('state').textContent = 'Updating the saved copy…'
    try {
      if (refresh) await mirror.sync(graphId)
      if (!canUse()) return
      const next = await mirror.savedProjection(graphId)
      if (canUse()) copy = next
    } catch {
      if (!canUse()) return
      if (refresh) {
        // A generation change or a fence can invalidate the previous copy.
        // Ask the mirror again before offering any saved bytes.
        copy = await mirror.savedProjection(graphId).catch(() => undefined)
      }
      if (canUse()) note(refresh
        ? 'Could not refresh. Open the workspace to check its status. Large workspaces may require a live connection.'
        : 'This browser could not read the saved graph.')
    } finally {
      if (canUse()) {
        describe()
        busy(false)
        if (copy) void checkWriting(copy)
      }
    }
  }
  sync.onclick = () => void check(true)
  download.onclick = () => {
    if (canUse() && copy) saveFile(copy.projection.data, 'Saved graph ' + copy.projection.sourceRevision + '.nq', 'application/n-quads')
  }
  texts.onclick = () => {
    if (!canUse() || !copy) return
    const saved = copy
    try {
      const docs = saved.listDocuments()
      if (!docs) { note('The saved copy changed. Close and reopen it.'); return }
      if (!docs.length) { note('No documents are listed in this saved workspace.'); return }
      el('copy').hidden = true
      textsPane.hidden = false
      dialog.dataset.texts = ''
      frame.querySelector('h2')!.textContent = name + ' · Saved revision ' + saved.projection.sourceRevision
      stop = showSavedDocuments(textsPane, docs, () => canUse() && copy === saved, back)
    } catch {
      back()
      note('Could not list documents. Open the workspace to check it.')
    }
    function back() {
      stop?.()
      stop = undefined
      textsPane.hidden = true
      delete dialog.dataset.texts
      frame.querySelector('h2')!.textContent = name
      el('copy').hidden = false
      texts.focus()
    }
  }
  async function explore(data: string, count: number, label: string) {
    if (!canUse()) return
    note('')
    busy(true)
    el('state').textContent = 'Opening the saved statements in this browser…'
    try {
      const file = new File([data], 'Saved.nq', { type: 'application/n-quads' })
      const { dataset } = await readFiles([file], controller.signal)
      if (!canUse()) return
      if (dataset.rows.length !== count) throw Error('Statement count differs from the saved copy. Open the live graph to check it.')
      el('copy').hidden = true
      reader.hidden = false
      dialog.dataset.reading = ''
      frame.querySelector('h2')!.textContent = label
      stop = startExplorer(reader, {
        title: label,
        snapshot: { data: dataset, name: label, onDirty: value => { dirty = value } },
      })
      button('dismiss').focus()
    } catch (e) {
      if (!canUse()) return
      el('copy').hidden = false
      reader.hidden = true
      delete dialog.dataset.reading
      describe()
      note(e instanceof Error ? e.message : 'Could not read the saved graph.')
    } finally {
      if (canUse()) busy(false)
    }
  }
  open.onclick = () => {
    if (!copy) return
    const { data, quadCount, sourceRevision } = copy.projection
    void explore(data, quadCount, name + ' · Saved revision ' + sourceRevision)
  }
  button('revisit').onclick = () => {
    if (!selection) return
    const kind = savedSample(selection.data) ? 'Saved sample' : 'Saved selection'
    void explore(selection.data, selection.count, name + ' · ' + kind + ' · ' + new Date(selection.savedAt).toLocaleString())
  }
  button('forget').onclick = async () => {
    if (!selection || !canUse() || !window.confirm('Remove this selection from this browser? The workspace and any full copy stay intact.')) return
    busy(true)
    try {
      await selections.remove(selection)
      if (!canUse()) return
      selection = undefined
      el('kept').hidden = true
      describe()
      button('dismiss').focus()
    } catch {
      if (canUse()) note('Could not remove this selection. Reopen the dialog to check the latest copy.')
    } finally {
      if (canUse()) busy(false)
    }
  }
  void selections.read().then(entry => {
    if (!entry || !canUse()) return
    selection = entry
    el('choice').textContent = (savedSample(entry.data) ? 'Partial sample' : 'Saved selection') +
      ' · ' + entry.count.toLocaleString() + ' statements · ' + new Date(entry.savedAt).toLocaleString() +
      '. Refreshing the workspace leaves this selection unchanged.'
    el('kept').hidden = false
    if (!sync.disabled) describe()
  }).catch(() => {
    if (canUse()) note('Could not read a saved selection here. You can download N-Quads from Explorer instead.')
  })
  void check(false)
}
