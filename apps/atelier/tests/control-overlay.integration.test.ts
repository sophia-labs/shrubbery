/** The avatar's durable state, written to a real cell and read back (GARDEN_BIN names the gardend). */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { minimalTextPanelConfig, serializeConfigToTriples, serializeVtuberControlOverlayToTriples, triplesToNT, uxControlGraphIri } from '@shrubbery/nucleus'
import { createGardendContract, type GardendContract } from '@shrubbery/organism/cell/gardend-contract'
import { createGraphAndSeedUxConfig, spawnGardend, type GardendCell } from '@shrubbery/organism/cell/spawn-gardend'
import { loadControlOverlayFromCell } from '../src/control-overlay.js'

const GRAPH = 'atelier-control-overlay'
let cell: GardendCell
let contract: GardendContract

beforeAll(async () => {
  cell = await spawnGardend()
  await createGraphAndSeedUxConfig(cell, GRAPH, triplesToNT(serializeConfigToTriples(minimalTextPanelConfig())))
  contract = createGardendContract({ transport: { mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' } })
}, 60_000)
afterAll(async () => { await cell?.kill() })

it('a graph with no control state has no channels; what is written is what is read', async () => {
  expect(await loadControlOverlayFromCell(contract, GRAPH)).toEqual({ channels: {} })
  const overlay = { channels: { 'avatar-control': { id: 'avatar-control', expression: 'excited' as const } } }
  await contract.mcp.toolsCall('rdf_load', {
    graphId: GRAPH,
    data: triplesToNT(serializeVtuberControlOverlayToTriples(overlay)),
    format: 'application/n-triples',
    targetGraphIri: uxControlGraphIri(GRAPH),
  })
  expect((await loadControlOverlayFromCell(contract, GRAPH)).channels['avatar-control']).toMatchObject(overlay.channels['avatar-control'])
})
