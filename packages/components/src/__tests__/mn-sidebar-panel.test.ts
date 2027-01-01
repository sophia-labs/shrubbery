/**
 * REAL component test — mn-sidebar-panel left rail shell.
 *
 * NO MOCKS: mounts the real backend-free custom element and drives DOM events
 * through its shadow tree. Data is prop-injected and actions leave as composed
 * intents; the component never reaches a host-side source by itself.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import '../mn-sidebar-panel.js'
import type { MnDropdownButton } from '../mn-dropdown-button.js'
import type { MnBadge } from '../mn-badge.js'
import type {
  MnSidebarActionDetail,
  MnSidebarColumnPathChangeDetail,
  MnSidebarGroupingChangeDetail,
  MnSidebarNodeDetail,
  MnSidebarNodeDropDetail,
  MnSidebarPanel,
  MnSidebarSection,
  MnSidebarSelectionDetail,
  MnSidebarSortChangeDetail,
} from '../mn-sidebar-panel.js'

async function mount(setup?: (el: MnSidebarPanel) => void): Promise<MnSidebarPanel> {
  const el = document.createElement('mn-sidebar-panel') as MnSidebarPanel
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnSidebarPanel) => el.shadowRoot!

const sections: readonly MnSidebarSection[] = [
  {
    id: 'documents',
    label: 'Documents',
    icon: 'file-text',
    nodes: [
      {
        id: 'folder-1',
        label: 'Projects',
        kind: 'folder',
        expanded: true,
        children: [
          { id: 'doc-a', label: 'Garden parity plan', kind: 'document', badge: 'md' },
          { id: 'doc-b', label: 'Wire audit', kind: 'document' },
        ],
      },
      { id: 'artifact-1', label: 'Workflow map', kind: 'artifact', count: 3 },
    ],
  },
  {
    id: 'tags',
    label: 'Tags',
    icon: 'hash',
    nodes: [{ id: 'tag-shrubbery', label: 'shrubbery', kind: 'tag', count: 8 }],
  },
]

async function menu(el: MnSidebarPanel, selector: string): Promise<MnDropdownButton> {
  const dropdown = el.shadowRoot!.querySelector(selector) as MnDropdownButton
  await dropdown.updateComplete
  return dropdown
}

/** Open the menu by its trigger and click the entry, as a person does. */
async function choose(el: MnSidebarPanel, selector: string, id: string): Promise<void> {
  const dropdown = await menu(el, selector)
  dropdown.shadowRoot!.querySelector<HTMLButtonElement>('.trigger')!.click()
  await dropdown.updateComplete
  dropdown.shadowRoot!.querySelector<HTMLButtonElement>(`[data-menu-item-id="${id}"]`)!.click()
  await dropdown.updateComplete
}

