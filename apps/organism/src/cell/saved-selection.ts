/**
 * One optional selection per account, owner, workspace and generation.
 * A reading copy has no association with the write queue or the live
 * document cache. The sole consumer is the transport-free file reader.
 */
import { sha256Digest } from '@shrubbery/nucleus/web-crypto'
import { savedSample } from '../explorer/loaded-selection.js'

export interface SelectionScope {
  account: string
  owner: string
  graphId: string
  generation: number
}
export interface SavedSelection {
  data: string
  count: number
  savedAt: number
  key: string
  checksum: string
}
const storeName = 'selections'

function slot({ account, owner, graphId, generation }: SelectionScope) {
  if (!account || !owner || !graphId || !Number.isSafeInteger(generation) || generation < 1) {
    throw Error('Open a current workspace to save a selection.')
  }
  return JSON.stringify([account, owner, graphId, generation])
}

async function checksum(key: string, count: number, savedAt: number, data: string) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 120_000 ||
      !Number.isSafeInteger(savedAt) || savedAt < 1 || typeof data !== 'string' ||
      data.length > 16_000_000 || !(data.startsWith('# Sophia | Loaded selection | ') || savedSample(data))) {
    throw Error('Keep a selection of up to 120,000 statements and 16 MB.')
  }
  const bytes = new TextEncoder().encode(data)
  if (bytes.byteLength > 16_000_000) throw Error('Keep up to 16 MB. Try fewer sources.')
  const header = new TextEncoder().encode(JSON.stringify([key, count, savedAt]) + '\n')
  const input = new Uint8Array(bytes.length + header.length)
  input.set(header)
  input.set(bytes, header.length)
  const digest = await sha256Digest(input)
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('')
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sophia-explorer-selections', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function selectionStore(scope: SelectionScope, current: () => boolean) {
  const key = slot(scope)
  function check() {
    if (!current()) throw Error('Access changed. Reopen this workspace.')
  }
  async function stored() {
    check()
    const db = await database()
    try {
      check()
      const entry = await new Promise<SavedSelection | undefined>((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).get(key)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      check()
      return entry
    } finally { db.close() }
  }

  // Do not silently overwrite or discard a newer choice from another tab.
  async function change(expected: string | undefined, replacement?: SavedSelection) {
    check()
    const db = await database()
    try {
      check()
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite')
        const store = tx.objectStore(storeName)
        const request = store.get(key)
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? Error('Selection changed. Open the latest copy and try again.'))
        request.onsuccess = () => {
          if (!current() || request.result?.checksum !== expected) {
            tx.abort()
            return
          }
          if (replacement) store.put(replacement, key)
          else store.delete(key)
        }
      })
    } finally { db.close() }
  }

  return {
    async read() {
      const entry = await stored()
      if (!entry) return
      if (entry.key !== key || entry.checksum !== await checksum(key, entry.count, entry.savedAt, entry.data)) {
        throw Error('Reopen the live selection to save a new copy.')
      }
      check()
      return entry
    },
    async keep(data: string, count: number): Promise<boolean> {
      const previous = await stored()
      const savedAt = Date.now()
      const entry = { key, count, savedAt, data, checksum: await checksum(key, count, savedAt, data) }
      check()
      const what = savedSample(data) ? 'sample' : 'selection'
      const prompt = previous
        ? 'Replace the previous selection on this device with this ' + what + '?'
        : 'Keep this ' + what + ' on a private device?'
      if (!window.confirm(prompt + '\n\nThis saves ' + count.toLocaleString() + ' loaded statements, including hidden rows. The local file can remain in this browser after sign-out.')) return false
      await change(previous?.checksum, entry)
      return true
    },
    remove: (entry: SavedSelection) => change(entry.checksum),
  }
}
export type SelectionStore = ReturnType<typeof selectionStore>
