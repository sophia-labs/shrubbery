import { describe, expect, it } from 'vitest'
import {
  NoteChangedSinceHistoryOpened,
  restoreSnapshotExactly,
  type DocHistoryRestoreCaller,
} from '@shrubbery/runtime/editor-services/document-history-restore'

const XML = '<paragraph data-block-id="block-a">typed after reload</paragraph>'

/** An engine double: answers each tool from a table and records every call in order. */
function engine(answers: Record<string, (args: Readonly<Record<string, unknown>>) => unknown>) {
  const calls: Array<{ name: string; args: Readonly<Record<string, unknown>> }> = []
  const caller: DocHistoryRestoreCaller = {
    async callTool(name, args) {
      calls.push({ name, args })
      const answer = answers[name]
      if (!answer) throw new Error(`unexpected tool ${name}`)
      return { structuredContent: answer(args) }
    },
  }
  return { caller, calls }
}

const request = { graphId: 'garden', documentId: 'doc-a', snapshotId: 'snap-1', expectedRevision: 7 }

describe('restoreSnapshotExactly', () => {
  it('restores the stored document through write_document xml, with the revision the history saw', async () => {
    const { caller, calls } = engine({
      read_document_at_snapshot: () => ({ content: 'typed after reload', tiptapXml: XML, title: 'Damage' }),
      read_document: () => ({ content: 'something else now', revision: 7, blockCount: 1 }),
      write_document: () => ({ success: true }),
    })
    await expect(restoreSnapshotExactly(caller, request)).resolves.toBe('xml')
    expect(calls.map(call => call.name)).toEqual(['read_document_at_snapshot', 'read_document', 'write_document'])
    expect(calls[2]!.args).toMatchObject({ content: XML, format: 'xml', expectedRevision: 7, documentId: 'doc-a' })
  })

  it('leaves the choice to the older route when the engine keeps no stored document for the snapshot', async () => {
    const { caller, calls } = engine({
      read_document_at_snapshot: () => ({ content: 'markdown only' }),
    })
    await expect(restoreSnapshotExactly(caller, request)).resolves.toBe('unavailable')
    expect(calls.map(call => call.name)).toEqual(['read_document_at_snapshot'])
  })

  it('refuses, writing nothing, when the note changed since its history was opened', async () => {
    const { caller, calls } = engine({
      read_document_at_snapshot: () => ({ tiptapXml: XML }),
      read_document: () => ({ content: 'edited meanwhile', revision: 9, blockCount: 1 }),
    })
    await expect(restoreSnapshotExactly(caller, request)).rejects.toBeInstanceOf(NoteChangedSinceHistoryOpened)
    expect(calls.some(call => call.name === 'write_document')).toBe(false)
  })
})
