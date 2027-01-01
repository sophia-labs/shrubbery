/**
 * leaf-view-state.ts: how a leaf is being looked at (a chosen version, a scroll
 * position), kept across a remount or a reload. It belongs to one person's
 * session and never enters a `LayoutDocument`: scrolling must not change a
 * shared arrangement.
 */
import { isPlainJsonValue } from '@shrubbery/nucleus/layout'
import type { FaceView } from './types.js'

export interface LeafViewStateRecord {
  readonly faceId: string
  /** `locatorKey` of the subject the state was taken over. */
  readonly subjectKey: string
  readonly state: unknown
}

/** Keyed by `${layoutId}/${leafId}`. */
export interface LeafViewStateStore {
  read(key: string): LeafViewStateRecord | null
  write(key: string, record: LeafViewStateRecord): void
  remove(key: string): void
}

export const MAX_LEAF_VIEW_STATE_BYTES = 16 * 1024

export function createMemoryLeafViewStateStore(): LeafViewStateStore {
  const records = new Map<string, LeafViewStateRecord>()
  return {
    read: (key) => records.get(key) ?? null,
    write: (key, record) => void records.set(key, record),
    remove: (key) => void records.delete(key),
  }
}

/** Over `sessionStorage`. Storage that is full or forbidden, even to name, costs the state and never the leaf. */
export function createWebLeafViewStateStore(storage: () => Storage, prefix = 'shrubbery.leaf-view-state:'): LeafViewStateStore {
  const attempt = <T>(action: () => T, otherwise: T): T => {
    try {
      return action()
    } catch {
      return otherwise
    }
  }
  return {
    read: (key) => attempt(() => leafViewStateRecord(JSON.parse(storage().getItem(prefix + key) ?? 'null')), null),
    write: (key, record) => attempt(() => storage().setItem(prefix + key, JSON.stringify(record)), undefined),
    remove: (key) => attempt(() => storage().removeItem(prefix + key), undefined),
  }
}

/** What a store read back, or null when it is not a record. */
export function leafViewStateRecord(value: unknown): LeafViewStateRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const { faceId, subjectKey, state } = value as Partial<LeafViewStateRecord>
  if (typeof faceId !== 'string' || typeof subjectKey !== 'string' || !isPlainJsonValue(state)) return null
  return { faceId, subjectKey, state }
}

/** The view's state now; null when it keeps none, or none that may be kept. */
export function captureLeafViewState(view: FaceView, faceId: string, subjectKey: string): LeafViewStateRecord | null {
  if (!view.serializeViewState) return null
  let problem: unknown
  try {
    const state = view.serializeViewState()
    if (state === undefined) return null
    if (!isPlainJsonValue(state)) problem = 'it is not plain JSON'
    else {
      const bytes = new TextEncoder().encode(JSON.stringify(state)).length
      if (bytes <= MAX_LEAF_VIEW_STATE_BYTES) return { faceId, subjectKey, state }
      problem = `it is ${bytes} bytes and the limit is ${MAX_LEAF_VIEW_STATE_BYTES}`
    }
  } catch (error) {
    problem = error
  }
  console.warn(`[leaf] the view state of "${faceId}" was not kept:`, problem)
  return null
}

/** Give a fresh view what was kept, when the same face kept it. */
export function hydrateLeafView(view: FaceView, record: LeafViewStateRecord | null, faceId: string, subjectKey: string): void {
  if (!record || record.faceId !== faceId || !view.hydrateViewState) return
  try {
    view.hydrateViewState(record.state, { sameSubject: record.subjectKey === subjectKey })
  } catch (error) {
    console.warn(`[leaf] "${faceId}" could not take back its view state:`, error)
  }
}
