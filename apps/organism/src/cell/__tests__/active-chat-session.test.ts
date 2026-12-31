import { describe, expect, it, vi } from 'vitest'
import type { ChatService } from '@shrubbery/runtime'
import { ensureActiveChatSession, startLocalChatSession } from '../active-chat-session.js'

function service(slotted: string | null, listed: string[]): ChatService {
  return {
    activeSlot: 0,
    slotSessions: () => [slotted, null, null],
    listSessions: vi.fn(async () => listed.map(id => ({
      id, title: null, created_at: '', updated_at: '',
    }))),
    createSession: vi.fn(async () => ({
      id: 'c2chat-new', title: null, created_at: '', updated_at: '',
    })),
    bindSlotSession: vi.fn(),
  } as unknown as ChatService
}

describe('ensureActiveChatSession', () => {
  it('respects the local readiness delay, binding only the accepted chat', async () => {
    vi.useFakeTimers()
    try {
      const value = service(null, [])
      vi.mocked(value.createSession).mockRejectedValueOnce({ status: 503, code: 'service_not_ready' })
      const session = startLocalChatSession(value, { graphId: 'g' }, () => true)
      await vi.advanceTimersByTimeAsync(1999)
      expect(value.createSession).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      expect(await session).toBe('c2chat-new')
      expect(value.createSession).toHaveBeenCalledTimes(2)
      expect(value.bindSlotSession).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })

  it('does not replay an ambiguous failure or a session for a previous workspace', async () => {
    for (const error of [new Error('network loss'), { status: 503, code: 'unavailable' }, { status: 503, code: 'service_not_ready' }]) {
      const value = service(null, [])
      vi.mocked(value.createSession).mockRejectedValueOnce(error)
      await expect(startLocalChatSession(value, { graphId: 'g' }, () => !('code' in error && error.code === 'service_not_ready')))
        .rejects.toBe(error)
      expect(value.createSession).toHaveBeenCalledOnce()
    }
  })

  it('reuses a valid active slot without minting another descriptor', async () => {
    const value = service('c2chat-existing', ['c2chat-existing'])
    await expect(ensureActiveChatSession(value, { graphId: 'sophia-cluster' }))
      .resolves.toBe('c2chat-existing')
    expect(value.createSession).not.toHaveBeenCalled()
    expect(value.bindSlotSession).not.toHaveBeenCalled()
  })

  it('replaces an absent or stale slot with one new local descriptor', async () => {
    const value = service('c2chat-stale', [])
    await expect(ensureActiveChatSession(value, { graphId: 'sophia-cluster' }))
      .resolves.toBe('c2chat-new')
    expect(value.createSession).toHaveBeenCalledOnce()
    expect(value.bindSlotSession).toHaveBeenNthCalledWith(1, 0, null)
    expect(value.bindSlotSession).toHaveBeenNthCalledWith(2, 0, 'c2chat-new')
  })
})
