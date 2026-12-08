/**
 * A host that knows what a tool returns draws its call (`renderToolFace`), and every other call keeps the chip.
 * NO MOCKS: the real <sh-chat-panel> in a real happy-dom document. The host here is Nidra's, whose `nidra_ask` calls
 * are drawn as the question they asked (shrubbery packages/nidra-app `answer.ts`).
 */
import { html } from 'lit'
import { afterEach, describe, expect, it } from 'vitest'

import { ShChatPanel } from '../chat-panel.js'
import type { ChatMessage, ToolCall } from '../types.js'

void ShChatPanel

function mount(): ShChatPanel {
  const el = document.createElement('sh-chat-panel') as ShChatPanel
  document.body.appendChild(el)
  return el
}

async function settle(el: ShChatPanel): Promise<void> {
  await el.updateComplete
  await Promise.resolve()
  await el.updateComplete
}

const ask: ToolCall = {
  id: 'a1/nidra_ask#0',
  tool: 'nidra_ask',
  status: 'completed',
  input: {},
  output: null,
  metadata: { targets: [{ kind: 'object', id: 'cae4ad82-c945-4c86-b247-fc5256e1dc99', iri: 'urn:nidra:question/cae4ad82-c945-4c86-b247-fc5256e1dc99' }] },
}
const terms: ToolCall = { id: 'a1/nidra_terms#0', tool: 'nidra_terms', status: 'completed', input: {}, output: null }

const reply: ChatMessage = {
  id: 'a1',
  role: 'assistant',
  content: 'Rock, Latin, Metal, Alternative & Punk and Jazz.',
  parts: [{ type: 'tool', toolCallId: ask.id }, { type: 'tool', toolCallId: terms.id }, { type: 'text', content: 'Rock, Latin, Metal, Alternative & Punk and Jazz.' }],
  isStreaming: false,
  toolCalls: [ask, terms],
  createdAt: 1,
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('a tool call the host draws', () => {
  it('is drawn by the host, with the call as it stands; the others keep their chips', async () => {
    const el = mount()
    const seen: ToolCall[] = []
    el.renderToolFace = tool => {
      seen.push(tool)
      if (tool.tool !== 'nidra_ask') return null
      const iri = (tool.metadata?.targets as Array<{ iri: string }>)[0].iri
      return html`<div class="question-face" data-question=${iri}>the question</div>`
    }
    el.messages = [{ id: 'u1', role: 'user', content: 'Which five genres have the most tracks?', parts: [{ type: 'text', content: 'Which five genres have the most tracks?' }], isStreaming: false, toolCalls: [], createdAt: 0 }, reply]
    await settle(el)
    const face = el.querySelector('.tool-call-face .question-face')
    expect(face?.getAttribute('data-question')).toBe('urn:nidra:question/cae4ad82-c945-4c86-b247-fc5256e1dc99')
    expect(el.querySelector('.tool-call-face')?.getAttribute('data-tool')).toBe('nidra_ask')
    const chips = [...el.querySelectorAll('.tool-call:not(.tool-call-face) .tool-call-name')].map(node => node.textContent)
    expect(chips).toEqual(['nidra_terms'])
    expect(seen.map(tool => tool.tool)).toContain('nidra_terms')
  })

  it('is a chip again when the host draws nothing, or has no face to give', async () => {
    const el = mount()
    el.messages = [reply]
    await settle(el)
    expect(el.querySelectorAll('.tool-call-face').length).toBe(0)
    expect(el.querySelectorAll('.tool-call .tool-call-name').length).toBe(2)
  })
})
