import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followGraphPlanRun, type GraphPlanRunView, mergeRunViewSteps, readGraphPlanRunItems, tallyFromRunView } from '../graph-plan.js'

// The pane follows a live run over Compute's run view (2026-12-16): one stream of the whole view, then only the steps
// that change, then `end`. A real HTTP server on this page's origin stands where gardend's proxy does.

type Answer = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>
let server: Server
let answer: Answer
let seen: { path: string | undefined; accept: string | undefined; authorization: string | undefined }[]
let service: { origin: string; token: string; mount: string }
const page = globalThis.window as unknown as { readonly happyDOM?: { setURL(url: string): void }; readonly location: { href: string } }
let original = ''

beforeEach(async () => {
  seen = []
  server = createServer((request, response) => {
    seen.push({ path: request.url, accept: request.headers.accept, authorization: request.headers.authorization })
    void answer(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  service = { origin, token: 'tok', mount: '/services/choreograph' }
  original = page.location.href
  page.happyDOM?.setURL(`${origin}/`)
})
afterEach(async () => {
  page.happyDOM?.setURL(original)
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const step = (over: Partial<GraphPlanRunView['steps'][number]> = {}): GraphPlanRunView['steps'][number] => ({
  key: 'urn:sophia:wf:doc-x#reader',
  iri: 'urn:sophia:wf:doc-x#reader',
  label: 'the Reader',
  state: 'running',
  model: { provider: 'llamacpp', model: 'qwen3.8-27b' },
  sittings: { queued: 0, running: 1, done: 0, failed: 0 },
  produced: 0,
  activity: { kind: 'thinking', summary: 'thinking' },
  ...over,
})

const first: GraphPlanRunView = {
  run: { id: 'wfr-1', status: 'running', approvedBy: 'user:owner' },
  totals: { produced: 0, tokens: 0, toolCalls: 0, wallMs: 0 },
  steps: [step()],
  seq: 3,
}

/** Send the text in small pieces, as a network does: frames split anywhere. */
async function inPieces(response: ServerResponse, text: string, size = 7): Promise<void> {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  for (let i = 0; i < text.length; i += size) {
    response.write(text.slice(i, i + size))
    await new Promise((resolve) => setImmediate(resolve))
  }
  response.end()
}

describe('following a run in the pane (2026-12-16)', () => {
  it('reads the whole view, then each change merged into it, until the run ends', async () => {
    const doing = step({ activity: { kind: 'tool', summary: 'read document: note-1' } })
    const done = step({ state: 'done', sittings: { queued: 0, running: 0, done: 1, failed: 0 }, produced: 16, activity: { kind: 'answered', summary: 'answered with 16 items' } })
    const stream = [
      ':keepalive\n\n',
      `event: view\ndata: ${JSON.stringify(first)}\n\n`,
      `event: steps\ndata: ${JSON.stringify({ seq: 5, run: first.run, totals: first.totals, steps: [doing] })}\n\n`,
      `event: steps\ndata: ${JSON.stringify({ seq: 9, run: { ...first.run, status: 'completed' }, totals: { ...first.totals, produced: 16 }, steps: [done] })}\n\n`,
      `event: end\ndata: ${JSON.stringify({ status: 'completed' })}\n\n`,
    ].join('')
    answer = (_request, response) => inPieces(response, stream)
    const views: GraphPlanRunView[] = []
    await followGraphPlanRun(service, 'wfr-1', (view) => views.push(view), new AbortController().signal)
    expect(seen).toEqual([{ path: '/services/choreograph/api/workflows/runs/wfr-1/view', accept: 'text/event-stream', authorization: 'Bearer tok' }])
    expect(views.map((v) => [v.seq, v.run.status, v.steps[0]?.activity?.summary])).toEqual([
      [3, 'running', 'thinking'],
      [5, 'running', 'read document: note-1'],
      [9, 'completed', 'answered with 16 items'],
    ])
    expect(views.at(-1)?.totals.produced).toBe(16)
  })

  it('refuses a stream it cannot open, so the pane polls instead', async () => {
    answer = (_request, response) => { response.writeHead(404).end('{}') }
    await expect(followGraphPlanRun(service, 'wfr-gone', () => {}, new AbortController().signal)).rejects.toThrow(/HTTP 404/)
  })

  it('keeps unchanged steps and adds new ones when a frame names only some', () => {
    const checker = step({ key: 'urn:sophia:wf:doc-x#censor', iri: 'urn:sophia:wf:doc-x#censor', label: 'the Censor', state: 'waiting', activity: null })
    const merged = mergeRunViewSteps({ ...first, steps: [step(), checker] }, { seq: 4, steps: [{ ...checker, state: 'running' }] })
    expect(merged.steps.map((s) => [s.label, s.state])).toEqual([
      ['the Reader', 'running'],
      ['the Censor', 'running'],
    ])
    expect(merged.run).toBe(first.run)
    expect(mergeRunViewSteps(first, { steps: [checker] }).steps).toHaveLength(2)
  })

  it('tallies steps by label as the pane always has: started counts every sitting that has begun', () => {
    const view = { ...first, steps: [step({ sittings: { queued: 2, running: 1, done: 3, failed: 1 } })] }
    expect(tallyFromRunView(view).get('the Reader')).toEqual({ started: 5, done: 3, failed: 1 })
  })

  it('gathers the items handed back so far by the collection each step produces', async () => {
    const results = {
      steps: [
        { produces: 'urn:sophia:wf:doc-x#points', items: [{ item: { text: 'a' } }, { item: { text: 'b' } }] },
        { produces: null, items: [{ item: 'ignored' }] },
      ],
    }
    answer = (_request, response) => { response.end(JSON.stringify(results)) }
    const items = await readGraphPlanRunItems(service, 'wfr-1')
    expect([...items]).toEqual([['urn:sophia:wf:doc-x#points', [{ text: 'a' }, { text: 'b' }]]])
  })
})
