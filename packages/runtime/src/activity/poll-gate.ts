/**
 * The poll gate: one place every timer that reaches a graph asks before it polls (cloud-4 runaway-hazards.md R1, C3-C6).
 *
 * A hosted graph's container stays awake while requests keep arriving, and awake hours are what it costs. A poll nobody is
 * looking at (a hidden tab, a page left on a screen) must therefore not run, and a poll period that comes from graph data
 * (a layout's `refreshSeconds`) must not turn every tab that shows it into a once-a-second keep-alive.
 *
 * Nothing is installed by default: Sophia.app, the self-host and the playground poll exactly as before. The hosted boot
 * installs a gate backed by the page's activity (apps/organism `hostedPollGate`).
 */

/** The request header that marks a request no person is waiting on; the cloud-4 door never wakes a sleeping graph for it. */
export const ACTIVITY_HEADER = 'x-sophia-activity'
export const BACKGROUND_ACTIVITY = 'background'

export interface PollGate {
  /** Whether a poll may reach the network now (the page is visible and the person was active a moment ago). */
  allowed(): boolean
  /** The shortest period for a poll the code chose (a live face). */
  readonly minIntervalMs?: number
  /** The shortest period for a poll whose period comes from graph data (`refreshSeconds`). */
  readonly graphAuthoredMinIntervalMs?: number
}

/** Never shorter than this, gate or no gate: a period of 0 or a fraction of a second is a mistake, not a wish. */
export const POLL_FLOOR_MS = 1_000

let installed: PollGate | null = null

/** Install the page's gate (the hosted boot); `null` removes it. Returns the way to put the previous one back. */
export function installPollGate(gate: PollGate | null): () => void {
  const previous = installed
  installed = gate
  return () => { installed = previous }
}

/** Whether a poll may run now. True when no gate is installed. */
export function pollAllowed(): boolean {
  try { return installed ? installed.allowed() : true } catch { return true }
}

/** The period to poll at: what was asked, never under the gate's floors (and never under one second). */
export function pollIntervalMs(requestedMs: number, options: { readonly graphAuthored?: boolean } = {}): number {
  const floor = Math.max(
    POLL_FLOOR_MS,
    installed?.minIntervalMs ?? 0,
    options.graphAuthored ? installed?.graphAuthoredMinIntervalMs ?? 0 : 0,
  )
  return Number.isFinite(requestedMs) ? Math.max(floor, requestedMs) : floor
}

/**
 * `setInterval` for a poll: the period floored by {@link pollIntervalMs}, and each tick skipped while
 * {@link pollAllowed} says no. Returns the interval handle (clear it with `clearInterval`).
 */
export function setPollInterval(
  tick: () => void,
  requestedMs: number,
  options: { readonly graphAuthored?: boolean } = {},
): ReturnType<typeof setInterval> {
  return setInterval(() => { if (pollAllowed()) tick() }, pollIntervalMs(requestedMs, options))
}
