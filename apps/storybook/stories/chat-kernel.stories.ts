/**
 * Chat Kernel — the LIVE pure <sh-chat-panel> organism.
 *
 * Mounts the REAL @shrubbery/chat-kernel custom element (relocated + scrubbed from
 * garden's mn-chat-panel: stores/EventSource/billing/cognito/themeStore stripped,
 * replaced with ChatKernelOptions PURE callbacks). The element renders into LIGHT
 * DOM (createRenderRoot(){return this}) and adopts its stylesheet onto the host
 * root.
 *
 * NO MOCKS: messages are real ChatMessage render data (the projector's output
 * shape); the composer onSend is a real callback the story wires (it appends the
 * user's text + a canned assistant reply to the live element's `messages`), so the
 * organism is probeable end-to-end. `play()` drives the REAL Hoja surface and
 * fires a REAL Enter keydown, then asserts the live DOM reflects the new message —
 * exactly the R5 composer→onSend invariant, on stage.
 */
import type { Meta, StoryObj } from '@storybook/web-components'
import { localeSource } from '@shrubbery/nucleus'

import {
  ShChatPanel,
  type ChatMessage,
  type MessagePart,
  type ChatTheme,
} from '@shrubbery/chat-kernel'

// Touch the class so the import (which registers <sh-chat-panel>) is load-bearing.
void ShChatPanel

const meta: Meta = {
  title: 'Chat/Kernel',
  parameters: { layout: 'fullscreen' },
}
export default meta
type Story = StoryObj

function assistant(content: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role: 'assistant',
    content,
    parts: [{ type: 'text', content }],
    isStreaming: false,
    toolCalls: [],
    createdAt: Date.now(),
    ...extra,
  }
}

function user(content: string): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content,
    parts: [{ type: 'text', content }],
    isStreaming: false,
    toolCalls: [],
    createdAt: Date.now(),
  }
}

/** Seed messages exercising prose, a code fence (PROSE SITE B + escaped fence),
 * reasoning, and all four tool-call badge states. */
function seedMessages(): ChatMessage[] {
  return [
    user('Show me the tool-call states and a code block.'),
    assistant('Here is some **markdown** prose and a fence:\n\n```ts\nconst garden = "forking paths"\n```\n\nAnd the four tool states below.', {
      parts: [
        { type: 'reasoning', content: 'Thinking about how to demonstrate the states…' },
        { type: 'text', content: 'Here is some **markdown** prose and a fence:\n\n```ts\nconst garden = "forking paths"\n```' },
        { type: 'tool', toolCallId: 'p' },
        { type: 'tool', toolCallId: 'r' },
        { type: 'tool', toolCallId: 'c' },
        { type: 'tool', toolCallId: 'e' },
      ],
      toolCalls: [
        { id: 'p', tool: 'pending_gate', status: 'pending', input: { q: 'x' }, output: null },
        { id: 'r', tool: 'running_gate', status: 'running', input: { q: 'y' }, output: null },
        { id: 'c', tool: 'search_documents', status: 'completed', input: { q: 'borges' }, output: 'found 3' },
        { id: 'e', tool: 'failing_gate', status: 'error', input: null, output: 'boom' },
      ],
    }),
  ]
}

/** Mount a REAL <sh-chat-panel>, wire its PURE callbacks, and seed render data.
 * onSend is a real host callback: it appends the user's message + a canned reply
 * to the live element's `messages` (the host owns transport — the kernel only
 * emits the intent). */
