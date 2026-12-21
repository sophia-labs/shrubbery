import { afterEach, describe, expect, it, vi } from 'vitest'
import { openNotebook, pack, unpack, type Finding, type Destination } from './notebook.js'
import { previewDocument } from './destination.js'

function fixture(n = 2, readOnly = false) {
  const host = document.body.appendChild(document.createElement('section'))
  const book = Array.from(
    { length: n },
    (_, i): Finding => ({
      dataset: 'Archive ' + i,
      scope: 'Graph ' + i,
      title: 'Finding ' + i + ' <img src="x">',
      quads: ['<urn:s> <urn:p> "Source ' + i + '." <urn:g> .'],
      note: 'Personal ' + i + '.',
      partial: 'Excerpt ' + i,
    }),
  )
  const copies: string[] = []
  const submissions: string[] = []
  const create: Destination['create'] = async (entries, title) => {
    submissions.push(title)
    if (readOnly) throw Error('Check the workspace first.')
    copies.push(pack([...entries]))
    return { href: '/g/test', title, storage: 'journaled' }
  }
  const dialog = openNotebook(host, book, {
    changed: () => {},
    destination: { label: 'Workspace', preview: previewDocument, create },
  })
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => dialog.querySelector<T>(s)!
  const act = (action: string) => get('[data-act="' + action + '"]').click()
  const box = (pos: number) => get<HTMLInputElement>('.copy-list label:nth-child(' + pos + ') input')
  const preview = () => get('.preview').textContent
  return { book, submissions, copies, get, act, box, preview }
}

afterEach(() => document.body.replaceChildren())

describe('Selecting evidence to share', () => {
  it('opts in to findings and notes separately and sends only the previewed entries in notebook order', async () => {
    const { copies, submissions, get, act, box, preview } = fixture(3)
    act('sendNote')
    expect(get('.confirm-copy').disabled).toBe(true)
    expect(get('img')).toBeNull()
    box(3).click()
    box(1).click()
    const receipt = preview()
    expect(receipt).toContain('Source 0.')
    expect(receipt).toContain('Source 2.')
    expect(receipt).not.toContain('Archive 1')
    expect(receipt).not.toContain('Personal')
    expect(submissions).toHaveLength(0)
    act('confirmCreate')
    expect(submissions).toHaveLength(1)
    const sent = unpack(copies[0])
    expect(sent.map((entry) => entry.dataset)).toEqual(['Archive 0', 'Archive 2'])
    expect(sent.every((entry) => entry.note === '')).toBe(true)
    expect(previewDocument(sent)).toBe(receipt)
    await vi.waitFor(() => expect(get('h2').textContent).toBe('Document created'))
  })
  it('leaves out notes by default, preserves the original, and resets consent between copies', () => {
    const { book, get, act, preview, submissions } = fixture(1)
    act('shareNotes')
    expect(preview()).toContain('Source 0.')
    expect(preview()).not.toContain('Personal 0.')
    get('.include-notes input').click()
    expect(preview()).toContain('Personal 0.')
    act('return')
    expect(get<HTMLTextAreaElement>('.memo').value).toBe('Personal 0.')
    act('sendNote')
    expect(preview()).not.toContain('Personal 0.')
    get('.include-notes input').click()
    expect(preview()).toContain('Personal 0.')
    act('return')
    expect(book[0].note).toBe('Personal 0.')
    expect(submissions).toHaveLength(0)
  })
  it('keeps the selection across pages and clears it everywhere', () => {
    const { get, box, act, preview } = fixture(24)
    act('shareNotes')
    box(1).click()
    get('[data-page="1"]').click()
    box(2).click()
    get('[data-page="-1"]').click()
    expect(box(1).checked).toBe(true)
    expect(get('.copy-count').textContent).toBe('2 of 24 findings')
    expect(preview()).toContain('Source 11.')
    get('[data-set="all"]').click()
    expect(preview()).toContain('Source 23.')
    get('[data-set="none"]').click()
    expect(get('.confirm-copy').disabled).toBe(true)
    expect(preview()).not.toContain('Source')
    expect(box(1).checked).toBe(false)
  })
  it('blocks changes and a second submission after a failed write', async () => {
    const { get, act, submissions, copies } = fixture(1, true)
    act('sendNote')
    act('confirmCreate')
    await vi.waitFor(() => expect(get('[role=status]').textContent).toContain('Check the workspace'))
    expect(get('.confirm-copy').disabled).toBe(true)
    expect(get<HTMLInputElement>('.include-notes input').disabled).toBe(true)
    act('confirmCreate')
    expect(submissions).toHaveLength(1)
    expect(copies).toEqual([])
    act('return')
    expect(get('.memo')).not.toBeNull()
  })
})
