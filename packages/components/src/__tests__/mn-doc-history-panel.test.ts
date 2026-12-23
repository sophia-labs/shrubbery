/**
 * REAL component test - mn-doc-history-panel controlled history surface.
 *
 * Snapshot reads, restore, save, bookmark, and delete are host-owned. This test
 * drives the real custom element and verifies it only renders controlled state
 * plus emits composed intents.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import '../mn-doc-history-panel.js'
import {
  diffHistoryLines,
  type MnDocHistoryCursorDetail,
  type MnDocHistoryPanel,
  type MnDocHistoryRestoreDetail,
  type MnDocHistorySnapshotDetail,
} from '../mn-doc-history-panel.js'

async function mount(setup?: (el: MnDocHistoryPanel) => void): Promise<MnDocHistoryPanel> {
  const el = document.createElement('mn-doc-history-panel') as MnDocHistoryPanel
  setup?.(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}

const sr = (el: MnDocHistoryPanel) => el.shadowRoot!

const snapshots = [
  {
    id: 'snap-recent',
    label: 'Before edit',
    createdAt: Date.now() - 20 * 60_000,
    tier: '20min',
    snapshotCount: 1,
  },
  {
    id: 'snap-day',
    createdAt: Date.now() - 26 * 60 * 60_000,
    tier: 'daily',
    isManual: true,
    blocksModified: 3,
  },
]

describe('mn-doc-history-panel - real custom element', () => {
  beforeAll(() => {
    expect(customElements.get('mn-doc-history-panel')).toBeDefined()
  })

  it('computes a simple controlled line diff without side effects', () => {
    expect(diffHistoryLines('a\nb', 'a\nc\nd')).toEqual([
      { olderNo: 1, newerNo: 1, older: 'a', newer: 'a', kind: 'same' },
      { olderNo: 2, newerNo: 2, older: 'b', newer: 'c', kind: 'changed' },
      { newerNo: 3, newer: 'd', kind: 'added' },
    ])
  })

  it('finds a line put in or taken out, and leaves the lines after it alone', () => {
    const kinds = (older: string, newer: string) => diffHistoryLines(older, newer).map(({ kind }) => kind)
    expect(kinds('a\nb\nc', 'new\na\nb\nc')).toEqual(['added', 'same', 'same', 'same'])
    expect(kinds('a\nb\nc\nd', 'a\nc\nD')).toEqual(['same', 'removed', 'same', 'changed'])
    expect(kinds('', '')).toEqual(['same'])
  })

  it('pairs lines by position when the texts are too long to compare exactly', () => {
    const long = (word: string) => Array.from({ length: 2_100 }, (_, index) => `${word} ${index}`).join('\n')
    const lines = diffHistoryLines(long('a'), long('b'))
    expect(lines).toHaveLength(2_100)
    expect(lines.every(({ kind, olderNo, newerNo }) => kind === 'changed' && olderNo === newerNo)).toBe(true)
  })

  it('in a leaf draws no header; to a reader it offers nothing that writes', async () => {
    const el = await mount((node) => {
      node.showHeader = false
      node.snapshots = snapshots
      node.olderId = 'snap-day'
      node.totalCount = 9
      node.actionError = 'disk full'
    })
    expect(sr(el).querySelector<HTMLElement>('.header')?.hidden).toBe(true)
    expect(sr(el).querySelector('.rail-title')?.textContent).toBe('2 of 9 versions')
    expect(sr(el).querySelector('[role="alert"]')?.textContent).toBe('disk full')
    expect(sr(el).querySelectorAll('.rail .icon-button')).toHaveLength(4)
    el.readOnly = true
    await el.updateComplete
    expect(sr(el).querySelectorAll('.rail .icon-button, .restore-button')).toHaveLength(0)
    expect([...sr(el).querySelectorAll('.rail .ghost-button')].map((button) => button.textContent?.trim())).toEqual(['Focus newer'])
  })

  it('renders loading, error, empty, and diff states from controlled props', async () => {
    const el = await mount((node) => {
      node.status = 'loading'
    })
    expect(sr(el).querySelector('mn-loading')).not.toBeNull()

    el.status = 'error'
    el.error = 'history failed'
    await el.updateComplete
    expect(sr(el).querySelector('mn-empty-state')?.getAttribute('title')).toBe('Could not load history')
    expect(sr(el).querySelector('mn-empty-state')?.getAttribute('description')).toBe('history failed')

    el.status = 'ready'
    el.error = ''
    el.olderId = ''
    await el.updateComplete
    expect(sr(el).querySelector('mn-empty-state')?.getAttribute('title')).toBe('Select a snapshot')

    el.snapshots = snapshots
    el.olderId = 'snap-recent'
    el.newerId = 'live'
    el.olderText = 'one\ntwo'
    el.newerText = 'one\nthree'
    await el.updateComplete
    expect(Array.from(sr(el).querySelectorAll('.rail-row')).map((row) => row.textContent)).toHaveLength(3)
    expect(sr(el).querySelector('.diff-line[data-kind="changed"]')).not.toBeNull()
  })

  it('emits composed timeline/action intents and performs no host work itself', async () => {
    const el = await mount((node) => {
      node.snapshots = snapshots
      node.olderId = 'snap-recent'
      node.newerId = 'live'
      node.olderText = 'before'
      node.newerText = 'after'
    })
    const cursors: MnDocHistoryCursorDetail[] = []
    const bookmarks: MnDocHistorySnapshotDetail[] = []
    const deletes: MnDocHistorySnapshotDetail[] = []
    const restores: MnDocHistoryRestoreDetail[] = []
    let saves = 0
    let refreshes = 0
    let closes = 0
    let styles = 0

    el.addEventListener('mn-doc-history-cursor-change', (event) => {
      cursors.push((event as CustomEvent<MnDocHistoryCursorDetail>).detail)
    })
    el.addEventListener('mn-doc-history-bookmark', (event) => {
      bookmarks.push((event as CustomEvent<MnDocHistorySnapshotDetail>).detail)
    })
    el.addEventListener('mn-doc-history-delete', (event) => {
      deletes.push((event as CustomEvent<MnDocHistorySnapshotDetail>).detail)
    })
    el.addEventListener('mn-doc-history-restore', (event) => {
      restores.push((event as CustomEvent<MnDocHistoryRestoreDetail>).detail)
    })
    el.addEventListener('mn-doc-history-save-current', () => saves++)
    el.addEventListener('mn-doc-history-refresh', () => refreshes++)
    el.addEventListener('mn-doc-history-close', () => closes++)
    el.addEventListener('mn-doc-history-diff-style-change', () => styles++)

    ;(sr(el).querySelectorAll<HTMLElement>('.rail-row')[2]).click()
    const rowCursor = cursors.at(-1)
    ;(sr(el).querySelector('[aria-label="Bookmark snapshot"]') as HTMLButtonElement).click()
    ;(sr(el).querySelector('[aria-label="Delete snapshot"]') as HTMLButtonElement).click()
    const railButtons = Array.from(sr(el).querySelectorAll<HTMLButtonElement>('.rail-header .ghost-button'))
    railButtons[0].click()
    railButtons[1].click()
    ;(sr(el).querySelector('.restore-button') as HTMLButtonElement).click()
    ;(sr(el).querySelector('button[aria-label="Close history"]') as HTMLButtonElement).click()
    ;(Array.from(sr(el).querySelectorAll('.toggle-button'))[1] as HTMLButtonElement).click()
    ;(Array.from(sr(el).querySelectorAll('.header .ghost-button'))[0] as HTMLButtonElement).click()

    expect(rowCursor).toEqual({ olderId: 'snap-day', newerId: 'live', focusedSide: 'older' })
    expect(cursors.at(-1)).toEqual({ olderId: 'snap-recent', newerId: 'live', focusedSide: 'newer' })
    expect(bookmarks).toEqual([{ snapshotId: 'snap-recent' }])
    expect(deletes).toEqual([{ snapshotId: 'snap-recent' }])
    expect(saves).toBe(1)
    expect(restores).toEqual([{ snapshotId: 'snap-recent' }])
    expect(closes).toBe(1)
    expect(styles).toBe(1)
    expect(refreshes).toBe(1)
  })
})

describe('the times gardend writes, and a version that is not there', () => {
  it('reads a string of epoch milliseconds as the time it is', async () => {
    const at = String(Date.now() - 5 * 60_000)
    const el = await mount(node => { node.snapshots = [{ id: 's', createdAt: at }] })
    const row = sr(el).querySelectorAll('.rail-row')[1]!
    expect(row.querySelector('.row-label')?.textContent?.trim()).toBe('5m ago')
    expect(row.querySelector('.row-sublabel')?.textContent).toContain(String(new Date(Number(at)).getFullYear()))
  })

  it('says there is no version from before the change, selects none, and keeps the list', async () => {
    const el = await mount(node => { node.snapshots = snapshots; node.olderId = ''; node.beforeMissing = true })
    expect(sr(el).querySelector('mn-empty-state')?.getAttribute('title')).toBe('No version from before this change')
    expect(sr(el).querySelectorAll('.rail-row')).toHaveLength(3)
    expect(sr(el).querySelector<HTMLButtonElement>('.restore-button')?.disabled).toBe(true)
  })
})
