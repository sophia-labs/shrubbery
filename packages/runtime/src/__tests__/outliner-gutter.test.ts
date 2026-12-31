import { describe, expect, it } from 'vitest'
import { branchPath } from '../outliner-gutter.js'

function row(indent: number, y: number, height = 15) {
  return { indent, x: 57.25 + indent * 30, y, bottom: y + height }
}

describe('outliner parent guides', () => {
  it('leaves peers and folded branches disconnected, even inside a zoomed branch', () => {
    expect(branchPath([], [])).toBe('')
    expect(branchPath([row(2, 15), row(2, 45), row(2, 75)], [])).toBe('')
  })

  it('ends a nested guide after the wrapped child and its parent after the last sibling', () => {
    const rows = [row(0, 15), row(1, 45), row(2, 75, 45), row(1, 135), row(0, 165)]
    expect(branchPath(rows, [])).toBe('M 87.5 56 V 116 M 57.5 26 V 146')
  })

  it('breaks the guide at an embed and stops before the next root', () => {
    const rows = [row(0, 15), row(1, 45), row(1, 200), row(0, 218)]
    expect(branchPath(rows, [{ top: 60, bottom: 185 }])).toBe('M 57.5 26 V 60 M 57.5 185 V 207')
  })
})
