import { makeWireService } from '@shrubbery/runtime'
import { describe, expect, it } from 'vitest'
import { BROWSER_HARNESS_SEED } from '../../harness/fixture.js'
import { InMemoryCellContract } from '../../harness/in-memory-cell-contract.js'
import { replaceWire } from '../replace-wire.js'

const GRAPH_ID = BROWSER_HARNESS_SEED.graphId
const ends = { sourceDocumentId: 'architecture', targetDocumentId: 'research-notes' }

async function setup() {
  const contract = new InMemoryCellContract(BROWSER_HARNESS_SEED)
  const wires = makeWireService(contract.wire, () => ({ graphId: GRAPH_ID }) as never)
  const { wireId } = await wires.create(ends)
  const ids = () => contract.snapshot().wires.map(wire => wire.wireId)
  return { contract, wires, old: wireId, ids }
}

describe('changing a wire', () => {
  it('leaves the new wire and removes the old one', async () => {
    const { contract, wires, old, ids } = await setup()
    const next = await replaceWire(wires, old, { ...ends, predicate: 'http://mnemosyne.ai/vocab#contradicts' })
    expect(next.oldRemains).toBeUndefined()
    expect(ids()).toEqual([next.wireId])
    contract.destroy()
  })

  it('keeps the old wire when the new one cannot be made', async () => {
    const { contract, wires, old, ids } = await setup()
    await expect(replaceWire(wires, old, { ...ends, targetDocumentId: 'no-such-document' })).rejects.toThrow('unknown target')
    expect(ids()).toEqual([old])
    contract.destroy()
  })

  it('says so when the old wire stays behind', async () => {
    const { contract, old, ids } = await setup()
    // The scope moves to another graph between the two writes, so the removal is refused.
    let reads = 0
    const moving = makeWireService(contract.wire, () => ({ graphId: ++reads === 1 ? GRAPH_ID : 'elsewhere' }) as never)
    const next = await replaceWire(moving, old, ends)
    expect(next.oldRemains).toBeDefined()
    expect(ids()).toEqual([old, next.wireId])
    contract.destroy()
  })
})
