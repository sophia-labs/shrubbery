import { sign } from './sign.js'
import type { Finding } from './notebook.js'

/**
 * Work on a snapshot. The same subset that produced the visible preview
 * supplies the download or write. It never replaces the original notebook.
 */
export function chooseFindings(
  dialog: HTMLDialogElement,
  entries: Finding[],
  preview: (copy: Finding[]) => string,
) {
  const source = entries.map((entry) => ({ ...entry }))
  const selection = new Set<number>()
  if (source.length === 1) selection.add(0)
  const root = dialog.querySelector<HTMLElement>('.choose-findings')!
  const count = dialog.querySelector<HTMLElement>('.copy-count')!
  const content = dialog.querySelector<HTMLPreElement>('.preview')!
  const confirm = dialog.querySelector<HTMLButtonElement>('.confirm-copy')!
  let copy: Finding[] = []
  const hasNotes = source.some((entry) => entry.note)
  const many = source.length > 1
  const pageSize = 10
  let start = 0
  root.innerHTML =
    (many
      ? '<fieldset><legend>Choose findings</legend><div class="row wrap"><button class="plain" type="button" data-set="all">Select all</button>' +
        '<button class="plain" type="button" data-set="none">Clear selection</button></div>' +
        '<div class="copy-list"></div>' +
        (source.length > pageSize
          ? '<div class="row wrap"><button class="plain" type="button" data-page="-1">' + sign('arrow-left') + ' Previous</button><span class="caption range"></span>' +
            '<button class="plain" type="button" data-page="1">Next ' + sign('arrow-right') + '</button></div>'
          : '') +
        '</fieldset>'
      : '') +
    (hasNotes
      ? '<label class="include-notes"><input type="checkbox">Include notes written in the notebook</label>'
      : '')
  const notes = root.querySelector<HTMLInputElement>('.include-notes input')
  function update() {
    // Preserve the notebook order even if someone picked the last item first.
    copy = source
      .filter((_, i) => selection.has(i))
      .map((entry) => (notes?.checked ? entry : { ...entry, note: '' }))
    count.textContent = many ? copy.length + ' of ' + source.length + ' findings' : '1 finding'
    confirm.disabled = !copy.length
    content.textContent = copy.length ? preview(copy) : 'Choose at least one finding to see the preview.'
    content.scrollTop = 0
    dialog.querySelector<HTMLElement>('[role=status]')!.textContent = ''
  }
  function list() {
    const items = root.querySelector<HTMLElement>('.copy-list')
    if (!items) return
    items.replaceChildren()
    const end = Math.min(source.length, start + pageSize)
    for (let i = start; i < end; i++) {
      const entry = source[i]
      const label = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = selection.has(i)
      input.onchange = () => {
        if (input.checked) selection.add(i)
        else selection.delete(i)
        update()
      }
      const name = document.createElement('span')
      name.textContent = i + 1 + '. ' + entry.title
      const origin = document.createElement('small')
      origin.textContent = entry.dataset + ' · ' + entry.scope
      name.append(origin)
      label.append(input, name)
      items.append(label)
    }
    items.scrollTop = 0
    const range = root.querySelector('.range')
    if (range) {
      range.textContent = start + 1 + '–' + end + ' of ' + source.length
      for (const b of root.querySelectorAll<HTMLButtonElement>('[data-page]'))
        b.disabled = Number(b.dataset.page) < 0 ? start === 0 : end === source.length
    }
  }
  if (notes) notes.onchange = update
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-set]')) {
    b.onclick = () => {
      selection.clear()
      if (b.dataset.set === 'all') for (let i = 0; i < source.length; i++) selection.add(i)
      list()
      update()
    }
  }
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-page]')) {
    b.onclick = () => {
      start += Number(b.dataset.page) * pageSize
      list()
      root.querySelector<HTMLInputElement>('.copy-list input')?.focus()
    }
  }
  list()
  update()
  return () => copy
}
