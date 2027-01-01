import { randomUUID } from '@shrubbery/nucleus/web-crypto'
import { evidenceBlocks } from './query-record.js'
import type { NotebookWorkspace } from '../cell/notebook-links.js'
import type { Caller } from './source.js'
import type { Destination, Finding } from './notebook.js'

const block = (text: string, heading = false, code = false) => ({ text, heading, code })

/** All text, including quads and URLs, becomes literal TipTap text. No
 * imported markup, link marks or serialized editor nodes are accepted. */
function documentBlocks(entries: Finding[]) {
  return entries
    .flatMap((entry, i) => [
      block('Finding ' + (i + 1) + ' · ' + entry.title, true),
      block([entry.dataset, entry.scope, entry.partial].filter(Boolean).join(' · ')),
      ...(entry.references ?? []).flatMap((ref) => [block(ref.citation), block(ref.url), block(ref.text)]),
      ...(entry.note ? [block('Notes', true), block(entry.note)] : []),
      ...evidenceBlocks(entry).flatMap(([heading, body]) => [block(heading, true), block(body, false, true)]),
    ])
    .filter((b) => b.text)
}
export function previewDocument(entries: Finding[]) {
  return documentBlocks(entries)
    .map((b) => b.text)
    .join('\n\n')
}
type RecordValue = Record<string, unknown>
function record(value: unknown): RecordValue {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('Invalid reply.')
  return value as RecordValue
}
// The loopback read response uses snake case. The shaped gateway response
// uses camel case. If both are present, they must independently match.
function matches(a: unknown, b: unknown, expected: string) {
  return (
    (a === expected || b === expected) &&
    (a === undefined || a === expected) &&
    (b === undefined || b === expected)
  )
}
export function gardenDestination(caller: Caller, workspace: NotebookWorkspace): Destination {
  const { label, graphId } = workspace
  let pending = false
  return {
    label,
    preview: previewDocument,
    async create(entries, title) {
      if (!entries.length || !title.trim() || title.length > 140)
        throw Error('Choose a title and at least one finding.')
      if (!workspace.writable || !workspace.isCurrent())
        throw Error('The account or workspace changed. Keep a file and reopen Explorer.')
      if (pending) throw Error('A document is already being created.')
      const documentId = 'note-' + randomUUID()
      const content = documentBlocks(entries).map(({ text, heading, code }, i) => ({
        type: code ? 'codeBlock' : heading ? 'heading' : 'paragraph',
        attrs: {
          'data-block-id': documentId + '-b' + (i + 1),
          ...(code ? { language: 'text' } : heading ? { level: 2 } : {}),
        },
        content: [{ type: 'text', text }],
      }))
      const tiptapJson = { type: 'doc', content }
      if (content.length > 180 || new Blob([JSON.stringify(tiptapJson)]).size > 90000)
        throw Error('These findings are too large for one Garden note. Save a file, then choose fewer findings.')
      const check = (value: unknown) => {
        if (!workspace.isCurrent()) throw Error('Context changed.')
        const r = record(value)
        if (
          !matches(r.graphId, r.graph_id, graphId) ||
          !matches(r.documentId, r.document_id, documentId) ||
          !Number.isSafeInteger(r.revision) ||
          Number(r.revision) < 1
        )
          throw Error('Unexpected document.')
        return r
      }
      pending = true
      try {
        // Never update an existing page or retry a write after an ambiguous reply.
        const receipt = check(
          await caller.callTool('create_document_once', {
            graph_id: graphId,
            document_id: documentId,
            title,
            tiptapJson,
            parentId: null,
            order: 1000000,
            awaitDurable: true,
          }),
        )
        if (receipt.success !== true || receipt.outcome !== 'created') throw Error('Unexpected acknowledgement.')
        // JSON includes the block tree and projections as well as TipTap.
        // Read successive fragments only at the acknowledged revision.
        let offset = 0,
          serialized = ''
        for (let part = 0; ; part++) {
          if (part >= 4) throw Error('Readback too large.')
          const read = check(
            await caller.callTool('read_document', {
              graphId,
              documentId,
              format: 'json',
              offset,
              maxChars: 262144,
              includeComments: false,
            }),
          )
          if (
            read.title !== title ||
            read.format !== 'json' ||
            read.offset !== offset ||
            read.revision !== receipt.revision ||
            typeof read.content !== 'string' ||
            typeof read.complete !== 'boolean' ||
            read.fragment !== (offset !== 0 || !read.complete)
          )
            throw Error('Incomplete document.')
          serialized += read.content
          if (read.complete) {
            if (read.nextCursor != null || read.nextOffset != null) throw Error('Unexpected continuation.')
            break
          }
          const next = offset + Array.from(read.content).length
          if (next === offset || String(read.nextCursor ?? read.nextOffset) !== String(next))
            throw Error('Unverified continuation.')
          offset = next
        }
        const doc = record(record(JSON.parse(serialized)).tiptapJson)
        const blocks = doc.content
        if (doc.type !== 'doc' || !Array.isArray(blocks) || blocks.length !== content.length)
          throw Error('Unexpected document.')
        for (const [i, expected] of content.entries()) {
          const b = record(blocks[i]),
            attrs = record(b.attrs)
          if (
            b.type !== expected.type ||
            attrs['data-block-id'] !== expected.attrs['data-block-id'] ||
            (b.type === 'heading' && attrs.level !== 2) ||
            !Array.isArray(b.content) ||
            b.content.length !== 1 ||
            b.content[0]?.type !== 'text' ||
            b.content[0].text !== expected.content[0].text
          )
            throw Error('Unexpected block.')
        }
        return {
          href: workspace.documentHref(documentId),
          title,
          // A checked journal acknowledgement has reached durable storage.
          // Snapshot publication is a separate path through the engine.
          storage:
            receipt.durabilityChecked === true &&
            (receipt.durability === 'published' || receipt.durability === 'journaled')
              ? receipt.durability
              : 'unconfirmed',
        }
      } catch (error) {
        if (error instanceof Error && /forbidden|permission denied|cannot write|read.only/i.test(error.message))
          throw Error('Garden refused the save. Check your editing access. You can still save a notebook file.')
        throw Error(
          'Could not verify “' +
            title +
            '”. Check ' +
            label +
            ' before trying again. Your notebook is still in this tab.',
        )
      } finally {
        pending = false
      }
    },
  }
}
