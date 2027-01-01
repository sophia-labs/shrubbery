/**
 * Stop in Send's place, the "With:" line, failed steps in words, references in messages, and session
 * slots (NO MOCKS: the real <sh-chat-panel> in a real happy-dom document).
 */
import { afterEach, describe, expect, it } from 'vitest'

import { ShChatPanel, type HeaderActionKind, type SurfaceActionIntent } from '../chat-panel.js'
import type { ChatMessage, ToolCall } from '../types.js'

void ShChatPanel

async function mount(set: (el: ShChatPanel) => void): Promise<ShChatPanel> {
  const el = document.createElement('sh-chat-panel') as ShChatPanel
  set(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

function message(partial: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role'>): ChatMessage {
  const content = partial.content ?? ''
  // Parts as the projector makes them: the words, then each tool call.
  const parts: ChatMessage['parts'] = [
    ...(content ? [{ type: 'text' as const, content }] : []),
    ...(partial.toolCalls ?? []).map((tool) => ({ type: 'tool' as const, toolCallId: tool.id })),
  ]
  return { content, parts, isStreaming: false, toolCalls: [], createdAt: 1, ...partial }
}

const escape = (target: Element): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Stop takes Send’s place', () => {
  it('replaces Send while a reply runs, and Escape in the composer stops it', async () => {
    const actions: HeaderActionKind[] = []
    const el = await mount((panel) => {
      panel.onHeaderAction = (action) => { actions.push(action) }
      panel.streaming = true
    })
    const buttons = el.querySelectorAll('.composer .send-button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Stop generating')
    expect(buttons[0]!.getAttribute('aria-keyshortcuts')).toBe('Escape')
    expect(el.querySelector('.super-bar [data-header-action="stop"]')).toBeNull()

    expect(escape(el.querySelector('.composer')!).defaultPrevented).toBe(true)
    ;(buttons[0] as HTMLButtonElement).click()
    expect(actions).toEqual(['stop', 'stop'])

    el.streaming = false
    await el.updateComplete
    expect(el.querySelector('.composer .send-button')!.getAttribute('aria-label')).toBe('Send message')
    escape(el.querySelector('.composer')!)
    expect(actions).toHaveLength(2)
  })

  it('keeps Send beside Stop for a written draft where a reply can be steered', async () => {
    const el = await mount((panel) => {
      panel.onHeaderAction = () => undefined
      panel.streaming = true
      panel.steerWhileStreaming = true
      panel.draft = 'and the footer'
    })
    const labels = [...el.querySelectorAll('.composer .send-button')].map((button) => button.getAttribute('aria-label'))
    expect(labels).toEqual(['Send message', 'Stop generating'])
  })
})

describe('the With: line', () => {
  it('shows what the host says will be sent, and lets each be left out and put back', async () => {
    const removed: string[] = []
    let restored = 0
    const el = await mount((panel) => {
      panel.contextItems = [{ ref: 'doc-a', label: 'Salt marsh (this document)' }, { ref: 'doc-a#b1', label: 'the passage at your cursor' }]
      panel.onContextRemove = (ref) => { removed.push(ref) }
      panel.onContextRestore = () => { restored += 1 }
    })
    const remove = el.querySelector<HTMLButtonElement>('[data-context-ref="doc-a#b1"] button')!
    expect(remove.getAttribute('aria-label')).toBe('Leave out the passage at your cursor')
    remove.click()
    expect(removed).toEqual(['doc-a#b1'])

    el.contextItems = []
    el.contextOmitted = 2
    await el.updateComplete
    expect(el.querySelector('.context-line')!.textContent).toContain('your words only')
    el.querySelector<HTMLButtonElement>('.context-restore')!.click()
    expect(restored).toBe(1)
  })

  it('says nothing when only the words are sent', async () => {
    const el = await mount(() => undefined)
    expect(el.querySelector('.context-line')).toBeNull()
  })
})

