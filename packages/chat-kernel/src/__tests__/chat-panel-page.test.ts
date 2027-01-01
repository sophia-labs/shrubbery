/**
 * The transcript manner (real DOM, no mocks): both speakers named from the data and set as speech; time
 * as a stage direction; the key hint leaves sight where it does not fit and stays for a screen reader;
 * what stands above the field is bounded so the conversation keeps its share. Layout itself is measured in a real
 * browser by apps/organism/scripts/chat-stage-shots.mts (CHECK=1); here the structure and the rules.
 */
import { afterEach, describe, expect, it } from 'vitest'

import { ShChatPanel, TRANSCRIPT_PAUSE_MS, transcriptPause } from '../chat-panel.js'
import type { ChatMessage } from '../types.js'

void ShChatPanel

function mount(): ShChatPanel {
  const el = document.createElement('sh-chat-panel') as ShChatPanel
  document.body.appendChild(el)
  return el
}

function message(id: string, role: 'user' | 'assistant', content: string, partial: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, content, parts: [{ type: 'text', content }], isStreaming: false, toolCalls: [], createdAt: 0, ...partial }
}

const css = (): string => (ShChatPanel.styles as unknown as { cssText: string }).cssText
const rule = (pattern: RegExp): string => css().match(pattern)?.[0] ?? ''

afterEach(() => { document.body.innerHTML = '' })

