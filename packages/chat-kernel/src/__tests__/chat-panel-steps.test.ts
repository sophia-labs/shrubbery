/**
 * Steps as a stage direction (real DOM, no mocks): a run of consecutive steps stands under one line that
 * says it in words; the steps themselves stay in the page, whole, and open from the line; what did not
 * simply finish is marked on the line. The sentence's own rules are in step-sentence.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { localeSource } from '@shrubbery/nucleus'

import { ShChatPanel } from '../chat-panel.js'
import type { ChatMessage, MessagePart, ToolCall } from '../types.js'

void ShChatPanel

function mount(): ShChatPanel {
  const el = document.createElement('sh-chat-panel') as ShChatPanel
  el.changeTitle = (_subject, id) => (id === 'transect' ? 'Transect protocol' : null)
  document.body.appendChild(el)
  return el
}

function reply(parts: MessagePart[], toolCalls: ToolCall[], partial: Partial<ChatMessage> = {}): ChatMessage {
  const content = parts.filter(part => part.type === 'text').map(part => (part as { content: string }).content).join('\n')
  return { id: 'a1', role: 'assistant', content, parts, isStreaming: false, toolCalls, createdAt: 0, ...partial }
}

const read: ToolCall = { id: 'r', tool: 'read_document', status: 'completed', input: { documentId: 'transect' }, output: '{"text":"stake six"}' }
const edit: ToolCall = { id: 'e', tool: 'update_blocks', status: 'completed', input: { documentId: 'transect', edits: [{ blockId: 'b1' }, { blockId: 'b2' }] }, output: 'ok' }
const css = (): string => (ShChatPanel.styles as unknown as { cssText: string }).cssText

afterEach(() => { document.body.innerHTML = ''; localeSource.set('en') })

describe('steps as a stage direction', () => {
  it('puts a run of consecutive steps under one line, in words', async () => {
    const el = mount()
    el.messages = [reply([
      { type: 'reasoning', content: 'The notes list readings by date.' },
      { type: 'tool', toolCallId: 'r' },
      { type: 'tool', toolCallId: 'e' },
      { type: 'text', content: 'Done.' },
    ], [read, edit])]
    await el.updateComplete
    const runs = el.querySelectorAll('.step-run')
    expect(runs.length).toBe(1)
    expect(runs[0]!.querySelector('.step-sentence')?.textContent).toBe('thought, read Transect protocol, edited two blocks')
    expect(runs[0]!.getAttribute('data-step-state')).toBe('done')
    // The run is before the words it led to, inside the reply.
    const bubble = el.querySelector('.message-bubble')!
    expect(Array.from(bubble.children).map(child => child.className.split(' ')[0])).toEqual(['step-run', 'message-content'])
  })

  it('loses nothing: every call is still there with its name, arguments and result, and opens', async () => {
    const el = mount()
    el.messages = [reply([{ type: 'tool', toolCallId: 'r' }, { type: 'tool', toolCallId: 'e' }], [read, edit])]
    await el.updateComplete
    const run = el.querySelector('.step-run')!
    expect(Array.from(run.querySelectorAll('.tool-call-name')).map(node => node.textContent)).toEqual(['read_document', 'update_blocks'])
    const line = run.querySelector<HTMLElement>('.step-line')!
    expect(line.getAttribute('role')).toBe('button')
    expect(line.getAttribute('tabindex')).toBe('0')
    expect(line.getAttribute('aria-expanded')).toBe('false')
    line.click()
    await el.updateComplete
    expect(el.querySelector('.step-run')!.classList.contains('open')).toBe(true)
    expect(el.querySelector('.step-line')!.getAttribute('aria-expanded')).toBe('true')
    el.querySelector<HTMLElement>('.tool-call-header')!.click()
    await el.updateComplete
    const details = el.querySelector('.tool-call-details')!.textContent ?? ''
    expect(details).toContain('"documentId": "transect"')
    expect(details).toContain('stake six')
    // The keyboard opens and closes the line as a press does.
    el.querySelector<HTMLElement>('.step-line')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await el.updateComplete
    expect(el.querySelector('.step-line')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('words between steps break the run: two runs, each with its own line', async () => {
    const el = mount()
    el.messages = [reply([
      { type: 'tool', toolCallId: 'r' },
      { type: 'text', content: 'I have read it.' },
      { type: 'tool', toolCallId: 'e' },
    ], [read, edit])]
    await el.updateComplete
    expect(Array.from(el.querySelectorAll('.step-sentence')).map(node => node.textContent)).toEqual([
      'read Transect protocol', 'edited two blocks in Transect protocol',
    ])
  })

  it('marks what is running, waiting, failed or refused on the line, and keeps a failure’s reason in the page', async () => {
    const el = mount()
    const failed: ToolCall = { id: 'f', tool: 'read_document', status: 'error', input: { documentId: 'gone' }, output: 'document not found' }
    const refused: ToolCall = { id: 'x', tool: 'delete_document', status: 'error', input: { documentId: 'transect' }, output: 'read only' }
    const waiting: ToolCall = { id: 'w', tool: 'edit_comment', status: 'pending', input: { documentId: 'transect' }, output: null }
    const running: ToolCall = { id: 'g', tool: 'bash', status: 'running', input: {}, output: null }
    el.messages = [reply(['f', 'x', 'w', 'g'].map(id => ({ type: 'tool' as const, toolCallId: id })), [failed, refused, waiting, running])]
    await el.updateComplete
    const clauses = Array.from(el.querySelectorAll('.step-clause')).map(node => [node.getAttribute('data-state'), node.textContent])
    expect(clauses).toEqual([
      ['failed', 'could not read a page'],
      ['refused', 'was not allowed to delete Transect protocol'],
      ['waiting', 'waiting to comment on Transect protocol'],
      ['running', 'using bash…'],
    ])
    expect(el.querySelector('.step-run')!.getAttribute('data-step-state')).toBe('refused')
    expect(Array.from(el.querySelectorAll('.tool-call-error')).map(node => node.textContent)).toEqual(['document not found', 'read only'])
    // Sophia folds the finished steps of a closed run and leaves the reason of a failure in sight.
    const closed = css().match(/\.step-run:not\(\.open\) > \.step-run-details :is\([^)]*\)[^{]*\{[^}]*\}/s)?.[0] ?? ''
    expect(closed).toContain('.tool-call:not(.error):not(.tool-call-face)')
    expect(closed).toContain('.tool-call.error > :not(.tool-failure)')
    expect(css()).toMatch(/\.step-clause:is\(\[data-state='waiting'\], \[data-state='failed'\], \[data-state='refused'\]\) \{[^}]*font-style: normal/)
  })

  it('shows thinking as it happens, and says only that she thought afterwards', async () => {
    const el = mount()
    el.messages = [reply([{ type: 'reasoning', content: 'Counting the stakes.' }], [], { isStreaming: true })]
    el.streaming = true
    await el.updateComplete
    expect(el.querySelector('.step-sentence')?.textContent).toBe('thinking…')
    expect(el.querySelector('.reasoning-content')?.textContent).toContain('Counting the stakes.')
    el.messages = [reply([{ type: 'reasoning', content: 'Counting the stakes.' }, { type: 'text', content: 'Nine.' }], [])]
    el.streaming = false
    await el.updateComplete
    expect(el.querySelector('.step-sentence')?.textContent).toBe('thought')
    expect(el.querySelector('.reasoning-content')).toBeNull()
    el.querySelector<HTMLElement>('.step-line')!.click()
    await el.updateComplete
    el.querySelector<HTMLElement>('.reasoning-header')!.click()
    await el.updateComplete
    expect(el.querySelector('.reasoning-content')?.textContent).toContain('Counting the stakes.')
  })

  it('leaves a call with a face of its own standing in the reply, outside any run', async () => {
    const el = mount()
    el.renderToolFace = tool => (tool.id === 'e' ? 'A FACE' : null)
    el.messages = [reply([{ type: 'tool', toolCallId: 'r' }, { type: 'tool', toolCallId: 'e' }], [read, edit])]
    await el.updateComplete
    expect(el.querySelector('.step-sentence')?.textContent).toBe('read Transect protocol')
    const face = el.querySelector('.tool-call-face')!
    expect(face.textContent).toContain('A FACE')
    expect(face.closest('.step-run')).toBeNull()
  })

  it('speaks Japanese', async () => {
    localeSource.set('ja')
    const el = mount()
    el.messages = [reply([{ type: 'tool', toolCallId: 'r' }, { type: 'tool', toolCallId: 'e' }], [read, edit])]
    await el.updateComplete
    expect(el.querySelector('.step-sentence')?.textContent).toBe('Transect protocolを読んだ、2ブロックを編集した')
  })

  it('is a skin’s to draw: without one the line is not drawn and the steps stand as before', () => {
    expect(css()).toMatch(/sh-chat-panel \.step-line \{\s*display: none;/)
    expect(css()).toMatch(/sh-chat-panel :is\(\.step-run, \.step-run-details\) \{\s*display: contents;/)
    expect(css()).toMatch(/\[data-skin='emporium'\] \.step-line \{\s*display: flex;/)
  })

  it('the way back to the latest lies over no word in Sophia: the text ends above it', () => {
    expect(css()).toMatch(/\[data-skin='emporium'\] \.messages-wrapper:has\(> \.scroll-to-bottom\) > \.messages-container \{\s*bottom: var\(--sh-chat-jump, 24px\);/)
    expect(css()).toMatch(/\[data-skin='emporium'\] \.scroll-to-bottom \{[^}]*left: 0;[^}]*height: var\(--sh-chat-jump, 24px\);/s)
  })

  it('the record of a turn (time, voice, cost) waits together in Sophia, so none of it stands between paragraphs', () => {
    expect(css()).toMatch(/\.message \.message-meta > :is\(\.message-time, \.message-voice, \.message-annotation\) \{\s*opacity: 0;/)
  })
})
