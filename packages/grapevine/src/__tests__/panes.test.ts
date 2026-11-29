import { describe, expect, it } from 'vitest'
import '../index.js'
import type { GvBreakerNotice, GvBudgetMeter, GvComposer, GvSendDetail, GvSessionHeader, GvThreadView } from '../index.js'
import { NEARLY_SPENT_AT } from '../model/index.js'
import { CHIME, CLOCK, DIRECTORY, MARTA, ORDINARY, RUNNING, TEO, VOLLEY_TRIP, VOLLEY_TRIPPED, budget } from '../fixtures/index.js'

async function mount<T extends HTMLElement & { updateComplete: Promise<unknown> }>(tag: string, props: Record<string, unknown>): Promise<T> {
  const el = document.createElement(tag) as T
  Object.assign(el, props)
  document.body.append(el)
  await el.updateComplete
  return el
}

const text = (el: Element) => (el.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')

describe('gv-budget-meter', () => {
  it('marks the fill by level and says what is left', async () => {
    const meter = await mount<GvBudgetMeter>('gv-budget-meter', { budget: budget(34, 1000) })
    expect(NEARLY_SPENT_AT).toBe(0.8)
    expect(meter.shadowRoot!.querySelector('.fill')!.getAttribute('data-level')).toBe('nearly')
    expect(text(meter)).toContain('34 of 40 turns')
    expect(text(meter)).toContain('Nearly spent: 6 turns left.')
    meter.budget = budget(40, 1000)
    await meter.updateComplete
    expect(meter.shadowRoot!.querySelector('.fill')!.getAttribute('data-level')).toBe('spent')
    expect(meter.shadowRoot!.querySelector('[role=status]')!.textContent).toContain('turns are spent')
  })
})

describe('gv-breaker-notice', () => {
  it('says the line from the trip, keeps the rule for later, and continues on demand', async () => {
    const notice = await mount<GvBreakerNotice>('gv-breaker-notice', { trip: VOLLEY_TRIP, directory: DIRECTORY, waiting: true, clock: CLOCK })
    expect(text(notice)).toContain('I have stopped: 4 turns of two agents answering each other. Reply here to continue.')
    expect(text(notice)).not.toContain('Counted')
    const why = [...notice.shadowRoot!.querySelectorAll('button')].find(b => b.textContent?.includes('Why'))!
    expect(why.getAttribute('aria-expanded')).toBe('false')
    why.click()
    await notice.updateComplete
    expect(text(notice)).toContain('5, the refused turn included')
    expect(text(notice)).toContain('Juniper, Quill')
    let continued = ''
    notice.addEventListener('gv-continue', e => { continued = (e as CustomEvent).detail.thread })
    ;[...notice.shadowRoot!.querySelectorAll('button')].find(b => b.textContent === 'Continue')!.click()
    expect(continued).toBe(VOLLEY_TRIP.thread)
  })

  it('offers no Continue once a person has replied', async () => {
    const notice = await mount<GvBreakerNotice>('gv-breaker-notice', { trip: VOLLEY_TRIP, directory: DIRECTORY, waiting: false })
    expect([...notice.shadowRoot!.querySelectorAll('button')].some(b => b.textContent === 'Continue')).toBe(false)
    expect(text(notice)).toContain('A person replied')
  })
})

describe('gv-session-header', () => {
  it('names the driver, each session’s state, and stops a running turn', async () => {
    const header = await mount<GvSessionHeader>('gv-session-header', { thread: RUNNING, directory: DIRECTORY, me: MARTA, clock: CLOCK, threadTitle: 'Write it down' })
    expect(text(header)).toContain('Marta (you) drives')
    expect(text(header)).toContain('Running')
    const stop = header.shadowRoot!.querySelector<HTMLButtonElement>('button.stop')!
    expect(stop.disabled).toBe(false)
    let stopped = ''
    header.addEventListener('gv-stop', e => { stopped = (e as CustomEvent).detail.threadKey })
    stop.click()
    expect(stopped).toBe(RUNNING.threadKey)
  })

  it('disables Stop when nothing runs, and tells a second person they chime', async () => {
    const header = await mount<GvSessionHeader>('gv-session-header', { thread: CHIME, directory: DIRECTORY, me: TEO })
    expect(header.shadowRoot!.querySelector<HTMLButtonElement>('button.stop')!.disabled).toBe(true)
    expect(text(header)).toContain('your messages to its agents are chimes')
  })
})

describe('gv-session-header fold', () => {
  it('folds the sessions into one line a narrow pane can open', async () => {
    const header = await mount<GvSessionHeader>('gv-session-header', { thread: ORDINARY, directory: DIRECTORY, me: MARTA })
    const summary = header.shadowRoot!.querySelector<HTMLButtonElement>('button.summary')!
    expect(summary.getAttribute('aria-label')).toContain('4 agents: 2 idle, 2 dormant')
    expect(header.shadowRoot!.querySelector('header')!.hasAttribute('data-many')).toBe(true)
    expect(summary.getAttribute('aria-expanded')).toBe('false')
    summary.click()
    await header.updateComplete
    expect(header.shadowRoot!.querySelector('.sessions')!.hasAttribute('data-open')).toBe(true)
  })
})

describe('gv-thread-view', () => {
  it('shows people and agents, and opens an agent’s turn', async () => {
    const view = await mount<GvThreadView>('gv-thread-view', { thread: ORDINARY, directory: DIRECTORY, me: MARTA, clock: CLOCK })
    expect(text(view)).toContain('Basho here, quiet and dry')
    expect(text(view)).toContain('The author holds the lid.')
    // Each agent's mode is said once per run of agent messages: 4 agents, 2 runs.
    expect(view.shadowRoot!.querySelectorAll('article.agent gv-mode-pill')).toHaveLength(8)
    const toggle = view.shadowRoot!.querySelector<HTMLButtonElement>('.turn-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.click()
    await view.updateComplete
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(view.shadowRoot!.querySelector('gv-turn-detail')).not.toBeNull()
  })

  it('marks a chime and says a waiting notice', async () => {
    const chime = await mount<GvThreadView>('gv-thread-view', { thread: CHIME, directory: DIRECTORY, me: TEO })
    expect(text(chime)).toContain('chime')
    expect(text(chime)).toContain('Quill read this and chose not to reply.')
    const volley = await mount<GvThreadView>('gv-thread-view', { thread: VOLLEY_TRIPPED, directory: DIRECTORY, me: MARTA })
    expect(volley.shadowRoot!.querySelector('gv-breaker-notice')!.hasAttribute('waiting')).toBe(true)
  })
})

describe('gv-composer', () => {
  async function type(composer: GvComposer, value: string) {
    const box = composer.shadowRoot!.querySelector('textarea')!
    box.value = value
    box.setSelectionRange(value.length, value.length)
    box.dispatchEvent(new Event('input'))
    await composer.updateComplete
    return box
  }
  const key = async (composer: GvComposer, box: HTMLTextAreaElement, k: string) => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    await composer.updateComplete
  }

  it('filters the mention picker as you type and picks with the keyboard', async () => {
    const composer = await mount<GvComposer>('gv-composer', { directory: DIRECTORY, thread: ORDINARY, me: MARTA })
    const box = await type(composer, 'thanks @')
    expect(composer.shadowRoot!.querySelectorAll('[role=option]')).toHaveLength(5)
    await type(composer, 'thanks @qu')
    const options = composer.shadowRoot!.querySelectorAll('[role=option]')
    expect(options).toHaveLength(1)
    expect(box.getAttribute('aria-expanded')).toBe('true')
    expect(box.getAttribute('aria-activedescendant')).toBe('opt-0')
    await key(composer, box, 'Enter')
    expect(composer.draft).toBe('thanks @Quill ')
    expect(composer.shadowRoot!.querySelector('[role=listbox]')).toBeNull()
  })

  it('says whether you drive or chime, and sends the addressing', async () => {
    const composer = await mount<GvComposer>('gv-composer', { directory: DIRECTORY, thread: CHIME, me: TEO })
    const box = await type(composer, '@Basho one more?')
    expect(text(composer)).toContain('Marta drives this thread. Your message reaches Basho as a chime')
    let sent: GvSendDetail | null = null
    composer.addEventListener('gv-send', e => { sent = (e as CustomEvent<GvSendDetail>).detail })
    await key(composer, box, 'Enter')
    expect(sent!.mentions).toEqual([DIRECTORY.agents[0]!.userId])
    expect(sent!.addressing[0]!.kind).toBe('chime')
    expect(sent!.threadKey).toBe(CHIME.threadKey)
  })

  it('closes the picker on Escape and refuses to send when the budget is spent', async () => {
    const composer = await mount<GvComposer>('gv-composer', { directory: DIRECTORY, thread: ORDINARY, me: MARTA })
    const box = await type(composer, '@')
    await key(composer, box, 'Escape')
    expect(composer.shadowRoot!.querySelector('[role=listbox]')).toBeNull()
    composer.disabledReason = 'This thread’s budget is spent.'
    await composer.updateComplete
    expect(composer.shadowRoot!.querySelector('textarea')!.disabled).toBe(true)
    expect(text(composer)).toContain('budget is spent')
  })
})