describe('a transcript: both speakers named, both set as speech', () => {
  const at = new Date(2026, 11, 31, 18, 4).getTime()
  const MIN = 60_000

  it('names each speaker from the data: the person, the assistant, and anyone a message names', async () => {
    const el = mount()
    el.assistantLabel = 'Sophia'
    el.messages = [
      message('u1', 'user', 'Where did we leave the transect?', { createdAt: at }),
      message('a1', 'assistant', 'At stake six.', { createdAt: at + MIN }),
      message('c1', 'assistant', 'The ledger agrees.', { createdAt: at + 2 * MIN, speaker: 'Contadora of the Salt Ledgers' }),
    ]
    await el.updateComplete
    const names = () => Array.from(el.querySelectorAll('.message .message-author')).map(node => node.textContent?.trim())
    expect(names()).toEqual(['You', 'Sophia', 'Contadora of the Salt Ledgers'])
    el.userLabel = 'Vera'
    el.assistantLabel = 'Astra'
    await el.updateComplete
    expect(names()).toEqual(['Vera', 'Astra', 'Contadora of the Salt Ledgers'])
  })

  it('says each name once to a screen reader: in the turn’s label, with the drawn name hidden from it', async () => {
    const el = mount()
    el.messages = [
      message('u1', 'user', 'hello', { createdAt: at }),
      message('a1', 'assistant', 'hello', { createdAt: at + MIN }),
      message('c1', 'assistant', 'hello', { createdAt: at + 2 * MIN, speaker: 'Contadora' }),
    ]
    await el.updateComplete
    const turns = Array.from(el.querySelectorAll<HTMLElement>('article.message'))
    expect(turns.map(turn => turn.getAttribute('aria-label'))).toEqual(['Your message', 'Sophia message', 'Message from Contadora'])
    for (const turn of turns) {
      const bylines = turn.querySelectorAll('.message-byline')
      expect(bylines.length).toBe(1)
      expect(bylines[0]!.getAttribute('aria-hidden')).toBe('true')
      expect(Array.from(turn.querySelectorAll('.message-author')).length).toBe(1)
    }
  })

  it('words the names and labels in Japanese', async () => {
    const { localeSource } = await import('@shrubbery/nucleus')
    localeSource.set('ja')
    try {
      const el = mount()
      el.messages = [
        message('u1', 'user', 'こんにちは', { createdAt: at }),
        message('c1', 'assistant', 'はい', { createdAt: at + MIN, speaker: 'コンタドーラ' }),
      ]
      await el.updateComplete
      expect(el.querySelector('[data-message-id="u1"] .message-author')?.textContent?.trim()).toBe('自分')
      expect(el.querySelector('[data-message-id="c1"]')?.getAttribute('aria-label')).toBe('コンタドーラのメッセージ')
    } finally {
      localeSource.set('en')
    }
  })

  it('does not name the same speaker twice in a row, and names them again after someone else or a pause', async () => {
    const el = mount()
    el.messages = [
      message('u1', 'user', 'one', { createdAt: at }),
      message('a1', 'assistant', 'two', { createdAt: at + MIN }),
      message('a2', 'assistant', 'and more', { createdAt: at + 2 * MIN }),
      message('c1', 'assistant', 'three', { createdAt: at + 3 * MIN, speaker: 'Contadora' }),
      message('a3', 'assistant', 'four', { createdAt: at + 4 * MIN }),
      message('a4', 'assistant', 'much later', { createdAt: at + 90 * MIN }),
    ]
    await el.updateComplete
    const continues = (id: string) => el.querySelector(`[data-message-id="${id}"]`)?.classList.contains('continues')
    expect(['u1', 'a1', 'a2', 'c1', 'a3', 'a4'].map(continues)).toEqual([false, false, true, false, false, false])
    // The name is still in the turn for the skins that draw every byline.
    expect(el.querySelector('[data-message-id="a2"] .message-author')?.textContent?.trim()).toBe('Sophia')
  })

  it('sets both speakers in the same face, size and weight in the Sophia skin: no heading, no bubble', () => {
    const block = css().slice(css().indexOf('/* A transcript.'))
    expect(block).toMatch(/:is\(\.message\.user, \.message\.user\.window, \.message\.assistant, \.message\.assistant\.window\) \.message-bubble\s*\{[^}]*background:\s*transparent/)
    const sophia = css().slice(css().indexOf('SOPHIA: THE PAGE'))
    expect(sophia).not.toMatch(/\.message\.user[^{]*\.message-content\s*\{[^}]*font-(weight|size)/)
    expect(sophia).not.toMatch(/\.message\.user\.long/)
    expect(sophia).toMatch(/\.message-byline\s*\{[^}]*font-variant-caps:\s*all-small-caps/)
    expect(sophia).not.toMatch(/\.message-author\s*\{[^}]*display:\s*none/)
  })
})

describe('time as a stage direction', () => {
  const day = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()

  it('stands before a turn only where the conversation opens, a new day begins, or there was a real pause', () => {
    expect(TRANSCRIPT_PAUSE_MS).toBe(20 * 60 * 1000)
    expect(transcriptPause(null, day(31, 18, 4))).toBe('opening')
    expect(transcriptPause(day(31, 18, 4), day(31, 18, 5))).toBeNull()
    expect(transcriptPause(day(31, 18, 4), day(31, 18, 23, ))).toBeNull()
    expect(transcriptPause(day(31, 18, 4), day(31, 18, 24))).toBe('pause')
    expect(transcriptPause(day(30, 23, 58), day(31, 0, 1))).toBe('day')
    expect(transcriptPause(day(31, 18, 4), 0)).toBeNull()
    expect(transcriptPause(0, day(31, 18, 4))).toBe('opening')
  })

  it('draws the direction on those turns and no other, and keeps every turn’s own time in its record', async () => {
    const el = mount()
    el.messages = [
      message('u1', 'user', 'one', { createdAt: day(30, 10) }),
      message('a1', 'assistant', 'two', { createdAt: day(30, 10, 1) }),
      message('u2', 'user', 'three', { createdAt: day(30, 10, 2) }),
      message('a2', 'assistant', 'four', { createdAt: day(30, 11, 30) }),
      message('u3', 'user', 'five', { createdAt: day(31, 9) }),
    ]
    await el.updateComplete
    const pause = (id: string) => el.querySelector(`[data-message-id="${id}"]`)?.getAttribute('data-pause') ?? null
    expect(['u1', 'a1', 'u2', 'a2', 'u3'].map(pause)).toEqual(['opening', null, null, 'pause', 'day'])
    expect(el.querySelectorAll('.message-pause time[datetime]').length).toBe(3)
    expect(el.querySelectorAll('.message .message-meta .message-time').length).toBe(5)
  })

  it('does not move while a reply streams: the direction is read off recorded times only', async () => {
    const el = mount()
    const own = [message('u1', 'user', 'one', { createdAt: day(31, 10) }), message('u2', 'user', 'two', { createdAt: day(31, 10, 1) })]
    const seen: string[] = []
    for (const soFar of ['', 'Stakes', `Stakes ${'and more '.repeat(60)}`]) {
      el.messages = [...own, message('a1', 'assistant', soFar, { isStreaming: true, createdAt: day(31, 10, 2) })]
      el.streaming = true
      await el.updateComplete
      seen.push(Array.from(el.querySelectorAll('article.message')).map(turn => `${turn.getAttribute('data-pause')}/${turn.classList.contains('continues')}`).join())
    }
    expect(new Set(seen).size).toBe(1)
  })

  it('shows the speaker’s name before the first word of a reply arrives', async () => {
    const el = mount()
    el.messages = [message('u1', 'user', 'one', { createdAt: day(31, 10) }), message('a1', 'assistant', '', { isStreaming: true, createdAt: day(31, 10, 1) })]
    el.streaming = true
    await el.updateComplete
    const waiting = el.querySelector('[data-message-id="a1"]')
    expect(waiting?.querySelector('.message-author')?.textContent?.trim()).toBe('Sophia')
    expect(waiting?.querySelector('.message-bubble.streaming')).not.toBeNull()
  })

  it('is hidden in the skins that keep a time under every message, and drawn in Sophia', () => {
    expect(rule(/sh-chat-panel \.message-pause\s*\{[^}]*\}/)).toMatch(/display:\s*none/)
    expect(rule(/\[data-skin='emporium'\] \.message-pause\s*\{[^}]*\}/)).toMatch(/display:\s*block/)
  })
})

