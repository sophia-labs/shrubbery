/**
 * The room as a lobby of threads, the room list, and the services behind chat. Pure.
 */

import { readBudget } from './budget.js'
import { agentByUri, personName } from './directory.js'
import type { GvAgent, GvDirectory, GvThread, GvUserId } from './types.js'

/** A Matrix room as the room list shows it. */
export interface GvRoom {
  readonly roomId: string
  /** `m.room.name` */
  readonly name: string
  /** The space it is in (`m.space.child`), e.g. "Sophia". */
  readonly space: string
  /** One line about the room (`m.room.topic`). */
  readonly topic?: string
  readonly threads: readonly GvThread[]
}

export type GvThreadState = 'running' | 'waiting' | 'needs-approval' | 'spent' | 'idle' | 'dormant'

export interface GvThreadSummary {
  readonly threadKey: string
  readonly title: string
  readonly startedBy: string
  readonly agents: readonly GvAgent[]
  readonly state: GvThreadState
  readonly lastLine: { readonly who: string; readonly text: string; readonly ts: number } | null
  readonly messages: number
}

export const THREAD_STATE_WORDS: Readonly<Record<GvThreadState, string>> = {
  running: 'an agent is answering',
  waiting: 'waiting for a person',
  'needs-approval': 'waiting for approval',
  spent: 'budget spent',
  idle: 'idle',
  dormant: 'resting',
}

/** One thread, as a card in the lobby. */
export function summarizeThread(thread: GvThread, dir: GvDirectory): GvThreadSummary {
  const root = thread.items.find(i => 'eventId' in i && i.eventId === thread.rootEventId)
  const rootText = root && 'text' in root ? root.text : ''
  const title = rootText.split('\n')[0]!.trim()
  const agents = thread.sessions.map(s => agentByUri(dir, s.agentUri)).filter((a): a is GvAgent => !!a)
  const pending = thread.items.some(i => i.type === 'approval' && i.request.state === 'pending')
  let state: GvThreadState
  if (pending) state = 'needs-approval'
  else if (thread.waitingOn) state = 'waiting'
  else if (thread.sessions.some(s => s.state === 'running')) state = 'running'
  else if (thread.sessions.length && thread.sessions.every(s => readBudget(s.budget).level === 'spent')) state = 'spent'
  else if (thread.sessions.length && thread.sessions.every(s => s.state === 'dormant')) state = 'dormant'
  else state = 'idle'
  let lastLine: GvThreadSummary['lastLine'] = null
  for (let i = thread.items.length - 1; i >= 0 && !lastLine; i -= 1) {
    const item = thread.items[i]!
    if (item.type === 'person' || item.type === 'agent') lastLine = { who: personName(dir, item.sender), text: item.text.replace(/\s*\n\s*/g, ' / '), ts: item.ts }
    else if (item.type === 'notice') lastLine = { who: 'Grapevine', text: item.text, ts: item.ts }
  }
  const messages = thread.items.filter(i => i.type === 'person' || i.type === 'agent' || i.type === 'notice').length
  return { threadKey: thread.threadKey, title, startedBy: thread.startedBy, agents, state, lastLine, messages }
}

/** Threads that want a person go first, then by their last line, newest first. */
export function orderThreads(summaries: readonly GvThreadSummary[]): GvThreadSummary[] {
  const wants = (s: GvThreadSummary) => (s.state === 'waiting' || s.state === 'needs-approval' ? 0 : 1)
  return [...summaries].sort((a, b) => wants(a) - wants(b) || (b.lastLine?.ts ?? 0) - (a.lastLine?.ts ?? 0))
}

/** What the room list says beside a room: how many threads want a person. */
export function roomAttention(room: GvRoom): number {
  return room.threads.filter(t => t.waitingOn || t.items.some(i => i.type === 'approval' && i.request.state === 'pending')).length
}

// ── the services behind chat ──

export type GvServiceState = 'running' | 'starting' | 'stopped' | 'restarting' | 'error' | 'unavailable'

/** What a status strip reads: the engine's service statuses and the chat server's own status. */
export interface GvServices {
  readonly chatServer: {
    readonly state: GvServiceState
    /** `serverName`, fixed for ever at the first start. */
    readonly serverName: string
    /** `client.url`: where a Matrix app on this computer connects. */
    readonly clientUrl: string
    readonly federationOff: boolean
    readonly reason?: string
  }
  readonly grapevine: { readonly state: GvServiceState; readonly ready: boolean; readonly reason?: string }
  readonly compute: { readonly state: GvServiceState; readonly reason?: string }
  /** A model key is set (by name only; the value is never read). */
  readonly modelKey: boolean
  /** The owner consented to run records (`--grant compute`). */
  readonly recordsConsent: boolean
  /** The graph Grapevine writes the chat into. */
  readonly graph: string
  readonly owner: GvUserId
}

export type GvTone = 'ok' | 'warn' | 'bad' | 'off'

export interface GvStatusItem {
  readonly id: 'chat-server' | 'grapevine' | 'compute'
  readonly label: string
  readonly tone: GvTone
  readonly word: string
  readonly detail: string
}

const STATE_TONE: Readonly<Record<GvServiceState, GvTone>> = {
  running: 'ok', starting: 'warn', restarting: 'bad', error: 'bad', stopped: 'off', unavailable: 'bad',
}

/** The three items of the status strip, in plain words. */
export function statusItems(s: GvServices): GvStatusItem[] {
  const compute: GvStatusItem = s.compute.state === 'running'
    ? { id: 'compute', label: 'Sophia Compute', tone: s.modelKey ? 'ok' : 'warn', word: s.modelKey ? 'running' : 'running, no model key', detail: s.modelKey ? 'Agents answer with a model.' : 'Without a model key, a program answers and says so. Set one with “gardend chat key set”.' }
    : { id: 'compute', label: 'Sophia Compute', tone: STATE_TONE[s.compute.state], word: s.compute.state, detail: s.compute.reason ?? 'Agents cannot answer until Sophia Compute runs: “gardend service enable choreograph”.' }
  return [
    { id: 'chat-server', label: 'Chat server', tone: STATE_TONE[s.chatServer.state], word: s.chatServer.state, detail: s.chatServer.reason ?? `${s.chatServer.serverName} · a Matrix app on this computer connects at ${s.chatServer.clientUrl}` },
    { id: 'grapevine', label: 'Grapevine', tone: s.grapevine.state === 'running' && !s.grapevine.ready ? 'warn' : STATE_TONE[s.grapevine.state], word: s.grapevine.state === 'running' ? (s.grapevine.ready ? 'ready' : 'starting') : s.grapevine.state, detail: s.grapevine.reason ?? `Writes the chat into the graph “${s.graph}” and asks its agents to answer.` },
    compute,
  ]
}
