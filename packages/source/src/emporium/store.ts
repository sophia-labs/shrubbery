/**
 * store.ts: the vocabularies of an engine as a page or a face holds them. The list is read first. What a vocabulary
 * contains is read when it is opened, once, and kept until the list is read again.
 *
 * A read that fails says so, in the state or from `load`: nothing is put in its place.
 */

import type { VocabPack, VocabSummary } from '@shrubbery/render'
import type { ShrubberyStore, StoreState } from '@shrubbery/nucleus'
import { EmporiumClient, type EmporiumTransport } from './client.js'

export interface EmporiumRead {
  /** The rows of the list. */
  readonly vocabs: readonly VocabSummary[]
  /** What has been opened so far, by {@link vocabKey}. */
  readonly packs: Readonly<Record<string, VocabPack>>
  /** How many classes a vocabulary has, by {@link vocabKey}, where the list said so or it has been opened. */
  readonly classCounts: Readonly<Record<string, number>>
  /** Wall-clock ms when the list was read. */
  readonly readAt: number
}

export type EmporiumStoreState = StoreState<EmporiumRead>

export interface EmporiumStore extends ShrubberyStore<EmporiumRead> {
  /** `get()` by its older name. */
  getState(): EmporiumStoreState
  /**
   * One vocabulary: the version named, or the one in use. Null when the list has none by that name. Rejects when it
   * could not be read, and the next call reads again.
   */
  load(name: string, version?: string): Promise<VocabPack | null>
}

export interface EmporiumStoreOptions {
  readonly transport: EmporiumTransport
}

/** A vocabulary by name, and by version too where that is an older version. */
export function vocabKey(vocab: Pick<VocabSummary, 'name' | 'version' | 'status'>): string {
  return isOlder(vocab) ? `${vocab.name}@${vocab.version}` : vocab.name
}

/** A version of a graph's own vocabulary that another has taken the place of. */
export function isOlder(vocab: Pick<VocabSummary, 'status'>): boolean {
  return vocab.status !== undefined && vocab.status !== 'active'
}

export function findVocab(vocabs: readonly VocabSummary[], name: string, version?: string): VocabSummary | undefined {
  const named = vocabs.filter((vocab) => vocab.name === name)
  return version ? named.find((vocab) => vocab.version === version) : named.find((vocab) => !isOlder(vocab)) ?? named.at(-1)
}

/** The list, and nothing else. */
export async function loadEmporiumFromCell(client: EmporiumClient): Promise<EmporiumRead> {
  const vocabs = await client.listVocabs()
  const classCounts = Object.fromEntries(vocabs.flatMap((vocab) => vocab.classCount === undefined ? [] : [[vocabKey(vocab), vocab.classCount]]))
  return { vocabs, packs: {}, classCounts, readAt: Date.now() }
}

export function createEmporiumStore({ transport }: EmporiumStoreOptions): EmporiumStore {
  const client = new EmporiumClient(transport)
  let state: EmporiumStoreState = { status: 'idle', read: null, error: null }
  const subs = new Set<(s: EmporiumStoreState) => void>()
  let listing: Promise<void> | null = null
  const opening = new Map<string, Promise<VocabPack>>()

  const set = (next: EmporiumStoreState): void => {
    state = next
    for (const cb of subs) cb(state)
  }

  const refresh = (): Promise<void> => listing ??= (async () => {
    set({ status: 'loading', read: state.read, error: null })
    try {
      const read = await loadEmporiumFromCell(client)
      opening.clear()
      set({ status: 'ready', read, error: null })
    } catch (error) {
      set({ status: 'error', read: state.read, error: error instanceof Error ? error.message : String(error) })
    } finally {
      listing = null
    }
  })()

  return {
    get: () => state,
    getState: () => state,
    subscribe(cb) {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    refresh,
    async load(name, version) {
      if (!state.read) await refresh()
      if (!state.read) throw new Error(state.error ?? 'The vocabularies could not be read.')
      const vocab = findVocab(state.read.vocabs, name, version)
      if (!vocab) return null
      const key = vocabKey(vocab)
      const read = opening.get(key) ?? client.getVocab(vocab.name, isOlder(vocab) ? vocab.version : 'latest', vocab)
      opening.set(key, read)
      try {
        const pack = await read
        if (opening.get(key) === read && state.read && state.read.packs[key] !== pack) {
          set({ ...state, read: {
            ...state.read,
            packs: { ...state.read.packs, [key]: pack },
            classCounts: { ...state.read.classCounts, [key]: pack.classes.length },
          } })
        }
        return pack
      } catch (error) {
        if (opening.get(key) === read) opening.delete(key)
        throw error
      }
    },
  }
}
