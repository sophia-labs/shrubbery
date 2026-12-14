import { describe, expect, it } from 'vitest'
import { cellText, columnsOf, isNumeric, rowsFromDb } from '../rows.js'

describe('rows from the engine', () => {
  it('flattens every JSON string, in order', () => {
    expect(rowsFromDb(['[{"a":1}]', '[{"a":2,"b":"x"}]'])).toEqual([{ a: 1 }, { a: 2, b: 'x' }])
  })
  it('takes plain row arrays (stored history) as they are', () => {
    expect(rowsFromDb([{ Name: 'Rock' }])).toEqual([{ Name: 'Rock' }])
  })
  it('wraps scalars, and says null for what is not rows', () => {
    expect(rowsFromDb(['[1,2]'])).toEqual([{ value: 1 }, { value: 2 }])
    expect(rowsFromDb(['not json'])).toBeNull()
    expect(rowsFromDb(undefined)).toBeNull()
    expect(rowsFromDb([])).toEqual([])
    expect(rowsFromDb([''])).toEqual([])
  })
  it('keeps columns in first-seen order across rows', () => {
    expect(columnsOf([{ b: 1, a: 2 }, { c: 3, a: 4 }])).toEqual(['b', 'a', 'c'])
  })
  it('draws cells plainly', () => {
    expect(cellText(null)).toBe('')
    expect(cellText({ x: 1 })).toBe('{"x":1}')
    expect(cellText(3.5)).toBe('3.5')
    expect(isNumeric(12)).toBe(true)
    expect(isNumeric('-3.25')).toBe(true)
    expect(isNumeric('12 tracks')).toBe(false)
  })
})
