import { Store } from 'oxigraph'
import { describe, expect, it } from 'vitest'
import { savedSample, serializeSelection } from './loaded-selection.js'

const lines = [
  '<urn:s> <urn:p> "One"@en <urn:g> .',
  '_:a <urn:p> "章 📖" _:g .',
  '_:a <urn:q> <urn:s> .',
]
const opened = '2026-12-20T00:00:00Z'

describe('a file of already loaded statements', () => {
  it.each([true, false])('round trips graph names, a default graph and the sample marker (%s)', partial => {
    const data = serializeSelection(lines, line => line, partial, opened)
    expect(savedSample(data)).toBe(partial)
    expect(data).toContain('3 statements | opened ' + opened)
    expect(data).toContain(lines.join('\n') + '\n')
    const index = new Store()
    index.load(data, { format: 'application/n-quads' })
    expect(index.size).toBe(3)
  })

  it('bounds the expanded UTF-8 file before asking for remaining rows', () => {
    let visited = 0
    const value = '章'.repeat(65536)
    expect(() => serializeSelection(Array(200), () => { visited++; return value }, false, opened))
      .toThrow('16 MB')
    expect(visited).toBe(82)
  })
})
