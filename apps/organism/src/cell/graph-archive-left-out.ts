import { t } from '@shrubbery/nucleus'

/**
 * What a graph archive leaves out of its graph, as its manifest counts it in `left_out`, told to a reader: `losses` is
 * what people and agents made and a copy will not have; `notes` is the rest.
 *
 * gardend names each reserved graph and each folder. Those known are sorted here; a name that is not here is said to be
 * lost, for a sentence too many is seen and put right, and a loss nobody told is found when the graph is gone. The trip
 * `test:settings-graph-archive` fails on a name that is not here.
 */
export interface ToldLeftOut {
  readonly losses: readonly string[]
  readonly notes: readonly string[]
}

type Json = Readonly<Record<string, unknown>>

/** Every reserved graph whose name is known, but those of the packs, which hold records somebody filed. */
export const RESERVED_GRAPHS: Readonly<Record<string, 'again' | 'memory' | 'agents' | 'conflicts' | 'checks'>> = {
  // An import makes these again: a copy was seen to have them, boards and PDF anchors with as many statements.
  main: 'again',
  'projection:document': 'again',
  'projection:flow': 'again',
  'projection:graph': 'again',
  'projection:pdf-source': 'again',
  'projection:seed': 'again',
  'projection:whiteboard': 'again',
  'projection:workspace': 'again',
  // Made again by the search index, when it is refreshed.
  'projection:semantic': 'again',
  // The commons: what was remembered, whose text the archive carries, and what was filed there, which it does not.
  'projection:memory': 'memory',
  'projection:memory:agent': 'agents',
  'projection:salience': 'agents',
  'projection:song': 'agents',
  'projection:session': 'agents',
  'projection:agent-world': 'agents',
  'projection:sync-conflicts': 'conflicts',
  'projection:violations': 'checks',
}

/**
 * Every entry of a graph's folder whose name is known. `working`: locks, indexes, uploads under way, and the engine's
 * ledgers of what it was asked. `agents` and `filed`: the files behind what the reserved graphs tell of.
 */
export const GRAPH_FILES: Readonly<Record<string, 'working' | 'agents' | 'filed' | 'layout' | 'moved'>> = {
  '.graph-record-lock': 'working',
  '.history-locks': 'working',
  LOCK: 'working',
  indexes: 'working',
  'artifact-text-operations': 'working',
  'document-create-once': 'working',
  'pending-uploads': 'working',
  'source-sync': 'working',
  narrative: 'agents',
  values: 'agents',
  emporium: 'filed',
  ledger: 'filed',
  'file-views': 'layout',
  '.migration': 'moved',
}

const record = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
const number = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
const some = (value: unknown, say: (count: number) => string): string => {
  const count = number(value)
  return count > 0 ? say(count) : ''
}

/**
 * `reader`: who is told. `export`: the one who has the graph; `import`: the one who has only the archive.
 * `filedMemories`: how many records of the memory projection have a text that no memory of the graph has; `null` when
 * that is not known, as it never is from the archive alone.
 */
