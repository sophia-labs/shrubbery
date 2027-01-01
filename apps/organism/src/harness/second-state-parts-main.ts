// @ts-nocheck: a scene hands each element only the properties it draws, not the whole of its contract.
/**
 * The parts the shell shows only in states a fresh notebook does not reach: the status bar's states, the faces, the
 * object cards and the workflow views, each a real element with invented facts. `?skin=&theme=&scene=`.
 * scripts/second-state-parts-shots.mts photographs them.
 */
import '@shrubbery/tokens/tokens.css'
import { applySkinTheme } from '@shrubbery/tokens'
import '@shrubbery/components'
import '../../../../packages/runtime/src/index.js'
import '../../../../packages/runtime/src/layout/index.js'
import '../../../../packages/runtime/src/layout/faces/index.js'
import '../../../../packages/runtime/src/layout/faces/agent-entry-view-element.js'
import '../../../../packages/runtime/src/layout/faces/agent-session-family-view-element.js'
import '../../../../packages/runtime/src/layout/faces/bench-dashboard-element.js'
import '../../../../packages/runtime/src/layout/faces/compute-cell-view-element.js'
import '../../../../packages/runtime/src/layout/faces/cuenta-chapter-view-element.js'
import '../../../../packages/runtime/src/layout/faces/home-view-element.js'
import '../../../../packages/runtime/src/layout/faces/inbox-room-view-element.js'
import '../../../../packages/runtime/src/layout/faces/letter-page-view-element.js'
import '../../../../packages/runtime/src/layout/faces/my-work-view-element.js'
import '../../../../packages/runtime/src/layout/faces/object-card-view-element.js'
import '../../../../packages/runtime/src/layout/faces/seat-character-view-element.js'
import '../../../../packages/runtime/src/layout/faces/seele-context-view-element.js'
import '../../../../packages/runtime/src/layout/faces/sparql-table-view-element.js'
import '../../../../packages/runtime/src/layout/faces/stat-scalar-view-element.js'
import '../../../../packages/runtime/src/layout/faces/subject-card-view-element.js'
import '../../../../packages/runtime/src/layout/faces/trace-waterfall-element.js'
import { createFilmstripFace } from '../../../../packages/runtime/src/layout/faces/filmstrip-face.js'
import '../../../../packages/runtime/src/object-view/object-view-element.js'
import '../../../../packages/runtime/src/object-view/injerto-element.js'
import '../../../../packages/runtime/src/object-view/choice-dialog-element.js'
import '../../../../packages/runtime/src/being/being-face-element.js'
import '../../../../packages/runtime/src/workflow-focus.js'
import '../../../../packages/runtime/src/workflow-inspector.js'
import '../../../../packages/runtime/src/workflow-scene.js'
import '../../../../packages/runtime/src/wires-panel/wires-panel.js'
import { createSourceHighlightOverlay, createTargetHighlightOverlay } from '../../../../packages/runtime/src/wire-mode/wire-mode-overlays.js'

const q = new URLSearchParams(location.search)
applySkinTheme({ skin: q.get('skin'), theme: q.get('theme') })
const root = document.getElementById('root')!
const M = (window as any).__models
const el = (tag, props = {}, attrs = {}, parent = root) => {
  if (!customElements.get(tag) && tag.includes('-')) throw new Error(`not defined: ${tag}`)
  const e = tag.includes('-') ? (() => { const t = document.createElement('div'); t.innerHTML = `<${tag}></${tag}>`; return t.firstElementChild })() : document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v as string)
  Object.assign(e, props); parent.append(e); return e
}
const stack = () => el('div', { className: 'stack' })
const C = 'urn:mnemosyne:local:graph:sophia-cluster:projection:correo', B = 'urn:mnemosyne:local:graph:sophia-cluster:projection:cuentas'
const NOW = new Date('2026-09-15T12:00:00.000Z')
const seat = (o = {}) => ({ subject: `${C}:seat:lena`, found: true, isSeat: true, props: {}, seatId: 'lena', title: 'Lena Aas, convenor', seatKind: 'system',
  scope: 'The human conversation, network integration and continuity', parent: null, handoff: 'NOW.md', evidence: ['CASEBOOK.md'], attestation: 'operator-attested-local',
  lettersIn: 477, lettersOut: 515, unacknowledged: 12, recentRuns: [
    { iri: `${C}:run:r-2`, state: 'completed', runtime: 'codex-subagent', at: '2026-09-15T09:00:00.000Z', bodyIdentity: '/root/cold_reader' },
    { iri: `${C}:run:r-1`, state: 'failed', runtime: 'codex', at: '2026-09-14T09:00:00.000Z', bodyIdentity: null }],
  heldBeads: [], correspondents: [{ iri: `${C}:seat:cloud3`, title: 'The boathouse, moving', letters: 208 }], seatStatus: 'confident', agentUri: null, model: null, trigger: null,
  mandate: 'read the gauge without a gap in the record', card: 'The keeper of the tide gauge writes down every reading.', jail: 'never a corrected figure without the first one beside it',
  seals: ['the printed log only'], confidence: '0.7', lastRunAt: null, definitions: [], foldedFrom: ['urn:marsh:keeper:tide-gauge'], supersedes: null,
  capabilities: [{ iri: 'urn:x:cap', name: 'read-gauge', definition: 'read the tide gauge', contract: 'saved plan first', confidence: '0.8', mergeVerdict: 'merged', attestation: 'swarm-graph' }], ...o })
