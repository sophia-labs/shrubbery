/**
 * The hosted app's poll gate (cloud-4 runaway-hazards.md R1): a poll that reaches a graph runs only while the page is
 * visible and the person did something in the last few minutes, never faster than a live face needs, and never faster
 * than once a minute when its period comes from graph data (a layout's `refreshSeconds`). Installed by the hosted boot
 * (main.ts prepareHostedDeployment); everywhere else no gate is installed and polls run as they always did.
 */
import type { PollGate } from '@shrubbery/runtime'
import type { PageActivity } from './page-activity.js'

/** No input for this long and the page's polls stop until the person is back (sockets wait for PageActivity's 15 minutes). */
export const HOSTED_POLL_IDLE_MS = 3 * 60_000
/** The shortest period of a poll the code chose (the agent-session face asked for 1 s). */
export const HOSTED_POLL_MIN_MS = 5_000
/** The shortest period of a poll whose period comes from graph data. */
export const HOSTED_GRAPH_AUTHORED_POLL_MIN_MS = 60_000

export function hostedPollGate(
  activity: PageActivity,
  doc: Pick<Document, 'visibilityState'> | undefined = typeof document === 'undefined' ? undefined : document,
  options: { readonly idleMs?: number } = {},
): PollGate {
  const idleMs = options.idleMs ?? HOSTED_POLL_IDLE_MS
  return {
    allowed: () => doc?.visibilityState !== 'hidden' && !activity.isAsleep() && activity.idleForMs() < idleMs,
    minIntervalMs: HOSTED_POLL_MIN_MS,
    graphAuthoredMinIntervalMs: HOSTED_GRAPH_AUTHORED_POLL_MIN_MS,
  }
}
