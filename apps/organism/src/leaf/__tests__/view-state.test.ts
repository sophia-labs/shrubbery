import { beforeEach, describe, expect, it } from 'vitest'
import { leafAddress } from '../address.js'
import { createAddressViewStateStore, MAX_ADDRESSED_STATE } from '../view-state.js'

const START = '/leaf.html?face=x&resource=iri&iri=urn%3Aa'

function open(overflows: boolean[] = []) {
  const address = leafAddress(new URL(window.location.href))
  if (address.kind !== 'leaf') throw new Error(`not a leaf: ${address.kind}`)
  return createAddressViewStateStore({
    faceId: 'x',
    initial: address.viewState,
    location: window.location,
    history: window.history,
    storage: () => window.sessionStorage,
    onOverflow: (overflow) => overflows.push(overflow),
  })
}

describe('view state in the address', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState(null, '', START)
  })

  it('returns after a reload, and leaves the rest of the address alone', () => {
    const record = { faceId: 'x', subjectKey: 'k', state: { olderId: 'v1' } }
    open().write('page/leaf', record)
    expect(window.location.search).toMatch(/^\?face=x&resource=iri&iri=urn%3Aa&state=[\w-]+$/)
    expect(open().read('page/leaf')).toEqual(record)
  })

  it('keeps a long one in the tab, says so, and returns it too', () => {
    const overflows: boolean[] = []
    const record = { faceId: 'x', subjectKey: 'k', state: 'a'.repeat(MAX_ADDRESSED_STATE) }
    const store = open(overflows)
    store.write('page/leaf', record)
    expect(window.location.search).not.toContain('state=')
    expect(open().read('page/leaf')).toEqual(record)
    store.write('page/leaf', { ...record, state: 'short' })
    expect(open().read('page/leaf')).toMatchObject({ state: 'short' })
    expect(window.sessionStorage.length).toBe(0)
    expect(overflows).toEqual([true, false])
  })

  it('forgets', () => {
    const store = open()
    store.write('page/leaf', { faceId: 'x', subjectKey: 'k', state: 1 })
    store.remove('page/leaf')
    expect(window.location.search).not.toContain('state=')
    expect(store.read('page/leaf')).toBeNull()
  })
})
