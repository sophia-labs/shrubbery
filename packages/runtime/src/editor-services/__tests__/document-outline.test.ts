/** The outline of a document, read from its Y.Doc: held to what a real editor on the same Y.Doc says. */
import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { EditorRoomPool } from '../../collab/editor-room-pool.js'
import { createLiveCollabEditor, liveHeadingOutline } from '../../collab/live-editor.js'
import { InProcessCrdtBackend } from '../../harness/in-process-crdt-backend.js'
import { createDocumentOutlines } from '../document-outline.js'

const heading = (id: string, level: number, text: string, more = ''): string => `<h${level} data-block-id="${id}"${more}>${text}</h${level}>`
const paragraph = (id: string, text: string, more = ''): string => `<p data-block-id="${id}"${more}>${text}</p>`
const under = (indent: number): string => ` data-indent="${indent}"`

const SEED = [
  paragraph('p0', 'Before any heading.'),
  heading('h1', 1, 'The <strong>salt</strong> marsh'),
  paragraph('p1', 'A meadow.'),
  heading('h2', 2, 'Bands', under(1)),
  paragraph('p2', 'By depth.', under(2)),
  heading('h3', 3, 'Low marsh', under(2)),
  '<pre data-block-id="code"><code>stake 7</code></pre>',
  paragraph('p3', 'Cordgrass.', under(3)),
  heading('h4', 2, 'Creeks'),
  heading('h5', 2, ''),
].join('')

const closers: (() => void)[] = []
afterEach(() => { for (const close of closers.splice(0).reverse()) close() })

function page() {
  const backend = new InProcessCrdtBackend()
  const pool = new EditorRoomPool(backend)
  const service = createDocumentOutlines({ pool, hasText: (_graphId, documentId) => documentId !== 'board' })
  closers.push(() => backend.destroyAll())
  const lease = service.acquire('g', 'd')
  const doc = backend.roomDocument({ kind: 'doc', graphId: 'g', docId: 'd' }) as Y.Doc
  const element = document.body.appendChild(document.createElement('div'))
  const editor: Editor = createLiveCollabEditor({ element, doc })
  closers.push(() => { editor.destroy(); element.remove() })
  editor.commands.setContent(SEED)
  let told = 0
  lease.outline.subscribe(() => { told += 1 })
  return { pool, service, ...lease, editor, told: () => told }
}
const paused = () => new Promise((resolve) => setTimeout(resolve, 220))
function caretIn(editor: Editor, id: string): void {
  editor.state.doc.descendants((node, at) => {
    if (node.attrs['data-block-id'] === id) editor.commands.setTextSelection(at + 1)
  })
}

describe('the outline of a document', () => {
  it('is what the editor says it is: as written, folded, and zoomed into a block', async () => {
    const { outline, editor } = page()
    await paused()
    expect(outline.headings().map(({ id, level, text }) => [id, level, text])).toEqual([
      ['h1', 1, 'The salt marsh'], ['h2', 2, 'Bands'], ['h3', 3, 'Low marsh'], ['h4', 2, 'Creeks'], ['h5', 2, ''],
    ])
    const same = (within: string | null) => expect(outline.headings(within)).toEqual(liveHeadingOutline(editor))
    same(null)
    for (const id of ['h1', 'h2', 'p1', 'h4']) {
      editor.commands.zoomIntoBlock(id)
      same(id)
    }
    editor.commands.zoomOut()
    for (const id of ['h2', 'h1', 'h4']) {
      caretIn(editor, id)
      editor.commands.toggleCollapse()
      await paused()
      same(null)
      editor.commands.zoomIntoBlock('h2')
      same('h2')
      editor.commands.zoomOut()
    }
    editor.commands.collapseAll()
    await paused()
    same(null)
    expect(outline.headings('not there')).toEqual(outline.headings())
  })

  it('tells of a heading once its writer pauses, and of typing in a paragraph not at all', async () => {
    const { outline, editor, told } = page()
    await paused()
    const [before, count] = [outline.headings(), told()]
    caretIn(editor, 'p1')
    for (const letter of 'salt and mud') editor.commands.insertContent(letter)
    await paused()
    expect(told()).toBe(count)
    expect(outline.headings()).toBe(before)
    caretIn(editor, 'h4')
    for (const letter of 'Tidal ') editor.commands.insertContent(letter === ' ' ? { type: 'text', text: ' ' } : letter)
    expect(told()).toBe(count)
    await paused()
    expect(told()).toBe(count + 1)
    expect(outline.headings().find(({ id }) => id === 'h4')!.text).toBe('Tidal Creeks')
    expect(outline.headings()).toEqual(liveHeadingOutline(editor))
  })

  it('says which heading a block stands under, among those that are shown', async () => {
    const { outline } = page()
    await paused()
    const of = (blockId: string, within: string | null = null) => outline.headingOf(blockId, outline.headings(within))
    expect(['p0', 'h1', 'p1', 'p3', 'h4', 'gone'].map((id) => of(id))).toEqual([null, 'h1', 'h1', 'h3', 'h4', null])
    expect(outline.headingOf('p3', outline.headings().slice(0, 1))).toBe('h1')
    expect(of('p1', 'h2')).toBeNull()
  })

  it('is one reading for all who hold it, and lets the room go with the last', async () => {
    const { service, outline, release, pool } = page()
    const second = service.acquire('g', 'd')
    expect(second.outline).toBe(outline)
    release()
    release()
    expect(pool.snapshot().attachmentCount).toBe(1)
    second.release()
    expect(pool.snapshot().attachmentCount).toBe(0)
    const board = service.acquire('g', 'board').outline
    expect([board.hasText, board.ready, board.headings()]).toEqual([false, true, []])
    expect(pool.snapshot().roomCount).toBe(0)
  })
})