describe('the key hint in a narrow rail', () => {
  it('leaves sight where it does not fit beside the voice, and is never removed from the page', () => {
    const block = rule(/@container sh-chat-state \(max-width: 14rem\)\s*\{[^}]*\{[^}]*\}\s*\}/)
    expect(block).toMatch(/\.composer-hint\s*\{/)
    expect(block).toMatch(/clip-path:\s*inset\(50%\)/)
    expect(block).not.toMatch(/display:\s*none|visibility:\s*hidden/)
    expect(rule(/sh-chat-panel \.composer-state\s*\{[^}]*\}/)).toMatch(/container:\s*sh-chat-state \/ inline-size/)
  })

  it('keeps the hint’s words in the composer for a screen reader', async () => {
    const el = mount()
    await el.updateComplete
    const hint = el.querySelector('.composer-foot .composer-state .composer-hint')
    expect(hint?.textContent?.trim()).toBeTruthy()
    expect(hint?.getAttribute('aria-hidden')).toBeNull()
  })

  it('does not make the foot a container: the voice picker inside it keeps the composer as its frame', () => {
    expect(rule(/sh-chat-panel \.composer-foot\s*\{[^}]*\}/)).not.toMatch(/container/)
  })

  it('gives the title the room in a narrow head: the places and the menu stand closer', () => {
    const block = css().slice(css().indexOf('@container sh-chat-head (max-width: 17rem)')).slice(0, 400)
    expect(block).toMatch(/\.super-bar-slots\s*\{\s*gap:\s*0/)
    expect(block).toMatch(/\.slot-indicator\s*\{\s*width:\s*19px/)
    expect(block).not.toMatch(/display:\s*none/)
  })
})

describe('what stands above the field gives way to the conversation', () => {
  it('holds the notice, the question, the access note and the context line in one bounded region; the field, its buttons and the foot stand outside it', async () => {
    const el = mount()
    el.messages = [message('u1', 'user', 'hello')]
    el.composerNotice = { id: 'credits', tone: 'warning', title: 'Credits are running low', action: { id: 'add', label: 'Add credits' }, dismiss: { id: 'dismiss', label: 'Dismiss' } }
    el.onComposerNoticeAction = () => {}
    el.promptCards = [{ id: 'q1', question: 'Which figure?', mode: 'collect', options: [{ id: 'a', label: 'Keep' }, { id: 'b', label: 'Mark' }] }]
    el.accessNote = { mode: 'write', label: 'Sophia can read and change this workspace' }
    el.contextItems = [{ ref: 'doc:1', label: 'Transect protocol' }]
    await el.updateComplete
    const apparatus = el.querySelector('.composer > .composer-apparatus')
    expect(apparatus).not.toBeNull()
    for (const inside of ['.composer-notice', '.prompt-card', '.chat-access', '.context-line']) {
      expect(apparatus?.querySelector(inside), inside).not.toBeNull()
    }
    for (const outside of ['.composer-input-wrapper', '.composer-actions', '.composer-foot', 'hoja-editor']) {
      expect(el.querySelector(`.composer ${outside}`), outside).not.toBeNull()
      expect(apparatus?.querySelector(outside), outside).toBeNull()
    }
    // Every control of the notice and the question is still there to be reached.
    expect(apparatus?.querySelectorAll('.composer-notice button').length).toBe(2)
    expect(apparatus?.querySelectorAll('.prompt-option').length).toBe(2)
  })

  it('lets that region shrink and scroll, never the field, and keeps a minimum for the conversation', () => {
    expect(rule(/sh-chat-panel \.messages-wrapper\s*\{[^}]*\}/)).toMatch(/min-height:\s*min\(var\(--sh-chat-min-conversation, 11rem\), 40%\)/)
    const composer = rule(/sh-chat-panel \.composer\s*\{[^}]*\}/)
    expect(composer).toMatch(/flex:\s*0 1 auto/)
    expect(composer).toMatch(/flex-direction:\s*column/)
    expect(rule(/sh-chat-panel \.composer > \*\s*\{[^}]*\}/)).toMatch(/flex:\s*0 0 auto/)
    const apparatus = rule(/sh-chat-panel \.composer > \.composer-apparatus\s*\{[^}]*\}/)
    expect(apparatus).toMatch(/flex:\s*0 1 auto/)
    expect(apparatus).toMatch(/overflow-y:\s*auto/)
    expect(apparatus).not.toMatch(/display:\s*none|max-height:\s*0/)
  })
})
