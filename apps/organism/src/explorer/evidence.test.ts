import type { Dataset } from './source.js'
import { check, report, identity } from './evidence.js'
import { describe, expect, it } from 'vitest'

const old: Dataset = {
  graphs: [
    ['same', 'urn:a', 6],
    ['elsewhere', 'urn:b', 1],
    ['anonymous', '_:graph', 1],
  ],
  terms: [
    ['i', 'urn:memo'],
    ['i', 'urn:date'],
    ['l', '1857'],
    ['l', '1858'],
    ['b', 'anon'],
    ['i', 'urn:from'],
    ['l', 'Gray', 'en'],
    ['i', 'urn:letter'],
  ],
  rows: [
    [0, 1, 2, 0],
    [0, 5, 6, 0],
    [0, 5, 4, 0],
    [4, 5, 0, 0],
    [7, 5, 6, 0],
    [0, 1, 3, 0],
    [0, 1, 2, 1],
    [0, 1, 2, 2],
  ],
}
const now: Dataset = {
  graphs: [['recent', 'urn:a', 4]],
  terms: [
    ['i', 'urn:memo'],
    ['l', '1857', '', 'http://www.w3.org/2001/XMLSchema#string'],
    ['l', 'Gray', 'EN', 'http://www.w3.org/1999/02/22-rdf-syntax-ns#langString'],
    ['i', 'urn:date'],
    ['i', 'urn:from'],
    ['l', '1858', '', 'http://www.w3.org/2001/XMLSchema#gYear'],
    ['b', 'anon'],
  ],
  rows: [
    [0, 3, 1, 0],
    [0, 3, 5, 0],
    [0, 4, 2, 0],
    [0, 4, 6, 0],
  ],
}
describe('Cross-check a finding against a loaded copy', () => {
  it('checks graph, datatype and language independently of row ids and leaves blank nodes unresolved', () => {
    const result = check(old, now)
    expect(result.count).toEqual({ present: 2, absent: 1, other: 1, blank: 3, unloaded: 1 })
    expect(result.examples.find((v) => v.outcome === 'other')?.row).toBe(5)
    expect(result.matches).toEqual([0, 2])
    expect(result.alternatives).toEqual([0, 1])
    expect(check(now, now).count).toEqual({ present: 3, absent: 0, other: 0, blank: 1, unloaded: 0 })
    expect(identity(['l', 'X', 'it'])).not.toBe(identity(['l', 'X', 'es']))
    expect(identity(['l', '1'])).not.toBe(identity(['i', '1']))
  })
  it('opens only local rows, including every current value for a disputed property', () => {
    const visits: [string, number[]][] = []
    const panel = report(old, now, 'records', (rows, kind) => visits.push([kind, rows]))
    expect(visits).toEqual([])
    panel.querySelector<HTMLButtonElement>('[data-inspect=matches]')!.click()
    panel.querySelector<HTMLButtonElement>('[data-inspect=alternatives]')!.click()
    expect(visits).toEqual([
      ['matches', [0, 2]],
      ['alternatives', [0, 1]],
    ])
    expect(report(old, { ...now, rows: [] }, 'empty', () => {}).querySelector('button')).toBeNull()
  })
  it('identifies missing context and samples, renders imported strings as text and leaves the snapshot untouched', () => {
    const before = JSON.stringify(now)
    const panel = report(old, { ...now, partial: 'Sample' }, '<a href="bad">draft</a>')
    expect(panel.textContent).toContain('2 of 8')
    expect(panel.textContent).toContain('sample')
    expect(panel.querySelector('a')).toBeNull()
    expect(panel.textContent).toContain('different value')
    expect(JSON.stringify(now)).toBe(before)
  })
})
