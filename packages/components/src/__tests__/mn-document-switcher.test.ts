/**
 * REAL component test - mn-document-switcher controlled search/command palette.
 *
 * The element renders caller-owned document/block/action rows and emits composed
 * intents. It does not subscribe to stores, run block search, execute commands,
 * or complete wires by itself.
 */
import { localeSource } from '@shrubbery/nucleus'
import { beforeAll, describe, expect, it } from 'vitest'
import '../mn-document-switcher.js'
import type {
  MnDocumentSwitcher,
  MnDocumentSwitcherActionDetail,
  MnDocumentSwitcherIntentDetail,
  MnDocumentSwitcherOpenBlockDetail,
  MnDocumentSwitcherOpenDocumentDetail,
  MnDocumentSwitcherQueryDetail,
  MnDocumentSwitcherScopeDetail,
  MnDocumentSwitcherWireTargetDetail,
} from '../mn-document-switcher.js'

async function mount(setup?: (el: MnDocumentSwitcher) => void): Promise<MnDocumentSwitcher> {
  const el = document.createElement('mn-document-switcher') as MnDocumentSwitcher
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnDocumentSwitcher) => el.shadowRoot!

function press(el: MnDocumentSwitcher, key: string, options: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...options })
  sr(el).querySelector('input')!.dispatchEvent(event)
  return event
}

