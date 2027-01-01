/**
 * leaf-scenes.mts: named states of leaves. A picture (`leaf:shot`), a link
 * (`pnpm leaf`) and the browser test (`leaf-gardend-browser.mts`) use this one
 * list, so what someone looks at is what a test holds.
 */
import type { Page } from 'playwright'
import { createDocumentHistoryService, type DocumentHistoryService } from '@shrubbery/runtime/editor-services/document-history-service'
import { createDocumentSnapshotService } from '@shrubbery/runtime/editor-services/document-snapshot-service'
import { mcpText, type LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import type { GardendCell } from '../src/cell/spawn-gardend.js'

export const GRAPH = 'marsh-notebook'

export interface SeededCell {
  readonly cell: GardendCell
  readonly mcp: LoopbackMcpClient
}

export interface LeafScene {
  readonly name: string
  readonly about: string
  readonly url: string
  readonly width: number
  readonly height: number
  /** What `data-leaf` says once the scene is up. */
  readonly settles: 'ready' | 'empty' | 'error'
  /** What a person would do to get there. */
  act?(page: Page): Promise<void>
}

export function cellHistory({ cell, mcp }: SeededCell): DocumentHistoryService {
  return createDocumentHistoryService({
    snapshots: createDocumentSnapshotService({
      resolveBaseUrl: () => cell.apiUrl,
      headers: () => ({ Authorization: `Bearer ${cell.token}` }),
    }),
    tools: { callTool: (name, args) => mcp.toolsCall(name, args) },
  })
}

const paragraphs = (...texts: readonly string[]): string => texts.map((text) => `<paragraph>${text}</paragraph>`).join('')

export async function writeDocument(mcp: LoopbackMcpClient, documentId: string, ...texts: readonly string[]): Promise<void> {
  await mcp.toolsCall('write_document', { graphId: GRAPH, documentId, content: paragraphs(...texts), format: 'xml', awaitDurable: true })
}

const YEAR = {
  first: [
    'A salt marsh is a meadow that the sea visits twice a day.',
    'The plants sort themselves into bands by how long each patch stays under water.',
    'Cordgrass stands alone in the low marsh.',
    'Visits were made at low water.',
  ],
  second: [
    'A salt marsh is a meadow that the sea visits twice a day.',
    'What grows here has to tolerate flooding, salt in the root zone, and soil with almost no oxygen.',
    'The plants sort themselves into bands by how long each patch stays under water.',
    'Cordgrass stands alone in the low marsh, moving oxygen down through hollow tissue to its roots.',
    'Visits were made at low water.',
  ],
  now: [
    'A salt marsh is a meadow that the sea visits twice a day.',
    'What grows here has to tolerate flooding, salt in the root zone, and soil with almost no oxygen.',
    'The plants sort themselves into bands by how long each patch stays under water.',
    'Cordgrass stands alone in the low marsh, moving oxygen down through hollow tissue to its roots.',
    'Evaporation leaves salt behind, and pannes form where nothing but glasswort will grow.',
  ],
}

/** A small invented notebook whose documents have been written more than once. */
export async function seedMarshHistory(seeded: SeededCell): Promise<void> {
  const { mcp } = seeded
  const history = cellHistory(seeded)
  await mcp.toolsCall('create_graph', { graph_id: GRAPH, title: 'Marsh notebook' })
  for (const [documentId, title] of [['year', 'The salt marsh through a year'], ['transect', 'Transect protocol'], ['questions', 'Open questions']]) {
    await mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title })
  }
  // The engine keeps a version of its own at each write; naming it is what a person would do.
  const keep = async (documentId: string, label: string): Promise<void> => {
    const { snapshots: [newest] } = await history.list(GRAPH, documentId, 1)
    await history.bookmark(GRAPH, documentId, newest!.id, label)
  }
  await writeDocument(mcp, 'year', ...YEAR.first)
  await keep('year', 'First walk')
  await writeDocument(mcp, 'year', ...YEAR.second)
  await keep('year', 'After the June visit')
  await writeDocument(mcp, 'year', ...YEAR.now)

  await writeDocument(mcp, 'transect', 'Nine stakes at ten metre intervals.')
  await keep('transect', 'As first planned')
  await writeDocument(mcp, 'transect', 'Nine stakes at ten metre intervals, from the upland edge to the creek.', 'Lay the quadrat on the north side of each.')

  await writeDocument(mcp, 'questions', 'Why did the pannes near stake seven widen between June and August?')
}