export function tellLeftOut(manifest: Json, reader: 'export' | 'import', filedMemories: number | null = null): ToldLeftOut {
  const leftOut = record(manifest.left_out)
  const memories = number(record(manifest.carried).memories)
  const archived = number(record(leftOut.memory_archives).memories)
  const uncarried = number(leftOut.memories_without_statements)

  const groups: Record<string, { readonly name: string; readonly count: number }[]> = {}
  for (const [name, graph] of Object.entries(record(leftOut.reserved_graphs))) {
    const count = number(record(graph).statements)
    if (count <= 0) continue
    let kind: string = Object.hasOwn(RESERVED_GRAPHS, name) ? RESERVED_GRAPHS[name]! : 'filed'
    // Nothing was ever remembered, so all that is there was filed.
    if (kind === 'memory' && !memories && !archived && !uncarried) kind = 'filed'
    ;(groups[kind] ??= []).push({ name: name.replace(/^projection:/, ''), count })
  }
  const statements = (kind: string): number => (groups[kind] ?? []).reduce((sum, graph) => sum + graph.count, 0)
  const names = (kind: string): string => (groups[kind] ?? []).map(graph => graph.name).join(', ')

  // The memory projection has no mark for what was filed. A record whose text no memory has was filed, or its memory was archived.
  const unsure = Boolean(statements('memory')) && filedMemories !== 0 && (filedMemories === null || archived + uncarried > 0)
  const perhapsFiled = unsure ? t('Records filed as memories through the Emporium, if there are any, are not in the archive.') : ''

  const told = (name: string): boolean => {
    const kind = Object.hasOwn(GRAPH_FILES, name) ? GRAPH_FILES[name] : undefined
    if (kind === 'agents') return Boolean(statements('agents'))
    // The journal of what was filed and remembered: where that is told of, the folder is not told of again.
    if (kind === 'filed') return Boolean(memories || archived || ['filed', 'memory', 'agents', 'conflicts', 'checks'].some(statements))
    return kind !== undefined
  }
  const files = Array.isArray(leftOut.other_graph_files) ? leftOut.other_graph_files.map(String) : []
  const untold = files.filter(name => !told(name))
  const holds = (kind: string): boolean => files.some(name => Object.hasOwn(GRAPH_FILES, name) && GRAPH_FILES[name] === kind)

  const here = reader === 'export'
  const losses = [
    some(statements('filed'), count => here
      ? t('{count} statements of records filed in this graph ({names}) are not in the archive, and importing does not bring them back.', { count, names: names('filed') })
      : t('This archive was made without {count} statements of records filed in its graph ({names}).', { count, names: names('filed') })),
    unsure ? '' : some(statements('memory') && filedMemories, count => t('{count} records filed as memories through the Emporium are not in the archive, and importing does not bring them back.', { count })),
    here ? perhapsFiled : '',
    some(statements('agents'), count => t('{count} statements of agents’ own memories, salience, songs, sessions and worlds are not in the archive.', { count })),
    some(statements('conflicts'), count => t('{count} statements about conflicting edits to filed records are not in the archive.', { count })),
    some(record(leftOut.documents_without_ydoc).count, count => here
      ? t('Left out of the archive: {count} documents whose text is kept only in their record, not as an editable page. Songs and lists of archived memories are kept this way. They are still in this graph.', { count })
      : t('This archive was made without {count} documents whose text was kept only in their record, not as an editable page. Songs and lists of archived memories are kept this way.', { count })),
    some(number(leftOut.attached_files) + number(leftOut.images), count => here
      ? t('Left out of the archive: {count} attached files and images. They are still in this graph.', { count })
      : t('This archive was made without {count} attached files and images.', { count })),
    some(archived, count => t('{count} archived memories are not in the archive.', { count })),
    some(uncarried, count => t('{count} memories could not be put in the archive.', { count })),
    holds('layout') ? t('How folders are laid out in Files is not in the archive.') : '',
    untold.length ? t('The archive also leaves out these engine folders: {names}.', { names: untold.join(', ') }) : '',
  ].filter(Boolean)
  // The one who has only the archive is told what it lacks, and not of the history the graph keeps.
  if (!here) return { losses, notes: [perhapsFiled].filter(Boolean) }
  return {
    losses,
    notes: [
      memories ? t('Memories keep their text, not their sources, kind, tags or what they replaced.') : '',
      some(leftOut.trashed_documents, () => t('Titles of documents in the Trash are in the archive; their contents are not.')),
      leftOut.restore_points === null
        ? t('Restore points are not in the archive; the engine could not count them.')
        : some(leftOut.restore_points, count => t('{count} restore points are not in the archive.', { count })),
      some(record(leftOut.document_history).documents, count => t('The version history of {count} documents is not in the archive.', { count })),
      holds('moved') ? t('What the engine kept from before this graph was moved here is not in the archive.') : '',
      statements('checks') ? t('The engine’s notes on records that broke a rule are not in the archive.') : '',
    ].filter(Boolean),
  }
}
