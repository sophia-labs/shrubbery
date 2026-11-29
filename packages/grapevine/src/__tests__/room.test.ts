import { describe, expect, it } from 'vitest'
import '../index.js'
import { orderThreads, roomAttention, statusItems, summarizeThread, type GvShell, type GvWhatIsKept } from '../index.js'
import { APPROVED, BUDGET_SPENT, CHIME, DIRECTORY, FAILED_TURN, MARTA, NEEDS_APPROVAL, ROOMS, RUNNING, SERVICES, SERVICES_COMPUTE_DOWN, SERVICES_NO_KEY, VOLLEY_TRIPPED } from '../fixtures/index.js'

const text = (el: Element) => (el.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')

describe('a thread as a card', () => {
  it('names the state a person most needs to know', () => {
    expect(summarizeThread(VOLLEY_TRIPPED, DIRECTORY).state).toBe('waiting')
    expect(summarizeThread(NEEDS_APPROVAL, DIRECTORY).state).toBe('needs-approval')
    expect(summarizeThread(APPROVED, DIRECTORY).state).toBe('idle')
    expect(summarizeThread(RUNNING, DIRECTORY).state).toBe('running')
    expect(summarizeThread(BUDGET_SPENT, DIRECTORY).state).toBe('spent')
  })

  it('takes the root as title and the last thing said, haiku lines joined', () => {
    const s = summarizeThread(CHIME, DIRECTORY)
    expect(s.title).toMatch(/^First time all four of you/)
    expect(s.agents.map(a => a.displayName)).toEqual(['Basho', 'Juniper', 'Quill', 'Ferris'])
    expect(s.lastLine).toMatchObject({ who: 'Teo', text: '@Quill and you? Anything to add?' })
    expect(summarizeThread(FAILED_TURN, DIRECTORY).lastLine?.text).toContain('This is a program answering')
  })

  it('puts the threads that want a person first, then the newest', () => {
    const order = orderThreads([CHIME, VOLLEY_TRIPPED, FAILED_TURN, NEEDS_APPROVAL].map(t => summarizeThread(t, DIRECTORY)))
    expect(order.map(s => s.state).slice(0, 2).sort()).toEqual(['needs-approval', 'waiting'])
    expect(roomAttention(ROOMS[0]!)).toBe(2)
    expect(roomAttention(ROOMS[2]!)).toBe(0)
  })
})

describe('status strip words', () => {
  it('says what runs, and what a missing key or Compute means', () => {
    expect(statusItems(SERVICES).map(i => [i.label, i.word, i.tone])).toEqual([
      ['Chat server', 'running', 'ok'], ['Grapevine', 'ready', 'ok'], ['Sophia Compute', 'running', 'ok'],
    ])
    expect(statusItems(SERVICES_NO_KEY)[2]).toMatchObject({ word: 'running, no model key', tone: 'warn' })
    expect(statusItems(SERVICES_COMPUTE_DOWN)[2]).toMatchObject({ word: 'unavailable', tone: 'bad', detail: expect.stringContaining('Node.js') })
  })

  it('the kept panel answers by the consent given', async () => {
    const yes = document.createElement('gv-what-is-kept') as GvWhatIsKept
    yes.services = SERVICES; document.body.append(yes); await yes.updateComplete
    expect(text(yes)).toContain('Yes, you allowed it')
    const no = document.createElement('gv-what-is-kept') as GvWhatIsKept
    no.services = SERVICES_NO_KEY; document.body.append(no); await no.updateComplete
    expect(text(no)).toContain('No. Sophia Compute files nothing')
    expect(text(no)).toContain('a program answers and nothing leaves this computer')
  })
})

describe('gv-shell', () => {
  it('opens a room and a thread from the panes, and goes back', async () => {
    const shell = document.createElement('gv-shell') as GvShell
    Object.assign(shell, { rooms: ROOMS, directory: DIRECTORY, services: SERVICES, me: MARTA, view: 'rooms' })
    document.body.append(shell); await shell.updateComplete
    const list = shell.shadowRoot!.querySelector('gv-room-list')!
    await (list as unknown as { updateComplete: Promise<unknown> }).updateComplete
    list.shadowRoot!.querySelectorAll<HTMLButtonElement>('button.room')[1]!.click()
    await shell.updateComplete
    expect(shell.view).toBe('threads')
    expect(shell.roomId).toBe(ROOMS[1]!.roomId)
    const lobby = shell.shadowRoot!.querySelector('gv-room-lobby')!
    await (lobby as unknown as { updateComplete: Promise<unknown> }).updateComplete
    const card = lobby.shadowRoot!.querySelector('gv-thread-card')!
    await (card as unknown as { updateComplete: Promise<unknown> }).updateComplete
    card.shadowRoot!.querySelector<HTMLButtonElement>('button')!.click()
    await shell.updateComplete
    expect(shell.view).toBe('thread')
    expect(shell.shadowRoot!.querySelector('gv-thread-pane')).not.toBeNull()
    shell.shadowRoot!.querySelector<HTMLButtonElement>('.bar button[aria-label=Back]')!.click()
    await shell.updateComplete
    expect(shell.view).toBe('threads')
  })
})
