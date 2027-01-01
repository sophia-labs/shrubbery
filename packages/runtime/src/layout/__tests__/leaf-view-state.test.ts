import { describe, expect, it } from 'vitest'
import {
  captureLeafViewState,
  createWebLeafViewStateStore,
  hydrateLeafView,
  MAX_LEAF_VIEW_STATE_BYTES,
} from '../leaf-view-state.js'
import type { FaceView } from '../types.js'

function view(state: unknown) {
  const given: unknown[] = []
  const faceView: FaceView = {
    focus: () => false,
    blur() {},
    resize() {},
    serialize: () => ({ schemaVersion: 1, faceId: 'f', resource: { kind: 'iri', iri: 'urn:x' } }),
    serializeViewState: () => state,
    hydrateViewState: (value, info) => void given.push([value, info.sameSubject]),
    dispose() {},
  }
  return { faceView, given }
}

/** Capturing warns on the console; collect what it said instead of printing it. */
function warnings<T>(action: () => T): { readonly result: T; readonly said: string[] } {
  const original = console.warn
  const said: string[] = []
  console.warn = (...parts: unknown[]) => void said.push(parts.join(' '))
  try {
    return { result: action(), said }
  } finally {
    console.warn = original
  }
}

describe('leaf view state', () => {
  it('goes round through session storage', () => {
    const store = createWebLeafViewStateStore(() => sessionStorage)
    const record = captureLeafViewState(view({ olderId: 's1', split: true }).faceView, 'f', 'a')!
    store.write('layout/leaf', record)
    const { faceView, given } = view(null)
    const read = store.read('layout/leaf')
    hydrateLeafView(faceView, read, 'f', 'a')
    hydrateLeafView(faceView, read, 'f', 'b')
    hydrateLeafView(faceView, read, 'another-face', 'a')
    expect(given).toEqual([[{ olderId: 's1', split: true }, true], [{ olderId: 's1', split: true }, false]])
    store.remove('layout/leaf')
    expect(store.read('layout/leaf')).toBeNull()
  })

  it('reads damaged storage as nothing', () => {
    const store = createWebLeafViewStateStore(() => sessionStorage, 'p:')
    for (const text of ['{', 'null', '{"faceId":1}']) {
      sessionStorage.setItem('p:k', text)
      expect(store.read('k')).toBeNull()
    }
  })

  it('keeps nothing, and breaks nothing, where storage is forbidden', () => {
    // A browser that forbids storage throws when `sessionStorage` is named, before anything is asked of it.
    const store = createWebLeafViewStateStore(() => { throw new DOMException('denied', 'SecurityError') })
    store.write('k', { faceId: 'f', subjectKey: 'a', state: 1 })
    store.remove('k')
    expect(store.read('k')).toBeNull()
  })

  it('drops what is too large, or not plain JSON, with one warning', () => {
    const quotes = 2
    const fits = 'x'.repeat(MAX_LEAF_VIEW_STATE_BYTES - quotes)
    expect(captureLeafViewState(view(fits).faceView, 'f', 'a')?.state).toBe(fits)
    for (const state of [`${fits}x`, 'é'.repeat(MAX_LEAF_VIEW_STATE_BYTES / 2), { when: new Date(0) }, () => 1]) {
      const { result, said } = warnings(() => captureLeafViewState(view(state).faceView, 'f', 'a'))
      expect(result).toBeNull()
      expect(said).toHaveLength(1)
    }
    expect(warnings(() => captureLeafViewState(view(undefined).faceView, 'f', 'a'))).toEqual({ result: null, said: [] })
  })
})
