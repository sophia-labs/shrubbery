/**
 * When a hosted page counts as asleep (edge.md B1/B2). A fake clock is passed in as the module's own option
 * (timers are an injected seam, not a mock of anything under test); the document is a real happy-dom one.
 */
import { describe, expect, it } from 'vitest'
import { PageActivity } from '../page-activity.js'

function clock() {
  let now = 0
  const timers = new Map<number, { at: number; run: () => void }>()
  let next = 1
  return {
    now: () => now,
    setTimer: (run: () => void, ms: number) => { const id = next++; timers.set(id, { at: now + ms, run }); return id },
    clearTimer: (id: unknown) => { timers.delete(id as number) },
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0]); now = due[1].at; due[1].run()
      }
      now = end
    },
  }
}

function setup() {
  const c = clock()
  const doc = document.implementation.createHTMLDocument('t')
  let visibility: DocumentVisibilityState = 'visible'
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility })
  const activity = new PageActivity({ document: doc, window, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, hiddenGraceMs: 120_000, idleMs: 900_000 })
  const hide = (hidden: boolean) => { visibility = hidden ? 'hidden' : 'visible'; doc.dispatchEvent(new Event('visibilitychange')) }
  return { c, activity, hide, doc }
}

describe('PageActivity', () => {
  it('is awake and silent until enabled', () => {
    const { activity, hide, c } = setup()
    hide(true); c.advance(10 * 60_000)
    expect(activity.isAsleep()).toBe(false)
  })

  it('sleeps two minutes after the tab is hidden, and wakes the moment it shows', () => {
    const { activity, hide, c } = setup()
    activity.enable()
    const seen: string[] = []
    activity.onChange(s => seen.push(s))
    hide(true)
    c.advance(119_000); expect(activity.isAsleep()).toBe(false)
    c.advance(2_000); expect(activity.isAsleep()).toBe(true)
    hide(false)
    expect(activity.isAsleep()).toBe(false)
    expect(seen).toEqual(['asleep', 'awake'])
  })

  it('a quick look away does not sleep it', () => {
    const { activity, hide, c } = setup()
    activity.enable()
    hide(true); c.advance(60_000); hide(false); c.advance(60_000); hide(true); c.advance(60_000)
    expect(activity.isAsleep()).toBe(false)
  })

  it('counts fifteen minutes with no input as hidden, and input wakes it', () => {
    const { activity, c } = setup()
    activity.enable()
    c.advance(14 * 60_000); expect(activity.isAsleep()).toBe(false)
    c.advance(2 * 60_000); expect(activity.isAsleep()).toBe(true)
    window.dispatchEvent(new Event('keydown'))
    expect(activity.isAsleep()).toBe(false)
  })
})
