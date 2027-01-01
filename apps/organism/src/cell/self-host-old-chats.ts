/**
 * The conversations of the old Garden desktop app, which the engine reads from where that app left them
 * (`GET /me/conversations`) and gives to the owner's key alone. They show in the chat history as imported ones.
 */
import { ArchiveRequestError, createConversationArchive, type ConversationArchive } from '@shrubbery/runtime'
import type { SelfHostSession } from './self-host.js'

export function selfHostOldChats(session: Pick<SelfHostSession, 'origin' | 'token' | 'visitor'> | null, fetchImpl?: typeof fetch): ConversationArchive | undefined {
  const token = session?.token
  if (!session || !token || session.visitor) return undefined
  const archive = createConversationArchive({ gatewayBaseUrl: session.origin, userId: () => 'owner', token: () => token, fetchImpl })
  return {
    ...archive,
    // To anyone but the owner, and on an engine that has none, there are no such chats: nothing to say, no error.
    list: after => archive.list(after).catch((error: unknown) => {
      if (error instanceof ArchiveRequestError && (error.status === 403 || error.status === 404)) return { items: [], nextCursor: null }
      throw error
    }),
  }
}