/** The ids of a document's blocks, in order. */
export async function blockIds(mcp: LoopbackMcpClient, documentId: string): Promise<string[]> {
  const answer = mcpText(await mcp.toolsCall('query_blocks', { graphId: GRAPH, documentId }))
  return [...answer.matchAll(/"block_?[iI]d"\s*:\s*"([^"]+)"/g)].map(([, id]) => id!)
}

/** The same notebook, with its documents wired to each other. */
export async function seedMarshWires({ mcp }: SeededCell): Promise<void> {
  const [year, transect, questions] = await Promise.all(['year', 'transect', 'questions'].map((id) => blockIds(mcp, id)))
  await mcp.toolsCall('create_wires', { graphId: GRAPH, wires: [
    { wireId: 'w-bands', sourceDocumentId: 'year', sourceBlockId: year![2], targetDocumentId: 'transect', targetBlockId: transect![0], predicate: 'supports' },
    { wireId: 'w-pannes', sourceDocumentId: 'questions', sourceBlockId: questions![0], targetDocumentId: 'year', targetBlockId: year![4], predicate: 'contradicts' },
    { wireId: 'w-reading', sourceDocumentId: 'year', targetDocumentId: 'questions', predicate: 'references' },
  ] })
}

/** Its comments as they are to begin with: an open one, a resolved one, and one that quotes nothing. */
export async function placeMarshComments(mcp: LoopbackMcpClient): Promise<void> {
  const [first, second] = await blockIds(mcp, 'salt-pannes')
  const comment = (commentId: string, args: Readonly<Record<string, unknown>>) =>
    mcp.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'salt-pannes', commentId, action: 'set', author: 'Field reader', ...args })
  await comment('c-water', { blockId: first, find: 'leaves water behind', text: 'For how many days?' })
  await comment('c-grass', { blockId: second, find: 'glasswort', text: 'Name the species.' })
  await comment('c-map', { text: 'This page needs a map.' })
  await mcp.toolsCall('edit_comment', { graphId: GRAPH, documentId: 'salt-pannes', commentId: 'c-grass', action: 'resolve' })
}

/** One more note, `salt-pannes`, that has been commented on. */
export async function seedMarshComments({ mcp }: SeededCell): Promise<void> {
  await mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'salt-pannes', title: 'The salt pannes' })
  await writeDocument(mcp, 'salt-pannes', 'Pannes form where the tide leaves water behind.', 'Nothing but glasswort grows in the middle.', 'The one near stake seven is the widest.')
  await placeMarshComments(mcp)
}

const GUIDE: readonly (readonly [level: number, heading: string, paragraphs: number])[] = [
  [1, 'Before you go', 6], [2, 'Tides', 6], [2, 'What to carry', 6], [1, 'On the marsh', 6], [2, 'Walking the transect', 6], [1, 'Afterwards', 12],
]

/** A document long enough to scroll, with headings of two levels. */
export async function seedMarshGuide({ mcp }: SeededCell): Promise<void> {
  await mcp.toolsCall('create_document', { graphId: GRAPH, documentId: 'guide', title: 'Field guide' })
  const content = GUIDE.map(([level, heading, count]) => `<heading level="${level}">${heading}</heading>${
    paragraphs(...Array.from({ length: count }, (_, at) => `${heading}, note ${at + 1}. Low water leaves the creek banks soft, and the way back is slower than the way out.`))}`).join('')
  await mcp.toolsCall('write_document', { graphId: GRAPH, documentId: 'guide', content, format: 'xml', awaitDurable: true })
}

const address = (query: Readonly<Record<string, string>>): string => `/leaf.html?${new URLSearchParams({ face: 'doc.history', ...query })}`
const document = (id: string, graph = GRAPH) => ({ resource: 'document', graph, document: id })

/** Compare two kept versions with each other, by the labels a person sees. */
export async function compareVersions(page: Page, older: string, newer: string): Promise<void> {
  const panel = page.locator('mn-doc-history-panel')
  const row = (label: string) => panel.locator('.rail-row', { hasText: label })
  await row(older).click()
  await panel.getByRole('button', { name: 'Focus newer' }).click()
  await row(newer).click()
  await panel.locator('.diff-line[data-kind="same"]').first().waitFor()
}

