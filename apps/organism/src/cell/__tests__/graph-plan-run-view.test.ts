import { afterEach, describe, expect, it, vi } from 'vitest'
import { followGraphPlanRun, type GraphPlanRunView, mergeRunViewSteps, readGraphPlanRunItems, tallyFromRunView } from '../graph-plan.js'

// The pane follows a live run over Compute's run view (2026-12-16): one stream of the whole view, then only the steps
// that change, then `end`.

const SERVICE = { origin: 'http://127.0.0.1:7677', token: 'tok', mount: '/services/choreograph' }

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

/** A response body that hands the text over in small pieces, as a network does: frames split anywhere. */
function chunked(text: string, size = 7): Response {
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size))
      controller.close()
    },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
}

afterEach(() => vi.unstubAllGlobals())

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
    const fetch = vi.fn(async () => chunked(stream))
    vi.stubGlobal('fetch', fetch)
    const seen: GraphPlanRunView[] = []
    await followGraphPlanRun(SERVICE, 'wfr-1', (view) => seen.push(view), new AbortController().signal)
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:7677/services/choreograph/api/workflows/runs/wfr-1/view', expect.objectContaining({ headers: expect.objectContaining({ Accept: 'text/event-stream', Authorization: 'Bearer tok' }) }))
    expect(seen.map((v) => [v.seq, v.run.status, v.steps[0]?.activity?.summary])).toEqual([
      [3, 'running', 'thinking'],
      [5, 'running', 'read document: note-1'],
      [9, 'completed', 'answered with 16 items'],
    ])
    expect(seen.at(-1)?.totals.produced).toBe(16)
  })

  it('refuses a stream it cannot open, so the pane polls instead', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
    await expect(followGraphPlanRun(SERVICE, 'wfr-gone', () => {}, new AbortController().signal)).rejects.toThrow(/HTTP 404/)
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
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(results))))
    const items = await readGraphPlanRunItems(SERVICE, 'wfr-1')
    expect([...items]).toEqual([['urn:sophia:wf:doc-x#points', [{ text: 'a' }, { text: 'b' }]]])
  })
})