describe('a failed step', () => {
  const call = (partial: Partial<ToolCall>): ToolCall => ({ id: 't1', tool: 'edit_block_text', status: 'error', input: { documentId: 'doc-a' }, output: 'block b1 not found', ...partial })

  it('says what could not be done, then the exact error once', async () => {
    const el = await mount((panel) => {
      panel.changeTitle = () => 'Transect protocol'
      panel.messages = [message({ id: 'a1', role: 'assistant', toolCalls: [call({})], error: 'block b1 not found' })]
    })
    const card = el.querySelector('.tool-call')!
    expect(card.querySelector('.tool-failure-summary')!.textContent!.replace(/\s+/g, ' ').trim())
      .toBe('Could not edit Transect protocol. Nothing was changed.')
    card.querySelector<HTMLElement>('.tool-call-header')!.click()
    await el.updateComplete
    expect(el.textContent!.split('block b1 not found')).toHaveLength(2)
    expect(card.querySelector('.tool-data-label')!.textContent).toBe('Input')
    expect(el.querySelector('.message-error')).toBeNull()
  })

  it('does not claim nothing changed for a tool it does not know, or beside a write that succeeded', async () => {
    const el = await mount((panel) => {
      panel.messages = [
        message({ id: 'a1', role: 'assistant', toolCalls: [call({ tool: 'grow_interface' })] }),
        message({ id: 'a2', role: 'assistant', toolCalls: [call({ id: 't2' }), call({ id: 't3', tool: 'write_document', status: 'completed', output: 'ok' })] }),
      ]
    })
    const summaries = [...el.querySelectorAll('.tool-failure-summary')].map((node) => node.textContent!.replace(/\s+/g, ' ').trim())
    expect(summaries).toEqual(['This step could not be completed.', 'Could not edit doc-a.'])
  })
})

describe('references in messages', () => {
  it('draws [[label]] as a link that opens the document of that name', async () => {
    const opened: SurfaceActionIntent[] = []
    const el = await mount((panel) => {
      panel.composerReferenceResolver = () => [
        { label: 'Transect protocol (old)', targetDocId: 'doc-old' },
        { label: 'Transect protocol', targetDocId: 'doc-t' },
      ]
      panel.onSurfaceAction = (action) => { opened.push(action) }
      panel.messages = [message({ id: 'u1', role: 'user', content: 'See [[Transect protocol]] and `[[code]]`.' })]
    })
    const links = el.querySelectorAll('a[data-wikilink]')
    expect(links).toHaveLength(1)
    expect(links[0]!.textContent).toBe('Transect protocol')
    expect(el.querySelector('code')!.textContent).toBe('[[code]]')
    ;(links[0] as HTMLAnchorElement).click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(opened.map((action) => action.documentId)).toEqual(['doc-t'])
  })

  it('says so when no document has that name, and leaves the text alone where nothing can open it', async () => {
    const el = await mount((panel) => {
      panel.composerReferenceResolver = () => []
      panel.onSurfaceAction = () => undefined
      panel.messages = [message({ id: 'a1', role: 'assistant', content: 'Try [[Gone]].' })]
    })
    el.querySelector<HTMLAnchorElement>('a[data-wikilink]')!.click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await el.updateComplete
    expect(el.querySelector('.reference-notice')!.textContent).toBe('No document named “Gone” was found.')

    const plain = await mount((panel) => { panel.messages = [message({ id: 'a2', role: 'assistant', content: 'Try [[Gone]].' })] })
    expect(plain.querySelector('a[data-wikilink]')).toBeNull()
  })
})

describe('session slots', () => {
  it('draws a slot with a conversation apart from an empty one', async () => {
    const el = await mount((panel) => {
      panel.slotSessions = ['s1', 's2', null]
      panel.activeSlot = 1
    })
    const slots = el.querySelectorAll('.slot-indicator')
    expect(slots[0]!.classList.contains('filled')).toBe(true)
    expect(slots[0]!.getAttribute('aria-label')).toBe('Filled session slot 1')
    expect(slots[2]!.classList.contains('filled')).toBe(false)
    expect(slots[2]!.getAttribute('aria-label')).toBe('Empty session slot 3')
    const css = (ShChatPanel.styles as unknown as { cssText: string }).cssText
    expect(css).toContain('.slot-indicator:not(.filled):not(.active)')
  })
})
