/**
 * What goes with a message, what the person leaves out of it, and a conversation named by its first words
 * (NO MOCKS: the real store over the real local service, given the context a ride service would carry).
 */
import { describe, expect, it } from 'vitest'

import { OMIT_PASSAGES, withoutOmittedRefs, type ChatService, type ChatTurnOptions } from '../../chat-services/chat-service.js'
import { makeLocalChatService } from '../../chat-services/local-chat-service.js'
import { createChatServiceStore } from '../chat-service-store.js'

const until = async (done: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !done(); i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('left-out context', () => {
  it('takes a document’s passages with it, and every passage for the passage mark', () => {
    const refs = ['a', 'a#1', 'b', 'b#2']
    expect(withoutOmittedRefs(refs, ['a'])).toEqual(['b', 'b#2'])
    expect(withoutOmittedRefs(refs, [OMIT_PASSAGES])).toEqual(['a', 'b'])
  })

  it('is left out of one message only', async () => {
    const local = makeLocalChatService()
    const sent: (ChatTurnOptions | undefined)[] = []
    const service: ChatService = Object.assign(Object.create(local) as ChatService, {
      contextRefs: () => ['doc-a', 'doc-a#b1', 'doc-b'],
      startTurn: (id: string, text: string, options?: ChatTurnOptions) => {
        sent.push(options)
        return local.startTurn(id, text)
      },
    })
    const session = await service.createSession({ title: 'organism-chat' })
    const store = createChatServiceStore(service)
    store.setSession(session.id)
    await until(() => store.getState().conversationState === 'ready')

    store.omitContext('doc-a')
    expect(store.turnContext()).toEqual({ refs: ['doc-b'], omitted: 2 })
    store.send('What next in [[Transect protocol]]?')
    await until(() => sent.length === 1 && !store.getState().streaming)
    expect(sent[0]).toEqual({ omitContextRefs: ['doc-a'] })
    expect(store.turnContext().omitted).toBe(0)
    expect(store.getState().sessionTitle).toBe('What next in Transect protocol?')
    store.dispose()
  })

  it('says nothing for a service that sends the words alone', async () => {
    const service = makeLocalChatService()
    const session = await service.createSession({})
    const store = createChatServiceStore(service)
    store.setSession(session.id)
    expect(store.turnContext()).toEqual({ refs: [], omitted: 0 })
    store.dispose()
  })
})
