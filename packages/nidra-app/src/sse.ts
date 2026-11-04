/**
 * The engine's answer stream: Server-Sent Events from `POST /api/chat/completions`.
 *
 * The parser is incremental and byte-boundary safe: chunks may split a line, a field, or a multi-byte
 * character anywhere (the decoder is the caller's TextDecoder in stream mode). Comment lines (`: ping`)
 * are dropped; `data:` lines of one event are joined with "\n"; a blank line ends the event.
 */

export interface SseParser {
  /** Feed decoded text. */
  push(text: string): void
  /** The stream ended: flush an event the server did not close with a blank line. */
  end(): void
}

export function createSseParser(onData: (data: string) => void): SseParser {
  let buffer = ''
  let data: string[] = []
  let sawData = false

  const dispatch = () => {
    if (sawData) onData(data.join('\n'))
    data = []
    sawData = false
  }

  const line = (raw: string) => {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (text === '') {
      dispatch()
      return
    }
    if (text.startsWith(':')) return
    const colon = text.indexOf(':')
    const field = colon === -1 ? text : text.slice(0, colon)
    let value = colon === -1 ? '' : text.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') {
      data.push(value)
      sawData = true
    }
    // `event`, `id` and `retry` carry nothing the engine uses.
  }

  return {
    push(text) {
      buffer += text
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        line(buffer.slice(0, newline))
        buffer = buffer.slice(newline + 1)
        newline = buffer.indexOf('\n')
      }
    },
    end() {
      if (buffer) {
        line(buffer)
        buffer = ''
      }
      dispatch()
    },
  }
}

/** One step of the agent, as the engine reports it. */
export interface StepEvent {
  readonly type: 'step'
  readonly phase: 'start' | 'end'
  readonly node: string
  readonly label: string
  readonly thought: string | null
}

/** The engine's answer (`result.answer`). */
export interface ChatAnswer {
  readonly response: string
  readonly sql_code: string
  readonly sql_columns?: readonly string[]
  readonly custom_analyses_used?: readonly unknown[]
  /** An array of JSON strings, each an array of row objects. */
  readonly sql_response_from_db?: unknown
  readonly thoughts?: string
}

export interface ResultEvent {
  readonly type: 'result'
  readonly answer: ChatAnswer
}

export interface ErrorEvent {
  readonly type: 'error'
  readonly message: string
}

export type ChatEvent = StepEvent | ResultEvent | ErrorEvent | { readonly type: 'done' }

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** One `data:` payload → an event, or null for anything this page does not draw. */
export function parseChatEvent(data: string): ChatEvent | null {
  const text = data.trim()
  if (text === '[DONE]') return { type: 'done' }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const event = value as Record<string, unknown>
  if (event.type === 'step') {
    const node = str(event.node) ?? 'step'
    return {
      type: 'step',
      phase: event.phase === 'end' ? 'end' : 'start',
      node,
      label: str(event.label) ?? node.replace(/_/g, ' '),
      thought: str(event.thought),
    }
  }
  if (event.type === 'result') {
    const answer = (event.answer && typeof event.answer === 'object' ? event.answer : {}) as Record<string, unknown>
    return {
      type: 'result',
      answer: {
        ...answer,
        response: typeof answer.response === 'string' ? answer.response : '',
        sql_code: typeof answer.sql_code === 'string' ? answer.sql_code : '',
      } as ChatAnswer,
    }
  }
  if (event.type === 'error') {
    const detail = event.detail && typeof event.detail === 'object' ? (event.detail as Record<string, unknown>) : null
    const message = str(event.message) ?? str(event.error) ?? str(event.detail) ?? str(detail?.message) ?? 'The engine could not answer.'
    return { type: 'error', message }
  }
  return null
}

/** A step as the page draws it: one row per run of a node (a node can run twice, e.g. a retry). */
export interface StepView {
  readonly node: string
  readonly label: string
  readonly state: 'running' | 'done'
  readonly thought: string | null
  readonly startedAt: number
  readonly endedAt: number | null
}

export function applyStep(steps: readonly StepView[], event: StepEvent, now: number): StepView[] {
  const next = [...steps]
  let index = -1
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i].node === event.node && next[i].state === 'running') {
      index = i
      break
    }
  }
  if (event.phase === 'start') {
    if (index === -1) next.push({ node: event.node, label: event.label, state: 'running', thought: null, startedAt: now, endedAt: null })
    return next
  }
  if (index === -1) {
    next.push({ node: event.node, label: event.label, state: 'done', thought: event.thought, startedAt: now, endedAt: now })
    return next
  }
  next[index] = { ...next[index], state: 'done', thought: event.thought ?? next[index].thought, endedAt: now }
  return next
}

/** Read a fetch body as SSE and hand each event over until `[DONE]`, the end, or an abort. */
export async function readChatStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let done = false
  const parser = createSseParser(data => {
    const event = parseChatEvent(data)
    if (!event) return
    if (event.type === 'done') done = true
    onEvent(event)
  })
  try {
    while (!done) {
      const chunk = await reader.read()
      if (chunk.done) break
      parser.push(decoder.decode(chunk.value, { stream: true }))
    }
    if (!done) {
      parser.push(decoder.decode())
      parser.end()
    }
  } finally {
    if (done) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/** The engine reports "LLM failed to produce a response." as a result when every model call failed. */
export const MODEL_FAILED = 'The model did not answer: every call to it failed (a refused key, an exhausted balance, or a model the endpoint does not serve). Check Settings, or ask again in a minute.'

/** Why a result is not an answer, or null when it is one. */
export function resultFailure(answer: Pick<ChatAnswer, 'response' | 'sql_code'>): string | null {
  return /^LLM failed to produce a response/.test(answer.response.trim()) && !answer.sql_code.trim() ? MODEL_FAILED : null
}
