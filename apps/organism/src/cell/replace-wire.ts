/**
 * Changing a wire is making the new one and then removing the old one, in that order: if the first step fails nothing
 * has changed, and if the second fails both stand. The old order (remove, then make) could lose the wire.
 */
import type { WireCreateParams, WireService } from '@shrubbery/runtime'

export interface ReplacedWire {
  readonly wireId: string
  /** Set when the new wire was made but the old one could not be removed. */
  readonly oldRemains?: unknown
}

export async function replaceWire(wires: WireService, oldWireId: string, next: WireCreateParams): Promise<ReplacedWire> {
  const { wireId } = await wires.create(next)
  try {
    await wires.delete(oldWireId)
  } catch (error) {
    return { wireId, oldRemains: error ?? new Error('delete failed') }
  }
  return { wireId }
}