const entry = { seat: seat(), runStats: { completed: 12, failed: 1, open: 0, total: 13, firstAt: '2026-09-01T09:00:00.000Z', lastAt: '2026-09-15T09:00:00.000Z' }, lineage: { ancestor: null, heirs: [] }, habitat: 'the swarm graph, folded into correo', dormancy: 'silent', dormancyBasis: 'no run in ten days' }
const lit = (value) => ({ type: 'literal', value }), int = (value) => ({ type: 'literal', value, datatype: 'http://www.w3.org/2001/XMLSchema#integer' })
const spans = [
  { spanId: 'a', parentSpanId: null, name: 'http.request', startOffsetMs: 0, durationMs: 120 }, { spanId: 'b', parentSpanId: 'a', name: 'lease.acquire', startOffsetMs: 4, durationMs: 20 },
  { spanId: 'c', parentSpanId: 'a', name: 'store.commit', startOffsetMs: 26, durationMs: 80 }, { spanId: 'd', parentSpanId: 'c', name: 'wal.fsync', startOffsetMs: 60, durationMs: 40 }]
const runs = [['r2', 'after', '2026-10-25T10:00:00Z', false], ['r1', 'baseline', '2026-10-24T10:00:00Z', true]].map(([runId, label, startedAt, isBaseline]) => ({ iri: `urn:${runId}`, runId, label, startedAt, gitRev: '019463f', suite: 'core', tier: 'quick', mode: 'solo', loadBefore1m: 1.2, rssPeakMB: 310, isBaseline, abPartner: null, machineClean: runId === 'r1' ? false : true }))
const res = (caseId, kind, p50Ms) => ({ caseId, caseVersion: 1, kind, label: caseId, n: 50, errors: 0, meanMs: p50Ms, p50Ms, p95Ms: p50Ms * 1.8, p99Ms: p50Ms * 2, maxMs: p50Ms * 3, fsyncsPerOpP50: 1, leaseWaitP95Ms: null, leaseHoldP95Ms: null, queueWaitP95Ms: null, slopeMsPer100: null, inputToPaintP50Ms: null, inputToPaintP95Ms: null, longFrameCount: null, longFrameMsTotal: null, requests: null, requestBytes: null })
const step = (s) => ({ job: 'agent', mode: 'once', instructions: '…', ...s })
const agent = (a) => ({ n: null, state: 'done', attempts: 1, queuedAt: 1000, startedAt: 1400, endedAt: 5500, model: 'google/gemini-2.5-flash', turns: 2, tokens: 3544, tools: [], output: null, error: null, ...a })
const blanket = { who: 'dreamer', quote: 'When one of our blankets slips off at night we may dream that we are walking about naked.', documentId: 'doc-freud', blockId: 'block-c01fe85b' }
const thunder = { who: 'Jessen', quote: 'the rolling of thunder takes us into the thick of battle', documentId: 'doc-freud' }
const plan = (o = {}) => ({ title: 'Sleepers, from the app', definition: 'urn:sophia:wf:doc-sleepers:draft', status: 'ready', graphId: 'freud-dreams',
  sources: [{ id: 'book', label: 'Chapter I', documentId: 'doc-freud', documentTitle: 'The Interpretation of Dreams' }],
  steps: [step({ id: 'cutter', label: 'Passage Cutter', reads: ['book'], produces: 'passages' }), step({ id: 'clerk', label: 'Experiment Clerk', mode: 'perItem', over: 'passages', produces: 'candidates', instructions: 'Find each sleep experiment in the passage.' }), step({ id: 'censor', label: 'Quote Censor', mode: 'perItem', checks: 'candidates', over: 'candidates', produces: 'verified' })],
  stacks: [{ id: 'passages', producer: 'cutter', fields: ['text'], items: [{ text: 'I. The External Sensory Stimuli.' }, { text: 'There are a great many stimuli.' }] }, { id: 'candidates', producer: 'clerk', fields: ['who', 'quote'], items: [blanket, thunder] }, { id: 'verified', producer: 'censor', fields: ['who', 'quote'], items: [blanket] }],
  destinations: [{ id: 'notes', label: 'My notes', receives: 'verified', documentId: 'doc-notes', documentTitle: 'My notes' }],
  refused: [{ step: 'censor', item: thunder, why: 'Not in the text. Nearest: the rolling of thunder' }], documentTitles: { 'doc-freud': 'The Interpretation of Dreams' },
  agents: [agent({ label: 'Experiment Clerk #2', step: 'Experiment Clerk', n: 2, state: 'failed', error: 'Connection error.', tokens: 0 }),
    agent({ label: 'Experiment Clerk #3', step: 'Experiment Clerk', n: 3, output: { items: [blanket] }, tools: [{ gate: 'read_blocks', args: { documentId: 'doc-freud' }, at: 2000 }, { gate: 'submit', args: {}, at: 5000 }] }),
    agent({ label: 'Quote Censor #1', step: 'Quote Censor', n: 1, output: { ok: true } }), agent({ label: 'Quote Censor #2', step: 'Quote Censor', n: 2, output: { ok: false, reason: 'Not in the text.', nearest: 'the rolling of thunder' }, attempts: 2 })],
  focus: null, selected: null, onFocus() {}, onSelect() {}, onRun() {}, onOpenDocument() {}, onOpenObject() {}, onEmbedObject() {}, ...o })
