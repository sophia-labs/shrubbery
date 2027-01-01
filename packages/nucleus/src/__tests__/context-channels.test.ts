/**
 * context-channels.test.ts: the channel semantics a follower relies on. Equal
 * values are not news, a transaction is heard once, a throwing listener stops
 * nobody, a write from a listener takes a further round, and suffixed channels
 * stand alone.
 */
import { describe, expect, it } from 'vitest'
import { createContextChannels, resourceForChannel } from '../context-channels.js'
import type { SelectedObject } from '../selection.js'

const doc = (documentId: string) => ({ kind: 'document', graphId: 'g', documentId }) as const

describe('createContextChannels', () => {
  it('holds null until written, then the value written', () => {
    const context = createContextChannels()
    expect(context.get('active-document')).toBeNull()
    context.set('active-document', doc('a'))
    expect(context.get('active-document')).toEqual(doc('a'))
  })

  it('treats a structurally equal new object as no news', () => {
    const context = createContextChannels()
    const heard: (SelectedObject | null)[] = []
    context.subscribe('selection', (value) => heard.push(value))
    context.set('selection', { kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b', path: [1, { at: 2 }] })
    context.set('selection', { kind: 'block', blockId: 'b', documentId: 'd', graphId: 'g', path: [1, { at: 2 }], label: undefined })
    expect(heard).toHaveLength(1)
    context.set('selection', { kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b', path: [1, { at: 3 }] })
    context.set('selection', null)
    context.set('selection', null)
    expect(heard).toHaveLength(3)
    expect(heard[2]).toBeNull()
  })

  it('tells listeners once, after the transaction, with get current inside', () => {
    const context = createContextChannels()
    const heard: unknown[] = []
    context.subscribe('active-document', (value) => heard.push(value))
    const returned = context.transact(() => {
      context.set('active-document', doc('a'))
      expect(context.get('active-document')).toEqual(doc('a'))
      context.set('active-document', null)
      context.set('active-document', doc('b'))
      expect(heard).toEqual([])
      return 'done'
    })
    expect(returned).toBe('done')
    expect(heard).toEqual([doc('b')])
  })

  it('says nothing when a transaction ends where it began', () => {
    const context = createContextChannels()
    context.set('active-document', doc('a'))
    const heard: unknown[] = []
    context.subscribe('active-document', (value) => heard.push(value))
    context.transact(() => {
      context.set('active-document', null)
      context.set('active-document', doc('a'))
    })
    expect(heard).toEqual([])
  })

  it('delivers nested transactions only after the outermost one', () => {
    const context = createContextChannels()
    const heard: unknown[] = []
    context.subscribe('active-document', (value) => heard.push(value))
    context.transact(() => {
      context.transact(() => context.set('active-document', doc('a')))
      expect(heard).toEqual([])
      context.set('active-document', doc('b'))
    })
    expect(heard).toEqual([doc('b')])
  })

  it('still tells listeners what changed when the transaction throws', () => {
    const context = createContextChannels()
    const heard: unknown[] = []
    context.subscribe('active-document', (value) => heard.push(value))
    expect(() => context.transact(() => {
      context.set('active-document', doc('a'))
      throw new Error('opener failed')
    })).toThrow('opener failed')
    expect(heard).toEqual([doc('a')])
    context.set('active-document', doc('b'))
    expect(heard).toEqual([doc('a'), doc('b')])
  })

  it('refuses an async transaction at the type level', () => {
    const context = createContextChannels()
    // @ts-expect-error transact is synchronous
    context.transact(async () => {})
  })

  it('reports a throwing listener and still calls the others', () => {
    const reports: unknown[][] = []
    const context = createContextChannels((...report) => reports.push(report))
    const heard: unknown[] = []
    context.subscribe('active-document', () => {
      throw new Error('broken follower')
    })
    context.subscribe('active-document', (value) => heard.push(value))
    context.set('active-document', doc('a'))
    expect(heard).toEqual([doc('a')])
    expect(reports).toEqual([[expect.stringContaining('active-document'), new Error('broken follower')]])
  })

  it('delivers a write made by a listener in a following round', () => {
    const context = createContextChannels()
    const order: string[] = []
    context.subscribe('active-document', (value) => {
      order.push(`first ${value?.documentId}`)
      if (value?.documentId === 'a') {
        context.set('active-document', doc('b'))
        order.push('set returned')
      }
    })
    context.subscribe('active-document', (value) => order.push(`second ${value?.documentId}`))
    context.set('active-document', doc('a'))
    expect(order).toEqual(['first a', 'set returned', 'second a', 'first b', 'second b'])
  })

  it('stops after 20 rounds with an error naming the channel, and keeps working', () => {
    const context = createContextChannels()
    let calls = 0
    const stop = context.subscribe('active-document/left', () => {
      calls += 1
      context.set('active-document/left', doc(`d${calls}`))
    })
    expect(() => context.set('active-document/left', doc('start'))).toThrow(/"active-document\/left".*20 rounds/)
    expect(calls).toBe(20)
    stop()
    const heard: unknown[] = []
    context.subscribe('active-document/left', (value) => heard.push(value))
    context.set('active-document/left', doc('after'))
    expect(heard).toEqual([doc('after')])
  })

  it('keeps a suffixed channel independent of the bare one', () => {
    const context = createContextChannels()
    const bare: unknown[] = []
    const left: unknown[] = []
    context.subscribe('active-document', (value) => bare.push(value))
    context.subscribe('active-document/left', (value) => left.push(value))
    context.set('active-document/left', doc('a'))
    expect(context.get('active-document')).toBeNull()
    context.set('active-document', doc('b'))
    expect(context.get('active-document/left')).toEqual(doc('a'))
    expect(bare).toEqual([doc('b')])
    expect(left).toEqual([doc('a')])
  })

  it('stops calling a disposed listener, even one disposed during the round', () => {
    const context = createContextChannels()
    const heard: string[] = []
    let stopSecond = () => {}
    const stopFirst = context.subscribe('active-document', () => {
      heard.push('first')
      stopSecond()
    })
    stopSecond = context.subscribe('active-document', () => heard.push('second'))
    context.set('active-document', doc('a'))
    stopFirst()
    context.set('active-document', doc('b'))
    expect(heard).toEqual(['first'])
  })
})

describe('resourceForChannel', () => {
  it('names the active document, on the bare channel and a suffixed one', () => {
    expect(resourceForChannel('active-document', doc('a'))).toEqual(doc('a'))
    expect(resourceForChannel('active-document/left', { ...doc('a'), title: 'A' })).toEqual(doc('a'))
  })

  it('maps a selected document or graph, keeping only the locator fields', () => {
    expect(resourceForChannel('selection', { ...doc('a'), title: 'A' })).toEqual(doc('a'))
    expect(resourceForChannel('selection', { kind: 'graph', graphId: 'g', label: 'G' })).toEqual({ kind: 'graph', graphId: 'g' })
  })

  it('maps a selected file or tag', () => {
    expect(resourceForChannel('selection', { kind: 'artifact', graphId: 'g', artifactId: 'zot-1', title: 'T' }))
      .toEqual({ kind: 'artifact', graphId: 'g', artifactId: 'zot-1' })
    expect(resourceForChannel('selection', { kind: 'tag', graphId: 'g', tagName: 'marsh', id: 'n1' }))
      .toEqual({ kind: 'tag', graphId: 'g', tagName: 'marsh' })
    expect(resourceForChannel('selection', { kind: 'wire', graphId: 'g', wireId: 'w1', predicate: 'supports' }))
      .toEqual({ kind: 'wire', graphId: 'g', wireId: 'w1' })
    expect(resourceForChannel('selection', { kind: 'comment', graphId: 'g', documentId: 'd', commentId: 'c1', blockId: 'b' }))
      .toEqual({ kind: 'comment', graphId: 'g', documentId: 'd', commentId: 'c1' })
    expect(resourceForChannel('selection', { kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b', label: 'A paragraph' }))
      .toEqual({ kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b' })
    expect(resourceForChannel('selection', { kind: 'folder', graphId: 'g', folderId: 'f', label: 'Field notes', parentId: null }))
      .toEqual({ kind: 'folder', graphId: 'g', folderId: 'f' })
  })

  it('gives null for nothing, for the wrong kind and for a thing no locator names', () => {
    expect(resourceForChannel('active-document', null)).toBeNull()
    expect(resourceForChannel('active-document', { kind: 'graph', graphId: 'g' })).toBeNull()
    expect(resourceForChannel('active-block', { kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b' })).toBeNull()
    expect(resourceForChannel('selection', { kind: 'comment', commentId: 'c' })).toBeNull()
    expect(resourceForChannel('selection', { kind: 'block', graphId: 'g', blockId: 'b' })).toBeNull()
    expect(resourceForChannel('selection', { kind: 'run', graphId: 'g' })).toBeNull()

    expect(resourceForChannel('selection', { kind: 'document', graphId: 'g', documentId: '' })).toBeNull()
  })
})
