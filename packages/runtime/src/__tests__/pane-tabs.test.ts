/**
 * sh-pane-tabs and the pane heads renderWorkspace puts on the side panes.
 * Real elements, real events, happy-dom.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { GARDEN_DEFAULT } from '@shrubbery/nucleus'
import { renderWorkspace, workspaceSurfaceReady, type RenderWorkspaceOptions } from '../index.js'
import type { ShPaneTabs } from '../pane-tabs.js'

const TABS = [
  { id: 'chat', label: 'Sophia' },
  { id: 'comments', label: 'Comments', count: 3 },
  { id: 'wires', label: 'Wires', count: 0 },
]

async function mount(selected = 'chat', closable = true): Promise<ShPaneTabs> {
  const el = document.createElement('sh-pane-tabs')
  el.tabs = TABS
  el.selected = selected
  el.label = 'Right panel'
  el.closable = closable
  el.append(document.createElement('p'))
  document.body.append(el)
  await el.updateComplete
  return el
}

const tabs = (el: ShPaneTabs) => [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
const press = (target: HTMLElement, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }))
const focused = (el: ShPaneTabs) => (el.shadowRoot!.activeElement as HTMLElement | null)?.dataset.tab

describe('sh-pane-tabs', () => {
  beforeEach(() => { document.body.replaceChildren() })

  it('is a named tablist over one tabpanel, with counts only when there is something to count', async () => {
    const el = await mount('comments')
    const root = el.shadowRoot!
    expect(root.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Right panel')
    expect(tabs(el).map(tab => tab.textContent!.trim())).toEqual(['Sophia', 'Comments3', 'Wires'])
    expect(tabs(el).map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
    expect(tabs(el).map(tab => tab.tabIndex)).toEqual([-1, 0, -1])
    const panel = root.querySelector('[role="tabpanel"]')!
    expect(panel.getAttribute('aria-labelledby')).toBe('tab-comments')
    expect(tabs(el).every(tab => tab.getAttribute('aria-controls') === panel.id)).toBe(true)
    expect(root.querySelector('[data-pane-close]')!.getAttribute('aria-label')).toBe('Close panel')
  })

  it('moves focus with Left/Right (wrapping) and Home/End without selecting', async () => {
    const el = await mount('chat')
    const selections: string[] = []
    el.addEventListener('sh-pane-tab-select', event => selections.push((event as CustomEvent).detail.id))
    tabs(el)[0]!.focus()
    press(tabs(el)[0]!, 'ArrowRight')
    expect(focused(el)).toBe('comments')
    press(tabs(el)[1]!, 'End')
    expect(focused(el)).toBe('wires')
    press(tabs(el)[2]!, 'ArrowRight')
    expect(focused(el)).toBe('chat')
    press(tabs(el)[0]!, 'ArrowLeft')
    expect(focused(el)).toBe('wires')
    press(tabs(el)[2]!, 'Home')
    expect(focused(el)).toBe('chat')
    expect(tabs(el).map(tab => tab.tabIndex)).toEqual([0, -1, -1])
    expect(selections).toEqual([])
  })

  it('selects on click, never deselects, and closes only by the close button', async () => {
    const el = await mount('chat')
    const seen: string[] = []
    el.addEventListener('sh-pane-tab-select', event => seen.push((event as CustomEvent).detail.id))
    el.addEventListener('sh-pane-close', () => seen.push('close'))
    tabs(el)[0]!.click()
    tabs(el)[2]!.click()
    el.shadowRoot!.querySelector<HTMLButtonElement>('[data-pane-close]')!.click()
    expect(seen).toEqual(['wires', 'close'])
  })
})

describe('renderWorkspace pane heads', () => {
  beforeEach(() => { document.body.replaceChildren() })

  const options = (surface: boolean, extra: Partial<RenderWorkspaceOptions['chrome']> = {}): RenderWorkspaceOptions => ({
    surface,
    chrome: { rightPanel: 'comments', leftPanelMode: 'files', ...extra },
    comments: {
      comments: [
        { id: 'a', text: 'one', quote: 'x', resolved: false },
        { id: 'b', text: 'two', quote: 'y', resolved: true },
      ] as never,
    },
    panelLayout: { onRightCollapsedChange: () => {} },
  })

  async function render(opts: RenderWorkspaceOptions, container?: HTMLElement) {
    const root = renderWorkspace(GARDEN_DEFAULT, { ...opts, container })
    if (!root.isConnected) document.body.append(root)
    if (opts.surface) await workspaceSurfaceReady(root)
    const head = async (side: 'left' | 'right') => {
      const el = root.querySelector<ShPaneTabs>(`sh-pane-tabs[data-pane="${side}"]`)!
      await el.updateComplete
      return el
    }
    return { root, head }
  }

  for (const surface of [false, true]) {
    const path = surface ? 'Surface' : 'split-panel'

    it(`${path}: the left pane offers Files and Outline, the right pane its four views`, async () => {
      const { root, head } = await render(options(surface))
      expect(tabs(await head('left')).map(tab => tab.textContent!.trim())).toEqual(['Files', 'Outline'])
      expect(tabs(await head('right')).map(tab => tab.textContent!.trim()))
        .toEqual(['Sophia', 'Comments1', 'Wires', 'Graph'])
      expect(root.querySelector('sh-pane-tabs[data-pane="left"] mn-sidebar-panel')).not.toBeNull()
      expect(root.querySelector('.right-panel[data-panel="comments"] sh-pane-tabs mn-comments-panel')).not.toBeNull()
    })

    it(`${path}: a tab and the close button speak the events the shell already answers`, async () => {
      const { root, head } = await render(options(surface))
      const heard: unknown[] = []
      for (const name of ['mn-panel-toggle', 'mn-left-mode-change']) {
        root.addEventListener(name, event => heard.push([name, (event as CustomEvent).detail]))
      }
      tabs(await head('right'))[2]!.click()
      tabs(await head('right'))[1]!.click() // already selected: nothing
      ;(await head('right')).shadowRoot!.querySelector<HTMLButtonElement>('[data-pane-close]')!.click()
      tabs(await head('left'))[1]!.click()
      expect(heard).toEqual([
        ['mn-panel-toggle', { panel: 'wires' }],
        ['mn-panel-toggle', { panel: 'comments' }],
        ['mn-left-mode-change', { mode: 'outline' }],
      ])
    })

    it(`${path}: focus stays on the chosen tab when the shell answers with a new view`, async () => {
      const { root, head } = await render(options(surface))
      const before = await head('right')
      root.addEventListener('mn-panel-toggle', event => {
        const panel = (event as CustomEvent<{ panel: 'wires' }>).detail.panel
        renderWorkspace(GARDEN_DEFAULT, { ...options(surface, { rightPanel: panel }), container: root })
      })
      tabs(before)[2]!.focus()
      tabs(before)[2]!.click()
      if (surface) await workspaceSurfaceReady(root)
      const after = await head('right')
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(focused(after)).toBe('wires')
      expect(tabs(after)[2]!.getAttribute('aria-selected')).toBe('true')
    })
  }

  it('leaves out the Sophia tab where there is no chat', async () => {
    const { head } = await render(options(false, { chatAvailable: false }))
    expect(tabs(await head('right')).map(tab => tab.dataset.tab)).toEqual(['comments', 'wires', 'graph'])
  })
})
