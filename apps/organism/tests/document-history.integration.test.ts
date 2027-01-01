/**
 * REAL INTEGRATION: what the Version history leaf asks of gardend.
 *
 * Both sides of a comparison are stored XML flattened by one function, so a document that has not changed must
 * compare as equal; the engine's own text and the editor's do not.
 */
import '@shrubbery/components/doc-history-panel'
import { existsSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { WebSocket as NodeWebSocket } from 'ws'
import { CommandRegistryImpl, createContextChannels, createShellNavigation } from '@shrubbery/nucleus'
import { createValidatedLayoutDocument } from '@shrubbery/nucleus/layout'
import { EditorRoomPool } from '@shrubbery/runtime/collab/editor-room-pool'
import {
  createDocumentHistoryService,
  readVersionPair,
  type DocumentHistoryService,
} from '@shrubbery/runtime/editor-services/document-history-service'
import { NoteChangedSinceHistoryOpened } from '@shrubbery/runtime/editor-services/document-history-restore'
import { createDocumentSnapshotService } from '@shrubbery/runtime/editor-services/document-snapshot-service'
import { FaceRegistry } from '@shrubbery/runtime/layout/face-registry'
import { createDocHistoryFace, createDocHistoryResourceAdapter } from '@shrubbery/runtime/layout/faces/doc-history-face'
import { createLeafHosts } from '@shrubbery/runtime/layout/leaf-host'
import { createMemoryLeafViewStateStore } from '@shrubbery/runtime/layout/leaf-view-state'
import { LayoutResourceBroker } from '@shrubbery/runtime/layout/resource-broker'
import { LayoutSurfaceController } from '@shrubbery/runtime/layout/surface-host'
import { documentCanBeChanged } from '../src/cell/document-access.js'
import { createGardendContract, type GardendContract } from '../src/cell/gardend-contract.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'

const GARDEN_BIN = resolveGardendBin()
const GRAPH = 'history'

/** Real HTTP. happy-dom's `fetch` applies a browser's cross-origin rules and drops the token. */
const nodeFetch = ((url: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
  const request = httpRequest(url, { method: init.method, headers: init.headers as Record<string, string> }, (answer) => {
    const chunks: Buffer[] = []
    answer.on('data', (chunk: Buffer) => chunks.push(chunk))
    answer.on('end', () => {
      const status = answer.statusCode ?? 0
      resolve(new Response(status === 204 ? null : Buffer.concat(chunks), { status, statusText: answer.statusMessage }))
    })
  })
  request.on('error', reject)
  request.end(init.body as string | undefined)
})) as typeof fetch

/** One of each block the editor writes, with the marks and atoms that hold text. */
const EVERYTHING = [
  '<heading level="2">Tidal creek</heading>',
  '<paragraph>The creek <bold>fills</bold> &amp; empties, 3 &lt; 4. <tagChip name="tides"/> <wikilink targetDocId="year" label="The year"/></paragraph>',
  '<bulletList><listItem><paragraph>one</paragraph></listItem><listItem><paragraph>two</paragraph></listItem></bulletList>',
  '<orderedList><listItem><paragraph>first</paragraph></listItem></orderedList>',
  '<blockquote><paragraph>said <italic>once</italic><hardBreak/>and again</paragraph></blockquote>',
  '<codeBlock language="py">x = 1\n  y &lt; 2</codeBlock>',
  '<horizontalRule/>',
  '<table><tableRow><tableCell><paragraph>high</paragraph></tableCell><tableCell><paragraph>06:12</paragraph></tableCell></tableRow></table>',
].join('')

