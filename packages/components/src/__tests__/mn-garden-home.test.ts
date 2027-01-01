import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import '../mn-garden-home.js'
import type {
  MnGardenHome,
  MnGardenHomeAccount,
  MnGardenHomeAccountDetail,
  MnGardenHomeCreateDetail,
  MnGardenHomeWorkspaceDetail,
} from '../mn-garden-home.js'
import type { MnWorkspaceSummary } from '../mn-workspace-selector.js'

const NOW = Date.now()

const account: MnGardenHomeAccount = {
  userId: 'vera',
  displayName: 'Vera Garden',
  email: 'vera@example.test',
}

const workspaces: readonly MnWorkspaceSummary[] = [
  {
    graphId: 'shared-reading',
    title: 'Shared Reading',
    role: 'editor',
    cellState: 'stopped',
    lastOpenedAt: NOW - 3_600_000,
    memberCount: 4,
  },
  {
    graphId: 'koch-practice',
    title: 'Morse Garden',
    role: 'owner',
    cellState: 'running',
    lastOpenedAt: NOW - 60_000,
    memberCount: 3,
    path: ['Vera', 'Practice'],
  },
  {
    graphId: 'archived',
    title: 'Archived Graph',
    role: 'viewer',
    cellState: 'stopped',
    lastOpenedAt: NOW,
    disabled: true,
    disabledReason: 'Your access is being reviewed.',
  },
]

interface MountOptions {
  account?: MnGardenHomeAccount | null
  workspaces?: readonly MnWorkspaceSummary[]
  status?: MnGardenHome['status']
  error?: string | null
}

async function mount(options: MountOptions = {}): Promise<MnGardenHome> {
  const element = document.createElement('mn-garden-home') as MnGardenHome
  element.account = options.account === undefined ? account : options.account
  element.workspaces = options.workspaces ?? workspaces
  element.status = options.status ?? 'ready'
  element.error = options.error ?? null
  document.body.appendChild(element)
  await element.updateComplete
  return element
}

afterEach(() => document.body.replaceChildren())