/** Compare a kept version with the document as it is. */
export async function chooseVersion(page: Page, label: string): Promise<void> {
  const panel = page.locator('mn-doc-history-panel')
  await panel.locator('.rail-row', { hasText: label }).click()
  await panel.locator('.diff-line[data-kind="same"]').first().waitFor()
}

const history = (name: string, about: string, query: Readonly<Record<string, string>>, rest: Partial<LeafScene> = {}): LeafScene =>
  ({ name, about, url: address(query), width: 900, height: 720, settles: 'ready', ...rest })

const wires = (name: string, about: string, query: Readonly<Record<string, string>>, rest: Partial<LeafScene> = {}): LeafScene =>
  history(name, about, { face: 'doc.wires', ...query }, { width: 420, ...rest })

const comments = (name: string, about: string, query: Readonly<Record<string, string>>, rest: Partial<LeafScene> = {}): LeafScene =>
  history(name, about, { face: 'doc.comments', ...query }, { width: 420, ...rest })
const outline = (name: string, about: string, query: Readonly<Record<string, string>>, rest: Partial<LeafScene> = {}): LeafScene =>
  history(name, about, { face: 'doc.outline', ...query }, { width: 320, ...rest })

const inspector = (name: string, about: string, query: Readonly<Record<string, string>>, rest: Partial<LeafScene> = {}): LeafScene =>
  history(name, about, { face: 'inspector', ...query }, { width: 420, ...rest })
const sinceFirstWalk = (page: Page): Promise<void> => chooseVersion(page, 'First walk')

export const LEAF_SCENES: readonly LeafScene[] = [
  history('history', 'A kept version beside the document as it is', document('year'), { act: sinceFirstWalk }),
  history('history-diff', 'Two kept versions compared', document('year'), {
    act: (page) => compareVersions(page, 'First walk', 'After the June visit'),
  }),
  history('history-dark', 'The same comparison in the dark', { ...document('year'), theme: 'dark' }, {
    act: (page) => compareVersions(page, 'First walk', 'After the June visit'),
  }),
  history('history-narrow', 'In a narrow pane', document('year'), { width: 360, act: sinceFirstWalk }),
  history('history-wide', 'In a wide window', document('year'), { width: 1440, height: 900, act: sinceFirstWalk }),
  history('history-following', 'Following the open document', { follow: 'active-document', ...document('transect') }),
  history('history-nothing-open', 'Following, with nothing open', { follow: 'active-document' }, { settles: 'empty' }),
  history('history-unknown-document', 'A document that is not there', document('estuary')),
  history('history-unknown-graph', 'A graph that is not there', document('year', 'heath-notebook'), { settles: 'error' }),
  history('bad-address', 'An address with a mistake in it', { resource: 'document', graph: GRAPH }, { settles: 'error' }),
  wires('wires', 'What a document is wired to', document('year')),
  wires('wires-following', 'The wires of the open document', { follow: 'active-document', ...document('year') }),
  wires('wires-nothing-open', 'Following, with nothing open', { follow: 'active-document' }, { settles: 'empty' }),
  comments('comments', 'What has been said about a document', document('salt-pannes')),
  comments('comments-following', 'The comments of the open document', { follow: 'active-document', ...document('salt-pannes') }),
  comments('comments-unknown-document', 'A document that is not there', document('estuary')),
  comments('comments-nothing-open', 'Following, with nothing open', { follow: 'active-document' }, { settles: 'empty' }),
  outline('outline', 'The headings of a document', document('guide')),
  outline('outline-following', 'The headings of the open document', { follow: 'active-document', ...document('guide') }),
  outline('outline-nothing-open', 'Following, with nothing open', { follow: 'active-document' }, { settles: 'empty' }),
  outline('outline-unknown-document', 'A document that is not there', document('estuary')),
  inspector('inspector', 'What a document is, and what it is connected to', document('year')),
  inspector('inspector-comment', 'A comment, and what may be done with it', { resource: 'comment', graph: GRAPH, document: 'salt-pannes', comment: 'c-water' }),
  inspector('inspector-following', 'What is selected, and with nothing selected the open document', { follow: 'selection', ...document('salt-pannes') }),
  inspector('inspector-nothing', 'Following, with nothing selected and nothing open', { follow: 'selection' }, { settles: 'empty' }),
  inspector('inspector-unknown-document', 'A document that is not there', document('estuary')),
  { name: 'faces', about: 'What the page can show', url: '/leaf.html', width: 900, height: 720, settles: 'ready' },
]
