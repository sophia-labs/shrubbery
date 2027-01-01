/**
 * view-state.ts: the leaf's view state, kept in the page's own address, so that
 * a reload returns to it and a copied link carries it.
 */
import { createWebLeafViewStateStore, type LeafViewStateStore } from '@shrubbery/runtime/layout/leaf-view-state'
import { encodeViewState, type AddressedViewState } from './address.js'

/** Beyond this an address is too long to paste, and the state stays in this tab. */
export const MAX_ADDRESSED_STATE = 4 * 1024

export interface AddressViewStateOptions {
  readonly faceId: string
  /** What the address held when the page opened. */
  readonly initial: AddressedViewState | null
  readonly location: Pick<Location, 'href'>
  readonly history: Pick<History, 'state' | 'replaceState'>
  readonly storage: () => Storage
  /** True while the state is too long for the address. */
  readonly onOverflow: (overflow: boolean) => void
}

export function createAddressViewStateStore(
  { faceId, initial, location, history, storage, onOverflow }: AddressViewStateOptions,
): LeafViewStateStore {
  const kept = createWebLeafViewStateStore(storage, 'shrubbery.leaf-page:')
  const address = (state: string | null): string => {
    const url = new URL(location.href)
    url.searchParams.delete('state')
    if (state !== null) url.searchParams.set('state', state)
    return `${url.pathname}${url.search}${url.hash}`
  }
  const show = (state: string | null): void => {
    const next = address(state)
    const { pathname, search, hash } = new URL(location.href)
    // Safari refuses a page that rewrites its address too often. The view is then only as fresh as the last one kept.
    if (next !== `${pathname}${search}${hash}`) try { history.replaceState(history.state, '', next) } catch { /* as above */ }
  }

  return {
    read: () => (initial ? { faceId, ...initial } : kept.read(address(null))),
    write(_key, { subjectKey, state }) {
      const encoded = encodeViewState({ subjectKey, state })
      const overflow = encoded.length > MAX_ADDRESSED_STATE
      if (overflow) kept.write(address(null), { faceId, subjectKey, state })
      else kept.remove(address(null))
      initial = { subjectKey, state }
      show(overflow ? null : encoded)
      onOverflow(overflow)
    },
    remove() {
      kept.remove(address(null))
      initial = null
      show(null)
      onOverflow(false)
    },
  }
}
