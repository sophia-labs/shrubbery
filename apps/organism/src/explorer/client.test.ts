import { afterEach, describe, expect, it } from 'vitest'
import type { NotebookWorkspace } from '../cell/notebook-links.js'
import { clientAddress, jupyter } from './client.js'
import { mount } from './mount.js'

const gateway = 'https://api.garden.sophia-labs.com'
const endpoint = gateway + '/o/user:john/g/archive/sparql'
const now = '2026-12-20T00:00:00.000Z'

function reader(overrides: Partial<NonNullable<NotebookWorkspace['rdf']>> = {}): NotebookWorkspace {
  return {
    writable: false,
    label: 'Private title',
    graphId: 'archive',
    documentHref: () => 'https://example.org/',
    // The user cannot write a document, but can still read this graph.
    isCurrent: () => false,
    rdf: { gateway, generation: 27, owner: 'user:john', isCurrent: () => true, ...overrides },
  }
}

const dispose: (() => void)[] = []
afterEach(() => {
  for (const done of dispose.splice(0)) done()
})

describe('Taking a live question into another client', () => {
  it('distinguishes two owners of the same graph and requires a current generation', () => {
    expect(clientAddress(reader())).toMatchObject({ endpoint, generation: 27 })
    expect(clientAddress(reader({ owner: 'organization:archive' }))!.endpoint).toBe(
      gateway + '/o/organization:archive/g/archive/sparql',
    )
    expect(clientAddress(reader({ gateway: gateway + '/' }))!.endpoint).toBe(endpoint)
    for (const generation of [0, -1, 1.5, NaN, 2 ** 60])
      expect(clientAddress(reader({ generation }))).toBeUndefined()
    for (const graphId of ['demo/sub', 'aka?owner=runner', 'UPPER', '-wrong', 'many'.repeat(11)])
      expect(clientAddress({ ...reader(), graphId })).toBeUndefined()
    for (const owner of ['user:abc/g/other', 'user:abc%2F', 'everyone:authenticated', 'service:legacy-public:abc'])
      expect(clientAddress(reader({ owner }))).toBeUndefined()
    expect(clientAddress(undefined)).toBeUndefined()
    expect(clientAddress({ ...reader(), rdf: undefined })).toBeUndefined()
    let bound = true
    const ws = reader({ isCurrent: () => bound })
    const first = clientAddress(ws)!
    bound = false
    expect(clientAddress(ws)).toBeUndefined()
    expect(() => jupyter(first, 'ASK {}', now)).toThrow('workspace changed')
  })

  it('never asks for a key at a server chosen by the data, even with a plausible domain', () => {
    const client = clientAddress(reader())!
    for (const other of ['http://api.garden.sophia-labs.com', gateway + '.example', gateway + '@example.org',
      gateway + '/other', gateway + '?token=secret', gateway + ':8100', 'file:///tmp/sparql']) {
      expect(clientAddress(reader({ gateway: other }))).toBeUndefined()
      expect(() => jupyter({ ...client, endpoint: other + '/o/user:x/g/a/sparql' }, 'ASK {}', now)).toThrow()
    }
  })

  it('quotes query lines as data and exports no results or workspace label', () => {
    const client = clientAddress(reader())!
    const query = '# "\'\\\r\n# %test\u2028print(99)\nASK { ?s ?p "🪶"@fr }'
    const file = jupyter(client, query, now)
    const book = JSON.parse(file)
    expect(book).toMatchObject({ nbformat: 4, nbformat_minor: 5 })
    expect(book.cells).toHaveLength(3)
    const [intro, review, run] = book.cells
    expect(intro.source).toContain(now)
    expect(file).not.toContain('Private title')
    expect(run.source).toContain('getpass.getpass')
    expect(run.source).toContain('X-Sophia-Graph-Generation')
    expect(review.source).toContain('generation = "27"')
    expect(review.source).not.toContain('\u2028')
    const lines = review.source.split('query = (\n')[1].split('\n)\n')[0].split('\n')
    expect(lines.map((line: string) => JSON.parse(line)).join('')).toBe(query)
    for (const cell of [review, run])
      expect(cell).toMatchObject({ cell_type: 'code', outputs: [], execution_count: null })
    for (const text of [' ', 'ä'.repeat(524289)])
      expect(() => jupyter(client, text, now)).toThrow('1 MiB')
  })

  function open(workspace: NotebookWorkspace, path = '?owner=user:other&graph=somewhere') {
    const host = document.body.appendChild(document.createElement('div'))
    const calls: string[] = []
    const callTool = (name: string) => {
      calls.push(name)
      throw Error('Local examples must not use the service')
    }
    dispose.push(
      mount(host, {
        graphId: 'archive',
        contract: { rawMcp: { callTool } },
        url: new URL('https://example.org/explorer' + path),
        notebookWorkspace: workspace,
      } as unknown as Parameters<typeof mount>[1]),
      () => host.remove(),
    )
    const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) => host.shadowRoot!.querySelector<T>(selector)!
    return { get, calls }
  }

  // The viewer edits the draft after a successful run and downloads a
  // real .ipynb in scripts/explorer-sample.mts, in Chromium and WebKit.
  it('omits the service for local examples, older contracts and misbound graphs', () => {
    for (const workspace of [{ ...reader(), graphId: 'other' }, { ...reader(), rdf: undefined }]) {
      const { get } = open(workspace)
      get('#query').click()
      expect(get('.rdf-client')).toBeNull()
    }
    const { get, calls } = open(reader(), '?example=hamlet')
    get('[data-act=view][data-id=query]').click()
    expect(get('.rdf-client')).toBeNull()
    expect(calls).toEqual([])
  })
})
