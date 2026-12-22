/**
 * REAL component test — controlled Garden editor toolbar shell.
 *
 * The toolbar is UI-only: it emits intent events and never runs editor commands.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import '../mn-editor-toolbar.js'
import type { MnEditorToolbar } from '../mn-editor-toolbar.js'
import type { MnDropdownButton } from '../mn-dropdown-button.js'

function sr(el: MnEditorToolbar): ShadowRoot {
  return el.shadowRoot!
}

async function mountToolbar(setup?: (el: MnEditorToolbar) => void): Promise<MnEditorToolbar> {
  const el = document.createElement('mn-editor-toolbar') as MnEditorToolbar
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

async function shadowButton(control: Element | null): Promise<HTMLButtonElement> {
  expect(control).not.toBeNull()
  const el = control as HTMLElement & { updateComplete?: Promise<unknown> }
  await el.updateComplete
  const button = el.shadowRoot?.querySelector('button') as HTMLButtonElement | null
  expect(button).not.toBeNull()
  return button!
}

const ALL_ITEMS = [
  'font', 'size', 'bold', 'italic', 'strike', 'code', 'highlight', 'footnote', 'citation', 'comment', 'link', 'wire',
  'clear', 'block', 'table', 'image', 'align', 'history', 'undo', 'redo', 'tts', 'find', 'original',
]

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Give the element a width (happy-dom does no layout) and let it refit. */
async function resize(el: MnEditorToolbar, width: number): Promise<void> {
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: width })
  ;(el as unknown as { syncOverflow(): void }).syncOverflow()
  await el.updateComplete
}

function rowItems(el: MnEditorToolbar): string[] {
  return Array.from(sr(el).querySelectorAll<HTMLElement>('[data-tb-item]'), (item) => item.dataset.tbItem!)
}

function moreIds(el: MnEditorToolbar): string[] {
  const more = sr(el).querySelector('[data-toolbar-more]') as MnDropdownButton
  return more.entries.flatMap((entry) => ('id' in entry ? [String(entry.id)] : []))
}

