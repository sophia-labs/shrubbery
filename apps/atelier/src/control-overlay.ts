/**
 * The durable state of the avatar (`:ux:control`: tints, expression, model), read from the cell. Garden reads only
 * the layout (`:ux:config`); this sibling graph is the Atelier's own.
 */
import { parseNT, parseVtuberControlOverlay, uxControlGraphIri, type VtuberControlOverlay } from '@shrubbery/nucleus'
import type { GardendContract } from '@shrubbery/organism/cell/gardend-contract'
import { mcpText } from '@shrubbery/organism/cell/loopback-mcp'

/** The N-Triples of the graph's `:ux:control`. */
export async function dumpUxControl(contract: GardendContract, graphId: string): Promise<string> {
  const result = await contract.mcp.toolsCall('rdf_dump', {
    graphId,
    format: 'application/n-triples',
    sourceGraphIri: uxControlGraphIri(graphId),
  })
  return (JSON.parse(mcpText(result)) as { data?: string }).data ?? ''
}

export async function loadControlOverlayFromCell(contract: GardendContract, graphId: string): Promise<VtuberControlOverlay> {
  return parseVtuberControlOverlay(parseNT(await dumpUxControl(contract, graphId)))
}
