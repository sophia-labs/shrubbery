/** Vertical spans (in mount coordinates) where the guide must not run. */
export interface GutterGap { readonly top: number; readonly bottom: number }

/**
 * The trunk from `start` to `end` minus the gaps: embeds (query blocks,
 * figures, kept-as-stored placeholders — anything marked `data-block-embed`)
 * are objects set into the outline, not items of it, so the guide stops above
 * them and resumes below. Pure, for tests.
 */
export function trunkSegments(start: number, end: number, gaps: readonly GutterGap[]): Array<[number, number]> {
  const segments: Array<[number, number]> = []
  let cursor = start
  for (const gap of [...gaps].sort((a, b) => a.top - b.top)) {
    if (gap.bottom <= cursor || gap.top >= end) continue
    if (gap.top > cursor) segments.push([cursor, gap.top])
    cursor = Math.max(cursor, gap.bottom)
  }
  if (cursor < end) segments.push([cursor, end])
  return segments
}

/** Gap padding around an embed, so the line ends clear of its edge. */
const EMBED_GAP_PAD = 6

interface OutlineRow {
  x: number
  y: number
  bottom: number
  indent: number
}

/** A parent owns a vertical guide only while it has visible descendants.
 * The row below the last child can be on any level. Never join two peers. */
export function branchPath(rows: readonly OutlineRow[], gaps: readonly GutterGap[]): string {
  const parents: number[] = []
  const lines: string[] = []
  for (let i = 0; i <= rows.length; i++) {
    const next = rows[i]
    while (parents.length && (!next || rows[parents[parents.length - 1]].indent >= next.indent)) {
      const start = parents.pop()!
      if (start === i - 1) continue
      const parent = rows[start]
      const last = rows[i - 1]
      const x = Math.floor(parent.x) + 0.5
      const end = Math.min(last.bottom - 4, next ? next.y - 11 : Infinity)
      for (const [from, to] of trunkSegments(parent.y + 11, end, gaps)) {
        lines.push(`M ${x} ${from} V ${to}`)
      }
    }
    if (next) parents.push(i)
  }
  return lines.join(' ')
}

/** Passive linework for the live outliner. Kept outside ProseMirror so layout
 * measurement never becomes an editor transaction or a collaborative edit. */
export function installOutlinerGutter(mount: HTMLElement, editor: HTMLElement): () => void {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  svg.classList.add('outliner-gutter')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  svg.append(path)
  mount.append(svg)
  let frame = 0
  let disposed = false
  const observed = new Set<Element>()

  const paint = (): void => {
    frame = 0
    if (disposed) return
    // The editor is a flat, non-virtualized block list. Measure rendered controls
    // rather than document offsets: folded/zoomed blocks have no client rects,
    // and wrapped text, tables, images and indentation supply their real sizes.
    const origin = mount.getBoundingClientRect()
    const dx = mount.scrollLeft - mount.clientLeft - origin.left
    const dy = mount.scrollTop - mount.clientTop - origin.top
    const points: OutlineRow[] = []
    for (const button of editor.querySelectorAll<HTMLElement>('.outliner-node-button')) {
      const rect = button.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      let row = button
      while (row.parentElement && row.parentElement !== editor) row = row.parentElement
      points.push({
        x: rect.left + rect.width / 2 + dx, y: rect.top + rect.height / 2 + dy,
        bottom: row.getBoundingClientRect().bottom + dy,
        indent: Number(row.dataset.indent || 0),
      })
    }
    const gaps: GutterGap[] = []
    for (const embed of editor.querySelectorAll<HTMLElement>('[data-block-embed]')) {
      const rect = embed.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const top = rect.top + dy
      gaps.push({ top: top - EMBED_GAP_PAD, bottom: top + rect.height + EMBED_GAP_PAD })
    }
    const line = branchPath(points, gaps)
    if (path.getAttribute('d') !== line) path.setAttribute('d', line)
    // Paper material can override a dark shell's tokens inside ProseMirror.
    const ink = getComputedStyle(editor).getPropertyValue('--mn-color-text-tertiary').trim() || '#697386'
    if (svg.style.color !== ink) svg.style.color = ink

    const blocks = new Set(Array.from(editor.children))
    for (const block of observed) {
      if (!blocks.has(block)) { resize?.unobserve(block); observed.delete(block) }
    }
    for (const block of blocks) {
      if (!observed.has(block)) { resize?.observe(block); observed.add(block) }
    }
  }
  const schedule = (): void => {
    if (!disposed && !frame) frame = requestAnimationFrame(paint)
  }
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  resize?.observe(editor)
  resize?.observe(mount)
  const title = mount.querySelector(':scope > .outline-title')
  if (title) resize?.observe(title)
  const changes = new MutationObserver(records => {
    // ProseMirror rewrites its class even on plain caret movement. Unchanged
    // attributes cannot move the gutter. ResizeObserver covers text wrapping.
    if (records.some(record => !record.attributeName
      || record.oldValue !== (record.target as Element).getAttribute(record.attributeName))) schedule()
  })
  changes.observe(editor, {
    subtree: true, childList: true, characterData: !resize, attributes: true, attributeOldValue: true,
    attributeFilter: ['class', 'style', 'data-indent'],
  })
  const theme = new MutationObserver(schedule)
  theme.observe(document.documentElement, { attributes: true })
  const host = mount.getRootNode() instanceof ShadowRoot ? (mount.getRootNode() as ShadowRoot).host : null
  if (host) theme.observe(host, { attributes: true, attributeFilter: ['editor-material'] })
  schedule()
  return () => {
    disposed = true
    cancelAnimationFrame(frame)
    resize?.disconnect()
    changes.disconnect()
    theme.disconnect()
    svg.remove()
  }
}