describe('mn-sidebar-panel — real custom element', () => {
  beforeAll(() => {
    expect(customElements.get('mn-sidebar-panel')).toBeDefined()
  })

  it('upgrades the tag and renders the Garden left-rail structure without data', async () => {
    const el = await mount()
    expect(el.shadowRoot).not.toBeNull()
    expect(sr(el).querySelector('.sidebar-header')).not.toBeNull()
    expect(sr(el).querySelector('.search-input')).not.toBeNull()
    expect(
      Array.from(sr(el).querySelectorAll('.section-heading')).map((heading) =>
        heading.textContent?.replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual(['Documents', 'Tags'])
    expect(Array.from(sr(el).querySelectorAll('.empty')).map((n) => n.textContent?.trim())).toEqual([
      'No documents',
      'No tags',
    ])
  })

  it('keeps pin shortcuts distinct from the selectable tree and normal filter results', async () => {
    const doc = { documentId: 'willow', graphId: 'g', title: 'Willow docket' }
    const el = await mount(panel => {
      panel.pinnedDocuments = [doc]
      panel.activeId = doc.documentId
      panel.sections = [{ id: 'documents', label: 'Workspace', nodes: [
        { id: doc.documentId, kind: 'document', label: doc.title },
      ] }]
    })
    const opened: unknown[] = []
    const removed: unknown[] = []
    el.addEventListener('mn-sidebar-open-pin', event => opened.push((event as CustomEvent).detail))
    el.addEventListener('mn-sidebar-unpin', event => removed.push((event as CustomEvent).detail))
    const pin = sr(el).querySelector<HTMLButtonElement>('[data-pin-id="willow"]')!
    expect(pin.getAttribute('aria-current')).toBe('page')
    expect(sr(el).querySelectorAll('[data-node-id="willow"]')).toHaveLength(1)
    pin.click()
    pin.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }))
    expect(opened).toEqual([{ ...doc, split: false }, { ...doc, split: true }])
    sr(el).querySelector<HTMLButtonElement>('.pinned-remove')!.click()
    expect(removed).toEqual([doc])
    el.searchQuery = 'willow'
    await el.updateComplete
    expect(sr(el).querySelector('.pinned-open')).toBeNull()
    expect(sr(el).querySelectorAll('[data-node-id="willow"]')).toHaveLength(1)
    el.searchQuery = ''
    el.pinnedDocuments = []
    await el.updateComplete
    expect(sr(el).querySelector('[aria-label="Pinned"]')).toBeNull()
    el.remove()
  })

  it('renders controlled sections, nested tree rows, selected state, badges, and counts', async () => {
    const el = await mount((node) => {
      node.sections = sections
      node.selectedId = 'doc-a'
      node.activeId = 'artifact-1'
    })

    const rows = Array.from(sr(el).querySelectorAll('[data-node-id]')) as HTMLElement[]
    expect(rows.map((row) => row.getAttribute('data-node-id'))).toEqual([
      'folder-1',
      'doc-a',
      'doc-b',
      'artifact-1',
      'tag-shrubbery',
    ])
    expect(rows.find((row) => row.getAttribute('data-node-id') === 'doc-a')?.classList.contains('selected')).toBe(true)
    expect(rows.find((row) => row.getAttribute('data-node-id') === 'artifact-1')?.classList.contains('active')).toBe(true)
    // The plain <span class="badge"> was upgraded to a real <mn-badge>
    // (master §3 Slice 4) — its text is the LABEL PROPERTY, rendered inside
    // its own shadow root, not the host's light-DOM textContent.
    expect((sr(el).querySelector('.badge') as MnBadge | null)?.label).toBe('md')
    expect(sr(el).querySelector('[data-node-id="tag-shrubbery"] .node-count')?.textContent).toBe('8')
  })

  // ── source-state badges (master §3 Slice 4) — decorated onto document
  //    nodes by `decorateSidebarSectionsWithSourceState` (apps/organism);
  //    this component only needs to RENDER `badgeTone`/`badge` faithfully,
  //    in BOTH the tree and columns presentations. ────────────────────────

  const sourceStateSections: readonly MnSidebarSection[] = [
    {
      id: 'documents',
      label: 'Documents',
      icon: 'file-text',
      nodes: [
        { id: 'doc-pending', label: 'Draft', kind: 'document', badge: 'Pending', badgeTone: 'active', sourceState: 'pending' },
        { id: 'doc-parked', label: 'Old draft', kind: 'document', badge: 'Parked', badgeTone: 'warning', sourceState: 'parked' },
      ],
    },
  ]

  it('tree presentation: badgeTone drives the real <mn-badge> state, sourceState rides as a data attribute', async () => {
    const el = await mount((node) => { node.sections = sourceStateSections })
    const pending = sr(el).querySelector('[data-node-id="doc-pending"] .badge') as MnBadge
    const parked = sr(el).querySelector('[data-node-id="doc-parked"] .badge') as MnBadge
    expect(pending.state).toBe('active')
    expect(pending.label).toBe('Pending')
    expect(pending.getAttribute('data-source-state')).toBe('pending')
    expect(parked.state).toBe('warning')
    expect(parked.getAttribute('data-source-state')).toBe('parked')
  })

  it('columns presentation: the SAME badgeTone/sourceState decoration renders (a second, independent template)', async () => {
    const el = await mount((node) => {
      node.sections = sourceStateSections
      node.presentation = 'columns'
    })
    const pending = sr(el).querySelector('[data-column-node][data-node-id="doc-pending"] .badge') as MnBadge
    expect(pending.state).toBe('active')
    expect(pending.label).toBe('Pending')
    expect(pending.getAttribute('data-source-state')).toBe('pending')
  })

  it('filters rows locally from the controlled data and preserves matching ancestors', async () => {
    const el = await mount((node) => {
      node.sections = sections
      node.searchQuery = 'parity'
    })

    const rows = Array.from(sr(el).querySelectorAll('[data-node-id]')) as HTMLElement[]
    expect(rows.map((row) => row.getAttribute('data-node-id'))).toEqual(['folder-1', 'doc-a'])
  })

  it('emits composed search, header-action, section, node, and menu intents', async () => {
    const el = await mount((node) => {
      node.sections = sections
    })
    const searches: string[] = []
    const actions: MnSidebarActionDetail[] = []
    const opens: MnSidebarNodeDetail[] = []
    const intents: MnSidebarNodeDetail[] = []
    const intentEnds: MnSidebarNodeDetail[] = []
    const toggles: MnSidebarNodeDetail[] = []
    const sectionToggles: Array<{ id: string; collapsed: boolean }> = []
    el.addEventListener('mn-sidebar-search-change', (event) => {
      searches.push((event as CustomEvent<{ query: string }>).detail.query)
    })
    el.addEventListener('mn-sidebar-action', (event) => {
      actions.push((event as CustomEvent<MnSidebarActionDetail>).detail)
    })
    el.addEventListener('mn-sidebar-node-open', (event) => {
      opens.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-node-intent', (event) => {
      intents.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-node-intent-end', (event) => {
      intentEnds.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-node-toggle', (event) => {
      toggles.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-section-toggle', (event) => {
      sectionToggles.push((event as CustomEvent<{ id: string; collapsed: boolean }>).detail)
    })

    const input = sr(el).querySelector('.search-input') as HTMLInputElement
    input.value = 'wire'
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await choose(el, '.new-menu', 'new-document')
    ;(sr(el).querySelector('.section-header') as HTMLButtonElement).click()
    ;(sr(el).querySelector('[data-node-id="folder-1"] .expand') as HTMLButtonElement).click()
    const documentRow = sr(el).querySelector('[data-node-id="doc-a"]') as HTMLElement
    documentRow.dispatchEvent(
      new Event('pointerenter'),
    )
    documentRow.dispatchEvent(new Event('pointerleave'))
    documentRow.click()
    ;(sr(el).querySelector('[data-node-id="doc-a"] .node-menu') as HTMLButtonElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, clientX: 72, clientY: 96 }),
    )

    expect(searches).toEqual(['wire'])
    expect(actions[0]).toEqual({ action: 'new-document' })
    expect(sectionToggles[0]).toMatchObject({ id: 'documents', collapsed: true })
    expect(toggles[0]).toMatchObject({ id: 'folder-1' })
    expect(opens[0]).toMatchObject({ id: 'doc-a' })
    expect(intents[0]).toMatchObject({ id: 'doc-a' })
    expect(intentEnds[0]).toMatchObject({ id: 'doc-a' })
    expect(actions[1]).toMatchObject({ action: 'node-menu', nodeId: 'doc-a' })
  })

  it('anchors pointer menus to the cursor, but ellipsis and keyboard menus to their element', async () => {
    const el = await mount(node => { node.sections = sections })
    const actions: MnSidebarActionDetail[] = []
    el.addEventListener('mn-sidebar-action', event => actions.push((event as CustomEvent<MnSidebarActionDetail>).detail))
    const row = sr(el).querySelector('[data-node-id="doc-a"]') as HTMLElement
    const ellipsis = row.querySelector('.node-menu') as HTMLElement
    row.getBoundingClientRect = () => ({ left: 24, bottom: 160 } as DOMRect)
    ellipsis.getBoundingClientRect = () => ({ left: 210, bottom: 154 } as DOMRect)
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, button: 2, clientX: 90, clientY: 144 }))
    ellipsis.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, clientX: 218, clientY: 147, detail: 1 }))
    row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'F10', shiftKey: true }))
    expect(actions.map(({ clientX, clientY }) => [clientX, clientY])).toEqual([[90, 144], [210, 154], [24, 160]])
    el.remove()
  })

  it('implements roving ARIA-tree focus, hierarchy arrows, Home/End, typeahead, and Enter activation', async () => {
    const el = await mount((node) => { node.sections = sections })
    await el.updateComplete
    const opens: string[] = []
    const toggles: string[] = []
    const actions: Array<{ action: string; nodeId?: string }> = []
    el.addEventListener('mn-sidebar-node-open', event => {
      opens.push((event as CustomEvent<MnSidebarNodeDetail>).detail.id)
    })
    el.addEventListener('mn-sidebar-node-toggle', event => {
      toggles.push((event as CustomEvent<MnSidebarNodeDetail>).detail.id)
    })
    el.addEventListener('mn-sidebar-action', event => {
      actions.push((event as CustomEvent<MnSidebarActionDetail>).detail)
    })

    const row = (id: string) => sr(el).querySelector(`[data-node-id="${id}"]`) as HTMLElement
    expect(row('folder-1').tabIndex).toBe(0)
    expect(row('doc-a').tabIndex).toBe(-1)

    row('folder-1').focus()
    row('folder-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await el.updateComplete
    expect(row('doc-a').tabIndex).toBe(0)
    expect(row('doc-a').classList.contains('focused')).toBe(true)

    row('doc-a').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await el.updateComplete
    expect(row('folder-1').tabIndex).toBe(0)

    row('folder-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(toggles).toEqual(['folder-1'])

    row('folder-1').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await el.updateComplete
    expect(row('tag-shrubbery').tabIndex).toBe(0)

    row('tag-shrubbery').dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }))
    await el.updateComplete
    expect(row('doc-b').tabIndex).toBe(0)

    row('doc-b').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(opens).toEqual(['doc-b'])

    el.activeId = 'doc-a'
    await el.updateComplete
    row('doc-b').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
    row('doc-b').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    expect(actions.map(({ action, nodeId }) => [action, nodeId])).toEqual([
      ['rename', 'doc-b'],
      ['delete', 'doc-b'],
    ])
  })

  it('emits a geometric before/inside/after drop intent without performing a mutation', async () => {
    const el = await mount((node) => { node.sections = sections })
    const drops: MnSidebarNodeDropDetail[] = []
    el.addEventListener('mn-sidebar-node-drop', event => {
      drops.push((event as CustomEvent<MnSidebarNodeDropDetail>).detail)
    })

    const source = sr(el).querySelector('[data-node-id="doc-a"]') as HTMLElement
    const target = sr(el).querySelector('[data-node-id="folder-1"]') as HTMLElement
    Object.defineProperty(target, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ x: 0, y: 0, top: 0, right: 240, bottom: 28, left: 0, width: 240, height: 28, toJSON() {} }),
    })
    const values = new Map<string, string>()
    const transfer = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData(type: string, value: string) { values.set(type, value) },
      getData(type: string) { return values.get(type) ?? '' },
    } as unknown as DataTransfer
    const dispatchDrag = (element: HTMLElement, type: string, clientY = 0): void => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent
      Object.defineProperties(event, {
        dataTransfer: { configurable: true, value: transfer },
        clientY: { configurable: true, value: clientY },
      })
      element.dispatchEvent(event)
    }

    dispatchDrag(source, 'dragstart')
    dispatchDrag(target, 'dragover', 14)
    await el.updateComplete
    expect(target.classList.contains('drop-inside')).toBe(true)
    dispatchDrag(target, 'drop', 14)

    expect(drops).toHaveLength(1)
    expect(drops[0]).toMatchObject({
      sourceId: 'doc-a',
      targetId: 'folder-1',
      position: 'inside',
    })
    expect(transfer.effectAllowed).toBe('move')
    expect(transfer.dropEffect).toBe('move')
  })

  it('accepts an OS file drop anywhere in the content area (not internal node-reorder drag) and shows a drop-active overlay', async () => {
    const el = await mount((node) => { node.sections = sections })
    const drops: FileList[] = []
    el.addEventListener('mn-sidebar-file-drop', event => {
      drops.push((event as CustomEvent<FileList>).detail)
    })

    const content = sr(el).querySelector('.sidebar-content') as HTMLElement
    const files = [new File(['a'], 'a.md'), new File(['b'], 'b.txt')]
    const fileList = { ...files, length: files.length, item: (i: number) => files[i] ?? null } as unknown as FileList
    const dispatchFileDrag = (type: string): void => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent
      Object.defineProperty(event, 'dataTransfer', {
        configurable: true,
        value: { types: ['Files'], files: fileList, dropEffect: 'none' },
      })
      content.dispatchEvent(event)
    }

    dispatchFileDrag('dragover')
    await el.updateComplete
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).not.toBeNull()

    dispatchFileDrag('drop')
    await el.updateComplete
    expect(drops).toHaveLength(1)
    expect(drops[0].length).toBe(2)
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).toBeNull() // clears after drop

    // An internal node-reorder drag (no 'Files' type) must NOT trigger a file-drop intent.
    const internalEvent = new Event('drop', { bubbles: true, cancelable: true, composed: true }) as DragEvent
    Object.defineProperty(internalEvent, 'dataTransfer', {
      configurable: true,
      value: { types: ['text/plain', 'application/x-shrubbery-sidebar-node'], files: { length: 0 } },
    })
    content.dispatchEvent(internalEvent)
    expect(drops).toHaveLength(1) // unchanged
  })

  it('accepts an OS file drop targeted directly at a tree row, not just the container gaps between rows', async () => {
    const el = await mount((node) => { node.sections = sections })
    const drops: FileList[] = []
    el.addEventListener('mn-sidebar-file-drop', event => {
      drops.push((event as CustomEvent<FileList>).detail)
    })

    const row = sr(el).querySelector('[data-node-id="doc-a"]') as HTMLElement
    const files = [new File(['a'], 'a.md')]
    const fileList = { ...files, length: files.length, item: (i: number) => files[i] ?? null } as unknown as FileList
    const dispatchFileDrag = (type: string): void => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent
      Object.defineProperty(event, 'dataTransfer', {
        configurable: true,
        value: { types: ['Files'], files: fileList, dropEffect: 'none' },
      })
      row.dispatchEvent(event)
    }

    dispatchFileDrag('dragover')
    await el.updateComplete
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).not.toBeNull()

    dispatchFileDrag('drop')
    await el.updateComplete
    expect(drops).toHaveLength(1)
  })

  it('ignores OS file drops when capabilities.upload is false, and clears an active overlay if upload is revoked mid-drag', async () => {
    const el = await mount((node) => {
      node.sections = sections
      node.capabilities = { upload: false }
    })
    const drops: FileList[] = []
    el.addEventListener('mn-sidebar-file-drop', event => {
      drops.push((event as CustomEvent<FileList>).detail)
    })

    const content = sr(el).querySelector('.sidebar-content') as HTMLElement
    const files = [new File(['a'], 'a.md')]
    const fileList = { ...files, length: files.length, item: (i: number) => files[i] ?? null } as unknown as FileList
    const dispatchFileDrag = (type: string): void => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true }) as DragEvent
      Object.defineProperty(event, 'dataTransfer', {
        configurable: true,
        value: { types: ['Files'], files: fileList, dropEffect: 'none' },
      })
      content.dispatchEvent(event)
    }

    dispatchFileDrag('dragover')
    await el.updateComplete
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).toBeNull()

    dispatchFileDrag('drop')
    await el.updateComplete
    expect(drops).toHaveLength(0)

    // Grant upload capability and confirm the overlay now shows.
    el.capabilities = { upload: true }
    await el.updateComplete
    dispatchFileDrag('dragover')
    await el.updateComplete
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).not.toBeNull()

    // Revoking capability mid-drag (overlay already active) must clear it.
    el.capabilities = { upload: false }
    await el.updateComplete
    expect(el.shadowRoot!.querySelector('.file-drop-overlay')).toBeNull()
  })

  it('switches to controlled Miller columns, emits path/sort/group intents, and makes search a third topology', async () => {
    const fileSections: readonly MnSidebarSection[] = [
      sections[0],
      {
        id: 'artifacts',
        label: 'Artifacts',
        nodes: [{ id: 'artifact-map', label: 'Workspace map', kind: 'artifact' }],
      },
    ]
    const paths: MnSidebarColumnPathChangeDetail[] = []
    const sorts: MnSidebarSortChangeDetail[] = []
    const groups: MnSidebarGroupingChangeDetail[] = []
    const el = await mount(node => {
      node.sections = fileSections
      node.presentation = 'columns'
    })
    el.addEventListener('mn-sidebar-column-path-change', event => {
      paths.push((event as CustomEvent<MnSidebarColumnPathChangeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-sort-change', event => {
      sorts.push((event as CustomEvent<MnSidebarSortChangeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-grouping-change', event => {
      groups.push((event as CustomEvent<MnSidebarGroupingChangeDetail>).detail)
    })

    expect(sr(el).querySelector('[data-file-pane-body="columns"]')).not.toBeNull()
    expect(sr(el).querySelectorAll('[data-columns-section="documents"] .column')).toHaveLength(1)
    ;(sr(el).querySelector('[data-column-node][data-node-id="folder-1"]') as HTMLButtonElement).click()
    await el.updateComplete
    expect(paths).toEqual([{ sectionId: 'documents', folderIds: ['folder-1'] }])
    expect(sr(el).querySelectorAll('[data-columns-section="documents"] .column')).toHaveLength(2)

    await choose(el, '.view-menu', 'sort:connectivity')
    await choose(el, '.view-menu', 'folders')
    expect(sorts).toEqual([{
      sort: { criterion: 'connectivity', direction: 'desc', foldersFirst: true },
    }])
    expect(groups).toEqual([{
      grouping: { separateArtifacts: true, showFolders: false, kind: 'all' },
    }])

    const input = sr(el).querySelector('.search-input') as HTMLInputElement
    el.addEventListener('mn-sidebar-search-change', event => {
      el.searchQuery = (event as CustomEvent<{ query: string }>).detail.query
    })
    input.value = 'parity'
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await el.updateComplete
    expect(sr(el).querySelector('[data-file-pane-presentation="search-results"]')).not.toBeNull()
    expect(sr(el).querySelector('[data-file-pane-body="columns"]')).toBeNull()
    expect(Array.from(sr(el).querySelectorAll('[data-node-id]')).map(node => node.getAttribute('data-node-id')))
      .toEqual(['folder-1', 'doc-a'])
  })

  it('supports controlled multi-selection and honest operational/capability states', async () => {
    const selections: MnSidebarSelectionDetail[] = []
    const actions: MnSidebarActionDetail[] = []
    const el = await mount(node => {
      node.sections = sections
      node.status = 'reconnecting'
      node.storage = { usedBytes: 512, limitBytes: 1024, label: 'Cell storage' }
      node.capabilities = {
        createDocument: false,
        upload: false,
        createFolder: false,
        refresh: true,
        sort: true,
        group: true,
        multiSelect: true,
        dragDrop: false,
        contextMenu: true,
      }
    })
    el.addEventListener('mn-sidebar-selection-change', event => {
      selections.push((event as CustomEvent<MnSidebarSelectionDetail>).detail)
    })
    el.addEventListener('mn-sidebar-action', event => {
      actions.push((event as CustomEvent<MnSidebarActionDetail>).detail)
    })

    expect(sr(el).querySelector('[data-status="reconnecting"]')?.textContent).toContain('last synchronized')
    expect(sr(el).querySelector('[data-storage-percent="50"]')).not.toBeNull()
    expect(sr(el).querySelector('.new-menu')).toBeNull()
    expect(sr(el).querySelector('[data-node-id="doc-a"]')?.getAttribute('draggable')).toBe('false')

    ;(sr(el).querySelector('[data-node-id="doc-a"]') as HTMLElement).click()
    ;(sr(el).querySelector('[data-node-id="doc-b"]') as HTMLElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true, composed: true, ctrlKey: true }),
    )
    await el.updateComplete
    expect(selections.at(-1)?.ids).toEqual(['doc-a', 'doc-b'])
    expect(sr(el).querySelector('.selection-copy')?.textContent).toBe('2 items selected')
    ;(sr(el).querySelector('[aria-label="Refresh files"]') as HTMLButtonElement).click()
    expect(actions.at(-1)).toEqual({ action: 'refresh' })
  })

  it('R22 (MO object-face integration spec, master §3 Slice 8, C-D26) — a readOnly row is never draggable and never emits hover/focus intent, even with dragDrop enabled', async () => {
    const readOnlySections: readonly MnSidebarSection[] = [
      {
        id: 'parked',
        label: 'Parked work',
        icon: 'package',
        nodes: [
          { id: 'parked:recovery-1', label: 'A previous life', kind: 'document', section: 'parked', readOnly: true, badge: 'Replaced' },
        ],
      },
    ]
    const el = await mount(node => {
      node.sections = readOnlySections
      node.capabilities = {
        createDocument: true,
        upload: true,
        createFolder: true,
        refresh: true,
        sort: true,
        group: true,
        multiSelect: true,
        dragDrop: true,
        contextMenu: true,
      }
    })
    const intents: MnSidebarNodeDetail[] = []
    const opens: MnSidebarNodeDetail[] = []
    el.addEventListener('mn-sidebar-node-intent', event => {
      intents.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })
    el.addEventListener('mn-sidebar-node-open', event => {
      opens.push((event as CustomEvent<MnSidebarNodeDetail>).detail)
    })

    const row = sr(el).querySelector('[data-node-id="parked:recovery-1"]') as HTMLElement
    // The row IS still clickable — `_openNode` deliberately still fires; a
    // parked row is meant to be opened, just never as a document editor.
    // The shell (not this component) decides where `section:'parked'` goes.
    row.click()
    expect(opens).toHaveLength(1)
    expect(opens[0]).toMatchObject({ id: 'parked:recovery-1' })

    row.dispatchEvent(new Event('pointerenter'))
    expect(intents).toHaveLength(0)
    row.dispatchEvent(new Event('focus'))
    expect(intents).toHaveLength(0)

    expect(row.getAttribute('draggable')).toBe('false')
  })

  it('an imported document (its text read-only) is an ordinary row: it drags into folders and is prefetched on hover', async () => {
    const el = await mount(node => {
      node.sections = [{ id: 'tree', label: 'Workspace', icon: 'folder', nodes: [
        { id: 'folder-a', label: 'Freud', kind: 'folder' },
        { id: 'doc-book', label: 'The Interpretation of Dreams', kind: 'document', textReadOnly: true, icon: 'book-open' },
      ] }]
      node.capabilities = { dragDrop: true }
    })
    const intents: MnSidebarNodeDetail[] = []
    el.addEventListener('mn-sidebar-node-intent', event => { intents.push((event as CustomEvent<MnSidebarNodeDetail>).detail) })
    const row = sr(el).querySelector('[data-node-id="doc-book"]') as HTMLElement
    expect(row.getAttribute('draggable')).toBe('true')
    row.dispatchEvent(new Event('pointerenter'))
    expect(intents.map(intent => intent.id)).toEqual(['doc-book'])
  })

  it('has one kind filter, in the View menu: it asks for the kind, and shows only that kind', async () => {
    const groups: MnSidebarGroupingChangeDetail[] = []
    const el = await mount(node => {
      node.sections = [{ id: 'tree', label: 'Workspace', icon: 'folder', nodes: [
        { id: 'd1', label: 'A note', kind: 'document' }, { id: 'a1', label: 'A scan', kind: 'artifact' }] }]
      node.capabilities = { group: true, sort: true }
      node.addEventListener('mn-sidebar-grouping-change', event => groups.push((event as CustomEvent<MnSidebarGroupingChangeDetail>).detail))
    })
    const view = await menu(el, '.view-menu')
    expect([...view.shadowRoot!.querySelectorAll('[data-menu-item-id^="kind:"] .item-label')].map(o => o.textContent))
      .toEqual(['All', 'Documents', 'Files'])
    expect(view.shadowRoot!.querySelector('[data-menu-item-id="kind:all"]')!.getAttribute('aria-checked')).toBe('true')
    await choose(el, '.view-menu', 'kind:files')
    expect(groups.at(-1)).toEqual({ grouping: { separateArtifacts: true, showFolders: true, kind: 'files' } })
    el.grouping = { separateArtifacts: true, showFolders: true, kind: 'files' }
    await el.updateComplete
    expect([...sr(el).querySelectorAll('[data-node-id]')].map(n => n.getAttribute('data-node-id'))).toEqual(['a1'])
  })

  it('offers every kind of new thing behind one labelled New control, each asking the host', async () => {
    const actions: string[] = []
    const escaped: string[] = []
    const el = await mount(node => {
      node.capabilities = { createDocument: true, createFolder: true, upload: true, sort: true }
      node.addEventListener('mn-sidebar-action', event => actions.push((event as CustomEvent<MnSidebarActionDetail>).detail.action))
    })
    el.addEventListener('mn-select', () => escaped.push('select'))
    const create = await menu(el, '.new-menu')
    expect(create.shadowRoot!.querySelector('.trigger-label')!.textContent).toBe('New')
    const ids = [...create.shadowRoot!.querySelectorAll<HTMLElement>('[data-menu-item-id]')].map(item => item.dataset.menuItemId!)
    expect(ids).toEqual(['new-document', 'new-workflow', 'new-whiteboard', 'new-folder', 'upload'])
    for (const id of ids) await choose(el, '.new-menu', id)
    expect(actions).toEqual(ids)
    expect(escaped).toEqual([])
  })
})

