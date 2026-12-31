import { describe, expect, it } from 'vitest'
import { CommandRegistryImpl, createContextChannels, createShellNavigation, GARDEN_DEFAULT, type WorkspaceConfig } from '@shrubbery/nucleus'
import { solveLayout, type LayoutDocument, type LayoutPlanNode, type ViewDescriptor } from '@shrubbery/nucleus/layout'
import { createCenterPanesState, focusCenterPane, projectCenterPanes } from '../center-panes-model.js'
import {
  renderWorkspace,
  workspaceSurfaceReady,
  type CenterPaneCloseIntentDetail,
  type CompanionSlot,
  type WorkspaceCompanionsOptions,
  type CenterPaneFocusIntentDetail,
  type CenterPaneOpenIntentDetail,
  type CenterPaneResizeIntentDetail,
  type WorkspaceCenterPanesOptions,
} from '../index.js'
import type { WorkspaceSurfaceElement } from '../layout/workspace-surface-element.js'

/** Closure recorder — the no-mocks stand-in for an intent-callback sink. */
function recorder<T>(): { readonly calls: T[]; readonly fn: (detail: T) => void } {
  const calls: T[] = []
  return { calls, fn: detail => { calls.push(detail) } }
}

/** Solve the committed track, including separator pixels and integer rounding.
 * A percentage of the outer box is not a panel's on-screen width. */
function solvedRailWidth(doc: LayoutDocument, width: number, id: string, role: 'left' | 'right'): number {
  const solved = solveLayout(doc, {}, width, 701, { isFaceRegistered: () => true })
  if (!solved.ok) throw new Error(JSON.stringify(solved.diagnostics))
  const visit = (node: LayoutPlanNode): number | null => {
    if (node.kind === 'tabs') return visit(node.active)
    if (node.kind !== 'split') return null
    if (node.id === id) return (role === 'left' ? node.start : node.end).allocation.width
    return visit(node.start) ?? visit(node.end)
  }
  const actual = visit(solved.plan.root)
  if (actual === null) throw new Error('Missing solved panel ' + id)
  return actual
}

function centerOptions(
  dividerPercent: number,
  onClose: (detail: CenterPaneCloseIntentDetail) => void = () => {},
  onResize: (detail: CenterPaneResizeIntentDetail) => void = () => {},
): WorkspaceCenterPanesOptions {
  const state = createCenterPanesState({
    graphId: 'graph-a',
    secondaryLocation: { kind: 'home', graphId: 'graph-a', title: 'Second path' },
    dividerPercent,
  })
  return {
    projection: projectCenterPanes(state),
    editorHosts: new Map(),
    onClose,
    onResize,
  }
}

