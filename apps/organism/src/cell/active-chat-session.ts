import type { ChatService } from '@shrubbery/runtime'

/** gardend returns a specific 503 with Retry-After: 2 while the local agent starts.
 * Only that refusal is safe to retry. A transport error may follow a successful create. */
export async function startLocalChatSession(
  service: ChatService,
  options: { readonly graphId: string; readonly title?: string | null },
  stillWanted: () => boolean,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await ensureActiveChatSession(service, options)
    } catch (error) {
      const refusal = error as { status?: number; code?: string } | null
      if (attempt >= 3 || refusal?.status !== 503 || refusal.code !== 'service_not_ready' || !stillWanted()) throw error
      await new Promise(resolve => setTimeout(resolve, 2000))
      if (!stillWanted()) throw error
    }
  }
}

/** Reuse the active local chat slot across shell reloads; mint only when absent. */
export async function ensureActiveChatSession(
  service: ChatService,
  options: { readonly graphId: string; readonly title?: string | null },
): Promise<string> {
  const slot = service.activeSlot
  const slotted = service.slotSessions()[slot]
  if (slotted) {
    const sessions = await service.listSessions()
    if (sessions.some(session => session.id === slotted)) return slotted
    service.bindSlotSession(slot, null)
  }
  // No title of its own: a conversation is named by what is said in it.
  const session = await service.createSession({
    title: options.title ?? null,
    graphId: options.graphId,
  })
  service.bindSlotSession(slot, session.id)
  return session.id
}