describe('mn-sidebar-panel — where no workflow can run', () => {
  it('New offers everything but a workflow', async () => {
    const el = await mount(node => { node.capabilities = { createDocument: true, createFolder: true, createWorkflow: false } })
    const create = await menu(el, '.new-menu')
    const ids = [...create.shadowRoot!.querySelectorAll<HTMLElement>('[data-menu-item-id]')].map(item => item.dataset.menuItemId!)
    expect(ids).toEqual(['new-document', 'new-whiteboard', 'new-folder'])
  })
})

describe('mn-sidebar-panel — selection after refresh', () => {
  it('drops stale actions if the refreshed tree no longer contains the selection', async () => {
    const node = { id: 'a', label: 'Note A' }
    const el = await mount(panel => {
      panel.sections = [{ id: 'tree', label: 'Workspace', nodes: [node, { id: 'b', label: 'Note B' }] }]
      panel.selectedIds = ['a', 'b']
    })
    expect(sr(el).querySelector('.selection-bar')).not.toBeNull()
    el.sections = [{ id: 'tree', label: 'Workspace', nodes: [node] }]
    await el.updateComplete
    expect(sr(el).querySelector('.selection-bar')).toBeNull()
    el.sections = []
    await el.updateComplete
    expect(sr(el).querySelector('.selection-bar')).toBeNull()
  })
})

