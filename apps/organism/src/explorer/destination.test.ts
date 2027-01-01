import { describe, expect, it } from 'vitest'
import { gardenDestination, previewDocument } from './destination.js'
import { notebookLink } from '../cell/notebook-links.js'
import { type Finding } from './notebook.js'

const entry: Finding = {
  title: 'Witnesses',
  dataset: 'edition',
  scope: 'Two copies',
  partial: 'Excerpt',
  quads: ['<urn:s> <urn:p> "𐎀" <urn:a> .', '<urn:s> <urn:p> "other" <urn:b> .'],
  references: [{ citation: 'A · p. 2', url: 'https://example.org/?source=1', text: '𐎀\nΔ · <img src=x>' }],
  note: 'Second impression?',
}
function fixture(
  api: 'legacy' | 'current' = 'current',
  mutate: (reply: Record<string, unknown>, name: string) => void = () => {},
  fragment = false,
) {
  let json = ''
  let current = true
  const requests: [string, Readonly<Record<string, unknown>>][] = []
  const callTool = async (name: string, args: Readonly<Record<string, unknown>>) => {
    requests.push([name, args])
    let reply: Record<string, unknown>
    if (name === 'create_document_once') {
      json = JSON.stringify({ tiptapJson: args.tiptapJson })
      reply = {
        success: true,
        outcome: 'created',
        graphId: args.graph_id,
        documentId: args.document_id,
        revision: 1,
        durabilityChecked: true,
        durability: 'published',
      }
    } else {
      if (name !== 'read_document') throw Error('Unexpected tool')
      const chars = Array.from(json)
      const offset = Number(args.offset)
      const end = fragment && !offset ? chars.indexOf('𐎀') + 1 : chars.length
      const complete = end === chars.length
      reply = {
        title: 'Finding',
        format: 'json',
        revision: 1,
        fragment: !!offset || !complete,
        offset,
        complete,
        content: chars.slice(offset, end).join(''),
        ...(api === 'legacy'
          ? { graph_id: args.graphId, document_id: args.documentId, nextOffset: complete ? null : end }
          : { graphId: args.graphId, documentId: args.documentId, nextCursor: complete ? null : String(end) }),
      }
    }
    mutate(reply, name)
    return reply
  }
  const workspace = {
    writable: true,
    graphId: 'notes',
    label: 'My notes',
    documentHref: (id: string) => '/g/notes?owner=user%3Aexample&explorerDocument=' + id,
    isCurrent: () => current,
  }
  const destination = gardenDestination({ callTool }, workspace)
  return {
    destination,
    requests,
    end: () => {
      current = false
    },
  }
}
describe('Explicit Garden document creation', () => {
  it.each(['legacy', 'current'] as const)(
    'preserves the preview in %s readbacks, even across a non-BMP page boundary',
    async (api) => {
      const { destination, requests } = fixture(api, undefined, true)
      const preview = destination.preview([entry])
      expect(preview).toContain('Second impression?')
      expect(preview).toContain(entry.quads.join('\n'))
      expect(requests).toHaveLength(0)
      const result = await destination.create([entry], 'Finding')
      expect(result.storage).toBe('published')
      expect(requests.map(([k]) => k)).toEqual([
        'create_document_once',
        'read_document',
        'read_document',
      ])
      const write = requests[0][1]
      expect(write.graph_id).toBe('notes')
      expect(result.href).toBe('/g/notes?owner=user%3Aexample&explorerDocument=' + write.document_id)
      const blocks = (write.tiptapJson as { content: { type: string; content: { text: string }[] }[] }).content
      expect(blocks.map((b) => b.content[0].text).join('\n\n')).toBe(preview)
      expect(blocks.at(-1)?.type).toBe('codeBlock')
    },
  )
  it.each([
    'title',
    'graphId',
    'documentId',
    'offset',
    'revision',
    'format',
    'nextCursor',
    'content',
    'complete',
    'graph_id',
    'document_id',
  ])('rejects a mismatched %s without retrying the write', async (key) => {
    const { destination, requests } = fixture('current', (value, name) => {
      if (name === 'read_document') value[key] = 'wrong'
    })
    await expect(destination.create([entry], 'Finding')).rejects.toThrow(/verify/)
    expect(requests.map(([name]) => name)).toEqual(['create_document_once', 'read_document'])
  })
  it('refuses a saved reply whose text was changed', async () => {
    const { destination } = fixture('current', (value, name) => {
      if (name === 'read_document') value.content = String(value.content).replace('Second', 'Third')
    })
    await expect(destination.create([entry], 'Finding')).rejects.toThrow(/verify/)
  })
  it.each([
    ['journaled', true, 'journaled'],
    ['journaled', false, 'unconfirmed'],
    ['published', false, 'unconfirmed'],
    ['pending', false, 'unconfirmed'],
    ['unknown', true, 'unconfirmed'],
  ] as const)('reports storage separately from the text check (%s, %s)', async (state, checked, expected) => {
    const { destination } = fixture('current', (value, name) => {
      if (name !== 'create_document_once') return
      value.durability = state
      value.durabilityChecked = checked
    })
    expect((await destination.create([entry], 'Finding')).storage).toBe(expected)
  })
  it('fails closed on a changed account, a duplicate request or an ambiguous receipt', async () => {
    const { destination, requests, end } = fixture('current', (value) => {
      value.outcome = 'exists'
    })
    const first = destination.create([entry], 'Finding')
    await expect(destination.create([entry], 'Finding')).rejects.toThrow(/already/)
    await expect(first).rejects.toThrow(/verify/)
    end()
    await expect(destination.create([entry], 'Finding')).rejects.toThrow(/changed/)
    expect(requests).toHaveLength(1)
  })
  it('bounds a preview before sending a request', async () => {
    const { destination, requests } = fixture()
    await expect(destination.create([{ ...entry, note: 'x'.repeat(90001) }], 'Finding')).rejects.toThrow(/large/)
    expect(previewDocument([entry])).toContain('A · p. 2')
    expect(requests).toHaveLength(0)
  })
  it('opens known notes once in the selected workspace', () => {
    const id = 'note-' + crypto.randomUUID()
    const url = new URL('https://example.org/g/research?explorerDocument=' + id)
    const once = notebookLink(url, 'research')!
    expect(once('other', [{ id }])).toBeNull()
    expect(once('research', [])).toBeNull()
    expect(once('research', [{ id }])).toBe(id)
    expect(once('research', [{ id }])).toBeNull()
    expect(notebookLink(url, 'other')).toBeNull()
    url.searchParams.set('explorerDocument', '../../elsewhere')
    expect(notebookLink(url, 'research')).toBeNull()
  })
})
