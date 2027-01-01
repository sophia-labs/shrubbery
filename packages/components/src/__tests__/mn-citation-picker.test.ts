import { beforeEach, describe, expect, it } from 'vitest'
import '../mn-citation-picker.js'
import type {
  MnCitationItem,
  MnCitationPickDetail,
  MnCitationPicker,
  MnCitationSearchDetail,
} from '../mn-citation-picker.js'

const items: readonly MnCitationItem[] = [
  {
    key: 'A1',
    title: 'Situated Cognition',
    citation: 'Brown, Collins, and Duguid (1989)',
    itemType: 'journalArticle',
  },
  {
    key: 'B2',
    title: 'The Extended Mind',
    citation: 'Clark and Chalmers (1998)',
    itemType: 'article',
  },
]

function sr(el: HTMLElement): ShadowRoot {
  return el.shadowRoot!
}

async function mount(setup?: (el: MnCitationPicker) => void): Promise<MnCitationPicker> {
  const el = document.createElement('mn-citation-picker') as MnCitationPicker
  el.open = true
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

describe('mn-citation-picker', () => {
  beforeEach(() => {
    document.body.replaceChildren()
  })

  it('registers and renders controlled Zotero-style citation results', async () => {
    const el = await mount(picker => {
      picker.query = 'mind'
      picker.results = items
    })

    expect(customElements.get('mn-citation-picker')).toBeDefined()
    expect(sr(el).querySelector('[data-citation-picker]')).not.toBeNull()
    expect((sr(el).querySelector('[data-citation-search]') as HTMLInputElement).value).toBe('mind')
    expect(Array.from(sr(el).querySelectorAll('[data-citation-row]')).map(row => [
      row.getAttribute('data-citation-key'),
      row.querySelector('.title')?.textContent?.trim(),
      row.querySelector('.meta')?.textContent?.trim(),
    ])).toEqual([
      ['A1', 'Situated Cognition', 'Brown, Collins, and Duguid (1989) · Journal article'],
      ['B2', 'The Extended Mind', 'Clark and Chalmers (1998) · Article'],
    ])
    expect(sr(el).querySelector('[data-citation-key="A1"]')?.getAttribute('aria-selected')).toBe('true')
  })

  it('emits search intents without owning Zotero transport', async () => {
    const el = await mount()
    const searches: MnCitationSearchDetail[] = []
    el.addEventListener('mn-citation-search', event => {
      searches.push((event as CustomEvent<MnCitationSearchDetail>).detail)
    })

    const input = sr(el).querySelector<HTMLInputElement>('[data-citation-search]')!
    input.value = 'embodied'
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))

    expect(el.query).toBe('embodied')
    expect(searches).toEqual([{ query: 'embodied' }])
  })

  it('supports keyboard selection, pick intent, and close aliases', async () => {
    const el = await mount(picker => {
      picker.query = 'mind'
      picker.results = items
    })
    const picks: MnCitationPickDetail[] = []
    const closed: string[] = []
    el.addEventListener('mn-citation-pick', event => {
      picks.push((event as CustomEvent<MnCitationPickDetail>).detail)
    })
    el.addEventListener('close', () => closed.push('close'))
    el.addEventListener('mn-close', () => closed.push('mn-close'))

    sr(el)
      .querySelector<HTMLElement>('[data-citation-picker]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    await el.updateComplete
    expect(sr(el).querySelector('[data-citation-key="B2"]')?.getAttribute('aria-selected')).toBe('true')

    sr(el)
      .querySelector<HTMLElement>('[data-citation-picker]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))

    expect(picks).toEqual([{ item: items[1] }])
    expect(el.open).toBe(false)
    expect(closed).toEqual(['close', 'mn-close'])
  })

  it('renders loading, empty, and error states from controlled props', async () => {
    const el = await mount(picker => {
      picker.query = 'source'
      picker.loading = true
    })
    expect(sr(el).querySelector('.state')?.textContent).toBe('Searching...')

    el.loading = false
    el.results = []
    await el.updateComplete
    expect(sr(el).querySelector('.state')?.textContent).toBe('No matches.')

    el.error = 'Could not reach Zotero.'
    await el.updateComplete
    expect(sr(el).querySelector('.state')?.textContent).toBe('Could not reach Zotero.')
  })

  it('Escape and the close button close the modal', async () => {
    const el = await mount()
    const closed: string[] = []
    el.addEventListener('mn-close', () => closed.push('mn-close'))

    sr(el)
      .querySelector<HTMLElement>('[data-citation-picker]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(el.open).toBe(false)
    expect(closed).toEqual(['mn-close'])

    el.open = true
    await el.updateComplete
    sr(el).querySelector<HTMLButtonElement>('[data-citation-close]')!.click()
    expect(el.open).toBe(false)
    expect(closed).toEqual(['mn-close', 'mn-close'])
  })

  it('is one combobox over its list: the field keeps the focus and names the chosen row', async () => {
    const from = document.body.appendChild(document.createElement('button'))
    from.focus()
    const el = await mount(picker => {
      picker.query = 'mind'
      picker.results = items
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    const dialog = sr(el).querySelector<HTMLElement>('[role="dialog"]')!
    const input = sr(el).querySelector<HTMLInputElement>('[role="combobox"]')!
    expect([dialog.getAttribute('aria-modal'), dialog.getAttribute('aria-label')]).toEqual(['true', 'Cite from Zotero'])
    expect(sr(el).activeElement).toBe(input)
    const named = (): string | undefined => sr(el).querySelector(`#${input.getAttribute('aria-activedescendant')}`)?.querySelector('.title')?.textContent?.trim()
    expect(named()).toBe('Situated Cognition')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true, cancelable: true }))
    await el.updateComplete
    expect(named()).toBe('The Extended Mind')
    expect(sr(el).querySelector('[role="status"]')!.textContent).toBe('2 sources')
    for (const shiftKey of [false, true, true]) {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, composed: true, cancelable: true })
      sr(el).activeElement!.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
      expect(dialog.contains(sr(el).activeElement)).toBe(true)
    }
    el.hide()
    expect(document.activeElement).toBe(from)
  })

  it('shows why the library cannot be read in place of the list, with one thing to do', async () => {
    const el = await mount(picker => {
      picker.query = 'mind'
      picker.results = items
      picker.notice = { title: 'Zotero is not open', description: 'It is read only while it is open.', action: { id: 'launch', label: 'Open Zotero' } }
    })
    const asked: string[] = []
    el.addEventListener('mn-citation-notice-action', event => asked.push((event as CustomEvent<{ id: string }>).detail.id))
    expect(sr(el).querySelectorAll('[data-citation-row]')).toHaveLength(0)
    expect(sr(el).querySelector('[role="status"]')!.textContent).toContain('Zotero is not open')
    const picks: unknown[] = []
    el.addEventListener('mn-citation-pick', event => picks.push(event))
    sr(el).querySelector('[data-citation-search]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, cancelable: true }))
    const button = sr(el).querySelector<HTMLButtonElement>('[data-zotero-notice-action]')!
    button.click()
    el.busy = true
    await el.updateComplete
    button.click()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect([asked, picks]).toEqual([['launch'], []])
  })

  it('leaves Enter to an input method that is choosing characters', async () => {
    const el = await mount(picker => {
      picker.query = '\u5e72\u6f5f'
      picker.results = items
    })
    const picks: unknown[] = []
    el.addEventListener('mn-citation-pick', event => picks.push(event))
    sr(el).querySelector('[data-citation-search]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, composed: true, cancelable: true }))
    expect([picks, el.open]).toEqual([[], true])
  })
})
