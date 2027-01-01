import { sourceURL, transcriptions, type Transcription } from './collection.js'
import type { Dataset } from './source.js'

function source(side: 'First' | 'Second') {
  return `<fieldset>
    <legend>${side} passage</legend>
    <label>Source or edition<input name="title" placeholder="e.g. title and year"></label>
    <label>Text<textarea name="text" rows="5" required spellcheck="false" autocorrect="off" autocapitalize="off"></textarea></label>
    <details><summary>Page, line or source link</summary>
    <label>Page or line<input name="locator" placeholder="e.g. Act III, line 17"></label>
    <label>Source link<input name="url" type="url" placeholder="https://" spellcheck="false"></label>
    </details>
  </fieldset>`
}

/** No clipboard read or page submission. Values are assigned to controls,
 * never interpolated as HTML. Close cancels a pending local comparison. */
export function enterPassages(app: HTMLElement, open: (dataset: Dataset) => void, previous?: Transcription[]) {
  if (app.querySelector('dialog[open]')) return
  const dialog = document.createElement('dialog')
  dialog.className = 'transcriptions'
  dialog.setAttribute('aria-labelledby', 'pairTitle')
  dialog.innerHTML = `<form method="dialog" autocomplete="off" novalidate>
    <div class="row"><h2 id="pairTitle">Compare two passages</h2><div class="spacer"></div>
    <button class="plain" type="button" id="cancelPair">Cancel</button></div>
    <p class="caption">Paste two excerpts. Add a citation so you can find each one again. Both stay in this tab until you save or export them.</p>
    <div class="reading-grid">${source('First')}${source('Second')}</div>
    <p role="alert"></p>
    <div class="row wrap"><span class="caption">${previous ? 'Earlier notebook entries keep their original wording.' : 'Short excerpts work best for highlighting.'}</span>
    <div class="spacer"></div><button type="submit" class="primary">Compare passages</button></div>
  </form>`
  const form = dialog.querySelector('form')!
  const fields = Array.from(form.querySelectorAll('fieldset'))
  for (const [i, field] of fields.entries()) {
    const entry = previous?.[i]
    field.querySelector('details')!.open = window.innerWidth > 780 || !!(entry?.url || entry?.locator)
  }
  const input = (side: number, name: keyof Transcription) =>
    fields[side].querySelector<HTMLInputElement | HTMLTextAreaElement>('[name="' + name + '"]')!
  for (const [side, item] of (previous ?? []).entries()) {
    if (side >= fields.length) break
    for (const name of ['text', 'title', 'locator', 'url'] as const) input(side, name).value = item[name]
  }
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!
  dialog.onclose = () => dialog.remove()
  dialog.querySelector<HTMLButtonElement>('#cancelPair')!.onclick = () => dialog.close()
  const read = (side: number) => ({
    title: input(side, 'title').value,
    text: input(side, 'text').value,
    locator: input(side, 'locator').value,
    url: input(side, 'url').value.trim(),
  })
  const status = dialog.querySelector<HTMLElement>('[role="alert"]')!
  form.onsubmit = async (event) => {
    event.preventDefault()
    if (submit.disabled) return
    const pair: [Transcription, Transcription] = [read(0), read(1)]
    for (const [i, part] of pair.entries()) {
      const badLink = part.url && !sourceURL(part.url)
      if (badLink || !part.text.trim() || part.text.length > 32000) {
        status.textContent = badLink
          ? 'Use an http or https link without login details.'
          : !part.text.trim()
            ? 'Enter both passages.'
            : 'Use a shorter excerpt, up to 32,000 characters on each side.'
        if (badLink) fields[i].querySelector('details')!.open = true
        input(i, badLink ? 'url' : 'text').focus()
        return
      }
    }
    submit.disabled = true
    try {
      const dataset = await transcriptions(pair)
      if (!dialog.isConnected || !dialog.open) return
      dialog.close()
      open(dataset)
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Could not open this comparison.'
    } finally {
      submit.disabled = false
    }
  }
  app.append(dialog)
  dialog.showModal()
  input(0, 'text').focus()
}
