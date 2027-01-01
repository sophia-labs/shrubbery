/**
 * beside-document.ts: the extension's face that stands beside a document, kept for the tab, so that a reload shows it
 * again. One is kept, and it is this tab's: another tab, and another person on this graph, never sees it.
 */
import type { ViewDescriptor } from '@shrubbery/nucleus/layout'

export interface BesideDocument {
  /** The graph as this account names it (its owner too, when it is someone else's). */
  readonly graph: string
  readonly documentId: string
  readonly faceId: string
  readonly params?: ViewDescriptor['params']
}

const KEY = 'shrubbery.organism.beside-document.v1'

/** Null when nothing is kept, when what is kept is not of this shape, and when its face is not in this build. */
export function readBeside(storage: Pick<Storage, 'getItem'> | null, known: (faceId: string) => boolean): BesideDocument | null {
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<BesideDocument> | null
    if (typeof kept?.graph !== 'string' || typeof kept.documentId !== 'string' || typeof kept.faceId !== 'string') return null
    if (!known(kept.faceId)) return null
    const { graph, documentId, faceId, params } = kept
    return { graph, documentId, faceId, ...(params && typeof params === 'object' ? { params } : {}) }
  } catch {
    return null
  }
}

/** Where storage is forbidden or full the face lasts as long as the page. */
export function keepBeside(storage: Pick<Storage, 'setItem' | 'removeItem'> | null, beside: BesideDocument | null): void {
  try {
    if (beside) storage?.setItem(KEY, JSON.stringify(beside))
    else storage?.removeItem(KEY)
  } catch { /* as said above */ }
}
