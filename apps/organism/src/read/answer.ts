/** A tool's answer, as the object it is. */
interface ToolAnswer {
  readonly isError?: boolean
  readonly structuredContent?: unknown
  readonly content?: readonly { readonly type?: string; readonly text?: string }[]
}

export function answerOf(tool: string, raw: unknown): Record<string, unknown> {
  const answer = raw as ToolAnswer | null
  const text = answer?.content?.find((item) => item.type === 'text')?.text
  if (answer?.isError) throw new Error(text || `${tool} was refused`)
  if (answer?.structuredContent && typeof answer.structuredContent === 'object') return answer.structuredContent as Record<string, unknown>
  try { return text ? JSON.parse(text) as Record<string, unknown> : {} } catch { return {} }
}