const typedPlan = (o) => plan({ stacks: [{ id: 'candidates', producer: 'clerk', fields: [], items: M.json, itemClass: M.itemClass, objects: [M.typed, M.unfit] }], unfitSittings: [{ step: 'clerk', sitting: 'Experiment clerk #3', violations: ['the answer was not a list of dream reports'] }], ...o })
const wires = { outgoingWires: Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, predicate: 'http://mnemosyne.ai/vocab#supports', predicateLabel: 'supports', otherDocumentId: `d${i}`, otherGraphId: 'g', otherBlockId: `b${i}`, localBlockId: 'lb', otherTitle: `Transect ${i + 1}`, otherSnippet: 'Nine stakes at ten metre intervals.', localSnippet: 'The plants sort themselves into bands.', bidirectional: i === 1 })),
  incomingWires: [{ id: 'in', predicate: 'http://mnemosyne.ai/vocab#contradicts', predicateLabel: 'contradicts', otherDocumentId: 'q', otherGraphId: 'g', otherTitle: 'Open questions', bidirectional: false }], wiredBlockIds: ['lb'] }
const contested = { status: 'ready', objectKey: 'k', vocab: 'koch-morse', className_: 'Bookmark', objectId: 'abc', title: 'My bookmark', provenance: 'mirror', epoch: 'inc-1:3:hash',
  fields: [{ label: 'title', fullLabel: 'title', value: 'Claim A', kind: 'state' }, { label: 'pages', fullLabel: 'pages', value: '20', kind: 'metric' }], shownOf: 2, lastWriter: 'offline-client' }
const prop = (o) => ({ operationId: 'op-a', sourceVersion: '0000aaaa11112222', baseVersion: 'root', record: { title: 'Claim A' }, fields: [{ label: 'title', fullLabel: 'title', value: 'Claim A', kind: 'state' }], projected: false, ...o })
const cuenta = { subject: `${B}:cuenta:g`, found: true, localId: 'g', props: {}, title: 'The slice is accepted', beadKind: 'gate', status: 'open', owner: 'lena', venue: 'human', priority: 0, note: 'Read the receipt first.', createdAt: null, evidence: [],
  edges: [{ edge: 'partOf', target: `${B}:cuenta:w1`, title: 'W1 — The Slice', status: 'open' }, { edge: 'needs', target: `${B}:cuenta:rp`, title: 'repoint clients', status: 'open' }], rendiciones: [], ready: true }
