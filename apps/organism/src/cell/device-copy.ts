import type { AuthProvider } from '@shrubbery/nucleus'
import type { SourceMirrorRuntime } from './source-mirror-runtime.js'
import { saveFile } from '../explorer/notebook.js'
import { readFiles } from '../explorer/inputs.js'
import { startExplorer } from '../explorer/workspace.js'
import styles from './device-copy.css?inline'

export interface CopyOptions {
  name: string
  graphId: string
  auth: Pick<AuthProvider, 'onChange'>
  mirror: Pick<SourceMirrorRuntime, 'savedProjection' | 'sync'>
  current(): boolean
}

/** The only network-capable action here is Refresh. The reader never
 * receives a credential, transport or live graph write destination. */
export function showDeviceCopy({ name, graphId, auth, mirror, current }: CopyOptions): void {
  if (!current() || document.querySelector('dialog[data-saved-graph]')) return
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
      <p id="state" role="status">Checking this browser…</p>
      <div class="actions">
        <button id="open" class="primary" type="button" hidden>Explore saved copy</button>
        <button id="export" type="button" hidden>Download N-Quads</button>
      </div>
      <hr>
      <p id="refreshHelp">Use a private device. Refresh syncs pending edits and saves the workspace in this browser. Exploring a saved copy makes no live queries.</p>
      <button type="button" id="sync" aria-describedby="refreshHelp" disabled>Refresh copy</button>
      <p id="notice" role="alert" hidden></p>
    </div>
    <div id="reader" hidden></div>`
  dialog.append(style, frame)
  document.body.append(dialog)
  const el = (id: string) => dialog.querySelector<HTMLElement>('#' + id)!
  const button = (id: string) => el(id) as HTMLButtonElement
  const open = button('open'), download = button('export'), sync = button('sync')
  const reader = el('reader')
  const controller = new AbortController()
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
    open.disabled = download.disabled = sync.disabled = value
    sync.textContent = value ? 'Working…' : 'Refresh copy'
  }
  function describe() {
    const saved = copy?.projection
    open.hidden = !saved?.data
    download.hidden = !saved
    el('state').textContent = saved && copy
      ? 'Saved revision ' + saved.sourceRevision + ' · ' + saved.quadCount.toLocaleString() +
        ' statements · ' + copy.documents.toLocaleString() + ' documents. Saved here ' +
        new Date(copy.committedAt).toLocaleString() + '. This historical copy can differ from the live graph.' +
        (copy.pending ? ' It excludes edits waiting for confirmation.' : '') +
        (copy.conflicts ? ' Open the workspace to review conflicts.' : '')
      : 'No verified copy is available here. You can refresh this workspace or open it live from Home.'
  }
  async function check(refresh: boolean) {
    if (!canUse()) return
    busy(true)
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
      if (canUse()) { describe(); busy(false) }
    }
  }
  sync.onclick = () => void check(true)
  download.onclick = () => {
    if (canUse() && copy) saveFile(copy.projection.data, 'Saved graph ' + copy.projection.sourceRevision + '.nq', 'application/n-quads')
  }
  open.onclick = async () => {
    if (!canUse() || !copy) return
    note('')
    busy(true)
    el('state').textContent = 'Opening the saved statements in this browser…'
    try {
      const { projection } = copy
      const file = new File([projection.data], 'Saved.nq', { type: projection.format })
      const { dataset } = await readFiles([file], controller.signal)
      if (!canUse()) return
      if (dataset.rows.length !== projection.quadCount) throw Error('Statement count differs from the saved copy. Open the live graph to check it.')
      el('copy').hidden = true
      reader.hidden = false
      dialog.dataset.reading = ''
      const label = name + ' · Saved revision ' + projection.sourceRevision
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
  void check(false)
}
