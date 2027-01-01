/**
 * Which toolbar commands stay in the row and which move to "More", decided from
 * the toolbar's own width. Pure, so the decision is testable without layout.
 *
 * `priority` is a rank: 1 is kept longest. The kept set is always a prefix of
 * the ranking — once one command does not fit, no lower-ranked (narrower)
 * command takes its place, so the row never reshuffles in a surprising order.
 */
export interface ToolbarFitItem {
  readonly id: string
  readonly priority: number
  readonly width: number
  /** Items of one group share a divider, charged once. Ungrouped items pay none. */
  readonly group?: string
}

export interface ToolbarFitOptions {
  /** The toolbar's width. Zero or less means "not measured yet": keep everything. */
  readonly width: number
  /** Room already spoken for: row padding, the More button, status text. */
  readonly reserved: number
  readonly gap: number
  readonly groupOverhead: number
}

/** The ids that do not fit in the row. */
export function overflowingItems(
  items: readonly ToolbarFitItem[],
  { width, reserved, gap, groupOverhead }: ToolbarFitOptions,
): ReadonlySet<string> {
  const hidden = new Set<string>()
  if (width <= 0) return hidden
  const groups = new Set<string>()
  let used = reserved
  let full = false
  for (const item of [...items].sort((a, b) => a.priority - b.priority)) {
    const overhead = item.group !== undefined && !groups.has(item.group) ? groupOverhead : 0
    const cost = item.width + gap + overhead
    if (!full && used + cost <= width) {
      used += cost
      if (item.group !== undefined) groups.add(item.group)
    } else {
      full = true
      hidden.add(item.id)
    }
  }
  return hidden
}
