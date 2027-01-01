/**
 * The page manner's three measures (real DOM, no mocks): a long message of one's own is text and not a
 * heading; the key hint leaves sight where it does not fit and stays for a screen reader; what stands
 * above the field is bounded so the conversation keeps its share. Layout itself is measured in a real
 * browser by apps/organism/scripts/chat-stage-shots.mts (CHECK=1); here the structure and the rules.
 */
import { afterEach, describe, expect, it } from 'vitest'

import { isLongOwnMessage, OWN_MESSAGE_HEADING_MAX_CHARS, ShChatPanel } from '../chat-panel.js'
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

describe('a message of one’s own: a heading while short, text when long', () => {
  const short = 'Where did we leave the transect?'
  const atLimit = 'a'.repeat(OWN_MESSAGE_HEADING_MAX_CHARS)
  const overLimit = 'a'.repeat(OWN_MESSAGE_HEADING_MAX_CHARS + 1)
  const twoParagraphs = 'First thought.\n\nSecond thought.'

  it('draws the line at 140 characters or a second paragraph', () => {
    expect(OWN_MESSAGE_HEADING_MAX_CHARS).toBe(140)
    expect(isLongOwnMessage(short)).toBe(false)
    expect(isLongOwnMessage(atLimit)).toBe(false)
    expect(isLongOwnMessage(overLimit)).toBe(true)
    expect(isLongOwnMessage(twoParagraphs)).toBe(true)
    expect(isLongOwnMessage('one line\nand the next, with no blank line between')).toBe(false)
    expect(isLongOwnMessage(`  ${atLimit}\n\n  `)).toBe(false)
  })

  it('marks only the reader’s long messages, and a reply of any length never', async () => {
    const el = mount()
    el.messages = [
      message('u1', 'user', short),
      message('a1', 'assistant', overLimit),
      message('u2', 'user', overLimit),
      message('u3', 'user', twoParagraphs),
    ]
    await el.updateComplete
    const long = (id: string) => el.querySelector(`[data-message-id="${id}"]`)?.classList.contains('long')
    expect([long('u1'), long('a1'), long('u2'), long('u3')]).toEqual([false, false, true, true])
  })

  it('does not change a message’s manner while a reply streams under it or the pane re-renders', async () => {
    const el = mount()
    const own = [message('u1', 'user', short), message('u2', 'user', overLimit)]
    el.messages = [...own, message('a1', 'assistant', '', { isStreaming: true })]
    el.streaming = true
    await el.updateComplete
    const seen: string[] = []
    const read = () => seen.push(['u1', 'u2'].map(id => el.querySelector(`[data-message-id="${id}"]`)?.classList.contains('long')).join())
    read()
    for (const soFar of ['Stakes', 'Stakes seven to nine', `Stakes seven to nine ${'and more '.repeat(40)}`]) {
      el.messages = [...own, message('a1', 'assistant', soFar, { isStreaming: true })]
      await el.updateComplete
      read()
    }
    el.streaming = false
    el.messages = [...own, message('a1', 'assistant', 'Done.')]
    await el.updateComplete
    read()
    expect(new Set(seen)).toEqual(new Set(['false,true']))
  })

  it('sets the long one in regular weight under the same rule, in the Sophia skin', () => {
    expect(rule(/\[data-skin='emporium'\] \.message\.user \.message-content\s*\{[^}]*\}/)).toMatch(/font-weight:\s*600/)
    expect(rule(/\[data-skin='emporium'\] \.message\.user\.long \.message-content\s*\{[^}]*\}/)).toMatch(/font-weight:\s*400/)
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
