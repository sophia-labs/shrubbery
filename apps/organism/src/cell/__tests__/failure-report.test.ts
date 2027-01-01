import { afterEach, describe, expect, it } from 'vitest'
import { mountFailureNotice, NOTHING_CHANGED, type FailureReport } from '../failure-report.js'

const full: FailureReport = {
  what: "Couldn't restore that version.",
  work: 'not-known',
  next: 'Read the document before you edit it further.',
  error: new Error('HTTP 500: cell is closing'),
  log: 'restore snapshot error',
}

function mount() {
  const lines: string[] = []
  const notice = mountFailureNotice(document.body, line => lines.push(line))
  return { notice, lines, cards: () => [...notice.element.querySelectorAll('section')] }
}

afterEach(() => { document.body.innerHTML = '' })

describe('failure report', () => {
  it('cannot be typed without what happened, the safety of the work, the next step and the error', () => {
    // Checked by tsc: each directive fails the typecheck if the part ever becomes optional.
    // @ts-expect-error what is required
    const a: FailureReport = { work: 'not-known', next: 'n', error: 'e' }
    // @ts-expect-error work is required
    const b: FailureReport = { what: 'w', next: 'n', error: 'e' }
    // @ts-expect-error next is required
    const c: FailureReport = { what: 'w', work: 'not-known', error: 'e' }
    // @ts-expect-error error is required
    const d: FailureReport = { what: 'w', work: 'not-known', next: 'n' }
    expect([a, b, c, d]).toHaveLength(4)
  })

  it('refuses blank parts, and writes the log line first so the error is not lost', () => {
    for (const blank of [{ what: ' ' }, { next: '' }, { work: { safe: '' } }]) {
      const { notice, lines, cards } = mount()
      expect(() => notice.report({ ...full, ...blank })).toThrow(TypeError)
      expect(lines).toEqual(['restore snapshot error:\nHTTP 500: cell is closing'])
      expect(cards()).toHaveLength(0)
    }
  })

  it('shows the three sentences and the exact error together, in an announced region', () => {
    const { notice, cards } = mount()
    notice.report(full)
    const [card] = cards()
    expect([...card!.querySelectorAll('p:not([hidden]), pre')].map(node => node.textContent)).toEqual([
      "Couldn't restore that version.",
      'Not known whether your work was changed.',
      'Read the document before you edit it further.',
      'HTTP 500: cell is closing',
    ])
    expect(notice.element.getAttribute('aria-live')).toBe('assertive')
    expect(document.activeElement).toBe(document.body)
  })

  it('says why the work is safe only when the caller said so', () => {
    const { notice, cards } = mount()
    notice.report({ ...full, work: NOTHING_CHANGED })
    expect(cards()[0]!.textContent).toContain('Nothing was changed.')
    expect(cards()[0]!.textContent).not.toContain('Not known')
  })

  it('counts a repeat instead of stacking it, and keeps a different error apart', () => {
    const { notice, lines, cards } = mount()
    notice.report(full)
    notice.report(full)
    notice.report({ ...full, error: 'HTTP 403' })
    expect(cards()).toHaveLength(2)
    expect(cards()[0]!.textContent).toContain('This has happened 2 times.')
    expect(lines).toHaveLength(3)
  })

  it('is dismissed by its button or by Escape, and withdrawn when the thing succeeds', () => {
    const { notice, cards } = mount()
    notice.report(full)
    cards()[0]!.querySelector('button')!.click()
    expect(cards()).toHaveLength(0)
    notice.report(full)
    cards()[0]!.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(cards()).toHaveLength(0)
    notice.report(full)
    notice.resolve(full.what)
    expect(cards()).toHaveLength(0)
  })
})
