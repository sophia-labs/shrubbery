/**
 * REAL component test — mn-comments-panel comments sidebar shell.
 *
 * NO MOCKS: mounts the real backend-free custom element and drives DOM events
 * through its shadow tree. Comment data is prop-injected; writes/navigation
 * leave as composed intents.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import '../mn-comments-panel.js'
import type {
  MnComment,
  MnCommentDetail,
  MnCommentEditDetail,
  MnCommentHoverDetail,
  MnCommentResolveDetail,
  MnCommentsPanel,
} from '../mn-comments-panel.js'

async function mount(setup?: (el: MnCommentsPanel) => void): Promise<MnCommentsPanel> {
  const el = document.createElement('mn-comments-panel') as MnCommentsPanel
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnCommentsPanel) => el.shadowRoot!

const comments: readonly MnComment[] = [
  {
    id: 'comment-later',
    author: 'Vera',
    text: 'Second in document order.',
    quotedText: 'Later block',
    createdAt: Date.now() - 120_000,
    documentPosition: 20,
  },
  {
    id: 'comment-first',
    author: 'Sophia',
    text: 'First in document order.',
    quotedText: 'Earlier block',
    createdAt: Date.now() - 60_000,
    documentPosition: 3,
  },
  {
    id: 'comment-resolved',
    author: 'Vera',
    text: '',
    quotedText: 'Resolved block',
    createdAt: Date.now() - 30_000,
    documentPosition: 30,
    resolved: true,
  },
]

describe('mn-comments-panel — real custom element', () => {
  beforeAll(() => {
    expect(customElements.get('mn-comments-panel')).toBeDefined()
  })

  it('upgrades the configured Garden comments tag and renders an empty state without data', async () => {
    const el = await mount()
    expect(el.shadowRoot).not.toBeNull()
    expect(sr(el).querySelector('.header-title')?.textContent).toBe('Comments')
    expect(sr(el).querySelector('.empty-state-title')?.textContent).toBe('No comments yet')
    expect(sr(el).querySelector('.empty-state-description')?.textContent).toContain('to comment')
  })

  it('renders controlled comments in document order with unresolved count and resolved styling', async () => {
    const el = await mount((node) => {
      node.comments = comments
      node.hoveredCommentId = 'comment-first'
    })

    const cards = Array.from(sr(el).querySelectorAll<HTMLElement>('[data-comment-id]'))
    expect(cards.map((card) => card.getAttribute('data-comment-id'))).toEqual([
      'comment-first',
      'comment-later',
      'comment-resolved',
    ])
    expect(sr(el).querySelector('.header-count')?.textContent).toBe('2')
    expect(cards[0].classList.contains('hovered')).toBe(true)
    expect(cards[2].classList.contains('resolved')).toBe(true)
    expect(cards[2].querySelector('.comment-text')?.textContent?.trim()).toBe('(Click to add comment...)')
  })

  it('emits composed select, hover, resolve, delete, and edit intents', async () => {
    const el = await mount((node) => {
      node.comments = comments
    })
    const selected: MnCommentDetail[] = []
    const hovered: MnCommentHoverDetail[] = []
    const resolved: MnCommentResolveDetail[] = []
    const deleted: MnCommentDetail[] = []
    const edited: MnCommentEditDetail[] = []

    el.addEventListener('mn-comment-select', (event) => {
      selected.push((event as CustomEvent<MnCommentDetail>).detail)
    })
    el.addEventListener('mn-comment-hover', (event) => {
      hovered.push((event as CustomEvent<MnCommentHoverDetail>).detail)
    })
    el.addEventListener('mn-comment-resolve', (event) => {
      resolved.push((event as CustomEvent<MnCommentResolveDetail>).detail)
    })
    el.addEventListener('mn-comment-delete', (event) => {
      deleted.push((event as CustomEvent<MnCommentDetail>).detail)
    })
    el.addEventListener('mn-comment-edit', (event) => {
      edited.push((event as CustomEvent<MnCommentEditDetail>).detail)
    })

    const first = sr(el).querySelector<HTMLElement>('[data-comment-id="comment-first"]')!
    first.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, composed: true }))
    first.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true, composed: true }))
    first.click()
    ;(first.querySelector('.resolve') as HTMLButtonElement).click()
    ;(first.querySelector('.delete') as HTMLButtonElement).click()
    ;(first.querySelector('.comment-text') as HTMLElement).click()
    await el.updateComplete
    const textarea = sr(el).querySelector<HTMLTextAreaElement>('textarea[data-edit-id="comment-first"]')!
    textarea.value = 'Edited comment'
    textarea.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    textarea.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      metaKey: true,
      bubbles: true,
      composed: true,
    }))

    expect(hovered.map((item) => item.id)).toEqual(['comment-first', null])
    expect(selected[0]).toMatchObject({ id: 'comment-first' })
    expect(resolved[0]).toMatchObject({ id: 'comment-first', resolved: true })
    expect(deleted[0]).toMatchObject({ id: 'comment-first' })
    expect(edited[0]).toMatchObject({ id: 'comment-first', text: 'Edited comment' })
  })
})

describe('notes and highlights on an imported document, as Kindle lists them', () => {
  const reading: readonly MnComment[] = [
    { id: 'note-ch7', author: 'Sleepers, catalogued', text: 'Sleeper: Giron', quotedText: 'He left his knee exposed', createdAt: Date.now() - 60_000, location: 'I THE SCIENTIFIC LITERATURE', order: 2 },
    { id: 'hl-p1', author: 'You', text: '', quotedText: 'Designing Ecosystems of Intelligence', createdAt: Date.now() - 30_000, kind: 'highlight', color: 'blue', location: 'p. 1', order: 0 },
    { id: 'hl-p2', author: 'You', text: '', quotedText: 'This white paper lays out a vision', createdAt: Date.now(), kind: 'highlight', color: 'pink', location: 'p. 2', order: 1 },
  ]

  it('lists them in reading order with where each sits, a highlight as its passage in its colour', async () => {
    const el = await mount(node => { node.comments = reading })
    const cards = [...sr(el).querySelectorAll<HTMLElement>('.comment-card')]
    expect(cards.map(card => card.dataset.commentId)).toEqual(['hl-p1', 'hl-p2', 'note-ch7'])
    expect(cards[0]!.dataset.kind).toBe('highlight')
    expect(cards[0]!.dataset.color).toBe('blue')
    expect(cards[0]!.querySelector('.comment-location')?.textContent).toBe('p. 1')
    expect(cards[0]!.querySelector('.comment-quoted-text')?.textContent).toBe('Designing Ecosystems of Intelligence')
    expect(cards[0]!.querySelector('.comment-author')).toBeNull()
    expect(cards[0]!.querySelector('.comment-text')?.textContent?.trim()).toBe('Add a note…')
    expect(cards[2]!.querySelector('.comment-author')?.textContent).toBe('Sleepers, catalogued')
    expect(sr(el).querySelector('.header-title')?.textContent).toBe('Notes & Highlights')
  })

  it('offers to show a comment in the other view, and asks for it without selecting the card', async () => {
    const crosses: { id: string; to: string }[] = []
    const selects: string[] = []
    const el = await mount(node => { node.comments = reading; node.crossView = 'text' })
    el.addEventListener('mn-comment-cross', event => { const detail = (event as CustomEvent<{ id: string; to: string }>).detail; crosses.push({ id: detail.id, to: detail.to }) })
    el.addEventListener('mn-comment-select', event => { selects.push((event as CustomEvent<MnCommentDetail>).detail.id) })
    const button = sr(el).querySelector<HTMLButtonElement>('[data-comment-id="hl-p2"] .comment-cross')!
    expect(button.textContent?.trim()).toBe('Show in text')
    button.click()
    expect(crosses).toEqual([{ id: 'hl-p2', to: 'text' }])
    expect(selects).toEqual([])
  })

  it('offers nothing of the kind on an ordinary document', async () => {
    const el = await mount(node => { node.comments = reading })
    expect(sr(el).querySelector('.comment-cross')).toBeNull()
  })
})

describe('who wrote a comment, as far as the engine recorded it', () => {
  const base = { author: 'Owner', text: 'Worth a citation here.', createdAt: Date.now() }

  it('prints a claimed name as claimed, for the viewer or for the signer, and names the card with the same words', async () => {
    const el = await mount(node => {
      node.comments = [
        { ...base, id: 'mine', claimedAuthor: 'Field reader', forViewer: true, documentPosition: 1 },
        { ...base, id: 'theirs', author: 'lucy@example.org', claimedAuthor: 'Field reader', documentPosition: 2 },
        { ...base, id: 'app', agentLabel: 'Reviewer-2', claimedAuthor: 'Field reader', agentApp: 'Claude', forViewer: true, documentPosition: 3 },
        { ...base, id: 'signed', forViewer: true, documentPosition: 4 },
        { ...base, id: 'nobody', author: '', documentPosition: 5 },
      ]
    })
    const cards = [...sr(el).querySelectorAll<HTMLElement>('.comment-card')]
    const bylines = [
      'Field reader (claimed), for you',
      'Field reader (claimed), for lucy@example.org',
      'Reviewer-2 (claimed), via Claude, for you',
      'Owner (you)',
      'Writer not recorded',
    ]
    expect(cards.map(card => card.querySelector('.comment-author')?.textContent)).toEqual(bylines)
    expect(cards.map(card => card.getAttribute('aria-label'))).toEqual(bylines.map(byline => `Comment by ${byline}`))
  })

  it('says no passage was quoted instead of drawing a quotation it does not have', async () => {
    const el = await mount(node => { node.comments = [{ ...base, id: 'bare' }] })
    expect(sr(el).querySelector('.comment-quoted-text')).toBeNull()
    expect(sr(el).querySelector('.comment-no-quote')?.textContent).toBe('No passage quoted')
    expect(sr(el).textContent).not.toContain('Selected text')
  })

  it('offers someone who may not write nothing that writes, and still lets them choose', async () => {
    const el = await mount(element => { element.comments = comments; element.readOnly = true })
    const chosen: string[] = []
    el.addEventListener('mn-comment-select', event => chosen.push((event as CustomEvent<MnCommentDetail>).detail.id))
    expect(sr(el).querySelectorAll('[data-comment-id]')).toHaveLength(3)
    expect(sr(el).querySelectorAll('button, textarea, .placeholder')).toHaveLength(0)
    sr(el).querySelector<HTMLElement>('[data-comment-id="comment-first"] .comment-text')!.click()
    await el.updateComplete
    expect(chosen).toEqual(['comment-first'])
    expect(sr(el).querySelector('textarea')).toBeNull()

    el.crossView = 'original'
    await el.updateComplete
    expect([...sr(el).querySelectorAll('button')].every(button => button.classList.contains('comment-cross'))).toBe(true)
    el.crossView = null
    el.comments = []
    await el.updateComplete
    expect(sr(el).querySelector('.empty-state')?.textContent?.trim()).toBe('No comments yet')
  })

  it('hands its unsaved words to the next panel, and says that comments are on their way', async () => {
    const el = await mount(element => { element.comments = comments })
    sr(el).querySelector<HTMLElement>('[data-comment-id="comment-first"] .comment-text')!.click()
    await el.updateComplete
    const typed = sr(el).querySelector('textarea')!
    typed.value = 'Half a thought'
    typed.dispatchEvent(new Event('input'))
    expect(el.draft).toEqual({ commentId: 'comment-first', text: 'Half a thought' })

    const next = await mount(element => { element.loading = true })
    expect(sr(next).textContent).toContain('Loading…')
    next.comments = comments
    next.draft = el.draft
    await next.updateComplete
    expect(sr(next).querySelector('textarea')?.value).toBe('Half a thought')
    next.draft = null
    await next.updateComplete
    expect(sr(next).querySelector('textarea')).toBeNull()
  })

  it('does not save one document\'s words when the field of another goes off the page', async () => {
    const el = await mount(element => { element.comments = [comments[0]!] })
    const saved: unknown[] = []
    el.addEventListener('mn-comment-edit', event => saved.push((event as CustomEvent).detail))
    el.draft = { commentId: comments[0]!.id, text: 'Typed on one' }
    await el.updateComplete
    const left = sr(el).querySelector('textarea')!
    el.comments = [comments[1]!]
    el.draft = { commentId: comments[1]!.id, text: 'Typed on the other' }
    left.dispatchEvent(new FocusEvent('blur'))
    await el.updateComplete
    expect(saved).toEqual([])
    expect(sr(el).querySelector('textarea')?.value).toBe('Typed on the other')
    sr(el).querySelector('textarea')!.dispatchEvent(new FocusEvent('blur'))
    expect(saved).toMatchObject([{ id: comments[1]!.id, text: 'Typed on the other' }])
  })

  it('says why there is nothing to list, before it says that anything is on its way', async () => {
    const el = await mount(element => { element.loading = true; element.problem = 'This graph has no such document.' })
    expect(sr(el).querySelector('[role="status"]')?.textContent).toBe('This graph has no such document.')
    el.problem = ''
    await el.updateComplete
    expect(sr(el).querySelector('[role="status"]')?.textContent).toBe('Loading…')
  })
})