describe('mn-sidebar-panel — column keyboard navigation', () => {
  async function columns(controlled: boolean | 'deferred') {
    const el = await mount(panel => {
      panel.presentation = 'columns'
      panel.columnPaths = controlled ? {} : null
      panel.sort = { criterion: 'alphabetical', direction: 'asc', foldersFirst: true }
      panel.sections = [{ id: 'tree', label: 'Workspace', nodes: [
        { id: 'root', label: 'Root', kind: 'document' },
        { id: 'folder', label: 'Research', kind: 'folder', children: [
          { id: 'later', label: 'Later', kind: 'document' },
          { id: 'offline', label: 'A disabled file', kind: 'document', disabled: true },
          { id: 'first', label: 'First', kind: 'document' },
          { id: 'ignored', label: 'Ignored', kind: 'document', disabled: true },
        ] },
      ] }]
    })
    const opened: string[] = []
    el.addEventListener('mn-sidebar-node-open', event => {
      opened.push((event as CustomEvent<MnSidebarNodeDetail>).detail.id)
    })
    if (controlled === true) {
      el.addEventListener('mn-sidebar-column-path-change', event => {
        const { sectionId, folderIds } = (event as CustomEvent<MnSidebarColumnPathChangeDetail>).detail
        el.columnPaths = { [sectionId]: folderIds }
      })
    }
    const active = () => sr(el).activeElement?.getAttribute('data-node-id')
    const press = async (key: string, modifiers: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...modifiers })
      sr(el).activeElement!.dispatchEvent(event)
      await el.updateComplete
      return event.defaultPrevented
    }
    sr(el).querySelector<HTMLButtonElement>('[data-node-id="folder"]')!.focus()
    return { el, active, press, opened }
  }

  it.each([false, true])('moves to the sorted child and back to its parent, controlled path %s', async controlled => {
    const { el, active, press, opened } = await columns(controlled)
    expect(await press('ArrowRight')).toBe(true)
    expect(active()).toBe('first')
    expect(await press('ArrowLeft')).toBe(true)
    expect(active()).toBe('folder')
    expect(sr(el).querySelectorAll('.column')).toHaveLength(1)
    expect(await press('Enter')).toBe(true)
    expect(active()).toBe('first')
    expect(opened).toEqual([])
    expect(await press('Enter')).toBe(true)
    expect(opened).toEqual(['first'])
  })

  it('waits for a host-rendered path and only moves focus if the folder still owns it', async () => {
    const { el, active, press } = await columns('deferred')
    await press('ArrowRight')
    expect(active()).toBe('folder')
    el.columnPaths = { tree: ['folder'] }
    await el.updateComplete
    expect(active()).toBe('first')
    await press('ArrowLeft')
    el.columnPaths = { tree: [] }
    await el.updateComplete
    expect(active()).toBe('folder')
    await press('ArrowRight')
    const input = sr(el).querySelector('input')!
    input.focus()
    el.columnPaths = { tree: ['folder'] }
    await el.updateComplete
    expect(sr(el).activeElement).toBe(input)
  })

  it('keeps one tab stop per column and moves within that column, skipping disabled siblings', async () => {
    const { el, active, press, opened } = await columns(true)
    const stops = () => Array.from(sr(el).querySelectorAll<HTMLButtonElement>('[data-column-node]'))
      .filter(button => !button.disabled && button.tabIndex === 0).map(button => button.dataset.nodeId)
    expect(stops()).toEqual(['folder'])
    await press('ArrowRight')
    expect(stops()).toEqual(['folder', 'first'])
    expect(await press('ArrowDown', { isComposing: true })).toBe(false)
    expect(await press('ArrowLeft', { altKey: true })).toBe(false)
    expect(active()).toBe('first')
    await press('ArrowUp')
    expect(active()).toBe('first')
    await press('ArrowDown')
    expect(active()).toBe('later')
    expect(stops()).toEqual(['folder', 'later'])
    await press('Home')
    expect(active()).toBe('first')
    await press('End')
    expect(active()).toBe('later')
    expect(opened).toEqual([])
  })
})