describe('mn-document-switcher - real custom element', () => {
  beforeAll(() => {
    expect(customElements.get('mn-document-switcher')).toBeDefined()
  })

  it('drops live results and the current query when a workspace closes without restoring its editor', async () => {
    const editor = document.createElement('button')
    document.body.append(editor)
    editor.focus()
    const el = await mount(node => {
      node.open = true
      node.graphId = 'previous'
      node.query = 'Archive'
      node.activeDocumentId = 'doc-a'
      node.items = [{ kind: 'document', id: 'doc-a', label: 'Archive' }]
      node.status = 'loading'
      node.canCreateDocument = true
    })
    let closes = 0
    const cancelled: MnDocumentSwitcherIntentDetail[] = []
    el.addEventListener('mn-document-switcher-document-intent-end', event => {
      cancelled.push((event as CustomEvent<MnDocumentSwitcherIntentDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-close', () => closes++)
    expect(sr(el).querySelector('.row')?.textContent).toContain('Archive')
    el.resetForGraphChange()
    await el.updateComplete
    expect(el.open).toBe(false)
    expect(el.graphId).toBe('')
    expect(el.query).toBe('')
    expect(el.items).toEqual([])
    expect(el.status).toBe('idle')
    expect(el.canCreateDocument).toBe(false)
    expect(el.activeDocumentId).toBeNull()
    expect(sr(el).querySelector('input')).toBeNull()
    expect(document.activeElement).not.toBe(editor)
    expect(cancelled).toMatchObject([{ graphId: 'previous', documentId: 'doc-a' }])
    expect(closes).toBe(0)
    editor.remove()
  })

  it('renders controlled document/block rows and emits query changes', async () => {
    const el = await mount((node) => {
      node.open = true
      node.graphId = 'graph-a'
      node.query = 'arch'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'Architecture', path: 'Notes' },
        { kind: 'block', id: 'doc-b:block-1', documentId: 'doc-b', blockId: 'block-1', label: 'Billing', snippet: 'Architecture note', matchSource: 'semantic' },
      ]
    })
    const queries: MnDocumentSwitcherQueryDetail[] = []
    el.addEventListener('mn-document-switcher-query-change', (event) => {
      queries.push((event as CustomEvent<MnDocumentSwitcherQueryDetail>).detail)
    })

    expect(sr(el).querySelectorAll('.row')).toHaveLength(2)
    expect(sr(el).querySelector('[data-item-id="doc-a"]')?.textContent).toContain('Architecture')
    // No method stamp on the row, and the passage's document named once, above it.
    const passage = sr(el).querySelector('[data-item-id="doc-b:block-1"]')!
    expect(passage.textContent).not.toMatch(/semantic|Similar wording/)
    expect(passage.getAttribute('aria-label')).toBe('Billing: Architecture note')
    expect([...sr(el).querySelectorAll('.group-title')].map(node => node.textContent)).toEqual(['Billing'])
    el.method = 'Matching words and spellings'
    el.query = 'zebra'
    await el.updateComplete
    expect(sr(el).querySelector('.method')?.textContent).toBe('Matching words and spellings')
    expect(sr(el).querySelector('[data-item-id="doc-b:block-1"]')?.textContent).toContain('Similar wording')

    const input = sr(el).querySelector('.input') as HTMLInputElement
    input.value = 'billing'
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))

    expect(queries).toEqual([{ query: 'billing', scope: 'all' }])
  })

  it('counts only listed results, including the singular mixed case and a filled block limit', async () => {
    const el = await mount(node => {
      node.open = true
      node.canCreateDocument = true
      node.items = [{ kind: 'document', id: '1', label: 'Cobalt report' }]
    })
    const summary = () => sr(el).querySelector('.result-count')?.textContent
    expect(summary()).toBeUndefined()
    el.query = 'cobalt'
    el.status = 'loading'
    await el.updateComplete
    expect(summary()).toBe('1 document shown')
    expect(sr(el).querySelector('.status')?.textContent).toContain('Searching blocks')
    const blocks = Array.from({ length: 8 }, (_, i) => ({
      kind: 'block' as const, documentId: String(i + 2), blockId: 'b', id: `${i + 2}:b`, label: 'Notes', snippet: 'Cobalt',
    }))
    el.status = 'idle'
    el.items = [...el.items, ...blocks]
    await el.updateComplete
    expect(sr(el).querySelectorAll('.group-title')).toHaveLength(8)
    expect(sr(el).querySelector('.new-document')).not.toBeNull()
    expect(summary()).toBe('1 document and 8 blocks shown')
    el.items = blocks
    await el.updateComplete
    expect(summary()).toBe('8 blocks shown')
    expect(sr(el).querySelector('[role="status"]')?.textContent).toContain('8 blocks shown')
    el.blockLimitReached = true
    el.items = [blocks[0]!]
    await el.updateComplete
    expect(summary()).toBe('1 block shown · Block limit reached')
    const previous = localeSource.get()
    try {
      localeSource.set('ja')
      await el.updateComplete
      expect(summary()).toBe('ブロック1件を表示 · ブロックの上限に到達')
    } finally {
      localeSource.set(previous)
    }
    el.items = []
    await el.updateComplete
    expect(summary()).toBeUndefined()
    expect(sr(el).querySelector('.empty')?.textContent).toContain('Block limit reached. Try a more specific search.')
  })

  it('marks literal query text in titles, paths and previews without interpreting markup or patterns', async () => {
    const el = await mount(node => {
      node.open = true
      node.query = '[No. 2] +'
      node.activeDocumentId = 'doc-a'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'Exhibit <i>[NO. 2] +</i>', path: 'Folder / [no. 2] +' },
        { kind: 'block', id: 'doc-a:1', documentId: 'doc-a', blockId: '1', label: 'Exhibit', snippet: 'Item [No. 2] + found.' },
      ]
    })
    expect(Array.from(sr(el).querySelectorAll('mark')).map(mark => mark.textContent))
      .toEqual(['[NO. 2] +', '[no. 2] +', '[No. 2] +'])
    expect(sr(el).querySelector('.row-label')?.textContent).toBe('Exhibit <i>[NO. 2] +</i>')
    expect(sr(el).querySelector('i')).toBeNull()
    expect(sr(el).querySelector('.group-title')).toBeNull()
    expect(sr(el).querySelectorAll('.badge')).toHaveLength(1)
    expect(sr(el).querySelector('.badge')?.textContent).toBe('Current')
    el.activeDocumentId = null
    await el.updateComplete
    expect(sr(el).querySelector('.badge')).toBeNull()
    el.query = ''
    await el.updateComplete
    expect(sr(el).querySelector('mark')).toBeNull()
  })

  it('centers a long passage on the match and labels related blocks with one note and its actual folder', async () => {
    const el = await mount(node => {
      node.open = true
      node.scope = 'blocks'
      node.query = 'scanned'
      node.activeDocumentId = 'doc-a'
      const block = {
        kind: 'block' as const, documentId: 'doc-a', label: 'Pleadings',
        path: 'Pleadings / Paragraph', folderPath: 'Client / District / Appeals',
      }
      node.items = [
        { ...block, id: 'doc-a:1', blockId: '1', snippet: `${'Old text. '.repeat(80)}Scanned on Monday. ${'After. '.repeat(80)}` },
        { ...block, id: 'doc-a:2', blockId: '2', snippet: 'Scanned on Tuesday.' },
      ]
    })
    expect(sr(el).querySelectorAll('.group-title')).toHaveLength(1)
    const title = sr(el).querySelector<HTMLElement>('.group-title')!
    expect(title.textContent).toContain('District / Appeals')
    expect(title.textContent).toContain('Pleadings')
    expect(title.textContent).not.toContain('Paragraph')
    expect(title.title).toBe('Client / District / Appeals / Pleadings')
    expect(title.querySelector('.badge')?.textContent).toBe('Current')
    const first = sr(el).querySelector('[role="option"]')!
    expect(first.querySelector('mark')?.textContent).toBe('Scanned')
    expect(first.textContent).toContain('Scanned on Monday.')
    expect(first.textContent!.length).toBeLessThan(260)
    expect(first.getAttribute('aria-label')).toContain('Pleadings')
    expect(first.getAttribute('aria-label')).toContain('Scanned on Monday.')
    expect(first.getAttribute('aria-label')).toContain('Current')
    expect(first.getAttribute('aria-label')!.length).toBeLessThan(300)
  })

  it('does not invent a literal highlight for a related passage with different wording', async () => {
    const el = await mount(node => {
      node.open = true
      node.query = 'scanned'
      node.items = [{
        kind: 'block', id: 'doc-a:1', documentId: 'doc-a', blockId: '1',
        label: 'Exhibits', snippet: 'Photocopied receipts', matchSource: 'semantic',
      }]
    })
    expect(sr(el).querySelector('mark')).toBeNull()
    expect(sr(el).querySelector('.row-path')?.textContent).toBe('Similar wording')
    expect(sr(el).querySelector('[role="option"]')?.getAttribute('aria-label')).toContain('Similar wording')
    expect(sr(el).querySelector('.badge')).toBeNull()
  })

  it('marks a title with repeated whitespace and avoids offering an equivalent new title', async () => {
    const el = await mount(node => {
      node.open = true
      node.canCreateDocument = true
      node.query = 'case notes'
      node.items = [{ kind: 'document', id: 'notes', label: 'Case    Notes' }]
    })
    expect(sr(el).querySelector('.row-label mark')?.textContent?.replace(/\s+/g, ' ')).toBe('Case Notes')
    expect(sr(el).querySelector('.new-document')).toBeNull()
  })

  it('opens selected documents and blocks through composed intents', async () => {
    const el = await mount((node) => {
      node.open = true
      node.graphId = 'graph-a'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'Architecture' },
        { kind: 'block', id: 'doc-b:block-1', documentId: 'doc-b', blockId: 'block-1', label: 'Billing', snippet: 'Pay invoices' },
      ]
    })
    const openedDocs: MnDocumentSwitcherOpenDocumentDetail[] = []
    const openedBlocks: MnDocumentSwitcherOpenBlockDetail[] = []
    let closed = 0
    el.addEventListener('mn-document-switcher-open-document', (event) => {
      openedDocs.push((event as CustomEvent<MnDocumentSwitcherOpenDocumentDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-open-block', (event) => {
      openedBlocks.push((event as CustomEvent<MnDocumentSwitcherOpenBlockDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-close', () => {
      closed += 1
    })

    ;(sr(el).querySelector('[data-item-id="doc-a"]') as HTMLElement).click()
    await el.updateComplete
    expect(openedDocs[0]).toMatchObject({ graphId: 'graph-a', documentId: 'doc-a' })
    expect(closed).toBe(1)

    el.open = true
    await el.updateComplete
    ;(sr(el).querySelector('[data-item-id="doc-b:block-1"]') as HTMLElement).click()
    await el.updateComplete

    expect(openedBlocks[0]).toMatchObject({ graphId: 'graph-a', documentId: 'doc-b', blockId: 'block-1' })
    expect(closed).toBe(2)
  })

  it('emits document preparation intent from pointer and keyboard highlight without opening', async () => {
    const el = await mount((node) => {
      node.open = true
      node.graphId = 'graph-a'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'Architecture' },
        { kind: 'block', id: 'doc-b:block-1', documentId: 'doc-b', blockId: 'block-1', label: 'Billing' },
      ]
    })
    const intents: MnDocumentSwitcherIntentDetail[] = []
    const intentEnds: MnDocumentSwitcherIntentDetail[] = []
    el.addEventListener('mn-document-switcher-document-intent', event => {
      intents.push((event as CustomEvent<MnDocumentSwitcherIntentDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-document-intent-end', event => {
      intentEnds.push((event as CustomEvent<MnDocumentSwitcherIntentDetail>).detail)
    })

    ;(sr(el).querySelector('[data-item-id="doc-b:block-1"]') as HTMLElement).dispatchEvent(
      new MouseEvent('mousemove'),
    )
    await el.updateComplete

    expect(intents.at(-1)).toMatchObject({
      graphId: 'graph-a',
      documentId: 'doc-b',
    })
    ;(sr(el).querySelector('.container') as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }),
    )
    expect(intentEnds.at(-1)).toMatchObject({
      graphId: 'graph-a',
      documentId: 'doc-b',
    })
    expect(el.open).toBe(false)
  })

  it('runs action rows and scope/sort controls as intents only', async () => {
    const el = await mount((node) => {
      node.open = true
      node.scope = 'actions'
      node.actions = [
        { id: 'doc.new', label: 'New Document', category: 'Document', icon: 'file-text', shortcut: 'Mod+N' },
      ]
    })
    const actions: MnDocumentSwitcherActionDetail[] = []
    const scopes: MnDocumentSwitcherScopeDetail[] = []
    el.addEventListener('mn-document-switcher-run-action', (event) => {
      actions.push((event as CustomEvent<MnDocumentSwitcherActionDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-scope-change', (event) => {
      scopes.push((event as CustomEvent<MnDocumentSwitcherScopeDetail>).detail)
    })

    expect(sr(el).querySelector('[data-action-id="doc.new"]')?.textContent).toContain('New Document')
    ;(sr(el).querySelector('[data-action-id="doc.new"]') as HTMLElement).click()
    expect(actions[0]).toMatchObject({ actionId: 'doc.new' })

    el.open = true
    await el.updateComplete
    const documentsButton = Array.from(sr(el).querySelectorAll('.scope-button')).find((button) => button.textContent === 'Documents') as HTMLButtonElement
    documentsButton.click()

    expect(scopes).toEqual([{ scope: 'documents' }])
  })

  it('supports keyboard navigation, close, and wire-mode selection', async () => {
    const el = await mount((node) => {
      node.open = true
      node.wireMode = true
      node.graphId = 'graph-a'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'A' },
        { kind: 'document', id: 'doc-b', label: 'B' },
      ]
    })
    const wires: MnDocumentSwitcherWireTargetDetail[] = []
    let closed = 0
    el.addEventListener('mn-document-switcher-wire-target', (event) => {
      wires.push((event as CustomEvent<MnDocumentSwitcherWireTargetDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-close', () => {
      closed += 1
    })

    const container = sr(el).querySelector('.container') as HTMLElement
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    await el.updateComplete
    expect(el.selectedIndex).toBe(1)

    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    expect(wires[0]).toMatchObject({ graphId: 'graph-a', documentId: 'doc-b' })
    expect(el.open).toBe(true)

    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }))
    expect(el.open).toBe(false)
    expect(closed).toBe(1)
  })

  it.each(['keyboard', 'pointer'])('opens a document in a split with Shift via %s and returns focus', async (device) => {
    const source = document.body.appendChild(document.createElement('input'))
    source.focus()
    const el = await mount((node) => {
      node.open = true
      node.graphId = 'graph-a'
      node.items = [{ kind: 'document', id: 'doc-a', label: 'A' }]
    })
    const splits: MnDocumentSwitcherOpenDocumentDetail[] = []
    let ordinary = 0
    el.addEventListener('mn-document-switcher-open-document-split', (event) => {
      splits.push((event as CustomEvent<MnDocumentSwitcherOpenDocumentDetail>).detail)
    })
    el.addEventListener('mn-document-switcher-open-document', () => ordinary++)
    expect(sr(el).querySelector('.hint')?.textContent).toContain('split')
    if (device === 'keyboard') {
      expect(press(el, 'Enter', { shiftKey: true }).defaultPrevented).toBe(true)
    } else {
      sr(el).querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('click', { shiftKey: true }))
    }
    await el.updateComplete
    expect(splits).toHaveLength(1)
    expect(splits[0]).toMatchObject({ graphId: 'graph-a', documentId: 'doc-a' })
    expect(ordinary).toBe(0)
    expect(el.open).toBe(false)
    expect(document.activeElement).toBe(source)
    source.remove()
  })

  it('keeps Shift activation in wire mode and ignores Enter during text composition', async () => {
    const el = await mount((node) => {
      node.open = true
      node.wireMode = true
      node.items = [{ kind: 'document', id: 'doc-a', label: 'A' }]
    })
    let wires = 0
    el.addEventListener('mn-document-switcher-wire-target', () => wires++)
    expect(sr(el).querySelector('.hint')?.textContent).not.toContain('split')
    expect(press(el, 'Enter', { isComposing: true }).defaultPrevented).toBe(false)
    expect(wires).toBe(0)
    press(el, 'Enter', { shiftKey: true })
    expect(wires).toBe(1)
    expect(el.open).toBe(true)
  })

  it.each(['keyboard', 'pointer'])('preserves the exact block and destination focus in a Shift split via %s', async device => {
    const destination = document.body.appendChild(document.createElement('input'))
    const el = await mount((node) => {
      node.open = true
      node.items = [{ kind: 'block', id: 'doc-a:b', documentId: 'doc-a', blockId: 'b', label: 'A' }]
    })
    const opened: MnDocumentSwitcherOpenBlockDetail[] = []
    el.addEventListener('mn-document-switcher-open-block', event => {
      opened.push((event as CustomEvent<MnDocumentSwitcherOpenBlockDetail>).detail)
      destination.focus()
    })
    expect(sr(el).querySelector('.hint')?.textContent).toContain('split')
    if (device === 'keyboard') press(el, 'Enter', { shiftKey: true })
    else sr(el).querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('click', { shiftKey: true }))
    await el.updateComplete
    expect(opened).toHaveLength(1)
    expect(opened[0]).toMatchObject({ documentId: 'doc-a', blockId: 'b', split: true })
    expect(document.activeElement).toBe(destination)
    destination.remove()
  })

  it('restores the search field after a result context menu is dismissed', async () => {
    const el = await mount(node => {
      node.open = true
      node.items = [{ kind: 'document', id: 'notes', label: 'Case notes' }]
    })
    // Chromium moves focus from the input to the dialog on right mouse down.
    sr(el).querySelector<HTMLElement>('.container')!.focus()
    sr(el).querySelector('.row')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    const menu = sr(el).querySelector('mn-context-menu')!
    await menu.updateComplete
    expect(menu.open).toBe(true)
    expect(menu.shadowRoot?.textContent).not.toContain('Wire to this item')
    expect(menu.shadowRoot?.textContent).toContain('Open in split view')
    menu.hide()
    expect(sr(el).activeElement).toBe(sr(el).querySelector('input'))
    el.wireMode = true
    await el.updateComplete
    sr(el).querySelector('.row')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    await menu.updateComplete
    expect(menu.shadowRoot?.textContent).toContain('Wire to this item')
    expect(menu.shadowRoot?.textContent).not.toContain('Open in split view')
    menu.hide()
  })

  it('offers fuzzy search only for scopes with block results and refocuses the field on pointer clicks', async () => {
    const el = await mount((node) => {
      node.open = true
      node.query = 'draft'
    })
    const toggles: boolean[] = []
    el.addEventListener('mn-document-switcher-semantic-toggle', (event) => {
      toggles.push((event as CustomEvent<{ enabled: boolean }>).detail.enabled)
    })
    const click = async (button: HTMLButtonElement) => {
      button.focus()
      button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }))
      await el.updateComplete
      expect(sr(el).activeElement).toBe(sr(el).querySelector('input'))
    }
    const fuzzy = sr(el).querySelector<HTMLButtonElement>('.semantic-button')!
    expect(fuzzy.textContent).toContain('Fuzzy search')
    expect(fuzzy.getAttribute('aria-pressed')).toBe('false')
    await click(fuzzy)
    expect(toggles).toEqual([true])
    expect(fuzzy.getAttribute('aria-pressed')).toBe('true')
    const control = (label: string) => Array.from(sr(el).querySelectorAll('button')).find(button => button.textContent === label)!
    await click(control('Exact'))
    expect(el.sort).toBe('exact')
    expect(fuzzy.getAttribute('aria-pressed')).toBe('false')
    await click(control('Documents'))
    expect(el.scope).toBe('documents')
    expect(control('Documents').getAttribute('aria-pressed')).toBe('true')
    expect(sr(el).querySelector('.semantic-button')).toBeNull()
    press(el, 's', { ctrlKey: true, shiftKey: true })
    expect(toggles).toEqual([true])
    await click(control('Blocks'))
    press(el, 's', { ctrlKey: true, shiftKey: true })
    expect(toggles).toEqual([true, true])
    expect(el.sort).toBe('smart')
    press(el, 's', { ctrlKey: true, shiftKey: true })
    expect(toggles).toEqual([true, true, false])
    expect(el.query).toBe('draft')
  })

  it('shows one pending announcement instead of reporting zero matches before search completes', async () => {
    const el = await mount((node) => {
      node.open = true
      node.query = 'draft'
      node.status = 'loading'
    })
    const list = sr(el).querySelector('[role="listbox"]')!
    expect(sr(el).querySelectorAll('[role="status"]')).toHaveLength(1)
    expect(sr(el).querySelector('[role="status"]')?.textContent).toContain('Searching blocks')
    expect(list.getAttribute('aria-busy')).toBe('true')
    expect(list.textContent).toContain('Searching blocks')
    expect(sr(el).textContent).not.toContain('No results found')
    expect(sr(el).querySelector('.hint')?.textContent).not.toContain('Enter')
    el.status = 'idle'
    await el.updateComplete
    expect(list.textContent).toContain('No results found')
    el.status = 'error'
    await el.updateComplete
    expect(list.textContent).toContain('Search failed')
  })

  it('offers a new document after existing matches, and asks the host to confirm the title', async () => {
    const el = await mount(node => {
      node.open = true
      node.graphId = 'graph-a'
      node.canCreateDocument = true
      node.query = ' Draft '
      node.items = [{ kind: 'document', id: 'doc-a', label: 'Earlier draft' }]
    })
    const requests: unknown[] = []
    el.addEventListener('mn-document-switcher-new-document', event => {
      expect(el.open).toBe(false)
      requests.push((event as CustomEvent).detail)
    })
    expect(sr(el).querySelectorAll('[role="option"]')).toHaveLength(2)
    expect(sr(el).querySelector('[aria-selected="true"]')?.getAttribute('data-item-id')).toBe('doc-a')
    press(el, 'ArrowDown')
    await el.updateComplete
    const create = sr(el).querySelector('.new-document')!
    expect(create.getAttribute('aria-selected')).toBe('true')
    expect(create.textContent).toContain('Draft')
    expect(sr(el).querySelector('input')?.getAttribute('aria-activedescendant')).toBe(create.id)
    expect(sr(el).querySelector('.hint')?.textContent).not.toContain('split')
    press(el, 'Enter')
    expect(requests).toEqual([{ graphId: 'graph-a', title: 'Draft' }])
  })

  it('allows creation from zero matches only once the block search finishes', async () => {
    const el = await mount(node => {
      node.open = true
      node.canCreateDocument = true
      node.query = 'New filing'
      node.status = 'loading'
    })
    let requests = 0
    el.addEventListener('mn-document-switcher-new-document', () => requests++)
    expect(sr(el).querySelector('.new-document')).toBeNull()
    press(el, 'Enter')
    expect(requests).toBe(0)
    expect(el.open).toBe(true)
    el.status = 'idle'
    await el.updateComplete
    const create = sr(el).querySelector<HTMLElement>('.new-document')!
    expect(create.getAttribute('aria-selected')).toBe('true')
    create.click()
    expect(requests).toBe(1)
  })

  it('omits creation for exact titles, empty, read-only, wire, command, block-only and failed searches', async () => {
    const el = await mount(node => {
      node.open = true
      node.query = 'Draft'
    })
    const absent = async () => {
      await el.updateComplete
      expect(sr(el).querySelector('.new-document')).toBeNull()
    }
    await absent()
    el.canCreateDocument = true
    el.items = [{ kind: 'document', id: 'doc-a', label: 'dRaFt' }]
    await absent()
    el.items = []
    el.query = '  '
    await absent()
    el.query = 'Filing'
    el.wireMode = true
    await absent()
    el.wireMode = false
    el.scope = 'actions'
    await absent()
    el.scope = 'blocks'
    await absent()
    el.scope = 'documents'
    el.status = 'error'
    await absent()
    el.status = 'idle'
    await el.updateComplete
    expect(sr(el).querySelector('.new-document')).not.toBeNull()
  })

  it('selects the entire recalled query for replacement and reports only Escape as cancelled', async () => {
    const el = await mount(node => {
      node.query = 'Previous draft'
      node.selectQueryOnOpen = true
    })
    const closed: boolean[] = []
    el.addEventListener('mn-document-switcher-close', event => closed.push((event as CustomEvent).detail.escaped))
    el.open = true
    await el.updateComplete
    await Promise.resolve()
    const input = sr(el).querySelector('input')!
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, el.query.length])
    press(el, 'Escape')
    await el.updateComplete
    el.open = true
    await el.updateComplete
    sr(el).querySelector<HTMLElement>('.backdrop')!.click()
    await el.updateComplete
    el.open = true
    await el.updateComplete
    sr(el).querySelector<HTMLElement>('button[aria-label="Close"]')!.click()
    expect(closed).toEqual([true, false, false])
  })

  it('keeps a keyboard-chosen document selected when block results arrive and rerank', async () => {
    const el = await mount((node) => {
      node.open = true
      node.query = 'draft'
      node.status = 'loading'
      node.items = [
        { kind: 'document', id: 'doc-a', label: 'Draft A' },
        { kind: 'document', id: 'doc-b', label: 'Draft B' },
      ]
    })
    press(el, 'ArrowDown')
    await el.updateComplete
    el.items = [
      ...el.items.slice(0, 1),
      { kind: 'block', id: 'doc-a:1', documentId: 'doc-a', blockId: '1', label: 'Draft A' },
      ...el.items.slice(1),
    ]
    el.status = 'idle'
    await el.updateComplete
    expect(el.selectedIndex).toBe(2)
    expect(sr(el).querySelector('input')?.getAttribute('aria-activedescendant')).toBe('switcher-option-2')
    expect(sr(el).querySelector('[aria-selected="true"]')?.getAttribute('data-item-id')).toBe('doc-b')
    el.items = [el.items[2]!, ...el.items.slice(0, 2)]
    await el.updateComplete
    expect(el.selectedIndex).toBe(0)
    let opened: string | undefined
    el.addEventListener('mn-document-switcher-open-document', (event) => {
      opened = (event as CustomEvent<MnDocumentSwitcherOpenDocumentDetail>).detail.documentId
    })
    press(el, 'Enter')
    expect(opened).toBe('doc-b')
  })

  it('returns to the combobox when navigating from a keyboard-focused control', async () => {
    const el = await mount(node => {
      node.open = true
      node.items = ['A', 'B'].map(label => ({ kind: 'document', id: label, label }))
    })
    const sort = sr(el).querySelector<HTMLButtonElement>('.sort-button')!
    sort.focus()
    sort.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    await el.updateComplete
    expect(sr(el).activeElement).toBe(sr(el).querySelector('input'))
    expect(sr(el).querySelector('input')?.getAttribute('aria-activedescendant')).toBe('switcher-option-1')
  })

  it('keeps every document accessible and decorates distant rows after a scroll or keyboard jump', async () => {
    const el = await mount(node => {
      node.open = true
      node.query = 'matter'
      node.items = Array.from({ length: 240 }, (_, i) => ({
        kind: 'document', id: String(i), label: `Matter ${i}`, path: 'District / Exhibits',
      }))
    })
    const list = sr(el).querySelector<HTMLElement>('.results')!
    const rows = list.querySelectorAll<HTMLElement>('[role="option"]')
    expect(rows).toHaveLength(240)
    const middle = rows[120]!
    expect(middle.getAttribute('aria-label')).toBe('Matter 120 District / Exhibits')
    expect(middle.querySelector('svg')).toBeNull()
    // The test DOM does not lay out rows. Use real offsets for a simulated scrollbar drag.
    rows.forEach((row, i) => {
      row.getBoundingClientRect = () => ({ bottom: (i + 1) * 56 - list.scrollTop }) as DOMRect
    })
    list.scrollTop = 120 * 56
    list.dispatchEvent(new Event('scroll'))
    await el.updateComplete
    expect(middle.querySelector('.row-label mark')?.textContent).toBe('Matter')
    expect(middle.querySelector('.row-path')?.textContent).toBe('District / Exhibits')
    expect(middle.querySelector('svg')).not.toBeNull()
    press(el, 'End', { ctrlKey: true })
    await el.updateComplete
    expect(rows[239]!.getAttribute('aria-selected')).toBe('true')
    expect(rows[239]!.querySelector('.row-label mark')?.textContent).toBe('Matter')
    expect(sr(el).querySelector('input')?.getAttribute('aria-activedescendant')).toBe(rows[239]!.id)
  })

  it('can reach the last result directly without taking Home/End away from text editing', async () => {
    const el = await mount(node => {
      node.open = true
      node.items = Array.from({ length: 80 }, (_, i) => ({ kind: 'document', id: String(i), label: `Item ${i}` }))
    })
    expect(press(el, 'End').defaultPrevented).toBe(true)
    await el.updateComplete
    expect(sr(el).querySelector('input')?.getAttribute('aria-activedescendant')).toBe('switcher-option-79')
    press(el, 'Home')
    el.query = 'item'
    await el.updateComplete
    expect(press(el, 'End').defaultPrevented).toBe(false)
    expect(press(el, 'End', { shiftKey: true, ctrlKey: true }).defaultPrevented).toBe(false)
    expect(el.selectedIndex).toBe(0)
    press(el, 'End', { ctrlKey: true })
    expect(el.selectedIndex).toBe(79)
    press(el, 'Home', { ctrlKey: true })
    expect(el.selectedIndex).toBe(0)
  })

  it('starts each new search at the top after scrolling deeply through another query', async () => {
    const el = await mount((node) => {
      node.open = true
      node.query = 'd'
      node.items = Array.from({ length: 25 }, (_, i) => ({ kind: 'document', id: String(i), label: `Draft ${i}` }))
    })
    const list = sr(el).querySelector<HTMLElement>('.results')!
    const input = sr(el).querySelector('input')!
    press(el, 'ArrowDown')
    await el.updateComplete
    list.scrollTop = 720
    input.value = 'dr'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    el.items = [...el.items].reverse()
    await el.updateComplete
    expect(el.selectedIndex).toBe(0)
    expect(list.scrollTop).toBe(0)
    expect(sr(el).querySelector('[aria-selected="true"]')?.getAttribute('data-item-id')).toBe('24')
  })

  it('layers its backdrop and container on the modal-backdrop/modal tiers, not both on modal', async () => {
    // Semantic-consumer proof for the layer-contract token scale: the backdrop
    // must sit on --mn-z-modal-backdrop (below the surface it dims) and the
    // container on --mn-z-modal — not both stacked on --mn-z-modal, which
    // bypassed the dedicated backdrop tier the scale introduced.
    const el = await mount((node) => { node.open = true })
    const backdrop = sr(el).querySelector('.backdrop') as HTMLElement
    const container = sr(el).querySelector('.container') as HTMLElement

    const backdropZ = Number(getComputedStyle(backdrop).zIndex)
    const containerZ = Number(getComputedStyle(container).zIndex)

    expect(backdropZ).toBe(1300) // --mn-z-modal-backdrop fallback
    expect(containerZ).toBe(1400) // --mn-z-modal fallback
    expect(containerZ).toBeGreaterThan(backdropZ)
  })

  it('the arrow keys scroll the selected row into the list, hover does not', async () => {
    const el = await mount((node) => {
      node.open = true
      node.graphId = 'graph-a'
      node.items = Array.from({ length: 30 }, (_, i) => ({ kind: 'document' as const, id: `doc-${i}`, label: `Doc ${i}` }))
    })
    const list = sr(el).querySelector('.results') as HTMLElement
    // happy-dom has no layout: a 100px list showing rows 0-3; rows are 25px.
    const box = (top: number, height: number) => ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON() {} })
    list.getBoundingClientRect = () => box(0, 100) as DOMRect
    const placeRows = () => {
      sr(el).querySelectorAll<HTMLElement>('[role="option"]').forEach((row, i) => {
        row.getBoundingClientRect = () => box(i * 25 - list.scrollTop, 25) as DOMRect
      })
    }
    placeRows()
    const container = sr(el).querySelector('.container') as HTMLElement
    const down = async () => {
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
      await el.updateComplete
      placeRows()
    }
    for (let i = 0; i < 3; i++) await down()
    expect(list.scrollTop).toBe(0)
    await down()
    expect(el.selectedIndex).toBe(4)
    expect(list.scrollTop).toBe(25)
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, composed: true }))
    await el.updateComplete
    placeRows()
    for (let i = 0; i < 3; i++) {
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, composed: true }))
      await el.updateComplete
      placeRows()
    }
    expect(el.selectedIndex).toBe(0)
    expect(list.scrollTop).toBe(0)

    const before = list.scrollTop
    const hovered = sr(el).querySelectorAll<HTMLElement>('[role="option"]')[20]!
    hovered.dispatchEvent(new MouseEvent('mouseenter'))
    await el.updateComplete
    expect(el.selectedIndex).toBe(0)
    hovered.dispatchEvent(new MouseEvent('mousemove'))
    await el.updateComplete
    expect(el.selectedIndex).toBe(20)
    expect(list.scrollTop).toBe(before)
  })
})