describe('REAL INTEGRATION: document history', () => {
  let cell: GardendCell
  let contract: GardendContract
  let history: DocumentHistoryService
  /** What happens to a call on its way to the engine: the line breaks, or someone else writes first. */
  let onTheWay: ((tool: string, args: Readonly<Record<string, unknown>>) => unknown) | null = null

  const write = (documentId: string, content: string) =>
    contract.mcp.toolsCall('write_document', { graphId: GRAPH, documentId, content, format: 'xml', awaitDurable: true })
  const create = async (documentId: string, ...contents: string[]) => {
    await contract.mcp.toolsCall('create_document', { graphId: GRAPH, documentId, title: `Note ${documentId}` })
    for (const content of contents) await write(documentId, content)
  }
  const saved = async (documentId: string): Promise<string> => {
    await history.save(GRAPH, documentId)
    const { snapshots } = await history.list(GRAPH, documentId, 10)
    expect(snapshots[0]!.isManual).toBe(true)
    return snapshots[0]!.id
  }

  const stored = async (documentId: string): Promise<unknown> => {
    const answer = await contract.rawMcp.callTool('read_document', { graphId: GRAPH, documentId, format: 'xml' })
    return (answer as { content: unknown }).content
  }

  beforeAll(async () => {
    if (!existsSync(GARDEN_BIN)) {
      throw new Error(`gardend binary not found at ${GARDEN_BIN}. This test REQUIRES the real binary (set GARDEN_BIN).`)
    }
    cell = await spawnGardend({ readyTimeoutMs: 60_000 })
    contract = createGardendContract({
      transport: { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' },
      crdtWebSocketPolyfill: NodeWebSocket as never,
    })
    history = createDocumentHistoryService({
      snapshots: createDocumentSnapshotService({
        resolveBaseUrl: () => cell.apiUrl,
        headers: () => ({ authorization: `Bearer ${cell.token}` }),
      }, (async (url: string, init?: RequestInit) => {
        await onTheWay?.(`${init?.method ?? 'GET'} versions`, {})
        return nodeFetch(url, init)
      }) as typeof fetch),
      tools: {
        async callTool(name, args) {
          await onTheWay?.(name, args)
          return contract.rawMcp.callTool(name, args)
        },
      },
    })
    await contract.mcp.toolsCall('create_graph', { graph_id: GRAPH, title: 'History' })
  })
  afterEach(() => { onTheWay = null })
  afterAll(async () => { await cell?.kill() })

  it('lists versions newest first, with how many are kept beyond the limit', async () => {
    await create('listed', '<paragraph>one</paragraph>', '<paragraph>two</paragraph>', '<paragraph>three</paragraph>')
    const newest = await saved('listed')
    const all = await history.list(GRAPH, 'listed', 50)
    expect(all.snapshots[0]!.id).toBe(newest)
    expect(all.totalCount).toBe(all.snapshots.length)
    const one = await history.list(GRAPH, 'listed', 1)
    expect(one.snapshots.map(({ id }) => id)).toEqual([newest])
    expect(one.totalCount).toBe(all.snapshots.length)
  })

  it('reads two versions of an unchanged document as equal, whatever is in it, and loses nothing', async () => {
    await create('same', EVERYTHING)
    const first = await saved('same')
    const second = await saved('same')
    const { older, newer } = await readVersionPair(history, GRAPH, 'same', first, second)
    const live = await history.text(GRAPH, 'same', 'live')
    expect(older.text).toBe(newer.text)
    expect(live.text).toBe(older.text)
    expect(live.revision).toEqual(expect.any(Number))
    expect(live.title).toBe('Tidal creek')
    expect(live.text.split('\n')).toEqual([
      '## Tidal creek',
      expect.stringMatching(/^The creek \*\*fills\*\* & empties, 3 < 4\. #tides\s?\[\[The year\]\]$/),
      '- one',
      '- two',
      '1. first',
      expect.stringMatching(/^> said \*once\*$/),
      '> and again',
      '```py',
      'x = 1',
      '  y < 2',
      '```',
      '---',
      '| high | 06:12 |',
    ])
  })

  it('reads every page of a long document', async () => {
    const lines = Array.from({ length: 900 }, (_, index) => `Line ${index} ${'of the tide table '.repeat(6)}`.trim())
    await create('long', lines.map((line) => `<paragraph>${line}</paragraph>`).join(''))
    expect((await history.text(GRAPH, 'long', 'live')).text.split('\n')).toEqual(lines)
  })

  it('restores a version exactly', async () => {
    await create('restored', EVERYTHING)
    const version = await saved('restored')
    const before = await history.text(GRAPH, 'restored', version)
    await write('restored', '<paragraph>Something else.</paragraph>')
    const { revision, text } = await history.text(GRAPH, 'restored', 'live')
    expect(text).toBe('Something else.')
    await expect(history.restore({ graphId: GRAPH, documentId: 'restored', snapshotId: version, expectedRevision: revision! }))
      .resolves.toBe('restored')
    expect((await history.text(GRAPH, 'restored', 'live')).text).toBe(before.text)
  })

  it('refuses to restore over a change the person has not seen, and writes nothing', async () => {
    await create('changed', '<paragraph>First.</paragraph>')
    const version = await saved('changed')
    const { revision } = await history.text(GRAPH, 'changed', 'live')
    await write('changed', '<paragraph>Written elsewhere.</paragraph>')
    await expect(history.restore({ graphId: GRAPH, documentId: 'changed', snapshotId: version, expectedRevision: revision! }))
      .rejects.toBeInstanceOf(NoteChangedSinceHistoryOpened)
    expect((await history.text(GRAPH, 'changed', 'live')).text).toBe('Written elsewhere.')
  })

  it('restores onto a blank document, and leaves no empty block above', async () => {
    await create('blank', '<paragraph data-block-id="first">First.</paragraph>')
    const version = await saved('blank')
    await write('blank', '<paragraph data-block-id="empty"></paragraph>')
    const { revision } = await history.text(GRAPH, 'blank', 'live')
    await history.restore({ graphId: GRAPH, documentId: 'blank', snapshotId: version, expectedRevision: revision! })
    expect(await stored('blank')).toBe('<paragraph data-block-id="first">First.</paragraph>')
  })

  it.each(['stored', 'typed'] as const)('keeps what is %s in a blank document while a version is being restored onto it', async (how) => {
    const documentId = `blank-${how}`
    await create(documentId, '<paragraph>First.</paragraph>')
    const version = await saved(documentId)
    await write(documentId, '<paragraph data-block-id="empty"></paragraph>')
    const { revision } = await history.text(GRAPH, documentId, 'live')
    const room = contract.crdt.open({ kind: 'doc', graphId: GRAPH, docId: documentId }, undefined)
    try {
      await room.whenSynced
      let written = false
      // Just before the first call that changes anything.
      onTheWay = async (tool) => {
        if (written || (tool !== 'delete_blocks' && tool !== 'write_document')) return
        written = true
        if (how === 'stored') {
          await write(documentId, '<paragraph data-block-id="empty">Typed meanwhile.</paragraph>')
          return
        }
        const paragraph = (room.doc as Y.Doc).getXmlFragment('content').get(0) as Y.XmlElement
        paragraph.insert(0, [new Y.XmlText('Typed meanwhile.')])
        await new Promise((resolve) => setTimeout(resolve, 150)) // the room has it, and the engine has not yet stored it
      }
      const restoring = history.restore({ graphId: GRAPH, documentId, snapshotId: version, expectedRevision: revision! })
      if (how === 'stored') await expect(restoring).rejects.toBeInstanceOf(NoteChangedSinceHistoryOpened)
      else await restoring
      await expect.poll(async () => (await history.text(GRAPH, documentId, 'live')).text, { timeout: 10_000 }).toContain('Typed meanwhile.')
    } finally {
      room.destroy()
    }
  })

  it('keeps a labelled copy, deletes a version, and reports what the engine refuses in its own words', async () => {
    await create('kept', '<paragraph>Keep me.</paragraph>')
    const version = await saved('kept')
    await history.bookmark(GRAPH, 'kept', version, 'Before the storm')
    const { snapshots } = await history.list(GRAPH, 'kept', 10)
    expect(snapshots.map(({ label }) => label)).toContain('Before the storm')
    await history.remove(GRAPH, 'kept', version)
    expect((await history.list(GRAPH, 'kept', 10)).snapshots.map(({ id }) => id)).not.toContain(version)

    await expect(history.list(GRAPH, 'absent', 10)).rejects.toThrow(/^document not found: absent$/)
    await expect(history.list('nowhere', 'kept', 10)).rejects.toThrow(/^graph not found: nowhere$/)
  })

  it('knows a read-only document', async () => {
    await create('mine', '<paragraph>Mine.</paragraph>')
    expect(await documentCanBeChanged(contract.restConcrete, GRAPH, 'mine')).toBe(true)

    const room = contract.crdt.open({ kind: 'workspace', graphId: GRAPH }, undefined)
    try {
      await room.whenSynced
      const entry = (room.doc as Y.Doc).getMap<Y.Map<unknown>>('documents').get('mine')!
      entry.set('readOnly', true)
      await expect.poll(() => documentCanBeChanged(contract.restConcrete, GRAPH, 'mine'), { timeout: 20_000 }).toBe(false)
    } finally {
      room.destroy()
    }
  })

  describe('the leaf', () => {
    const V1 = 'The first text.'
    const V2 = 'The second text.'
    const NOW = 'The text as it is.'
    const ELSEWHERE = 'Written elsewhere.'
    const paragraph = (text: string): string => `<paragraph>${text}</paragraph>`
    const live = async (documentId: string): Promise<string> => (await history.text(GRAPH, documentId, 'live')).text
    const brokenLine = (tool: string, args: Readonly<Record<string, unknown>>): void => {
      if (tool === 'read_document' && args.format === 'xml') throw new Error('The connection was lost.')
    }

    type Panel = HTMLElement & { status: string; diffStatus: string; busy: boolean; olderId: string; newerId: string; newerText: string; actionError: string; beforeMissing: boolean; diffStyle: string; updateComplete: Promise<unknown> }
    const closers: (() => Promise<void>)[] = []
    afterEach(async () => {
      onTheWay = null
      for (const close of closers.splice(0)) await close()
    })

    /** Two versions of a document, and the leaf over it. The person says yes to every question, unless `whileAsked` gives false. */
    async function open(documentId: string, whileAsked?: () => Promise<unknown>) {
      onTheWay = null
      await create(documentId, paragraph(V1))
      const v1 = await saved(documentId)
      await write(documentId, paragraph(V2))
      const v2 = await saved(documentId)
      await write(documentId, paragraph(NOW))
      return Object.assign(await openLeaf(documentId, { whileAsked }), { v1, v2 })
    }

    async function openLeaf(documentId: string, { whileAsked, line = null, before }: {
      whileAsked?: () => Promise<unknown>
      line?: typeof onTheWay
      before?: number
    } = {}) {
      const stage = document.createElement('div')
      document.body.append(stage)
      /** The text drawn on the right, and whether it is the document as it is. */
      const drawn = () => {
        const panel = stage.querySelector('mn-doc-history-panel') as Panel
        return {
          live: panel.newerId === 'live',
          text: [...panel.shadowRoot!.querySelectorAll('[data-side="newer"] .line-text')].map((line) => line.textContent!.trim()).filter(Boolean).join('\n'),
        }
      }
      const registry = new FaceRegistry()
      registry.register(createDocHistoryFace({ loadPanel: async () => {} }))
      const broker = new LayoutResourceBroker()
      broker.registerAdapter(createDocHistoryResourceAdapter({ pool: new EditorRoomPool(contract.crdt), history, canChange: async () => true }))
      const commands = new CommandRegistryImpl()
      const questions: { readonly message: string; readonly live: boolean; readonly text: string }[] = []
      const hosts = createLeafHosts({
        viewState: createMemoryLeafViewStateStore(),
        shell: { context: createContextChannels(), navigation: createShellNavigation({}), commands },
        ui: () => ({
          async confirm({ message }) {
            questions.push({ message: message ?? '', ...drawn() })
            return await whileAsked?.() !== false
          },
        }),
      })
      const now = new Date().toISOString()
      const showing = (shown: string, descriptorRevision: number) => {
        const layout = createValidatedLayoutDocument({
          schemaVersion: 1, layoutId: documentId, scope: 'session', graphId: null, rootNodeId: 'leaf', createdAt: now, updatedAt: now,
          nodes: { leaf: { kind: 'leaf', id: 'leaf', descriptorRevision, descriptor: {
            schemaVersion: 1, faceId: 'doc.history', resource: { kind: 'document', graphId: GRAPH, documentId: shown }, ...(before ? { params: { before } } : {}),
          } } },
        }, { isFaceRegistered: registry.toFaceRegistrationPredicate() })
        if (!layout.ok) throw new Error(JSON.stringify(layout.diagnostics))
        return layout.doc
      }
      onTheWay = line
      const controller = new LayoutSurfaceController(stage, { registry, broker, leafHosts: () => hosts })
      closers.push(async () => {
        await controller.dispose()
        stage.remove()
      })
      controller.setSize(900, 700)
      controller.setDocument(showing(documentId, 0))
      await controller.whenReady()
      let panel = stage.querySelector('mn-doc-history-panel') as Panel
      const still = async (): Promise<void> => {
        await expect.poll(() => [panel.getAttribute('aria-busy'), panel.busy, panel.diffStatus === 'loading'], { timeout: 10_000 }).toEqual(['false', false, false])
        await panel.updateComplete
      }
      await still()
      const run = async (command: string): Promise<void> => {
        await commands.get(command, 'leaf')!.run({} as never)
        await still()
      }
      return {
        get panel() { return panel },
        questions,
        offers: (command: string) => commands.get(command, 'leaf')!.when?.({} as never) ?? true,
        run,
        async show(another: string) {
          controller.setDocument(showing(another, 1))
          await controller.whenReady()
          panel = stage.querySelector('mn-doc-history-panel') as Panel
          await still()
        },
        restore: () => run('history.restore'),
        refresh: () => run('history.refresh'),
        async compare(olderId: string, newerId: string) {
          panel.dispatchEvent(new CustomEvent('mn-doc-history-cursor-change', { detail: { olderId, newerId, focusedSide: 'older' } }))
          await still()
        },
        async bookmark(snapshotId: string) {
          panel.dispatchEvent(new CustomEvent('mn-doc-history-bookmark', { detail: { snapshotId } }))
          await still()
        },
        drawn,
      }
    }

    it('opens at the version from before a moment, or says there is none', async () => {
      const { v1 } = await open('moment')
      const { snapshots } = await history.list(GRAPH, 'moment', 50)
      const at = Number(snapshots.find(({ id }) => id === v1)!.createdAt)
      expect((await openLeaf('moment', { before: at + 1 })).panel.olderId).toBe(v1)
      expect((await openLeaf('moment', { before: 1 })).panel).toMatchObject({ olderId: '', beforeMissing: true })
    })

    it('keeps how two versions are compared for another document, but not which', async () => {
      await open('other')
      const leaf = await open('chosen')
      await leaf.compare(leaf.v1, leaf.v2)
      leaf.panel.dispatchEvent(new CustomEvent('mn-doc-history-diff-style-change', { detail: { diffStyle: 'unified' } }))
      await leaf.show('other')
      expect(leaf.panel).toMatchObject({ newerId: 'live', diffStyle: 'unified', olderId: (await history.list(GRAPH, 'other', 1)).snapshots[0]!.id })
    })

    it('does nothing when the answer is no', async () => {
      const leaf = await open('declined', async () => false)
      const kept = (await history.list(GRAPH, 'declined', 50)).totalCount
      await leaf.compare(leaf.v1, 'live')
      await leaf.restore()
      leaf.panel.dispatchEvent(new CustomEvent('mn-doc-history-delete', { detail: { snapshotId: leaf.v1 } }))
      await expect.poll(() => leaf.questions.length).toBe(2)
      expect(await live('declined')).toBe(NOW)
      expect((await history.list(GRAPH, 'declined', 50)).totalCount).toBe(kept)
    })

    it('shows a failed save, until one succeeds', async () => {
      const leaf = await open('saving')
      onTheWay = (call) => { if (call === 'POST versions') throw new Error('The connection was lost.') }
      await leaf.run('history.save-version')
      expect(leaf.panel.actionError).toBe('The connection was lost.')
      onTheWay = null
      await leaf.run('history.save-version')
      expect(leaf.panel.actionError).toBe('')
    })

    it('when its first list could not be read, it reads again after the next change', async () => {
      await open('late')
      await closers.pop()!()
      const leaf = await openLeaf('late', { line: (call) => { if (call === 'GET versions') throw new Error('The connection was lost.') } })
      expect(leaf.panel.status).toBe('error')
      expect(leaf.offers('history.restore')).toBe(false)
      onTheWay = null
      await write('late', paragraph(ELSEWHERE))
      await expect.poll(() => [leaf.panel.status, leaf.panel.newerText], { timeout: 10_000 }).toEqual(['ready', ELSEWHERE])
    })

    it('with the document unread, Restore asks nothing and writes nothing', async () => {
      const { v1 } = await open('unread')
      await closers.pop()!()
      const leaf = await openLeaf('unread', { line: brokenLine })
      await leaf.compare(v1, 'live')
      expect(leaf.panel).toMatchObject({ status: 'ready', diffStatus: 'error' })
      await leaf.restore()
      onTheWay = null
      expect(await live('unread')).toBe(NOW)
      expect(leaf.questions).toEqual([])

      await leaf.restore()
      expect(leaf.questions).toHaveLength(1)
      expect(await live('unread')).toBe(V1)
    })

    it('a write while the question is open is not overwritten, even when the first comparison had failed', async () => {
      const { v1 } = await open('asked')
      await closers.pop()!()
      const leaf = await openLeaf('asked', { whileAsked: () => write('asked', paragraph(ELSEWHERE)), line: brokenLine })
      await leaf.compare(v1, 'live')
      onTheWay = null
      await leaf.restore()
      expect(leaf.questions).toHaveLength(1)
      expect(await live('asked')).toBe(ELSEWHERE)
      expect(leaf.panel.actionError).toMatch(/^The document changed/)
      expect(leaf.drawn()).toEqual({ live: true, text: ELSEWHERE })
    })

    it.each(['bookmark', 'refresh'] as const)('comparing two versions, a write and then a %s: Restore is refused, and shows the write', async (act) => {
      const documentId = `compared-${act}`
      const leaf = await open(documentId)
      await leaf.compare(leaf.v1, leaf.v2)
      expect(leaf.drawn()).toEqual({ live: false, text: V2 })
      await write(documentId, paragraph(ELSEWHERE))
      await leaf[act](leaf.v1)
      await leaf.restore()
      expect(await live(documentId)).toBe(ELSEWHERE)
      expect(leaf.panel.actionError).toMatch(/^The document changed/)
      expect(leaf.drawn()).toEqual({ live: true, text: ELSEWHERE })
    })

    it('after a refusal, a second press restores, because the write is now on the screen', async () => {
      const leaf = await open('refused')
      await leaf.compare(leaf.v1, leaf.v2)
      await write('refused', paragraph(ELSEWHERE))
      await leaf.restore()
      expect(await live('refused')).toBe(ELSEWHERE)
      await leaf.restore()
      expect(leaf.questions).toHaveLength(2)
      expect(leaf.questions[1]).toMatchObject({ live: true, text: ELSEWHERE })
      expect(await live('refused')).toBe(V1)
    })

    it('after a refusal, a second press does nothing while the write cannot be shown', async () => {
      const leaf = await open('refused-unread')
      await leaf.compare(leaf.v1, leaf.v2)
      await write('refused-unread', paragraph(ELSEWHERE))
      onTheWay = brokenLine
      await leaf.restore()
      await leaf.restore()
      onTheWay = null
      expect(await live('refused-unread')).toBe(ELSEWHERE)
      expect(leaf.panel.actionError).not.toContain('now shows it')
      expect(leaf.questions).toHaveLength(1)
    })

    it('a second restore of its own needs no Refresh in between', async () => {
      const leaf = await open('twice')
      await leaf.compare(leaf.v1, leaf.v2)
      await leaf.restore()
      expect(await live('twice')).toBe(V1)
      await leaf.compare(leaf.v2, leaf.v1)
      await leaf.restore()
      expect(leaf.panel.actionError).toBe('')
      expect(await live('twice')).toBe(V2)
    })
  })
})