describe('mn-garden-home', () => {
  beforeAll(() => expect(customElements.get('mn-garden-home')).toBeDefined())

  it('keeps local copies an explicit choice on active owner and editor cards', async () => {
    const home = await mount()
    const root = home.shadowRoot!
    expect(root.querySelector('.device-copy')).toBeNull()
    home.deviceCopies = true
    home.workspaces = [
      ...workspaces.map(row => ({ ...row, deviceCopyEligible: true })),
      { ...workspaces[0]!, graphId: 'guest', role: 'viewer', deviceCopyEligible: true },
      { ...workspaces[0]!, graphId: 'legacy', role: 'owner' },
    ]
    await home.updateComplete
    expect(root.querySelectorAll('.device-copy')).toHaveLength(2)
    const requests: string[] = []
    home.addEventListener('mn-garden-home-device-copy', event => {
      requests.push((event as CustomEvent<MnGardenHomeWorkspaceDetail>).detail.workspace.graphId)
    })
    root.querySelector<HTMLButtonElement>('[data-graph-id="shared-reading"] .device-copy')!.click()
    expect(requests).toEqual(['shared-reading'])
    expect(root.querySelector('[data-graph-id="guest"] .device-copy')).toBeNull()
    expect(root.querySelector('[data-graph-id="legacy"] .device-copy')).toBeNull()
    expect(root.querySelector('[data-graph-id="archived"] .device-copy')).toBeNull()
  })

  it('offers a guest entry and an owner-aware Explorer link only for accessible workspaces', async () => {
    const home = await mount()
    const root = home.shadowRoot!
    expect(root.querySelector('a.explore')).toBeNull()
    home.readerHref = '/try/'
    home.exploreHref = item => '/explorer?graph=' + item.graphId + '&owner=workspace-owner'
    await home.updateComplete
    expect(root.querySelector('a[href="/try/"]')).toBeTruthy()
    expect(root.querySelector('a[href="/try/?example=hamlet"]')).toBeTruthy()
    expect(root.querySelector('a[href="/try/?example=passages"]')).toBeTruthy()
    expect([...root.querySelectorAll('.studies a')].map(a => a.getAttribute('href'))).toEqual([
      '/try/?example=hamlet', '/try/?example=letters', '/try/?example=nietzsche', '/try/?example=claims',
    ])
    expect(root.querySelectorAll('.studies')).toHaveLength(1)
    expect(root.querySelector('aside .studies')).toBeTruthy()
    const recent = root.querySelectorAll('.recent-entry a.explore')
    expect([...recent].map(a => a.getAttribute('href'))).toEqual([
      '/explorer?graph=koch-practice&owner=workspace-owner',
      '/explorer?graph=shared-reading&owner=workspace-owner',
    ])
    const link = root.querySelector('[data-graph-id="shared-reading"] a.explore')
    expect(link?.getAttribute('href')).toBe('/explorer?graph=shared-reading&owner=workspace-owner')
    expect(link?.getAttribute('aria-label')).toContain('Shared Reading')
    expect(root.querySelector('[data-graph-id="archived"] a.explore')).toBeNull()
  })

  it('keeps local studies beside a short list and available through a directory error', async () => {
    const home = await mount({ workspaces: [] })
    home.readerHref = '/try/'
    await home.updateComplete
    const root = home.shadowRoot!
    expect(root.querySelector('aside .studies')).toBeNull()
    expect(root.querySelectorAll('.studies a')).toHaveLength(4)
    expect(root.querySelector('.reader')?.textContent).toContain('No workspace slot needed')
    home.status = 'error'
    await home.updateComplete
    expect(root.querySelector('[role="alert"]')).toBeTruthy()
    expect(root.querySelector('a[href="/try/"]')).toBeTruthy()
    expect(root.querySelectorAll('.studies a')).toHaveLength(4)
    expect(root.querySelector('.graph-card')).toBeNull()
    expect(root.querySelector('.create-toggle')).toBeNull()
  })

  it('renders a quiet account doorway with recent and complete graph testimony', async () => {
    const element = await mount()
    const root = element.shadowRoot!

    expect(root.querySelector('main')?.getAttribute('aria-labelledby')).toBe('garden-home-title')
    expect(root.querySelector('#garden-home-title')?.textContent).toBe('Welcome back, Vera.')
    expect(root.querySelector('.account')?.getAttribute('aria-label')).toBe('Open account')
    expect(root.querySelectorAll('.graph-card')).toHaveLength(3)
    expect(root.querySelector('[data-graph-id="koch-practice"]')?.textContent).toContain('3 members')
    expect(root.querySelector('[data-graph-id="koch-practice"]')?.textContent).toContain('Vera')
    expect(root.querySelector<HTMLElement & { label: string }>('[data-graph-id="shared-reading"] mn-badge')?.label).toBe('Editor')
    expect(root.querySelector('[data-graph-id="archived"]')?.textContent).toContain('access is being reviewed')

    const recent = [...root.querySelectorAll('.recent-title')].map(node => node.textContent)
    expect(recent).toEqual(['Morse Garden', 'Shared Reading'])
    expect(recent).not.toContain('Archived Graph')
    expect(root.textContent).not.toContain('Cell asleep')
  })

  it('emits graph, access, and account navigation intents with stable objects', async () => {
    const element = await mount()
    const root = element.shadowRoot!
    const opened: MnGardenHomeWorkspaceDetail[] = []
    const access: MnGardenHomeWorkspaceDetail[] = []
    const accounts: MnGardenHomeAccountDetail[] = []
    element.addEventListener('mn-garden-home-open-graph', event => {
      opened.push((event as CustomEvent<MnGardenHomeWorkspaceDetail>).detail)
    })
    element.addEventListener('mn-garden-home-manage-access', event => {
      access.push((event as CustomEvent<MnGardenHomeWorkspaceDetail>).detail)
    })
    element.addEventListener('mn-garden-home-account', event => {
      accounts.push((event as CustomEvent<MnGardenHomeAccountDetail>).detail)
    })

    const card = root.querySelector<HTMLElement>('[data-graph-id="koch-practice"]')!
    card.querySelector<HTMLButtonElement>('.open-graph')!.click()
    card.querySelector<HTMLButtonElement>('.access')!.click()
    root.querySelector<HTMLButtonElement>('.account')!.click()

    expect(opened).toEqual([{ workspace: workspaces[1] }])
    expect(access).toEqual([{ workspace: workspaces[1] }])
    expect(accounts).toEqual([{ account }])
  })

  it('keeps disabled graphs honest and marks host-controlled graph opening progress', async () => {
    const element = await mount()
    const root = element.shadowRoot!
    const archived = root.querySelector<HTMLElement>('[data-graph-id="archived"]')!
    expect(archived.querySelector<HTMLButtonElement>('.open-graph')!.disabled).toBe(true)

    element.busyGraphId = 'koch-practice'
    await element.updateComplete
    const active = root.querySelector<HTMLElement>('[data-graph-id="koch-practice"]')!
    expect(active.querySelector<HTMLButtonElement>('.open-graph')!.disabled).toBe(true)
    expect(active.querySelector('.open-graph')?.getAttribute('aria-busy')).toBe('true')
    expect(active.textContent).toContain('Opening Morse Garden')
  })

  it('lists graphs shared with me apart, with who shared them and the role; only owners get Share', async () => {
    const element = await mount({ workspaces: [
      { graphId: 'mine', title: 'Mine', role: 'owner', cellState: 'running' },
      { graphId: 'shared-v', title: 'Standard', role: 'viewer', cellState: 'running', ownerName: 'Vera' },
      { graphId: 'shared-e', title: 'Seminar', role: 'editor', cellState: 'stopped', ownerName: 'Lucy' },
    ] })
    const root = element.shadowRoot!
    const opened: MnGardenHomeWorkspaceDetail[] = []
    element.addEventListener('mn-garden-home-open-graph', event => opened.push((event as CustomEvent<MnGardenHomeWorkspaceDetail>).detail))

    expect(root.querySelector('#garden-all-heading')?.textContent).toBe('Your graphs')
    expect(root.querySelector('#garden-shared-heading')?.textContent).toBe('Shared with me')
    const shared = root.querySelector('[data-section="shared"]')!
    expect([...shared.querySelectorAll('.graph-card')].map(card => card.getAttribute('data-graph-id'))).toEqual(['shared-v', 'shared-e'])
    const viewer = shared.querySelector<HTMLElement>('[data-graph-id="shared-v"]')!
    expect(viewer.querySelector('.shared-by')?.textContent).toBe('Shared by Vera')
    expect(viewer.querySelector<HTMLElement & { label: string }>('mn-badge')?.label).toBe('Viewer')
    expect(viewer.querySelector('.access')).toBeNull()
    expect(shared.querySelector('[data-graph-id="shared-e"] .shared-by')?.textContent).toBe('Shared by Lucy')

    const mine = root.querySelector<HTMLElement>('[data-graph-id="mine"]')!
    expect(mine.querySelector('.shared-by')).toBeNull()
    expect(mine.querySelector('.access')?.getAttribute('aria-label')).toBe('Share Mine')
    expect(mine.querySelector('.access')?.textContent?.trim()).toBe('Share')

    // A Viewer card opens, like any other.
    const open = viewer.querySelector<HTMLButtonElement>('.open-graph')!
    expect(open.disabled).toBe(false)
    open.click()
    expect(opened.map(detail => detail.workspace.graphId)).toEqual(['shared-v'])
  })

  it('lists the account\'s own graph and a same-id graph shared with it as two cards, told apart by owner', async () => {
    const theirs: MnWorkspaceSummary = {
      graphId: 'onboarding', key: 'onboarding\u001fuser:idle', title: 'Onboarding', role: 'editor', cellState: 'running', ownerName: 'idle',
    }
    const mine: MnWorkspaceSummary = { graphId: 'onboarding', title: 'Onboarding', role: 'owner', cellState: 'running' }
    const element = await mount({ workspaces: [mine, theirs] })
    const root = element.shadowRoot!
    const opened: MnGardenHomeWorkspaceDetail[] = []
    element.addEventListener('mn-garden-home-open-graph', event => opened.push((event as CustomEvent<MnGardenHomeWorkspaceDetail>).detail))
    const cards = [...root.querySelectorAll<HTMLElement>('.graph-card')]
    expect(cards.map(card => card.dataset.workspaceKey)).toEqual(['onboarding', 'onboarding\u001fuser:idle'])
    expect(cards.map(card => card.querySelector('.open-graph')?.textContent?.trim())).toEqual(['Onboarding', 'Onboarding · from idle'])

    // Busy is by key: opening theirs leaves the account's own card alone.
    element.busyGraphId = 'onboarding\u001fuser:idle'
    await element.updateComplete
    expect(cards[0]!.querySelector<HTMLButtonElement>('.open-graph')!.disabled).toBe(false)
    expect(cards[1]!.querySelector<HTMLButtonElement>('.open-graph')!.disabled).toBe(true)
    element.busyGraphId = null
    await element.updateComplete
    cards[1]!.querySelector<HTMLButtonElement>('.open-graph')!.click()
    cards[0]!.querySelector<HTMLButtonElement>('.open-graph')!.click()
    expect(opened.map(detail => detail.workspace)).toEqual([theirs, mine])
  })

  it('requests one empty graph and reflects host-controlled creation state', async () => {
    const element = await mount()
    const root = element.shadowRoot!
    const creates: MnGardenHomeCreateDetail[] = []
    element.addEventListener('mn-garden-home-create', event => {
      creates.push((event as CustomEvent<MnGardenHomeCreateDetail>).detail)
    })

    root.querySelector<HTMLButtonElement>('.create-toggle')!.click()
    expect(creates).toEqual([{}])

    element.createStatus = 'creating'
    await element.updateComplete
    const create = root.querySelector<HTMLButtonElement>('.create-toggle')!
    expect(create.getAttribute('aria-busy')).toBe('true')
    expect(create.disabled).toBe(true)
    expect(create.textContent).toContain('Creating graph')

    element.createStatus = 'error'
    element.createError = 'Graph quota reached'
    await element.updateComplete
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('quota')
  })

  it('renders loading, retryable catalog error, and first-graph empty states', async () => {
    const element = await mount({ status: 'loading' })
    const root = element.shadowRoot!
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Opening your Garden')
    expect(root.querySelector('.layout')).toBeNull()

    element.status = 'error'
    element.error = 'Catalog request failed'
    await element.updateComplete
    let refreshes = 0
    element.addEventListener('mn-garden-home-refresh', () => { refreshes += 1 })
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Catalog request failed')
    root.querySelector<HTMLElement>('mn-button[label="Try again"]')!.click()
    expect(refreshes).toBe(1)

    element.status = 'ready'
    element.workspaces = []
    await element.updateComplete
    expect(root.textContent).toContain('do not have any graphs yet')
    expect(root.textContent).toContain('new graph starts empty')
    expect(root.querySelector('.recent-list')).toBeNull()
  })

  it('offers an explicit tour only when the host supplies it and explains the new workspace', async () => {
    const element = await mount({ workspaces: [] })
    expect(element.shadowRoot!.querySelector('.start-onboarding')).toBeNull()
    element.onboardingAvailable = true
    element.requestUpdate()
    await element.updateComplete
    const button = element.shadowRoot!.querySelector<HTMLButtonElement>('.start-onboarding')
    expect(button).not.toBeNull()
    expect(button?.textContent).toContain('Start the Garden tour')
    expect(element.shadowRoot!.textContent).toContain('one workspace slot')
    let starts = 0
    element.addEventListener('mn-garden-home-start-onboarding', () => { starts += 1 })
    button!.click()
    expect(starts).toBe(1)
  })

  it('disables both creation actions during tour preparation and preserves failure text', async () => {
    const element = await mount()
    element.onboardingAvailable = true
    element.onboardingStatus = 'creating'
    await element.updateComplete
    const buttons = [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('.create-toggle')]
    expect(buttons).toHaveLength(2)
    expect(buttons.every(button => button.disabled)).toBe(true)
    expect(element.shadowRoot!.querySelector('.start-onboarding')?.getAttribute('aria-busy')).toBe('true')
    element.onboardingStatus = 'error'
    element.onboardingError = 'Graph tour-partial is retained; no retry or deletion.'
    await element.updateComplete
    expect(element.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain('tour-partial')
    element.onboardingAvailable = false
    await element.updateComplete
    expect(element.shadowRoot!.querySelector('.start-onboarding')).toBeNull()
  })
})