describe('mn-editor-toolbar', () => {
  beforeEach(() => {
    document.body.replaceChildren()
  })

  it('registers and renders the primitive toolbar shell with controlled pressed state', async () => {
    const el = await mountToolbar((node) => {
      node.formatState = {
        bold: true,
        italic: false,
        strike: false,
        code: false,
        highlight: true,
      }
      node.blockType = 'heading2'
      node.fontFamily = "'Literata Variable', 'Literata', serif"
      node.fontSize = '20px'
      node.textAlign = 'center'
      node.inTable = true
    })

    expect(customElements.get('mn-editor-toolbar')).toBeDefined()
    expect(sr(el).querySelector('mn-toolbar')).not.toBeNull()
    expect(sr(el).querySelectorAll('mn-toolbar-group')).toHaveLength(5)
    expect(sr(el).querySelectorAll('mn-toolbar mn-icon-button')).toHaveLength(20)
    expect(sr(el).querySelectorAll('mn-button')).toHaveLength(1)
    expect((sr(el).querySelector('[data-font-family-select]') as MnDropdownButton).selectedId).toBe(
      "'Literata Variable', 'Literata', serif",
    )
    expect((sr(el).querySelector('[data-font-family-select]') as MnDropdownButton).label).toBe('Literata')
    expect((sr(el).querySelector('[data-font-size-select]') as MnDropdownButton).selectedId).toBe('20px')
    expect((sr(el).querySelector('[data-block-select]') as MnDropdownButton).selectedId).toBe('heading2')
    expect((await shadowButton(sr(el).querySelector('[data-format-command="bold"]'))).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect((await shadowButton(sr(el).querySelector('[data-align-command="center"]'))).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect((await shadowButton(sr(el).querySelector('[data-table-command]'))).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('keeps every command in the row while the width is unmeasured or ample', async () => {
    const el = await mountToolbar((node) => { node.originalViewAvailable = true })
    expect(rowItems(el)).toEqual([...ALL_ITEMS.slice(0, -3), 'original', 'tts', 'find'])
    await resize(el, 2_000)
    expect(rowItems(el)).toHaveLength(ALL_ITEMS.length)
    // "More" is always there; with nothing overflowing it holds the shortcut list.
    expect(moreIds(el)).toEqual(['shortcuts'])
  })

  it('moves commands into More by priority as its own width shrinks', async () => {
    const el = await mountToolbar()

    await resize(el, 660)
    expect(rowItems(el)).not.toContain('font')
    expect(rowItems(el)).not.toContain('size')
    for (const id of ['undo', 'redo', 'wire', 'link', 'comment', 'bold', 'italic', 'block', 'find']) {
      expect(rowItems(el)).toContain(id)
    }
    expect(moreIds(el)).toContain('font:')
    expect(moreIds(el)).toContain('size:')

    // A split pane: about 370px.
    await resize(el, 370)
    expect(rowItems(el).sort()).toEqual(['bold', 'comment', 'italic', 'link', 'redo', 'undo', 'wire'])
    expect(moreIds(el)).toEqual(expect.arrayContaining(['block:heading1', 'align:right', 'table', 'history', 'tts', 'find']))

    await resize(el, 230)
    expect(rowItems(el).sort()).toEqual(['redo', 'undo', 'wire'])
    expect(moreIds(el)).toEqual(expect.arrayContaining(['bold', 'link', 'comment']))

    // Nothing is lost: every command is in the row or in More.
    const offered = new Set([...rowItems(el), ...moreIds(el).map((id) => id.split(':')[0]!)])
    for (const id of ALL_ITEMS.filter((item) => item !== 'original')) expect(offered).toContain(id)

    await resize(el, 2_000)
    expect(rowItems(el)).toContain('font')
  })

  it('labels overflowed commands with their shortcut and runs them from More', async () => {
    const el = await mountToolbar()
    await resize(el, 240)
    const more = sr(el).querySelector('[data-toolbar-more]') as MnDropdownButton
    const bold = more.entries.find((entry) => 'id' in entry && entry.id === 'bold') as
      { label: string; shortcut?: string; checked?: boolean }
    expect(bold.label).toBe('Bold')
    expect(bold.shortcut).toMatch(/^(⌘B|Ctrl\+B)$/)
    expect(bold.checked).toBe(false)

    const seen: string[] = []
    el.addEventListener('mn-editor-format', (event) => seen.push(`format:${(event as CustomEvent).detail.command}`))
    el.addEventListener('mn-editor-block-type', (event) => seen.push(`block:${(event as CustomEvent).detail.blockType}`))
    el.addEventListener('mn-editor-font-family', (event) => seen.push(`font:${(event as CustomEvent).detail.value}`))
    el.addEventListener('mn-editor-shortcuts-open', () => seen.push('shortcuts'))
    for (const id of ['bold', 'block:heading2', "font:'Lora', serif", 'shortcuts']) {
      await more.updateComplete
      ;Array.from(more.shadowRoot!.querySelectorAll<HTMLButtonElement>('[data-menu-item-id]'))
        .find((item) => item.dataset.menuItemId === id)!.click()
    }
    expect(seen).toEqual(['format:bold', 'block:heading2', "font:'Lora', serif", 'shortcuts'])
  })

  it('is one tab stop, with arrows, Home and End moving within', async () => {
    const el = await mountToolbar()
    await resize(el, 370)
    const row = sr(el).querySelector('mn-toolbar') as HTMLElement
    const controls = Array.from(row.querySelectorAll('mn-icon-button, mn-button, mn-dropdown-button'))
    await Promise.all(controls.map((control) => (control as MnDropdownButton).updateComplete))
    await settle()
    const buttons = controls.map((control) => control.shadowRoot!.querySelector('button')!)
    const stops = () => buttons.filter((button) => button.tabIndex === 0)
    expect(stops()).toEqual([buttons[0]])

    const press = async (key: string): Promise<void> => {
      stops()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }))
      await settle()
    }
    await press('ArrowRight')
    expect(stops()).toEqual([buttons[1]])
    await press('End')
    expect(stops()).toEqual([buttons.at(-1)])
    expect(controls.at(-1)!.hasAttribute('data-toolbar-more')).toBe(true)
    await press('ArrowRight')
    expect(stops()).toEqual([buttons[0]])
    await press('ArrowLeft')
    expect(stops()).toEqual([buttons.at(-1)])
    await press('Home')
    expect(stops()).toEqual([buttons[0]])
  })

  it('keeps the offline badge on one line, so the page below does not move', async () => {
    const el = await mountToolbar((node) => { node.activationState = 'offline-dirty' })
    const badge = sr(el).querySelector('[data-document-sync-badge]') as HTMLElement
    expect(getComputedStyle(badge).whiteSpace).toBe('nowrap')
  })

  it('layers a compact primary toolbar over the same editor intents and discloses the full tools', async () => {
    const el = await mountToolbar((node) => {
      node.formatState = {
        bold: true,
        italic: false,
        strike: false,
        code: false,
        highlight: false,
      }
    })
    const seen: string[] = []
    el.addEventListener('mn-editor-history', event => {
      seen.push(`history:${(event as CustomEvent<{ command: string }>).detail.command}`)
    })
    el.addEventListener('mn-editor-format', event => {
      seen.push(`format:${(event as CustomEvent<{ command: string }>).detail.command}`)
    })

    expect(sr(el).querySelector('[role="toolbar"][aria-label="Common editor actions"]')).not.toBeNull()
    expect(sr(el).querySelectorAll('.compact-primary-toolbar > mn-icon-button')).toHaveLength(5)
    expect((await shadowButton(sr(el).querySelector('[data-compact-format-command="bold"]'))).getAttribute('aria-pressed')).toBe('true')

    ;(await shadowButton(sr(el).querySelector('[data-compact-history-command="undo"]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-compact-format-command="italic"]'))).click()
    expect(seen).toEqual(['history:undo', 'format:italic'])

    const toggle = await shadowButton(sr(el).querySelector('[data-compact-tools-toggle]'))
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('mn-editor-more-tools')
    toggle.click()
    await el.updateComplete

    const disclosure = sr(el).querySelector('#mn-editor-more-tools') as HTMLElement
    expect(disclosure.dataset.compactOpen).toBe('true')
    expect(disclosure.getAttribute('role')).toBe('dialog')
    expect(disclosure.getAttribute('aria-modal')).toBe('true')
    expect((await shadowButton(sr(el).querySelector('[data-compact-tools-toggle]'))).getAttribute('aria-expanded')).toBe('true')

    await Promise.resolve()
    const done = sr(el).querySelector('.compact-sheet-done') as HTMLButtonElement
    expect(sr(el).activeElement).toBe(done)
    done.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      composed: true,
    }))
    expect(sr(el).activeElement).not.toBe(done)

    done.focus()

    disclosure.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await el.updateComplete
    await Promise.resolve()
    expect(disclosure.dataset.compactOpen).toBe('false')
    expect((await shadowButton(sr(el).querySelector('[data-compact-tools-toggle]'))).getAttribute('aria-expanded')).toBe('false')
    expect(sr(el).activeElement).toBe(sr(el).querySelector('[data-compact-tools-toggle]'))
  })

  it('reflects controlled TTS availability/state and emits a modifier-preserving intent', async () => {
    const el = await mountToolbar((node) => {
      node.ttsAvailable = true
      node.ttsStatus = 'playing'
    })
    const seen: unknown[] = []
    el.addEventListener('mn-editor-tts-toggle', event => {
      seen.push((event as CustomEvent).detail)
    })
    const control = sr(el).querySelector('[data-tts-command]') as HTMLElement & {
      updateComplete?: Promise<unknown>
    }
    await control.updateComplete
    const button = await shadowButton(control)
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(button.getAttribute('aria-label')).toContain('Stop reading')

    button.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      composed: true,
      shiftKey: true,
      altKey: true,
    }))
    expect(seen).toEqual([{
      shiftKey: true,
      altKey: true,
      metaKey: false,
      ctrlKey: false,
    }])

    el.ttsAvailable = false
    el.ttsStatus = 'idle'
    await el.updateComplete
    expect((await shadowButton(sr(el).querySelector('[data-tts-command]'))).disabled).toBe(true)
  })

  it('offers a real View Original toggle and an honest annotation-limited reader toolbar', async () => {
    const el = await mountToolbar((node) => { node.originalViewAvailable = true })
    const events: string[] = []
    el.addEventListener('mn-editor-original-view-toggle', () => events.push('toggle'))
    const viewControl = sr(el).querySelector('[data-original-view-toggle]')
    const viewButton = await shadowButton(viewControl)
    expect(viewButton.disabled).toBe(false)
    expect(viewButton.getAttribute('aria-label')).toBe('View Original')
    viewButton.click()
    expect(events).toEqual(['toggle'])

    el.originalViewActive = true
    await el.updateComplete
    expect(sr(el).querySelector('mn-toolbar')?.getAttribute('aria-label')).toBe('Original file tools')
    expect(sr(el).querySelector('[data-original-annotation-unavailable]')?.textContent).toContain(
      'Source-region highlights are read-only.',
    )
    const documentView = await shadowButton(sr(el).querySelector('[data-original-view-toggle]'))
    expect(documentView.textContent).toContain('Document View')
    const highlight = await shadowButton(sr(el).querySelector('[data-original-highlight-unavailable]'))
    const comment = await shadowButton(sr(el).querySelector('[data-original-comment-unavailable]'))
    expect(highlight.disabled).toBe(true)
    expect(comment.disabled).toBe(true)
    documentView.click()
    expect(events).toEqual(['toggle', 'toggle'])
  })

  it('says comments are shown in the original, and added in Document View, when the original draws them', async () => {
    const el = await mountToolbar((node) => {
      node.originalViewAvailable = true
      node.originalViewActive = true
      node.originalAnnotationsShown = true
    })
    expect(sr(el).querySelector('[data-original-annotation-unavailable]')).toBeNull()
    expect(sr(el).querySelector('[data-original-annotation-shown]')?.textContent).toBe(
      'Comments and highlights from Document View are shown here. To add one, return to Document View.',
    )
    const comment = await shadowButton(sr(el).querySelector('[data-original-comment-unavailable]'))
    expect(comment.disabled).toBe(true)
  })

  it('hides toolbar-group captions without hiding nested mn-button labels (regression: --mn-toolbar-group-label-display must not leak to --mn-label-display consumers)', async () => {
    const el = await mountToolbar((node) => { node.originalViewAvailable = true; node.originalViewActive = true })
    const group = sr(el).querySelector('mn-toolbar-group')
    expect(group).not.toBeNull()
    // element.textContent is unaffected by CSS display:none, so this only
    // catches the regression when read via computed style, not textContent.
    const groupCaption = group!.shadowRoot?.querySelector('.label') as HTMLElement | null
    expect(groupCaption).not.toBeNull()
    expect(getComputedStyle(groupCaption!).display).toBe('none')

    const documentViewButton = sr(el).querySelector('[data-original-view-toggle]') as HTMLElement & { shadowRoot: ShadowRoot }
    await (documentViewButton as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const buttonLabel = documentViewButton.shadowRoot.querySelector('.button-label') as HTMLElement | null
    expect(buttonLabel).not.toBeNull()
    expect(getComputedStyle(buttonLabel!).display).not.toBe('none')
  })

  it('renders an accessible read-only toolbar and emits Make Editable intent', async () => {
    const el = await mountToolbar((node) => {
      node.readOnly = true
      node.originalViewAvailable = true
    })
    const seen: string[] = []
    el.addEventListener('mn-editor-make-editable', () => seen.push('make-editable'))

    expect(sr(el).querySelector('[data-read-only-badge]')?.textContent).toContain('View Only')
    expect(sr(el).querySelector('[data-format-command]')).toBeNull()
    expect(await shadowButton(sr(el).querySelector('[data-original-view-toggle]'))).not.toBeNull()
    const makeEditable = await shadowButton(sr(el).querySelector('[data-make-editable]'))
    expect(makeEditable.disabled).toBe(false)
    makeEditable.click()
    expect(seen).toEqual(['make-editable'])

    el.makeEditableStatus = 'saving'
    await el.updateComplete
    expect((await shadowButton(sr(el).querySelector('[data-make-editable]'))).disabled).toBe(true)
    el.makeEditableStatus = 'error'
    el.makeEditableError = 'Workspace update failed'
    await el.updateComplete
    expect(el.makeEditableStatus).toBe('error')
    expect(el.makeEditableError).toBe('Workspace update failed')
    expect(el.readOnly).toBe(true)
    expect(sr(el).querySelector('[role="alert"]')?.textContent).toContain('Workspace update failed')
  })

  it("a public Sophia's visitor gets the shell's words and no Make Editable", async () => {
    const el = await mountToolbar((node) => {
      node.readOnly = true
      node.makeEditableAllowed = false
      node.readOnlyLabel = 'View only · sign in to write in Moo-vements of the Spirit'
    })
    expect(sr(el).querySelector('[data-make-editable]')).toBeNull()
    expect(sr(el).querySelector('[data-read-only-badge]')?.textContent).toContain('sign in to write')
  })

  it('labels a missing document authority honestly and never offers ACL conversion while waiting', async () => {
    const el = await mountToolbar(node => {
      node.readOnly = true
      node.activationPending = true
      node.originalViewAvailable = true
    })

    expect(sr(el).querySelector('[data-read-only-badge]')?.textContent).toContain(
      'Waiting for document authority',
    )
    expect(sr(el).querySelector('[data-read-only-badge]')?.getAttribute(
      'data-activation-pending',
    )).toBe('true')
    expect(sr(el).querySelector('[data-make-editable]')).toBeNull()
    expect(sr(el).querySelector('[data-original-view-toggle]')).toBeNull()
    expect(sr(el).querySelector('[data-format-command]')).toBeNull()
  })

  it('keeps offline documents editable while exposing local durability', async () => {
    const el = await mountToolbar(node => {
      node.activationState = 'offline-dirty'
      node.activationDurability = 'durable'
    })

    expect(sr(el).querySelector('[data-format-command]')).not.toBeNull()
    expect(sr(el).querySelector('[data-document-sync-badge]')?.textContent).toContain(
      'Offline · Saved locally',
    )
  })

  it('makes failed offline durability loud and removes editing controls', async () => {
    const el = await mountToolbar(node => {
      node.readOnly = true
      node.activationState = 'offline-dirty'
      node.activationDurability = 'failed'
    })

    expect(sr(el).querySelector('[data-read-only-badge]')?.textContent).toContain(
      'Local save failed',
    )
    expect(sr(el).querySelector('[data-format-command]')).toBeNull()
  })

  it('locks an incarnation conflict and testifies that recovery was preserved', async () => {
    const el = await mountToolbar(node => {
      node.readOnly = true
      node.activationState = 'conflict'
      node.activationConflict = 'replaced'
    })

    expect(sr(el).querySelector('[data-read-only-badge]')?.textContent).toContain(
      'Document replaced · Local recovery saved',
    )
    expect(sr(el).querySelector('[data-make-editable]')).toBeNull()
  })

  it('emits editor intent events for type controls, formatting, block type, alignment, and table', async () => {
    const el = await mountToolbar()
    const seen: string[] = []

    el.addEventListener('mn-editor-font-family', (event) => {
      seen.push(`font:${(event as CustomEvent<{ value: string }>).detail.value}`)
    })
    el.addEventListener('mn-editor-font-size', (event) => {
      seen.push(`size:${(event as CustomEvent<{ value: string }>).detail.value}`)
    })
    el.addEventListener('mn-editor-format', (event) => {
      seen.push(`format:${(event as CustomEvent<{ command: string }>).detail.command}`)
    })
    el.addEventListener('mn-editor-history', (event) => {
      seen.push(`history:${(event as CustomEvent<{ command: string }>).detail.command}`)
    })
    el.addEventListener('mn-editor-history-open', () => {
      seen.push('history-open')
    })
    el.addEventListener('mn-editor-block-type', (event) => {
      seen.push(`block:${(event as CustomEvent<{ blockType: string }>).detail.blockType}`)
    })
    el.addEventListener('mn-editor-clear-formatting', () => {
      seen.push('clear')
    })
    el.addEventListener('mn-editor-align', (event) => {
      seen.push(`align:${(event as CustomEvent<{ alignment: string }>).detail.alignment}`)
    })
    el.addEventListener('mn-editor-table-toggle', () => {
      seen.push('table')
    })
    el.addEventListener('mn-editor-footnote-insert', () => {
      seen.push('footnote')
    })
    el.addEventListener('mn-editor-citation-open', () => {
      seen.push('citation')
    })
    el.addEventListener('mn-editor-comment-insert', () => {
      seen.push('comment')
    })
    el.addEventListener('mn-editor-image-insert', () => {
      seen.push('image')
    })
    el.addEventListener('mn-editor-shortcuts-open', () => {
      seen.push('shortcuts')
    })
    el.addEventListener('mn-editor-wikilink-open', () => {
      seen.push('wikilink')
    })
    el.addEventListener('mn-editor-document-wire-request', (event) => {
      const detail = (event as CustomEvent<{
        shiftKey: boolean
        altKey: boolean
        metaKey: boolean
        ctrlKey: boolean
      }>).detail
      seen.push(
        `wire:${detail.shiftKey ? 'shift' : 'plain'}:${detail.altKey ? 'alt' : 'no-alt'}:${detail.metaKey ? 'meta' : 'no-meta'}:${detail.ctrlKey ? 'ctrl' : 'no-ctrl'}`,
      )
    })

    const noModifiers = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }
    const fontFamily = sr(el).querySelector('[data-font-family-select]') as MnDropdownButton
    fontFamily.dispatchEvent(new CustomEvent('mn-select', {
      bubbles: true,
      composed: true,
      detail: { id: "'Lora', serif", item: { id: "'Lora', serif", label: 'Lora' }, modifiers: noModifiers },
    }))
    const fontSize = sr(el).querySelector('[data-font-size-select]') as MnDropdownButton
    fontSize.dispatchEvent(new CustomEvent('mn-select', {
      bubbles: true,
      composed: true,
      detail: { id: '24px', item: { id: '24px', label: 'L' }, modifiers: noModifiers },
    }))
    ;(await shadowButton(sr(el).querySelector('[data-format-command="italic"]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-footnote-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-citation-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-comment-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-version-history-open]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-history-command="undo"]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-history-command="redo"]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-wikilink-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-document-wire-command]'))).dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        composed: true,
        shiftKey: true,
        altKey: true,
        metaKey: true,
      }),
    )
    const blockType = sr(el).querySelector('[data-block-select]') as MnDropdownButton
    blockType.dispatchEvent(new CustomEvent('mn-select', {
      bubbles: true,
      composed: true,
      detail: { id: 'blockquote', item: { id: 'blockquote', label: 'Quote' }, modifiers: noModifiers },
    }))
    ;(await shadowButton(sr(el).querySelector('[data-clear-formatting-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-align-command="right"]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-table-command]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-image-command]'))).click()
    const more = sr(el).querySelector('[data-toolbar-more]') as MnDropdownButton
    await more.updateComplete
    ;(more.shadowRoot!.querySelector('[data-menu-item-id="shortcuts"]') as HTMLButtonElement).click()

    expect(seen).toEqual([
      "font:'Lora', serif",
      'size:24px',
      'format:italic',
      'footnote',
      'citation',
      'comment',
      'history-open',
      'history:undo',
      'history:redo',
      'wikilink',
      'wire:shift:alt:meta:no-ctrl',
      'block:blockquote',
      'clear',
      'align:right',
      'table',
      'image',
      'shortcuts',
    ])
  })

  it('renders controlled search/replace and emits text, key, and action events', async () => {
    const el = await mountToolbar((node) => {
      node.searchOpen = true
      node.searchQuery = 'alpha'
      node.replaceQuery = 'beta'
      node.searchResultCount = 3
      node.searchCurrentIndex = 1
    })
    const seen: string[] = []
    el.addEventListener('mn-editor-search-input', (event) => {
      seen.push(`search:${(event as CustomEvent<{ value: string }>).detail.value}`)
    })
    el.addEventListener('mn-editor-replace-input', (event) => {
      seen.push(`replace:${(event as CustomEvent<{ value: string }>).detail.value}`)
    })
    el.addEventListener('mn-editor-search-keydown', (event) => {
      seen.push(`search-key:${(event as CustomEvent<{ keyboardEvent: KeyboardEvent }>).detail.keyboardEvent.key}`)
    })
    el.addEventListener('mn-editor-replace-current', () => seen.push('replace-current'))
    el.addEventListener('mn-editor-replace-all', () => seen.push('replace-all'))

    expect(sr(el).querySelector('[data-search-count]')?.textContent?.trim()).toBe('2 / 3')

    const search = sr(el).querySelector('[data-search-input]') as HTMLInputElement
    search.value = 'gamma'
    search.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    const replace = sr(el).querySelector('[data-replace-input]') as HTMLInputElement
    replace.value = 'delta'
    replace.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    ;(await shadowButton(sr(el).querySelector('[data-replace-current]'))).click()
    ;(await shadowButton(sr(el).querySelector('[data-replace-all]'))).click()

    expect(seen).toEqual([
      'search:gamma',
      'search-key:Enter',
      'replace:delta',
      'replace-current',
      'replace-all',
    ])
  })
})

describe('mn-editor-toolbar find bar top layer', () => {
  it('promotes the find bar into the top layer (regression: clipped at the pane edge)', async () => {
    const el = await mountToolbar()
    el.searchOpen = true
    await el.updateComplete

    const bar = sr(el).querySelector('.find-bar') as HTMLElement
    // BUG: position: absolute under the toolbar, inside a center pane whose
    // overflow is hidden — the panel was cut off on desktop while the mobile
    // branch escaped via position: fixed. FIX: one native top-layer surface.
    expect(bar.getAttribute('popover')).toBe('manual')
    expect(bar.hasAttribute('popover-open')).toBe(true)

    el.searchOpen = false
    await el.updateComplete
    expect(sr(el).querySelector('.find-bar')).toBeNull()

    el.remove()
  })

  it('keeps every z-layer fallback equal to the contract value', () => {
    const ctor = customElements.get('mn-editor-toolbar') as unknown as {
      styles: { cssText: string }
    }
    const css = ctor.styles.cssText
    expect(css).not.toContain('1150')
    expect(css).toContain('var(--mn-z-modal, 1400)')
    expect(css).toContain('var(--mn-z-modal-backdrop, 1300)')
    expect(css).toContain('var(--mn-z-popover, 1100)')
  })
})