describe('renderWorkspace Surface production path', () => {
  it('keeps a journal header inside its pane as focus moves and has only one close button', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const state = createCenterPanesState({
      graphId: 'graph-a',
      primaryLocation: { kind: 'document', graphId: 'graph-a', documentId: 'exhibit', title: 'Exhibit' },
      secondaryLocation: { kind: 'document', graphId: 'graph-a', documentId: 'journal', title: 'Journal' },
    })
    const focus = recorder<CenterPaneFocusIntentDetail>()
    for (const pane of ['center-primary', 'center-secondary']) {
      renderWorkspace(GARDEN_DEFAULT, {
        surface: true, container,
        centerPanes: {
          projection: projectCenterPanes(focusCenterPane(state, pane)),
          editorHosts: new Map(), onFocus: focus.fn,
        },
        dailyNotes: {
          todayKey: '2026-12-30',
          activeDateKey: pane === 'center-secondary' ? '2026-12-30' : null,
          dateForDocument: id => id === 'journal' ? '2026-12-30' : null,
        },
      })
      await workspaceSurfaceReady(container)
      const header = container.querySelector('mn-daily-note-header')!
      expect(header.getAttribute('date-key')).toBe('2026-12-30')
      expect(header.closest('[data-layout-node-id="workspace-daily-note-header:center-secondary"]')).not.toBeNull()
      expect(container.querySelectorAll('[data-pane-close], [data-split-command]')).toHaveLength(1)
      header.dispatchEvent(new CustomEvent('daily-note-open-request', { detail: { dateKey: '2026-12-29' } }))
    }
    expect(focus.calls).toEqual([{ paneId: 'center-secondary', reason: 'pointer' }])
    container.remove()
  })

  it('docks one companion in a layout with two regions of its role', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const { 'region-center': centre, 'region-right-rail': right } = GARDEN_DEFAULT.regions
    const second = (region: typeof centre, id: string, childRegion: string | null): typeof centre =>
      ({ ...region, id, childRegion, surfaceMode: 'configured', renderedByComponent: 'mn-card', docksPanel: [] })
    const config: WorkspaceConfig = {
      ...GARDEN_DEFAULT,
      regions: {
        ...GARDEN_DEFAULT.regions,
        'region-center': { ...centre, childRegion: 'region-center-2' },
        'region-center-2': { ...second(centre, 'region-center-2', 'region-right-rail'), surfaceRole: 'center' },
        'region-right-rail': { ...right, childRegion: 'region-right-2' },
        'region-right-2': { ...second(right, 'region-right-2', null), surfaceRole: 'right' },
      },
    }
    const following: ViewDescriptor = { schemaVersion: 1, faceId: 'doc.history', resource: { kind: 'channel', channel: 'active-document' } }
    renderWorkspace(config, {
      container, surface: true, centerPanes: centerOptions(50), chrome: { rightPanel: 'comments' },
      companions: { centre: following, right: following },
      shell: { context: createContextChannels(), navigation: createShellNavigation({}), commands: new CommandRegistryImpl() },
    })
    await workspaceSurfaceReady(container)
    for (const id of ['center-primary', 'workspace-region:region-center-2', 'workspace-panel:right', 'workspace-region:region-right-2', 'companion:centre', 'companion:right']) {
      expect(container.querySelectorAll(`[data-layout-node-id="${id}"]`), id).toHaveLength(1)
    }
    container.remove()
  })

  it('docks a companion beside each pane without replacing a leaf of either', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const surface = () => container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
    const draw = async (companions?: WorkspaceCompanionsOptions) => {
      renderWorkspace(GARDEN_DEFAULT, {
        container, surface: true, centerPanes: centerOptions(50), chrome: { rightPanel: 'comments' }, companions,
        shell: { context: createContextChannels(), navigation: createShellNavigation({}), commands: new CommandRegistryImpl() },
      })
      await workspaceSurfaceReady(container)
      return surface().surfaceDocument()!.nodes
    }
    const face = (id: string) => container.querySelector(`[data-layout-node-id="${id}"]`)?.firstElementChild
    const plain = await draw()
    const kept = ['center-primary', 'center-secondary', 'workspace-panel:right']
    const before = kept.map(face)
    expect(before.every(Boolean)).toBe(true)

    const closed = recorder<CompanionSlot>()
    const following: ViewDescriptor = { schemaVersion: 1, faceId: 'doc.history', resource: { kind: 'channel', channel: 'active-document' } }
    const docked = await draw({ centre: following, right: following, shares: { right: 3000 }, onClose: closed.fn })
    expect(Object.keys(plain).filter(id => !(id in docked))).toEqual([])
    expect(docked['companion:centre:split']).toMatchObject({
      kind: 'split', axis: 'horizontal', startNodeId: 'center-root-split', endNodeId: 'companion:centre:frame', startBasisPoints: 5000,
    })
    expect(docked['companion:right:split']).toMatchObject({
      kind: 'split', axis: 'vertical', startNodeId: 'workspace-panel:right', endNodeId: 'companion:right:frame', startBasisPoints: 7000,
    })
    expect(kept.map(face)).toEqual(before)
    expect(kept.every((id, index) => face(id) === before[index])).toBe(true)
    // Nothing is open, and the leaf says so rather than failing.
    expect(container.querySelector('[data-layout-node-id="companion:right"]')?.getAttribute('data-layout-empty-reason')).toBe('no-subject')

    container.querySelector<HTMLButtonElement>('[data-leaf-close="companion:right"]')!.click()
    expect(closed.calls).toEqual(['right'])
    expect(await draw()).toEqual(plain)
    expect(kept.every((id, index) => face(id) === before[index])).toBe(true)
    container.remove()
  })

  it('routes the entire main pane through one recursive LayoutDocument', async () => {
    const close = recorder<CenterPaneCloseIntentDetail>()
    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      centerPanes: centerOptions(57, close.fn),
      chrome: { rightPanel: 'comments' },
    })
    await workspaceSurfaceReady(container)

    const frame = container.querySelector<HTMLElement>('.app-container')!
    const surface = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
    expect(frame.dataset.workspaceRenderer).toBe('surface')
    expect(surface).not.toBeNull()
    expect(container.querySelector('sl-split-panel')).toBeNull()
    expect(container.querySelector('sh-center-panes')).toBeNull()

    const layout = surface.surfaceDocument()!
    expect(layout.rootNodeId).toBe('workspace-spine:region-left-rail')
    expect(layout.nodes['center-root-split']).toMatchObject({
      kind: 'split',
      axis: 'horizontal',
      startBasisPoints: 5700,
    })
    expect(layout.nodes['center-primary:frame']).toMatchObject({ kind: 'split', axis: 'vertical' })
    expect(layout.nodes['workspace-right-stack:0']).toBeUndefined()
    expect(layout.nodes['workspace-panel:right']).toMatchObject({ kind: 'leaf' })

    expect(container.querySelector('[data-surface-part="sidebar"] mn-sidebar-panel')).not.toBeNull()
    expect(container.querySelector('[data-surface-part="sidebar"]')?.getAttribute('role')).toBe('navigation')
    expect(container.querySelector('[data-panel="chat"]')).toBeNull()
    expect(container.querySelector('[data-panel="comments"] mn-comments-panel')).not.toBeNull()
    expect(container.querySelectorAll('[data-surface-part="right-panel"][role="complementary"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-surface-part="pane-header"]')).toHaveLength(2)
    expect(container.querySelectorAll('[data-surface-part="center-content"]')).toHaveLength(2)

    container.querySelector<HTMLButtonElement>('[data-pane-close="center-secondary"]')!.click()
    expect(close.calls).toEqual([{ paneId: 'center-secondary', reason: 'pane-command' }])
  })

  it('renders the pane-header table of contents on the SURFACE path, where production actually mounts', async () => {
    // REGRESSION: this feature shipped in July into sh-center-panes' own pane
    // header — a component production stopped mounting (asserted null in the
    // first test above), so it never once appeared on screen while its own
    // isolated tests passed. It belongs to the surface header or nowhere.
    const toggle = recorder<{ paneId: string }>()
    const navigate = recorder<{ paneId: string; blockId: string }>()
    const base = centerOptions(50)
    const primaryId = base.projection.panes.find(p => p.position === 'primary')!.id

    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      centerPanes: {
        ...base,
        paneHeadings: new Map([[primaryId, [
          { id: 'block-h1', level: 1, text: 'Intro' },
          { id: 'block-h2', level: 2, text: 'Details' },
        ]]]),
        tocOpenPaneId: null,
        onTocToggle: toggle.fn,
        onTocNavigate: navigate.fn,
      },
    })
    await workspaceSurfaceReady(container)

    const header = container.querySelector<HTMLElement>('.surface-pane-header')!
    const trigger = header.querySelector<HTMLButtonElement>('.toc-btn')!
    expect(trigger).not.toBeNull()
    // An icon beside the title, not a second copy of it.
    expect(trigger.getAttribute('aria-label')).toBe('Table of contents')
    expect(trigger.textContent).not.toContain('Intro')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    // Closed: the panel is not in the DOM at all.
    expect(container.querySelector('.toc-dropdown')).toBeNull()

    trigger.click()
    expect(toggle.calls).toEqual([{ paneId: primaryId }])
  })

  it('opens the table of contents into the native top layer and reports navigation', async () => {
    const navigate = recorder<{ paneId: string; blockId: string }>()
    const base = centerOptions(50)
    const primaryId = base.projection.panes.find(p => p.position === 'primary')!.id

    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      centerPanes: {
        ...base,
        paneHeadings: new Map([[primaryId, [
          { id: 'block-h1', level: 1, text: 'Intro' },
          { id: 'block-h2', level: 2, text: 'Details' },
        ]]]),
        tocOpenPaneId: primaryId,
        onTocNavigate: navigate.fn,
      },
    })
    await workspaceSurfaceReady(container)

    const dropdown = container.querySelector<HTMLElement>('.toc-dropdown')!
    // The pane stage sets overflow:hidden — an in-flow panel is clipped at the
    // pane edge, so the list has to be a top-layer surface.
    expect(dropdown.getAttribute('popover')).toBe('manual')
    const items = Array.from(dropdown.querySelectorAll<HTMLButtonElement>('.toc-item'))
    expect(items.map(item => item.textContent)).toEqual(['Intro', 'Details'])

    items[1]!.click()
    expect(navigate.calls).toEqual([{ paneId: primaryId, blockId: 'block-h2' }])
  })

  it('prints the folder path before the title, and opens a folder of it', async () => {
    const opened = recorder<{ paneId: string; folderId: string }>()
    const base = centerOptions(50)
    const primaryId = base.projection.panes.find(p => p.position === 'primary')!.id
    const paneFolders = new Map([[primaryId, [{ id: 'folder-methods', label: 'Methods' }]]])

    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      centerPanes: { ...base, paneFolders, onFolderOpen: opened.fn },
    })
    await workspaceSurfaceReady(container)

    const header = container.querySelector<HTMLElement>('.surface-pane-header')!
    const folder = header.querySelector<HTMLButtonElement>('button[data-pane-folder="folder-methods"]')!
    expect(folder.textContent).toBe('Methods')
    expect(folder.closest('.pane-folders')!.nextElementSibling!.classList.contains('pane-title')).toBe(true)
    expect(header.querySelectorAll('.pane-title')).toHaveLength(1)
    folder.click()
    expect(opened.calls).toEqual([{ paneId: primaryId, folderId: 'folder-methods' }])
  })

  it('with one pane open, leaves the name out only when the first heading is the same text', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const head = async (headings: readonly string[], split = false) => {
      renderWorkspace(GARDEN_DEFAULT, { container, surface: true, centerPanes: {
        projection: projectCenterPanes(createCenterPanesState({
          graphId: 'graph-a',
          primaryLocation: { kind: 'document', graphId: 'graph-a', documentId: 'doc-a', title: 'Transect protocol' },
          ...(split ? { secondaryLocation: { kind: 'home', graphId: 'graph-a', title: 'Second path' } } : {}),
        })),
        editorHosts: new Map(),
        paneHeadings: new Map(headings.length ? [['center-primary', headings.map((text, n) => ({ id: `h${n}`, level: 1, text }))]] : []),
        paneFolders: new Map([['center-primary', [{ id: 'f1', label: 'Field' }, { id: 'f2', label: 'Methods' }]]]),
        onFolderOpen: () => {},
      } })
      await workspaceSurfaceReady(container)
      const header = container.querySelector<HTMLElement>('.surface-pane-header')!
      expect(header.getAttribute('aria-label')).toBe('Transect protocol navigation')
      return {
        name: header.querySelector('.pane-title')?.textContent ?? null,
        slashes: [...header.querySelectorAll<HTMLElement>('.pane-folder-separator')].map(slash => !slash.hidden),
        // What stands last on the left pushes the commands to the right, as the name does.
        leadEnd: [...header.querySelectorAll('[data-lead-end]')].map(node => node.className),
        onlyPane: header.querySelector('.pane-position')!.hasAttribute('data-only-pane'),
      }
    }
    try {
      const shown = { name: 'Transect protocol', slashes: [true, true], leadEnd: [], onlyPane: true }
      const left = { name: null, slashes: [true, false], leadEnd: ['pane-folders'], onlyPane: true }
      expect(await head([])).toEqual(shown)
      expect(await head(['Stakes and quadrats'])).toEqual(shown)
      expect(await head(['Stakes and quadrats', 'Transect protocol'])).toEqual(shown)
      expect(await head([' Transect protocol '])).toEqual(left)
      // The heading is edited while the document is open, and put back.
      expect(await head(['Transect protocol, revised'])).toEqual(shown)
      expect(await head(['Transect protocol'])).toEqual(left)
      // In a split it says which pane is which, whatever the heading.
      expect(await head(['Transect protocol'], true)).toEqual({ ...shown, onlyPane: false })
    } finally { container.remove() }
  })

  it('tells the status bar when the open left pane is the Files list, which counts the items itself', async () => {
    // The bar shows its count when this is false or its own leftCollapsed is true (mn-bottom-bar.test.ts).
    const bar = async (chrome: object, leftCollapsed = false) => {
      const container = renderWorkspace(GARDEN_DEFAULT, { surface: true, leftCollapsed, centerPanes: centerOptions(50), chrome: { itemCount: 16, ...chrome } })
      await workspaceSurfaceReady(container)
      const { itemCountInSidebar, leftCollapsed: closed } = container.querySelector('mn-bottom-bar') as HTMLElement & { itemCountInSidebar?: boolean; leftCollapsed?: boolean }
      return [itemCountInSidebar, closed]
    }
    expect(await bar({})).toEqual([true, false])
    expect(await bar({ leftPanelMode: 'files' })).toEqual([true, false])
    expect((await bar({ leftPanelMode: 'files' }, true))[1]).toBe(true)
    expect(await bar({ leftPanelMode: 'outline' })).toEqual([false, false])
    expect(await bar({ leftPanelMode: 'graph' })).toEqual([false, false])
  })

  it('shows no trigger for a pane with no headings', async () => {
    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      centerPanes: { ...centerOptions(50), paneHeadings: new Map() },
    })
    await workspaceSurfaceReady(container)
    expect(container.querySelector('.toc-btn')).toBeNull()
  })

  it('reconciles ratio changes by stable leaf id without remounting pane content', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      renderWorkspace(GARDEN_DEFAULT, {
        container,
        surface: true,
        centerPanes: centerOptions(45),
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)
      const surface = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
      const primaryBefore = container.querySelector('[data-layout-node-id="center-primary"]')
      const surfaceBefore = surface

      renderWorkspace(GARDEN_DEFAULT, {
        container,
        surface: true,
        centerPanes: centerOptions(65),
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)

      const surfaceAfter = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
      const primaryAfter = container.querySelector('[data-layout-node-id="center-primary"]')
      expect(surfaceAfter).toBe(surfaceBefore)
      expect(primaryAfter).toBe(primaryBefore)
      expect(surfaceAfter.surfaceDocument()!.nodes['center-root-split']).toMatchObject({
        kind: 'split',
        startBasisPoints: 6500,
      })
    } finally {
      container.remove()
    }
  })

  it('does not reactivate or rebuild an already-active editor for its pointerdown and focusin', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      const state = createCenterPanesState({ graphId: 'graph-a' })
      let renderCount = 0
      const onFocus = recorder<CenterPaneFocusIntentDetail>()
      const draw = (): void => {
        renderCount += 1
        renderWorkspace(GARDEN_DEFAULT, {
          container,
          surface: true,
          centerPanes: {
            projection: projectCenterPanes(state),
            editorHosts: new Map(),
            // Model the Organism owner: every focus intent would synchronously
            // perform another controlled workspace render.
            onFocus: detail => {
              onFocus.fn(detail)
              draw()
            },
          },
          chrome: { rightPanels: ['chat'] },
        })
      }

      draw()
      await workspaceSurfaceReady(container)
      const surface = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
      const editorHost = container.querySelector<HTMLElement>(
        '[data-layout-node-id="center-primary"] sh-editor-host',
      )!
      let readyEvents = 0
      surface.addEventListener('sh-workspace-surface-ready', () => { readyEvents += 1 })

      editorHost.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
      editorHost.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
      await Promise.resolve()
      await Promise.resolve()

      expect(onFocus.calls).toHaveLength(0)
      expect(renderCount).toBe(1)
      expect(readyEvents).toBe(0)
      expect(container.querySelector('[data-layout-node-id="center-primary"] sh-editor-host')).toBe(editorHost)
    } finally {
      container.remove()
    }
  })

  it('filters header command focus and activates an inactive editor only once across pointerdown and focusin', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      let state = createCenterPanesState({
        graphId: 'graph-a',
        secondaryLocation: { kind: 'home', graphId: 'graph-a', title: 'Second path' },
        activePaneId: 'center-secondary',
      })
      let renderCount = 0
      const onFocus = recorder<CenterPaneFocusIntentDetail>()
      const draw = (): void => {
        renderCount += 1
        renderWorkspace(GARDEN_DEFAULT, {
          container,
          surface: true,
          centerPanes: {
            projection: projectCenterPanes(state),
            editorHosts: new Map(),
            onFocus: detail => {
              onFocus.fn(detail)
              state = focusCenterPane(state, detail.paneId)
              draw()
            },
          },
          chrome: { rightPanels: ['chat'] },
        })
      }

      draw()
      await workspaceSurfaceReady(container)
      const headerCommand = container.querySelector<HTMLElement>('[data-pane-open="center-primary"]')!
      headerCommand.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
      headerCommand.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
      expect(onFocus.calls).toHaveLength(0)
      expect(renderCount).toBe(1)

      const editorHost = container.querySelector<HTMLElement>(
        '[data-layout-node-id="center-primary"] sh-editor-host',
      )!
      editorHost.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
      // The pointer intent synchronously projects this pane as active. The
      // browser's ensuing focusin must observe that state and remain inert.
      editorHost.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
      await workspaceSurfaceReady(container)

      expect(onFocus.calls).toEqual([{ paneId: 'center-primary', reason: 'pointer' }])
      expect(renderCount).toBe(2)
      expect(container.querySelector('[data-layout-node-id="center-primary"] sh-editor-host')).toBe(editorHost)
    } finally {
      container.remove()
    }
  })

  it('lets an inactive empty-pane open command activate through its complete open intent only', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      const state = createCenterPanesState({
        graphId: 'graph-a',
        secondaryLocation: { kind: 'home', graphId: 'graph-a', title: 'Second path' },
        activePaneId: 'center-secondary',
      })
      let renderCount = 0
      const onFocus = recorder<CenterPaneFocusIntentDetail>()
      const onOpen = recorder<CenterPaneOpenIntentDetail>()
      const draw = (): void => {
        renderCount += 1
        renderWorkspace(GARDEN_DEFAULT, {
          container,
          surface: true,
          centerPanes: {
            projection: projectCenterPanes(state),
            editorHosts: new Map(),
            onFocus: detail => {
              onFocus.fn(detail)
              draw()
            },
            onOpen: onOpen.fn,
          },
          chrome: { rightPanels: ['chat'] },
        })
      }

      draw()
      await workspaceSurfaceReady(container)
      const open = container.querySelector<HTMLButtonElement>(
        '[data-layout-node-id="center-primary"] .surface-pane-empty .empty-open',
      )!
      open.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))
      open.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))

      expect(onFocus.calls).toHaveLength(0)
      expect(renderCount).toBe(1)

      open.click()
      expect(onOpen.calls).toEqual([{
        paneId: 'center-primary',
        placement: 'active',
        reason: 'choose-document',
        activate: true,
      }])
    } finally {
      container.remove()
    }
  })

  it.each([
    {
      role: 'left' as const,
      splitId: 'workspace-spine:region-left-rail',
      splitWidth: 1_000,
      nextBasisPoints: 3_000,
      expectedWidth: 300,
    },
    {
      role: 'right' as const,
      splitId: 'workspace-spine:region-center',
      splitWidth: 760,
      nextBasisPoints: 6_000,
      expectedWidth: 304,
    },
  ])('keeps a committed $role panel width in the model used by ResizeObserver rebuilds', async ({
    role,
    splitId,
    splitWidth,
    nextBasisPoints,
    expectedWidth,
  }) => {
    const onReposition = recorder<{ role: string; width: number; position: number; size: number }>()
    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      panelLayout: {
        leftWidth: 240,
        rightWidth: 280,
        onReposition: onReposition.fn,
      },
      chrome: { rightPanels: ['chat'] },
    })
    await workspaceSurfaceReady(container)

    const surface = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
    const model = surface.model!
    const before = model.build(1_000, 700)
    const split = before.document.nodes[splitId]
    expect(split?.kind).toBe('split')
    if (!split || split.kind !== 'split') throw new Error(`${splitId} is not a split`)

    model.onRatioChange?.({
      host: surface,
      document: before.document,
      operation: { op: 'set_ratio', splitId, startBasisPoints: nextBasisPoints },
      split: { ...split, startBasisPoints: nextBasisPoints },
      source: 'pointer',
      phase: 'commit',
      splitBox: { left: 0, top: 0, width: splitWidth, height: 700 },
    }, before.metadata)

    expect(onReposition.calls.at(-1)).toMatchObject({ role, width: expectedWidth })
    const rebuilt = model.build(1_000, 701)
    expect(solvedRailWidth(rebuilt.document, 1000, splitId, role)).toBe(expectedWidth)
  })

  it('keeps the right width independent when the left divider changes its containing box', async () => {
    const onReposition = recorder<{ role: string; width: number; position: number; size: number }>()
    const container = renderWorkspace(GARDEN_DEFAULT, {
      surface: true,
      panelLayout: { leftWidth: 240, rightWidth: 420, onReposition: onReposition.fn },
      chrome: { rightPanels: ['chat'] },
    })
    await workspaceSurfaceReady(container)
    const surface = container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')!
    const model = surface.model!
    const built = model.build(1_400, 700)
    const leftSplit = built.document.nodes['workspace-spine:region-left-rail']
    if (!leftSplit || leftSplit.kind !== 'split') throw new Error('left Surface split is missing')

    const rightLeaf = surface.querySelector<HTMLElement>(
      '[data-layout-node-kind="leaf"][data-role="right"]',
    )!
    const rightSplit = surface.querySelector<HTMLElement>(
      '[data-layout-node-kind="split"][data-layout-node-id="workspace-spine:region-center"]',
    )!
    rightLeaf.style.width = '394px'
    rightSplit.style.width = '760px'

    model.onRatioChange?.({
      host: surface,
      document: built.document,
      operation: { op: 'set_ratio', splitId: leftSplit.id, startBasisPoints: 3_200 },
      split: { ...leftSplit, startBasisPoints: 3_200 },
      source: 'pointer',
      phase: 'commit',
      splitBox: { left: 0, top: 0, width: 1_400, height: 700 },
    }, built.metadata)

    await Promise.resolve()
    await workspaceSurfaceReady(container)
    await Promise.resolve()
    expect(onReposition.calls.map(call => call.role)).toEqual(['left'])
    const rebuilt = model.build(1_400, 700)
    const left = rebuilt.document.nodes['workspace-spine:region-left-rail']
    const right = rebuilt.document.nodes['workspace-spine:region-center']
    if (left.kind !== 'split' || right.kind !== 'split') throw new Error('Expected panel splits')
    expect(solvedRailWidth(rebuilt.document, 1400, right.id, 'right')).toBe(420)
    const policy = model.dividerPolicy?.(leftSplit, { left: 0, top: 0, width: 1100, height: 700 }, built.metadata)
    expect(policy?.maxBasisPoints).toBeLessThanOrEqual(2530)
  })

  it('replaces a pane-home face with its editor face when a secondary document opens', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      renderWorkspace(GARDEN_DEFAULT, {
        container,
        surface: true,
        centerPanes: centerOptions(50),
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)
      const secondaryBefore = container.querySelector('[data-layout-node-id="center-secondary"]')
      const secondaryHostBefore = secondaryBefore?.querySelector('sh-editor-host')
      expect(secondaryBefore).not.toBeNull()
      expect(secondaryHostBefore).not.toBeNull()
      expect(secondaryBefore?.querySelector('[data-pane-home="center-secondary"]')).not.toBeNull()

      const documentState = createCenterPanesState({
        graphId: 'graph-a',
        secondaryLocation: {
          kind: 'document',
          graphId: 'graph-a',
          documentId: 'doc-beta',
          title: 'Beta notebook',
        },
        activePaneId: 'center-secondary',
        dividerPercent: 50,
      })
      renderWorkspace(GARDEN_DEFAULT, {
        container,
        surface: true,
        centerPanes: {
          projection: projectCenterPanes(documentState),
          editorHosts: new Map(),
        },
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)

      const secondaryAfter = container.querySelector('[data-layout-node-id="center-secondary"]')
      expect(secondaryAfter).toBe(secondaryBefore)
      expect(secondaryAfter?.querySelector('sh-editor-host')).toBe(secondaryHostBefore)
      expect(secondaryAfter?.querySelector('[data-pane-home="center-secondary"]')).toBeNull()
      expect(
        container.querySelector<WorkspaceSurfaceElement>('sh-workspace-surface')
          ?.surfaceDocument()?.nodes['center-secondary'],
      ).toMatchObject({
        kind: 'leaf',
        descriptorRevision: 0,
        descriptor: {
          faceId: 'garden.pane-editor',
          resource: { kind: 'iri', iri: 'urn:shrubbery:surface:center-pane:center-secondary' },
        },
      })
    } finally {
      container.remove()
    }
  })

  it('preserves interpreter-owned wrapper metadata when a face is replaced', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      renderWorkspace(GARDEN_DEFAULT, {
        container,
        surface: true,
        centerPanes: centerOptions(50),
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)
      const wrapperBefore = container.querySelector<HTMLElement>('[data-layout-node-id="workspace-panel:right"]')!
      expect(wrapperBefore.dataset.layoutNodeKind).toBe('leaf')

      const commentsInChatSlot = {
        ...GARDEN_DEFAULT,
        panels: {
          ...GARDEN_DEFAULT.panels,
          'panel-chat': {
            ...GARDEN_DEFAULT.panels['panel-chat'],
            renderedByComponent: 'mn-comments-panel',
          },
        },
      }
      renderWorkspace(commentsInChatSlot, {
        container,
        surface: true,
        centerPanes: centerOptions(50),
        chrome: { rightPanels: ['chat'] },
      })
      await workspaceSurfaceReady(container)

      const wrapperAfter = container.querySelector<HTMLElement>('[data-layout-node-id="workspace-panel:right"]')!
      expect(wrapperAfter).toBe(wrapperBefore)
      expect(wrapperAfter.dataset.layoutNodeKind).toBe('leaf')
      expect(wrapperAfter.dataset.layoutNodeId).toBe('workspace-panel:right')
      expect(wrapperAfter.dataset.surfaceTag).toBe('mn-comments-panel')
      expect(wrapperAfter.querySelector('mn-comments-panel')).not.toBeNull()
    } finally {
      container.remove()
    }
  })
})