function mountPanel(theme: ChatTheme): ShChatPanel {
  localeSource.set('en')
  const el = document.createElement('sh-chat-panel') as ShChatPanel
  el.style.height = '100vh'
  el.theme = theme
  el.messages = seedMessages()
  el.models = [
    { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
    { id: 'gpt-5.2', label: 'GPT-5.2' },
  ]
  el.currentModel = 'claude-opus-4-6'

  // PURE host seams — real callbacks, never a backend import.
  el.onSend = (text: string) => {
    el.messages = [...el.messages, user(text), assistant(`You said: "${text}". (canned host reply)`)]
  }
  el.onMessageAction = (id, action) => {
    // A host would copy/read/regenerate here; the story just records via title.
    el.title = `last action: ${action} on ${id}`
  }
  el.onSurfaceAction = (a) => {
    el.title = `surface: ${a.title}`
  }
  el.onModelChange = (m) => {
    el.currentModel = m
  }
  return el
}

export const LivePanel: Story = {
  render: () => mountPanel('light'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ??
      canvasElement.closest('sh-chat-panel') ??
      (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete

    // LIGHT DOM invariant — the element renders into itself, no shadow root.
    if (el.shadowRoot) throw new Error('LivePanel.play: expected LIGHT DOM (no shadowRoot)')

    // All four tool-call badge states are on stage.
    for (const status of ['pending', 'running', 'completed', 'error']) {
      if (!el.querySelector(`.tool-status-icon[data-status="${status}"]`)) {
        throw new Error(`LivePanel.play: missing ${status} tool-call badge`)
      }
    }

    // Drive the REAL composer: type + real Enter keydown fires onSend.
    el.draft = 'the library of Babel'
    await el.updateComplete
    const hoja = el.querySelector('hoja-editor[posture="composer"]') as HTMLElement & {
      updateComplete: Promise<boolean>
    }
    if (!hoja) throw new Error('LivePanel.play: no Hoja composer')
    await hoja.updateComplete
    const input = hoja.querySelector('.ProseMirror') as HTMLElement
    if (!input) throw new Error('LivePanel.play: no Hoja ProseMirror')
    const before = el.messages.length
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await el.updateComplete

    if (el.messages.length <= before) {
      throw new Error('LivePanel.play: onSend did not append the new message')
    }
  },
}

/** Every prose mark and message state the panel styles, on one stage.
 *
 * This is the eyeball fixture for the visual layer: link, emphasis, ordered and
 * unordered lists, blockquote, rule, GFM table, inline code and a fenced block —
 * rendered once against the assistant's rule-gutter column and once inside the
 * accent-filled user bubble, where every mark has to invert. Plus the states
 * that are hard to catch in a normal session: a turn mid-stream, and a turn
 * that failed. Real render data, no mocks. */
const PROSE = [
  'A [link](https://example.test) sits in a sentence, with **strong** and *emphatic* runs,',
  'plus a bit of `inline_code` that should read as a chip.',
  '',
  '1. an ordered step',
  '2. a second step',
  '   - a nested aside',
  '',
  '> A quoted line, which should carry a rule in the accent hue.',
  '',
  '| face | role |',
  '| --- | --- |',
  '| prose | reading |',
  '| utility | metadata |',
  '',
  '---',
  '',
  '```ts',
  'const garden = "forking paths"',
  '```',
].join('\n')

function proseMessages(): ChatMessage[] {
  return [
    user(PROSE),
    assistant(PROSE),
    assistant('Still arriving — the margin rule should be lit.', { isStreaming: true }),
    assistant('This turn did not complete.', {
      error: 'The model stopped before finishing this turn.',
    }),
    assistant('', {
      parts: [{ type: 'tool', toolCallId: 'e' }],
      toolCalls: [
        { id: 'e', tool: 'failing_gate', status: 'error', input: { q: 'z' }, output: 'boom: gate refused' },
      ],
    }),
  ]
}

function mountProsePanel(theme: ChatTheme): ShChatPanel {
  const el = mountPanel(theme)
  el.messages = proseMessages()
  return el
}

export const ProseAndStates: Story = {
  render: () => mountProsePanel('light'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ??
      (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete

    const scope = el.querySelector('.markdown-content')
    if (!scope) throw new Error('ProseAndStates.play: no .markdown-content prose scope')
    for (const selector of ['a[href]', 'strong', 'em', 'ol > li', 'blockquote', 'table th', 'hr', 'code']) {
      if (!scope.querySelector(selector)) {
        throw new Error(`ProseAndStates.play: prose scope is missing ${selector}`)
      }
    }

    // The fenced well must stay OUTSIDE the prose scope, or the prose pre/code
    // rules reach inside it and draw a box within a box.
    if (!el.querySelector('.code-block pre > code')) {
      throw new Error('ProseAndStates.play: no fenced code well')
    }
    if (el.querySelector('.markdown-content .code-block')) {
      throw new Error('ProseAndStates.play: fenced well nested inside the prose scope')
    }

    if (!el.querySelector('.message-bubble.streaming')) {
      throw new Error('ProseAndStates.play: no streaming bubble on stage')
    }
    if (!el.querySelector('.message-error[role="alert"]')) {
      throw new Error('ProseAndStates.play: no message-error field on stage')
    }
    if (!el.querySelector('.tool-call.error .tool-call-error')) {
      throw new Error('ProseAndStates.play: no tool-call error field on stage')
    }
  },
}

/** The apparatus of the page on one stage: a turn that read and wrote (steps, "Changed in this turn"),
 * thinking, a carried window and its seam, and everything a host can stand above and below the field
 * (a notice, a question, what goes with the message, what the chat may do, the voice and the balance).
 * Real render data in the shapes the hosts send; invented names; nothing here is connected. */
function apparatusMessages(): ChatMessage[] {
  const at = Date.UTC(2026, 11, 31, 18, 4)
  return [
    { ...user('Where did we leave the transect?'), origin: 'window', createdAt: at - 86_400_000 },
    { ...assistant('At stake six, with the salinity table half filled in.'), origin: 'window', createdAt: at - 86_400_000, voice: { basis: 'source-recorded', label: 'Kimi K2.6', id: 'moonshotai/kimi-k2.6' } } as ChatMessage,
    { ...user('Fill in stakes seven to nine from the field notes, and note anything odd.'), createdAt: at },
    {
      ...assistant('Stakes seven to nine are in the table. Stake eight reads 58 ppt, which is high for its zone: I left a comment on that row rather than changing the figure.', {
        parts: [
          { type: 'reasoning', content: 'The field notes list the readings by date; the table wants them by stake.' },
          { type: 'tool', toolCallId: 'a' },
          { type: 'tool', toolCallId: 'b' },
          { type: 'tool', toolCallId: 'c' },
          { type: 'tool', toolCallId: 'd' },
          { type: 'text', content: 'Stakes seven to nine are in the table. Stake eight reads 58 ppt, which is high for its zone: I left a comment on that row rather than changing the figure.' },
        ],
        toolCalls: [
          { id: 'a', tool: 'search_documents', status: 'completed', input: { query: 'field notes stake' }, output: '2 documents' },
          { id: 'b', tool: 'read_document', status: 'completed', input: { documentId: 'field-notes', title: 'Field notes, October' }, output: '…', metadata: { truncated: true } },
          { id: 'c', tool: 'update_blocks', status: 'completed', input: { documentId: 'transect', title: 'Transect protocol', blockId: 'b7' }, output: 'ok' },
          { id: 'd', tool: 'edit_comment', status: 'completed', input: { documentId: 'transect', title: 'Transect protocol' }, output: 'ok' },
        ],
        createdAt: at + 40_000,
        voice: { basis: 'live', label: 'House', id: 'house' },
      }),
    } as ChatMessage,
    { ...user('Before that, a longer note so you have the whole picture. The October readings were taken on a falling tide, and stake eight sits in a shallow panne that holds water after the creek has drained, so its salinity climbs through the afternoon.\n\nIf the figure still looks wrong against the September sheet, say so and leave it; I would rather re-read the stake than smooth the table.'), createdAt: at + 80_000 },
    { ...assistant('Understood. I will compare against September and leave the figure as it stands.'), createdAt: at + 90_000, voice: { basis: 'live', label: 'House', id: 'house' } } as ChatMessage,
    { ...user('Good. Now delete the old draft.'), createdAt: at + 120_000 },
    {
      ...assistant('I could not delete it: this workspace lets me read the Drafts folder but not change it.', {
        parts: [
          { type: 'tool', toolCallId: 'x' },
          { type: 'text', content: 'I could not delete it: this workspace lets me read the Drafts folder but not change it.' },
        ],
        toolCalls: [
          { id: 'x', tool: 'delete_document', status: 'error', input: { documentId: 'old-draft', title: 'Old draft' }, output: 'forbidden: viewer role on folder drafts' },
        ],
        createdAt: at + 130_000,
        voice: { basis: 'live', label: 'House', id: 'house' },
      }),
    } as ChatMessage,
  ]
}

function mountApparatusPanel(theme: ChatTheme): ShChatPanel {
  const el = mountPanel(theme)
  el.messages = apparatusMessages()
  el.userLabel = 'Vera'
  el.sessionTitle = 'The transect, continued'
  el.slotSessions = ['s1', 's2', null]
  el.seam = { omittedCount: 14, originalTitle: 'The transect', pickedUpAt: '2026-12-31T18:04:00Z', voiceLabel: 'House', providerNotice: 'Continuing sends this conversation to the House voice.' }
  el.onSeamAction = () => {}
  el.formatModelAnnotation = (msg) => (msg.role === 'assistant' && msg.origin !== 'window' ? '$0.004' : null)
  el.messageActions = ['copy', 'read', 'regenerate', 'branch']
  el.onHeaderAction = () => {}
  el.onSessionAction = () => {}
  el.onChangeAction = () => {}
  el.changeTitle = (_subject, id) => (id === 'transect' ? 'Transect protocol' : null)
  el.accountNote = { label: 'Credits', value: '$4.12', tone: 'ok', action: { id: 'add', label: 'Add credits' } }
  el.onAccountAction = () => {}
  el.accessNote = { mode: 'write', label: 'Sophia can read and change this workspace', detail: 'Changes are kept in each document\'s History.' }
  el.contextItems = [{ ref: 'doc:transect', label: 'Transect protocol' }, { ref: 'sel', label: 'the selected passage' }]
  el.onContextRemove = () => {}
  el.composerNotice = { id: 'credits', tone: 'warning', title: 'Credits are running low', body: 'About ten more replies in this voice.', detail: '$4.12 left', action: { id: 'add', label: 'Add credits' }, dismiss: { id: 'dismiss', label: 'Dismiss' } }
  el.onComposerNoticeAction = () => {}
  el.promptCards = [{
    id: 'q1',
    header: 'Sophia asks',
    question: 'Which figure should stand for stake eight?',
    mode: 'collect',
    options: [
      { id: 'keep', label: 'Keep 58 ppt', description: 'As the field notes have it.' },
      { id: 'flag', label: 'Mark it for a second reading' },
    ],
  }]
  el.onPromptSubmit = () => {}
  el.draft = 'And stake ten?'
  return el
}

export const Apparatus: Story = {
  render: () => mountApparatusPanel('light'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ?? (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete
    for (const selector of ['.turn-changes .turn-change', '.seam', '.window-note', '.message.window', '.composer-notice', '.prompt-card', '.context-line .context-item', '.chat-access', '.composer-foot .account-note', '.composer-foot .model-selector-trigger', '.message-reasoning', '.tool-call.error .tool-failure-summary']) {
      if (!el.querySelector(selector)) throw new Error(`Apparatus.play: missing ${selector}`)
    }
  },
}

export const ApparatusDark: Story = {
  render: () => mountApparatusPanel('dark'),
}

/** A transcript on a stage: a long exchange with quick short turns, a pause and a new day, a turn with
 * steps and changes, and a third speaker with a long name. Invented data; nothing is connected. */
function transcriptMessages(): ChatMessage[] {
  const day1 = new Date(2026, 11, 30, 16, 40).getTime()
  const day2 = new Date(2026, 11, 31, 9, 12).getTime()
  const MIN = 60_000
  const say = (role: 'user' | 'assistant', content: string, createdAt: number, extra: Partial<ChatMessage> = {}): ChatMessage =>
    ({ ...(role === 'user' ? user(content) : assistant(content)), createdAt, ...extra })
  return [
    say('user', 'Where did we leave the transect?', day1),
    say('assistant', 'At stake six, with the salinity table half filled in. Stakes seven to nine are in the October field notes but not yet in the table.', day1 + MIN),
    say('user', 'Is six the one by the panne?', day1 + 2 * MIN),
    say('assistant', 'No, that is eight.', day1 + 2 * MIN + 20_000),
    say('user', 'Right. And nine?', day1 + 3 * MIN),
    say('assistant', 'On the creek bank, just above the cordgrass line.', day1 + 3 * MIN + 15_000),
    say('user', 'Before you fill them in, the whole picture. The October readings were taken on a falling tide, and stake eight sits in a shallow panne that holds water after the creek has drained, so its salinity climbs through the afternoon.\n\nIf the figure still looks wrong against the September sheet, say so and leave it; I would rather re-read the stake than smooth the table.', day1 + 50 * MIN),
    {
      ...assistant('Stakes seven to nine are in the table. Stake eight reads 58 ppt, which is high for its zone even allowing for the panne: I left a comment on that row and did not change the figure.', {
        parts: [
          { type: 'reasoning', content: 'The field notes list the readings by date; the table wants them by stake.' },
          { type: 'tool', toolCallId: 'a' },
          { type: 'tool', toolCallId: 'c' },
          { type: 'tool', toolCallId: 'd' },
          { type: 'text', content: 'Stakes seven to nine are in the table. Stake eight reads 58 ppt, which is high for its zone even allowing for the panne: I left a comment on that row and did not change the figure.' },
        ],
        toolCalls: [
          { id: 'a', tool: 'read_document', status: 'completed', input: { documentId: 'field-notes', title: 'Field notes, October' }, output: '…' },
          { id: 'c', tool: 'update_blocks', status: 'completed', input: { documentId: 'transect', title: 'Transect protocol', blockId: 'b7' }, output: 'ok' },
          { id: 'd', tool: 'edit_comment', status: 'completed', input: { documentId: 'transect', title: 'Transect protocol' }, output: 'ok' },
        ],
      }),
      createdAt: day1 + 51 * MIN,
      voice: { basis: 'live', label: 'House', id: 'house' },
    } as ChatMessage,
    say('assistant', 'The September sheet has the same stake at 41 ppt on a rising tide, so the two are not strictly comparable.', day1 + 52 * MIN),
    say('user', 'Good morning. Does the ledger agree with the table now?', day2),
    say('assistant', 'Seven and nine agree. Eight is entered in the ledger as 58 ppt with a query against it, in the same hand as the field notes.', day2 + MIN, { speaker: 'Contadora of the Salt Marsh Ledgers' }),
    say('assistant', 'Then the table and the ledger say the same thing, and the open question is the stake itself.', day2 + 2 * MIN),
    say('user', 'I will re-read it at low water on Saturday.', day2 + 3 * MIN),
  ]
}

function mountTranscriptPanel(theme: ChatTheme, waiting = false): ShChatPanel {
  const el = mountPanel(theme)
  const messages = transcriptMessages()
  el.messages = waiting
    ? [...messages, { ...assistant(''), parts: [], content: '', isStreaming: true, createdAt: messages[messages.length - 1]!.createdAt + 30_000 }]
    : messages
  el.streaming = waiting
  el.sessionTitle = 'The transect, continued'
  el.slotSessions = ['s1', null, null]
  el.userLabel = 'Vera'
  el.formatModelAnnotation = () => null
  el.messageActions = ['copy', 'read', 'regenerate', 'branch']
  el.onHeaderAction = () => {}
  el.onChangeAction = () => {}
  el.changeTitle = (_subject, id) => (id === 'transect' ? 'Transect protocol' : null)
  return el
}

export const Transcript: Story = {
  render: () => mountTranscriptPanel('light'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ?? (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete
    const names = Array.from(el.querySelectorAll('.message .message-author')).map(node => node.textContent?.trim())
    for (const name of ['Vera', 'Sophia', 'Contadora of the Salt Marsh Ledgers']) {
      if (!names.includes(name)) throw new Error(`Transcript.play: no turn headed ${name}`)
    }
    if (el.querySelectorAll('.message[data-pause]').length !== 3) throw new Error('Transcript.play: expected the opening, one pause and one new day')
  },
}

export const TranscriptDark: Story = { render: () => mountTranscriptPanel('dark') }
export const TranscriptWaiting: Story = { render: () => mountTranscriptPanel('light', true) }
export const TranscriptWaitingDark: Story = { render: () => mountTranscriptPanel('dark', true) }

/** Steps as stage directions, in every state a step can be in. Invented data; nothing is connected. */
function stepsMessages(): ChatMessage[] {
  const t0 = new Date(2026, 11, 31, 10, 2).getTime()
  const tool = (id: string) => ({ type: 'tool' as const, toolCallId: id })
  const turn = (id: string, createdAt: number, text: string, before: MessagePart[], toolCalls: ChatMessage['toolCalls'], after: MessagePart[] = []): ChatMessage => ({
    ...assistant(text, { parts: [...before, { type: 'text', content: text }, ...after], toolCalls }),
    id, createdAt, voice: { basis: 'live', label: 'House', id: 'house' },
  } as ChatMessage)
  return [
    { ...user('Fill in stakes seven to nine from the October notes.'), createdAt: t0 },
    turn('s1', t0 + 60_000, 'Stakes seven to nine are in the table.', [
      { type: 'reasoning', content: 'The field notes list the readings by date; the table wants them by stake.' },
      tool('a'), tool('b'),
    ], [
      { id: 'a', tool: 'read_document', status: 'completed', input: { documentId: 'transect' }, output: '{"title":"Transect protocol","blocks":12}' },
      { id: 'b', tool: 'update_blocks', status: 'completed', input: { documentId: 'transect', edits: [{ blockId: 'b7', text: '31 ppt' }, { blockId: 'b8', text: '58 ppt' }] }, output: 'ok' },
    ]),
    { ...user('Check it against the other sheets, and clear out the old drafts.'), createdAt: t0 + 3 * 60_000 },
    turn('s2', t0 + 4 * 60_000, 'The September and August sheets agree with the table. I could not find the July sheet, and I was not allowed to delete the drafts: this workspace lets me read the Drafts folder but not change it.', [
      tool('c'), tool('d'), tool('e'), tool('f'), tool('g'), tool('h'),
    ], [
      { id: 'c', tool: 'search_documents', status: 'completed', input: { query: 'salinity sheet' }, output: '[]' },
      { id: 'd', tool: 'read_document', status: 'completed', input: { documentId: 'sept' }, output: '…' },
      { id: 'e', tool: 'read_document', status: 'completed', input: { documentId: 'aug' }, output: '…' },
      { id: 'f', tool: 'read_document', status: 'error', input: { documentId: 'july' }, output: 'document not found: july' },
      { id: 'g', tool: 'tide_table_lookup', status: 'completed', input: { station: 'creek mouth' }, output: 'low water 14:20' },
      { id: 'h', tool: 'delete_document', status: 'error', input: { documentId: 'draft-1', title: 'Draft: winter plan' }, output: 'refused: the Drafts folder is read-only here' },
    ]),
    { ...user('Then leave a note on stake eight and look at the creek page.'), createdAt: t0 + 6 * 60_000 },
    {
      ...assistant('', {
        parts: [tool('i'), tool('j')],
        toolCalls: [
          { id: 'i', tool: 'edit_comment', status: 'pending', input: { documentId: 'transect' }, output: null },
          { id: 'j', tool: 'read_document', status: 'running', input: { documentId: 'creek', title: 'Creek food web' }, output: null },
        ],
      }),
      id: 's3', content: '', isStreaming: true, createdAt: t0 + 7 * 60_000,
    } as ChatMessage,
  ]
}

function mountStepsPanel(theme: ChatTheme, locale: 'en' | 'ja' = 'en'): ShChatPanel {
  const el = mountPanel(theme)
  localeSource.set(locale)
  el.messages = stepsMessages()
  el.streaming = true
  el.sessionTitle = 'The transect, continued'
  el.slotSessions = ['s1', null, null]
  el.userLabel = 'Vera'
  el.formatModelAnnotation = () => null
  el.messageActions = ['copy', 'read', 'regenerate', 'branch']
  el.onHeaderAction = () => {}
  el.onChangeAction = () => {}
  el.changeTitle = (_subject, id) => ({ transect: 'Transect protocol', sept: 'Salinity, September', aug: 'Salinity, August' } as Record<string, string>)[id] ?? null
  return el
}

export const Steps: Story = {
  render: () => mountStepsPanel('light'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ?? (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete
    const lines = Array.from(el.querySelectorAll('.step-sentence')).map(node => node.textContent)
    const want = [
      'thought, read Transect protocol, edited two blocks',
      'searched for “salinity sheet”, read two pages, could not read a page, used tide_table_lookup, was not allowed to delete Draft: winter plan',
      'waiting to comment on Transect protocol, reading Creek food web…',
    ]
    if (JSON.stringify(lines) !== JSON.stringify(want)) throw new Error(`Steps.play: the lines read ${JSON.stringify(lines)}`)
  },
}
export const StepsDark: Story = { render: () => mountStepsPanel('dark') }
export const StepsJa: Story = { render: () => mountStepsPanel('light', 'ja') }
export const StepsJaDark: Story = { render: () => mountStepsPanel('dark', 'ja') }

export const ProseAndStatesDark: Story = {
  render: () => mountProsePanel('dark'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ??
      (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete
    if (el.dataset.theme !== 'dark') {
      throw new Error(`ProseAndStatesDark.play: expected data-theme="dark", got ${el.dataset.theme}`)
    }
  },
}

export const DarkPanel: Story = {
  render: () => mountPanel('dark'),
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const el = (canvasElement.querySelector('sh-chat-panel') ??
      (canvasElement as unknown)) as ShChatPanel
    await el.updateComplete
    if (el.dataset.theme !== 'dark') {
      throw new Error(`DarkPanel.play: expected data-theme="dark", got ${el.dataset.theme}`)
    }
  },
}