describe('mn-sidebar-panel — keyboard filtering', () => {
  async function filtered(query: string) {
    const el = await mount(panel => {
      panel.sections = [
        { id: 'tree', label: 'Workspace', nodes: [
          { id: 'hidden', label: 'Appeal 01', disabled: true },
          { id: 'folder', label: 'Research', kind: 'folder', expanded: false, children: [
            { id: 'appeal', label: 'Appeal 02', kind: 'document' },
            { id: 'filing', label: 'Filing', badge: 'pdf', kind: 'artifact' },
          ] },
        ] },
        { id: 'tags', label: 'Tags', nodes: [{ id: 'tag', label: 'Appeal 03', kind: 'tag' }] },
      ]
      panel.searchQuery = query
    })
    const input = sr(el).querySelector<HTMLInputElement>('.search-input')!
    const opened: string[] = []
    const changes: string[] = []
    el.addEventListener('mn-sidebar-node-open', event => {
      opened.push((event as CustomEvent<MnSidebarNodeDetail>).detail.id)
    })
    el.addEventListener('mn-sidebar-search-change', event => {
      el.searchQuery = (event as CustomEvent<{ query: string }>).detail.query
      changes.push(el.searchQuery)
    })
    const press = async (key: string, options: KeyboardEventInit = {}) => {
      const keydown = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...options })
      sr(el).activeElement!.dispatchEvent(keydown)
      await el.updateComplete
      return keydown.defaultPrevented
    }
    input.focus()
    return { el, input, opened, changes, press }
  }

  it('opens the first direct enabled match, skipping the enclosing folder', async () => {
    const { opened, press } = await filtered(' APPEAL ')
    expect(await press('Enter')).toBe(true)
    expect(opened).toEqual(['appeal'])
  })

  it('also opens a folder that matches directly and a file found by type', async () => {
    for (const [query, expected] of [['research', 'folder'], ['pdf', 'filing']] as const) {
      const { opened, press } = await filtered(query)
      await press('Enter')
      expect(opened).toEqual([expected])
    }
  })

  it('offers one opt-in graph search with the unmodified filter, even when no files match', async () => {
    const { el, changes, opened } = await filtered('Missing Draft')
    const searches: string[] = []
    el.addEventListener('mn-sidebar-graph-search', event => {
      searches.push((event as CustomEvent<{ query: string }>).detail.query)
    })
    expect(sr(el).querySelector('.graph-search')).toBeNull()
    el.canSearchGraph = true
    await el.updateComplete
    expect(sr(el).querySelectorAll('.graph-search')).toHaveLength(1)
    const action = sr(el).querySelector<HTMLButtonElement>('.graph-search')!
    expect(action.textContent).toContain('Search graph')
    expect(action.querySelector('kbd')?.textContent).toContain('O')
    action.click()
    expect(searches).toEqual(['Missing Draft'])
    expect(opened).toEqual([])
    expect(changes).toEqual([])
    el.searchQuery = 'appeal'
    await el.updateComplete
    expect(sr(el).querySelectorAll('.graph-search')).toHaveLength(1)
    el.searchQuery = '  '
    await el.updateComplete
    expect(sr(el).querySelector('.graph-search')).toBeNull()
  })

  it('temporarily reveals locally folded sections and restores the previous folds on clearing', async () => {
    const { el, input, press, opened } = await filtered('')
    const tree = sr(el).querySelector('[data-section-id="tree"]')!
    const header = tree.querySelector<HTMLButtonElement>('.section-header')!
    header.click()
    await el.updateComplete
    expect(header.getAttribute('aria-expanded')).toBe('false')
    input.value = 'appeal'
    input.dispatchEvent(new Event('input'))
    await el.updateComplete
    expect(header.getAttribute('aria-expanded')).toBe('true')
    input.focus()
    await press('Enter')
    expect(opened).toEqual(['appeal'])
    header.click()
    await el.updateComplete
    expect(header.getAttribute('aria-expanded')).toBe('false')
    header.click()
    await el.updateComplete
    input.focus()
    await press('Escape')
    expect(header.getAttribute('aria-expanded')).toBe('false')
  })

  it('counts matching nested entries instead of the full section or an enclosing folder', async () => {
    const el = await mount(panel => {
      panel.sections = [{
        id: 'tree', label: 'Workspace', count: 12, nodes: [
          { id: 'folder', label: 'Cases', kind: 'folder', children: [
            { id: 'first', label: 'Order 1' },
            { id: 'second', label: 'Order 2' },
          ] },
        ],
      }]
    })
    const count = () => sr(el).querySelector('.section-count')?.textContent
    expect(count()).toBe('12')
    el.searchQuery = 'order'
    await el.updateComplete
    expect(count()).toBe('2')
    el.searchQuery = 'cases'
    await el.updateComplete
    expect(count()).toBe('1')
    el.searchQuery = 'no match'
    await el.updateComplete
    expect(count()).toBe('0')
    el.searchQuery = ''
    await el.updateComplete
    expect(count()).toBe('12')
  })

  it('folds a matching branch locally with the keyboard or its disclosure button', async () => {
    const { el, press } = await filtered('appeal')
    let persisted = 0
    el.addEventListener('mn-sidebar-node-toggle', () => persisted++)
    const folder = sr(el).querySelector<HTMLElement>('[data-node-id="folder"]')!
    const child = () => sr(el).querySelector('[data-node-id="appeal"]')
    folder.focus()
    expect(child()).not.toBeNull()
    await press('ArrowLeft')
    expect(folder.getAttribute('aria-expanded')).toBe('false')
    expect(child()).toBeNull()
    await press('ArrowRight')
    expect(child()).not.toBeNull()
    folder.querySelector<HTMLButtonElement>('.expand')!.click()
    await el.updateComplete
    expect(child()).toBeNull()
    expect(persisted).toBe(0)
    el.searchQuery = 'pdf'
    await el.updateComplete
    expect(sr(el).querySelector('[data-node-id="filing"]')).not.toBeNull()
    el.searchQuery = ''
    await el.updateComplete
    expect(sr(el).querySelector('[data-node-id="folder"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('applies a fast Enter after the host catches up, cancelling it when focus or text moves on', async () => {
    const el = await mount(panel => {
      panel.sections = [{ id: 'tree', label: 'Workspace', nodes: [
        { id: 'old', label: 'Old' }, { id: 'new', label: 'New' },
      ] }]
      panel.searchQuery = 'Old'
    })
    const opened: string[] = []
    el.addEventListener('mn-sidebar-node-open', event => opened.push((event as CustomEvent<MnSidebarNodeDetail>).detail.id))
    const input = sr(el).querySelector('input')!
    const enter = (text: string) => {
      input.focus()
      input.value = text
      input.dispatchEvent(new Event('input'))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    }
    enter('New')
    expect(opened).toEqual([])
    el.searchQuery = 'New'
    await el.updateComplete
    expect(opened).toEqual(['new'])
    enter('Old')
    input.blur()
    el.searchQuery = 'Old'
    await el.updateComplete
    enter('New')
    input.value = 'Newer'
    input.dispatchEvent(new Event('input'))
    el.searchQuery = 'New'
    await el.updateComplete
    expect(opened).toEqual(['new'])
  })

  it('moves from the field to the first and last matches and returns on Escape', async () => {
    const { el, input, changes, opened, press } = await filtered('appeal')
    expect(await press('ArrowDown')).toBe(true)
    expect(sr(el).activeElement?.getAttribute('data-node-id')).toBe('appeal')
    input.focus()
    expect(await press('ArrowUp')).toBe(true)
    expect(sr(el).activeElement?.getAttribute('data-node-id')).toBe('tag')
    await press('Enter')
    expect(opened).toEqual(['tag'])
    expect(await press('Escape')).toBe(true)
    expect(changes).toEqual([''])
    expect(sr(el).activeElement).toBe(input)
    expect(input.value).toBe('')
    expect(await press('Escape')).toBe(false)
  })

  it('clears in place and leaves modified keys, composition and empty results alone', async () => {
    const { input, changes, opened, press } = await filtered('appeal')
    expect(await press('Enter', { isComposing: true })).toBe(false)
    expect(await press('ArrowUp', { shiftKey: true })).toBe(false)
    expect(await press('Enter', { ctrlKey: true })).toBe(false)
    expect(await press('Escape')).toBe(true)
    expect(changes).toEqual([''])
    expect(input.value).toBe('')
    expect(await press('Enter')).toBe(false)
    expect(opened).toEqual([])
    const missing = await filtered('not present')
    expect(await missing.press('ArrowDown')).toBe(false)
    expect(await missing.press('Enter')).toBe(false)
    expect(missing.opened).toEqual([])
  })

  it('shows the ends of a long missing identifier without changing the query', async () => {
    const query = `Exhibit-${'ABCD2026'.repeat(20)}-12345`
    const { el, input } = await filtered(query)
    const message = sr(el).querySelector('.empty')!.textContent!
    expect(message).toMatch(/Exhibit-.*….*-12345/)
    expect(message.length).toBeLessThan(80)
    expect(input.value).toBe(query)
  })
})

describe('mn-sidebar-panel — an emptied section says why', () => {
  const tags: readonly MnSidebarSection[] = [
    { id: 'tags', label: 'Tags', icon: 'hash', emptyLabel: 'No tags in this graph', nodes: [{ id: 'tag:todo', label: 'todo', kind: 'tag' }] },
  ]
  const emptyText = (el: MnSidebarPanel) => sr(el).querySelector('[data-section-id="tags"] .empty')?.textContent?.trim()

  it('says no tag matches the filter, not that the graph has none', async () => {
    const el = await mount((node) => {
      node.sections = tags
      node.searchQuery = 'crab'
    })
    expect(emptyText(el)).toBe('No tags match “crab”')
  })

  it('keeps the section’s own words when it has no entries at all', async () => {
    const el = await mount((node) => {
      node.sections = [{ ...tags[0]!, nodes: [] }]
      node.searchQuery = 'crab'
    })
    expect(emptyText(el)).toBe('No tags in this graph')
  })
})
