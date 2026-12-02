/**
 * The hosted poll gate (cloud-4 runaway-hazards.md R1) over the real PageActivity and a real happy-dom document and window:
 * polls run while the page is visible and the person was active in the last few minutes; never faster than 5 s (a live
 * face) or 60 s (a period from graph data). Time is PageActivity's own `now` option, moved by hand.
 */
import { Window } from 'happy-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { installPollGate, pollAllowed, pollIntervalMs } from '@shrubbery/runtime'
import { HOSTED_POLL_IDLE_MS, hostedPollGate } from '../hosted-poll-gate.js'
import { PageActivity } from '../page-activity.js'

let page: Window
let restore: (() => void) | null = null
afterEach(async () => { restore?.(); restore = null; await page?.happyDOM.close() })

function harness() {
  page = new Window({ url: 'https://garden.example.invalid/' })
  const doc = page.document.implementation.createHTMLDocument()
  let visibility: DocumentVisibilityState = 'visible'
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility })
  let now = 1_000_000
  const activity = new PageActivity({
    document: doc as unknown as Document,
    window: page as unknown as Window & typeof globalThis,
    hiddenGraceMs: 120_000, idleMs: 15 * 60_000, inputThrottleMs: 0, now: () => now,
  })
  activity.enable()
  restore = installPollGate(hostedPollGate(activity, doc as unknown as Document))
  const show = (visible: boolean) => { visibility = visible ? 'visible' : 'hidden'; doc.dispatchEvent(new page.Event('visibilitychange')) }
  return { activity, show, advance: (ms: number) => { now += ms }, type: () => page.dispatchEvent(new page.Event('keydown')) }
}

describe('the hosted poll gate', () => {
  it('lets a poll run while the page is visible and the person was active; not while hidden; not after a few idle minutes', () => {
    const h = harness()
    expect(pollAllowed()).toBe(true)
    h.show(false)
    expect(pollAllowed(), 'a hidden tab polls nothing').toBe(false)
    h.show(true)
    expect(pollAllowed()).toBe(true)
    h.advance(HOSTED_POLL_IDLE_MS + 1)
    expect(pollAllowed(), 'a page left on a screen polls nothing').toBe(false)
    h.type()
    expect(pollAllowed(), 'the person is back').toBe(true)
    h.activity.disable()
  })

  it('floors poll periods: 5 s for a live face, 60 s for a period that comes from graph data', () => {
    harness()
    expect(pollIntervalMs(1_000)).toBe(5_000)
    expect(pollIntervalMs(30_000)).toBe(30_000)
    expect(pollIntervalMs(1_000, { graphAuthored: true })).toBe(60_000)
    expect(pollIntervalMs(300_000, { graphAuthored: true })).toBe(300_000)
  })

  it('without a gate (Sophia.app, the self-host) polls run as before: always allowed, floored only at one second', () => {
    restore?.(); restore = null
    page = new Window()
    expect(pollAllowed()).toBe(true)
    expect(pollIntervalMs(1_000)).toBe(1_000)
    expect(pollIntervalMs(1_000, { graphAuthored: true })).toBe(1_000)
    expect(pollIntervalMs(0)).toBe(1_000)
  })
})