const budget = { admissionStatus: 'admitted', runtimeKind: 'prime', allocationState: 'reserved', allocationHoldKind: null, settledActualCostUsdMicros: null, allocatedTurns: 12, allocatedWallTimeMs: 60000, allocatedTokens: 40000, allocatedCostUsdMicros: 250000, allocatedArtifactBytes: 1048576 }
const child = (childName, o) => ({ childName, childSessionId: `session-${childName}-0123456789abcdef`, depth: 1, registrationStatus: 'registered', registeredAt: '2026-09-15T09:00:00.000Z', sessionState: 'open', childRunState: 'running', budget, materialization: { generation: 1, state: 'running', workerState: 'running', kernelState: 'running', faultKind: null, recoverable: null }, ...o })

const copyStatus = { badges: [] }
const lena = { id: 'a', name: 'Lena', color: '#b0307a', sessionCount: 1, isSelf: true }
const tomas = { id: 'b', name: 'Tomas', color: '#1d6fb8', sessionCount: 1 }
const barDoc = { itemCount: 16, itemCountInSidebar: true, documentStats: { words: 282, characters: 1800, readingTimeMinutes: 1 }, documentExportAvailable: true, syncState: 'synced', presence: [lena] }
const localBar = { ...barDoc, runtimeMode: 'local', sourceStatus: copyStatus }
const BAR_POPUPS = [
  ['Two people here', { ...localBar, presence: [lena, tomas] }],
  ['Details of the local copy', { ...localBar, openSource: true }],
  ['Details, hosted', { ...localBar, runtimeMode: 'hosted', openSource: true }],
  ['One person here, opened', { ...localBar, openPresenceId: 'a' }],
  ['Two people here, one opened', { ...localBar, presence: [lena, tomas], openPresenceId: 'b' }],
]
const BAR_STATES = [
  ['Local, with the copy status, sidebar open', localBar],
  ['Local, with the copy status, sidebar closed', { ...localBar, leftCollapsed: true }],
  ['Local, no copy status, sidebar open', { ...localBar, sourceStatus: null }],
  ['Local, no copy status, sidebar closed', { ...localBar, sourceStatus: null, leftCollapsed: true }],
  ['Hosted, with the copy status, sidebar open', { ...localBar, runtimeMode: 'hosted' }],
  ['Hosted, with the copy status, sidebar closed', { ...localBar, runtimeMode: 'hosted', leftCollapsed: true }],
  ['Hosted, no copy status', { ...localBar, runtimeMode: 'hosted', sourceStatus: null }],
  ['Local, disconnected', { ...localBar, syncState: 'disconnected', presence: [] }],
  ['Hosted, disconnected', { ...localBar, runtimeMode: 'hosted', syncState: 'disconnected', presence: [] }],
]
const bars = async (cases) => {
  const s = stack(); s.style.padding = '0'
  for (const [title, { openSource, ...props }] of cases) {
    const box = el('div', {}, {}, s); box.style.cssText = /etails|opened/.test(title) ? 'flex:none;height:300px;display:flex;flex-direction:column' : 'flex:none'
    el('p', { textContent: title }, { style: 'margin:12px 0 6px 12px' }, box)
    const bar = el('mn-bottom-bar', props, { style: /etails|opened/.test(title) ? 'margin-top:auto' : '' }, box)
    await bar.updateComplete
    if (openSource) { bar.shadowRoot.querySelector('.source-indicator').click(); await bar.updateComplete }
  }
}

