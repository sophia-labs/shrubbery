/**
 * REAL component test — mn-app-bar as a public site's bar (2026-11-03). NO
 * MOCKS: the real custom element in happy-dom.
 *   - `home-href` makes the masthead a real link that still emits
 *     mn-navigate-home, and a shell that routes in place can cancel it;
 *   - `controls` picks the built-in actions (default: all three, unchanged);
 *   - a narrow bar folds the badge (a container query in the real CSS).
 */
import { afterEach, describe, expect, it } from 'vitest'
import '../mn-app-bar.js'
import { MN_APP_BAR_CONTROLS, type MnAppBar } from '../mn-app-bar.js'

async function mount(setup?: (el: MnAppBar) => void): Promise<MnAppBar> {
  const el = document.createElement('mn-app-bar') as MnAppBar
  el.brand = 'Nidra'
  el.showSearch = false
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnAppBar) => el.shadowRoot!
const actions = (el: MnAppBar) => [...sr(el).querySelectorAll('[data-action]')].map((n) => n.getAttribute('data-action'))

afterEach(() => {
  document.body.innerHTML = ''
})

describe('mn-app-bar — the masthead as a home link', () => {
  it('without home-href the masthead stays the clickable div it was', async () => {
    const el = await mount()
    const masthead = sr(el).querySelector('.masthead')!
    expect(masthead.tagName).toBe('DIV')
    expect(sr(el).querySelector('a.masthead')).toBeNull()
  })

  it('with home-href it is an <a href> carrying the brand, and a click emits mn-navigate-home', async () => {
    const el = await mount((b) => { b.homeHref = '/' })
    const a = sr(el).querySelector('a.masthead') as HTMLAnchorElement
    expect(a.getAttribute('href')).toBe('/')
    expect(a.textContent).toContain('Nidra')
    let heard = 0
    el.addEventListener('mn-navigate-home', () => { heard++ })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0 })
    a.dispatchEvent(click)
    expect(heard).toBe(1)
    // Nobody cancelled the event: the link is followed (the default is not prevented).
    expect(click.defaultPrevented).toBe(false)
  })

  it('a shell that routes in place cancels mn-navigate-home and the link is not followed', async () => {
    const el = await mount((b) => { b.homeHref = '/' })
    el.addEventListener('mn-navigate-home', (e) => e.preventDefault())
    const a = sr(el).querySelector('a.masthead') as HTMLAnchorElement
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0 })
    a.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    // A modified click (a new tab) always follows the link.
    const newTab = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, button: 0, metaKey: true })
    a.dispatchEvent(newTab)
    expect(newTab.defaultPrevented).toBe(false)
  })
})

describe('mn-app-bar — controls', () => {
  it('shows every built-in action by default, in order', async () => {
    expect(MN_APP_BAR_CONTROLS).toEqual(['theme', 'skin', 'settings'])
    expect(actions(await mount())).toEqual(['theme', 'skin', 'settings'])
  })

  it('shows only the actions it is given', async () => {
    const el = await mount((b) => { b.controls = ['theme'] })
    expect(actions(el)).toEqual(['theme'])
    expect(sr(el).querySelector('mn-skin-picker')).toBeNull()
    let toggled = 0
    el.addEventListener('mn-theme-toggle', () => { toggled++ })
    ;(sr(el).querySelector('[data-action="theme"]') as HTMLButtonElement).click()
    expect(toggled).toBe(1)
  })

  it('show-actions=false still hides them all', async () => {
    expect(actions(await mount((b) => { b.controls = ['theme', 'settings']; b.showActions = false }))).toEqual([])
  })
})

describe('mn-app-bar — narrow bars', () => {
  it('is its own size container and folds the badge below 560px', () => {
    const styles = (customElements.get('mn-app-bar') as unknown as { styles: { cssText: string } }).styles.cssText.replace(/\s+/g, ' ')
    expect(styles).toContain('container-type: inline-size')
    expect(styles).toMatch(/@container mn-app-bar \(max-width: 560px\) \{ \.masthead-badge \{ display: none; \}/)
  })
})

describe('mn-app-bar — the list of apps', () => {
  const apps = [{ id: 'garden', label: '' }, { id: 'choreograph', label: '' }]
  const appLinks = [{ id: 'emporium', label: 'Emporium', icon: 'package', description: 'Shapes and packs', href: '/emporium' }]

  it('a bar given no apps keeps its masthead and has no picker', async () => {
    const el = await mount()
    expect(sr(el).querySelector('.masthead')).not.toBeNull()
    expect(sr(el).querySelector('.app-picker')).toBeNull()
  })

  it('given apps, the picker with the app you are in stands in the masthead\'s place, and opens the same list', async () => {
    const el = await mount(b => { b.apps = apps; b.appLinks = appLinks; b.activeApp = 'emporium'; b.badge = 'live' })
    expect(sr(el).querySelector('.masthead')).toBeNull()
    const picker = sr(el).querySelector<HTMLButtonElement>('.app-picker')!
    expect(picker.querySelector('.masthead-name')!.textContent).toBe('Emporium')
    expect(picker.querySelector('.masthead-badge')!.textContent).toBe('live')
    picker.click()
    await el.updateComplete
    expect(picker.getAttribute('aria-expanded')).toBe('true')
    const rows = [...sr(el).querySelectorAll<HTMLElement>('[data-app-row]')]
    expect(rows.map(row => row.querySelector('.switcher-label')!.textContent)).toEqual(['Sophia Desk', 'Compute', 'Emporium'])
    expect(rows[2].getAttribute('aria-current')).toBe('true')
    let chosen = ''
    el.addEventListener('mn-app-change', event => { chosen = (event as CustomEvent<{ app: string }>).detail.app })
    rows[1].click()
    await el.updateComplete
    expect(chosen).toBe('choreograph')
    expect(picker.getAttribute('aria-expanded')).toBe('false')
  })

  it('the way home is still there, as a link where it was one and as a button where it was not', async () => {
    const link = await mount(b => { b.appLinks = appLinks; b.homeHref = '/' })
    expect(sr(link).querySelector('a[data-action="home"]')!.getAttribute('href')).toBe('/')
    const plain = await mount(b => { b.appLinks = appLinks })
    let heard = 0
    plain.addEventListener('mn-navigate-home', () => { heard++ })
    sr(plain).querySelector<HTMLButtonElement>('button[data-action="home"]')!.click()
    expect(heard).toBe(1)
  })

  it('openApps() opens it with the first app focused', async () => {
    const el = await mount(b => { b.apps = apps })
    el.openApps()
    await el.updateComplete
    expect((sr(el).activeElement as HTMLElement).dataset.appId).toBe('garden')
  })
})