const SCENES = {
  'bar-states': () => bars(BAR_STATES),
  'bar-details': () => bars(BAR_POPUPS.slice(0, 3)),
  'bar-people': () => bars(BAR_POPUPS.slice(3)),
  'agent-entry': () => el('sh-agent-entry-view', { subjectIri: entry.seat.subject, now: () => NOW, entry, status: 'ready' }),
  'agent-tile': () => { const s = el('div', { className: 'tiles' }); for (const m of [1, 2]) el('sh-agent-entry-view', { mode: 'tile', subjectIri: entry.seat.subject, now: () => NOW, entry, status: 'ready' }, { mode: 'tile' }, s) },
  'agent-session-family': () => el('sh-agent-session-family-view', { status: 'ready', family: { parentSessionId: 'session-parent-0123456789abcdef', parentState: 'open', projectionRevision: 4, parentMaterialization: null,
    budgetAccount: { directAcceptedChildren: 2, maxChildren: 8, occupiedChildren: 1, maxConcurrentChildren: 4, budgetCostSpentUsdMicros: 100000, budgetCostReservedUsdMicros: 250000, budgetCostRemainingUsdMicros: 650000, budgetCostMaxUsdMicros: 1000000, budgetAccountRevision: 3, budgetAccountExhausted: false },
    children: [child('scout', {}), child('critic', { childRunState: 'failed', sessionState: 'faulted', materialization: { generation: 2, state: 'faulted', workerState: 'faulted', kernelState: 'faulted', faultKind: 'worker_oom', recoverable: true } })] } }),
  bench: () => el('sh-bench-dashboard', { runs, status: 'ready', baseRunId: 'r1', currentRunId: 'r2', baseResults: [res('write.edit_block', 'write', 12), res('read.document', 'read', 5)], currentResults: [res('write.edit_block', 'write', 9), res('read.document', 'read', 7)], chartCaseId: 'write.edit_block',
    series: [14, 12, 13, 9].map((p50Ms, i) => ({ runId: `r${i}`, label: `r${i}`, gitRev: `019463${i}`, startedAt: `2026-10-2${i}T10:00:00Z`, caseVersion: 1, p50Ms, p95Ms: p50Ms * 1.7, fsyncsPerOpP50: 1 })), exemplars: [{ iri: 'urn:e', rank: 1, wallMs: 120 }], exemplarRank: 1, spans, traceStatus: 'ready' }),
  trace: () => el('sh-trace-waterfall', { spans, heading: 'write.edit_block, 120 ms' }, {}, stack()),
  'compute-cell': () => { const s = stack(); el('sh-compute-cell-view', { status: 'ready', cell: { cellIri: 'urn:c', ordinal: 1, generation: 1, source: 'QUADRAT_M2 = 0.25\nprint(16 / QUADRAT_M2)', status: 'ok', executionCount: 3, outputs: [{ kind: 'stream', name: 'stdout', text: '64.0' }], startedAt: 0, completedAt: 40, durationMs: 40, cellDigest: 'abcdef0123456789' } }, {}, s)
    el('sh-compute-cell-view', { status: 'ready', cell: { cellIri: 'urn:c2', ordinal: 2, generation: 1, source: 'density(None)', status: 'error', executionCount: 4, outputs: [{ kind: 'error', error: { ename: 'TypeError', evalue: 'object of type NoneType has no len()', traceback: ['line 1, in density'] } }], startedAt: 0, completedAt: 12, durationMs: 12, cellDigest: 'fedcba9876543210' } }, {}, s) },
  'cuenta-chapter': () => el('sh-cuenta-chapter-view', { status: 'ready', subjectIri: cuenta.subject, reading: cuenta, canAct: true, witness: 'lena', word: 'yes' }),
  'cuenta-focus': async () => { const v = el('sh-cuenta-chapter-view', { status: 'ready', subjectIri: cuenta.subject, reading: cuenta, canAct: true, witness: 'lena' }); await v.updateComplete; v.shadowRoot.querySelector('.stage').scrollTop = 9999; v.shadowRoot.querySelector('.words input').click(); await v.updateComplete; v.shadowRoot.querySelector('textarea').focus() },
  home: () => el('sh-home-view'),
  'inbox-room': () => el('sh-inbox-room-view', { status: 'ready', canAct: true, witness: 'lena', reading: { owner: 'lena', seats: [`${C}:seat:lena`], reader: 'lena',
    gates: [{ iri: `${B}:cuenta:n`, title: 'the name of the surface', priority: 2, createdAt: '2026-09-16T04:00:00Z', blockers: [], ready: true }, { iri: `${B}:cuenta:d`, title: 'the dormant agents', priority: 1, createdAt: '2026-09-16T05:00:00Z', blockers: [{ target: `${B}:cuenta:w11`, status: 'open' }], ready: false }],
    letters: [{ iri: `${C}:letter:a`, from: `${C}:seat:chat`, fromTitle: 'Tomas Berg', to: `${C}:seat:lena`, kind: 'question', at: '2026-09-13T20:11:15Z', excerpt: 'Does the commission extend to the account plane?', conversation: 'chat' }],
    returns: [{ iri: `${B}:rendicion:r1`, forCuenta: `${B}:cuenta:w2`, forTitle: 'W2 — seats and letters', verdict: 'done', witness: 'tomas', summary: 'W2 complete, proven on the real cell.', renderedAt: '2026-09-16T05:30:00Z', word: null }], counts: { gates: 2, ready: 1, letters: 1, returns: 1 } } }),
  'letter-page': () => el('sh-letter-page-view', { status: 'ready', subjectIri: `${C}:letter:x`, reading: { subject: `${C}:letter:x`, found: true, isLetter: true, props: {}, messageId: 'x', kind: 'answer', conversation: 'chat-archive', at: '2026-09-13T23:46:50.295Z', from: { iri: `${C}:seat:chat`, title: 'Tomas Berg' }, to: { iri: `${C}:seat:lena`, title: 'Lena Aas' }, excerpt: 'First return. Milestone 1 proven.', bodyPath: 'notes/RETURN.md', bodySha256: '4e8197b0c63fafbd50263f9be05ff765', attestation: 'operator-attested-local', provenance: [],
    replyTo: { iri: `${C}:letter:p`, kind: 'request', at: '2026-09-13T20:00:00.000Z', from: { iri: `${C}:seat:lena`, title: 'Lena Aas' }, excerpt: 'Commission' }, replies: [], acks: [] } }),
  'my-work': () => el('sh-my-work-view', { status: 'ready', reading: { owner: 'tomas', groups: [{ status: 'open', beads: [{ iri: `${B}:cuenta:w5`, title: 'W5 Board stance', kind: 'task', status: 'open', priority: 1, createdAt: '2026-09-16T05:00:00Z', partOf: `${B}:cuenta:d`, partTitle: 'El Despacho' }] }, { status: 'done', beads: [{ iri: `${B}:cuenta:w2`, title: 'W2 — seats and letters', kind: 'wave', status: 'done', priority: 0, createdAt: '2026-09-15T20:00:00Z', partOf: null, partTitle: null }] }], gatedOn: [], counts: { held: 2, open: 1, inProgress: 0, gatedOn: 0 } } }),
  'object-card': () => el('sh-object-card-view', contested),
  'object-card-contested': () => el('sh-object-card-view', { ...contested, stance: 'contested', provisionalHead: true, conflictId: 'c', contestReason: 'two writers proposed different values', unavailable: [], proposals: [prop({ projected: true, observer: 'device-a', causalOrder: 5 }), prop({ operationId: 'op-b', sourceVersion: '1111bbbb33334444' })] }),
  seat: () => el('sh-seat-character-view', { status: 'ready', subjectIri: seat().subject, now: () => NOW, reading: seat() }),
  'seele-context': () => { const s = el('div', { className: 'tiles' }); const report = { clean: false, contractHash: 'abcdef0123456789', declaredObjects: [1, 2], tripleCount: 40, producer: 'seelec', compilerVersion: '0.4', diagnostics: [{ severity: 'error', message: 'A reading names no source.', code: 'E12', anchor: 'reading-3' }, { severity: 'error', message: 'An unknown class.', code: 'E07', anchor: 'object-1' }] }
    el('sh-seele-context-view', { contractName: 'marsh-reading', snapshot: { revision: 1, source: 'x', region: null, sourceError: null, report, compiledSource: 'x', compileError: null, seal: { kind: 'refused', errorCount: 2 } } }, {}, s)
    el('sh-seele-context-view', { contractName: 'marsh-reading', snapshot: { revision: 1, source: 'x', region: null, sourceError: null, report: { ...report, clean: true }, compiledSource: 'x', compileError: null, seal: { kind: 'sealed', contractHash: 'abcdef0123456789', compilerVersion: '0.4' } } }, {}, s) },
  'sparql-table': () => el('sh-sparql-table-view', { status: 'ready', queryKind: 'select', durationMs: 3, columns: ['plant', 'zone', 'count'], rows: [{ plant: lit('Smooth cordgrass'), zone: lit('Low marsh'), count: int('28') }, { plant: lit('Glasswort'), zone: lit('Panne'), count: int('58') }] }),
  'stat-subject': () => { const s = el('div', { className: 'tiles' }); el('sh-stat-scalar-view', { status: 'ready', label: 'Active runs', value: '120', unit: 'ms', delta: { text: '+12', direction: 'up', tone: 'good' }, series: [3, 5, 4, 8, 9] }, {}, s)
    el('sh-stat-scalar-view', { status: 'ready', label: 'Failures', value: '4', delta: { text: '+2', direction: 'up', tone: 'bad' }, series: [1, 1, 2, 4] }, {}, s)
    el('sh-subject-card-view', { status: 'ready', subjectIri: 'urn:x', title: 'the-witness', fields: [{ label: 'urn:x#expectedSeq', value: '10' }, { label: 'urn:x#witness', value: 'the-witness' }] }, {}, s); el('sh-stat-scalar-view', { status: 'ready', label: 'Queue', value: '0', delta: { text: '0', direction: 'flat', tone: 'neutral' } }, {}, s) },
  filmstrip: () => { const t = el('div'); t.style.height = '100%'; const f = { capturedAt: '2026-08-01T12:00:00Z', graphId: 'g', runId: 'r', scenarioId: 's', beatId: 'beat-1', engine: 'camoufox', operation: 'edit-block', manifest: {} }
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
    createFilmstripFace().mount({ target: t, descriptor: { params: {} }, lease: { value: { frames: [{ ...f, status: 'ready', screenshot: new Blob([png], { type: 'image/png' }) }, { ...f, status: 'error', error: 'the manifest is missing' }] } } }) },
  'object-view-card': () => { const s = stack(); el('sh-object-view', { model: M.typed, graphId: 'g' }, { slot: 'card' }, s); el('sh-object-view', { model: M.unfit, graphId: 'g' }, { slot: 'card' }, s); el('sh-object-view', { model: M.typed, graphId: 'g', stance: 'contested' }, { slot: 'card' }, s) },
  'object-view-pane': () => el('sh-object-view', { model: M.typed, graphId: 'g' }, { slot: 'pane' }, stack()),
  'object-view-unfit-pane': () => { const s = stack(); el('sh-object-view', { model: M.unfit, graphId: 'g' }, { slot: 'pane' }, s); el('sh-object-view', { model: M.typed, graphId: 'g' }, { slot: 'inline' }, s) },
  injerto: () => { const s = stack(); el('p', { textContent: 'A sentence of the page above the graft, in the reader’s own words.' }, {}, s); el('sh-injerto', { model: M.typed, status: 'ready', iri: M.typed.iri, graphId: 'g' }, {}, s); el('p', { textContent: 'And one below it.' }, {}, s); el('sh-injerto', { model: M.unfit, status: 'ready', iri: M.unfit.iri, graphId: 'g' }, {}, s); el('sh-injerto', { status: 'absent', iri: 'urn:x:gone', label: 'Meier', classLabel: 'Dream report', graphId: 'g' }, {}, s) },
  'choice-dialog': () => el('sh-choice-dialog', { heading: 'Embed in which document?', items: [{ id: 'a', label: 'My notes on chapter I', sub: 'Freud / notes' }, { id: 'b', label: 'The Interpretation of Dreams', sub: 'Freud' }, { id: 'c', label: 'Maury, Le sommeil et les rêves', tag: 'Source' }] }, {}, document.body),
  being: () => { const s = stack(); const face = { agentId: 'agent-62517a586738e5e9', iri: 'urn:sophia:agent:agent-62517a586738e5e9', mark: {}, name: 'Experiment Clerk', stepId: 'clerk', checks: false, kind: 'extractor', models: ['google/gemini-2.5-flash'], sittings: 5, done: 4, failed: 1, working: 0, askedAgain: 1 }; el('sh-being-face', { face, variant: 'card' }, {}, s); el('sh-being-face', { face, variant: 'line' }, {}, s) },
  'wf-focus-step': () => el('sh-workflow-focus', { plan: plan({ focus: { key: 'step:clerk' } }) }),
  'wf-focus-agent': () => el('sh-workflow-focus', { plan: plan({ focus: { key: 'step:clerk', item: 3 } }) }),
  'wf-focus-check': () => el('sh-workflow-focus', { plan: plan({ focus: { key: 'step:censor', item: 2 } }) }),
  'wf-focus-failed': () => el('sh-workflow-focus', { plan: plan({ focus: { key: 'step:clerk', item: 2 } }) }),
  'wf-focus-stack': () => el('sh-workflow-focus', { plan: typedPlan({ focus: { key: 'stack:candidates' } }) }),
  'wf-focus-item': () => el('sh-workflow-focus', { plan: plan({ focus: { key: 'stack:candidates', item: 1 } }) }),
  'wf-inspector': () => { const s = el('div', { className: 'tiles' }); el('sh-workflow-inspector', { plan: plan() }, {}, s); el('sh-workflow-inspector', { plan: plan({ selected: 'step:clerk' }) }, {}, s) },
  'wf-inspector-stack': () => { const s = el('div', { className: 'tiles' }); el('sh-workflow-inspector', { plan: plan({ selected: 'stack:candidates' }) }, {}, s); el('sh-workflow-inspector', { plan: plan({ selected: 'step:censor' }) }, {}, s) },
  'wf-scene': () => el('sh-workflow-scene', { plan: plan({ selected: 'step:clerk' }) }),
  'wf-scene-focus': async () => { const v = el('sh-workflow-scene', { plan: plan({ selected: 'step:clerk' }) }); await new Promise((r) => setTimeout(r, 1500)); const n = [...v.shadowRoot.querySelectorAll('.node')]; (window as any).__focusTab = () => (n.find((x) => x.hasAttribute('data-selected')) ?? n[0]).focus() },
  'injerto-contested': () => { const s = stack(); el('p', { textContent: 'A sentence of the page above the graft.' }, {}, s); el('sh-injerto', { model: { ...M.typed, stance: 'contested' }, status: 'ready', iri: M.typed.iri, graphId: 'g' }, {}, s); el('sh-injerto', { model: M.unfit, status: 'ready', iri: M.unfit.iri, graphId: 'g' }, {}, s) },
  'errors-inbox': async () => { const s = el('div', { className: 'tiles' }); el('sh-inbox-room-view', { status: 'error', error: 'the graph did not answer' }, {}, s)
    el('sh-inbox-room-view', { status: 'ready', canAct: true, witness: 'lena', readStates: new Map([[`${B}:rendicion:r1`, { phase: 'refused', at: 'witness', message: 'the reading has no witness' }]]), reading: { owner: 'lena', seats: [], reader: 'lena', gates: [], letters: [],
      returns: [{ iri: `${B}:rendicion:r1`, forCuenta: `${B}:cuenta:w2`, forTitle: 'W2 — seats and letters', verdict: 'done', witness: 'tomas', summary: 'W2 complete.', renderedAt: '2026-09-16T05:30:00Z', word: null }], counts: { gates: 0, ready: 0, letters: 0, returns: 1 } } }, {}, s) },
  'errors-my-work': () => el('sh-my-work-view', { status: 'error', error: 'the graph did not answer' }),
  'focus-object-view': () => { SCENES['object-view-card'](); (window as any).__focus = 'button.quiet' },
  'focus-injerto': () => { SCENES.injerto(); (window as any).__focus = '.door' },
  'focus-choice': () => { SCENES['choice-dialog'](); (window as any).__focus = 'li:nth-child(2) button' },
  'focus-wf-focus': () => { SCENES['wf-focus-agent'](); (window as any).__focus = '.up' },
  'focus-wf-crumb': () => { SCENES['wf-focus-agent'](); (window as any).__focus = '.crumbs button' },
  'focus-wf-inspector': () => { SCENES['wf-inspector-stack'](); (window as any).__focus = '.item button.quiet' },
  'focus-object-card': () => { SCENES['object-card-contested'](); (window as any).__focus = '.proposal-actions button' },
  'focus-inbox': () => { SCENES['inbox-room'](); (window as any).__focus = 'button.read' },
  'wires-many': async () => { const s = el('div', { className: 'tiles' }); const cap = { createDocumentWire: true, open: true, context: true, refresh: true, pin: true, delete: true }
    const ctx = { o1: { status: 'ready', data: { mode: 'toc', title: 'Transect 2', blocks: [{ id: 'b0', type: 'heading', level: 2, text: 'Where the stakes stand', isTarget: false }, { id: 'b1', type: 'paragraph', level: null, text: 'Nine stakes at ten metre intervals, from the upland edge to the creek.', isTarget: true }] } } }
    const p = el('sh-wires-panel', { bundle: wires, wireContexts: ctx, capabilities: cap, localGraphId: 'g', localDocumentId: 'year', localDocumentTitle: 'The salt marsh through a year', showClose: true }, {}, s); await p.updateComplete
    p.shadowRoot.querySelector('[data-wire-id="o1"] .context').click(); await p.updateComplete
    el('sh-wires-panel', { bundle: { outgoingWires: [], incomingWires: [], wiredBlockIds: [] }, capabilities: cap, localGraphId: 'g', localDocumentId: 'q', localDocumentTitle: 'Open questions' }, {}, s) },
  'wire-mode': () => { const s = stack(); const a = el('p', { textContent: 'Cordgrass stands alone in the low marsh.' }, {}, s); const b = el('p', { textContent: 'Nine stakes at ten metre intervals.' }, {}, s); s.style.gap = '40px'; createSourceHighlightOverlay({ doc: document, target: a }); createTargetHighlightOverlay({ doc: document }).setTarget(b) },
}
;(window as any).__scenes = Object.keys(SCENES)
;(async () => { try { await SCENES[q.get('scene')]?.() } catch (e) { (window as any).__error = String(e?.stack ?? e) } (window as any).__done = true })()
