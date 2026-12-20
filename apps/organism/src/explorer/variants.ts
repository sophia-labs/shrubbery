import { escapeText as h } from './notebook.js'

type Piece = { before: string; value: string; after: string }
type Difference = [Piece, Piece]

// Use token offsets in each original so line endings and punctuation survive.
// A zero-length interval is meaningful. Neither side is designated the original.
function piece(tokens: string[], words: { i: number }[], start: number, end: number): Piece {
  const from = words[start]?.i ?? tokens.length
  const to = start === end ? from : words[end - 1].i + 1
  return {
    before: (start > 4 ? '…' : '') + tokens.slice(words[Math.max(0, start - 4)]?.i ?? 0, from).join(''),
    value: tokens.slice(from, to).join(''),
    after: tokens.slice(to, words[end + 4]?.i ?? tokens.length).join('') + (end + 4 < words.length ? '…' : ''),
  }
}

/** Compare tokens, preserving the original spelling and whitespace. The ceiling
 * bounds memory on long imports. There is no truncation of the underlying text. */
export function parallel(a: string, b: string): { readings: string[]; status: string; changes?: Difference[] } {
  if (!a || !b) return { readings: [h(a), h(b)], status: 'One source has no passage.' }
  if (a === b) return { readings: [h(a), h(b)], status: 'Identical text' }
  if (a.length > 32000 || b.length > 32000)
    return { readings: [h(a), h(b)], status: 'Long passages shown without highlighting.' }
  const tokenize = (s: string) => s.match(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*|[^\s]|\s+/gu) || []
  const left = tokenize(a),
    right = tokenize(b)
  if (left.length > 1600 || right.length > 1600)
    return { readings: [h(a), h(b)], status: 'Long passages shown without highlighting.' }
  const words = (tokens: string[]) => tokens.map((t, i) => ({ t, i })).filter(({ t }) => t.trim())
  const x = words(left),
    y = words(right),
    width = y.length + 1
  const matrix = new Uint16Array((x.length + 1) * width)
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) {
      const k = i * width + j
      matrix[k] = x[i].t === y[j].t ? matrix[k + 1 + width] + 1 : Math.max(matrix[k + width], matrix[k + 1])
    }
  const keepLeft = new Set<number>(),
    keepRight = new Set<number>()

  const changes: Difference[] = []
  let startA = 0,
    startB = 0
  function gap(i: number, j: number) {
    if (startA !== i || startB !== j) {
      changes.push([piece(left, x, startA, i), piece(right, y, startB, j)])
    }
    startA = i + 1
    startB = j + 1
  }
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i].t === y[j].t) {
      gap(i, j)
      keepLeft.add(x[i++].i)
      keepRight.add(y[j++].i)
    } else if (matrix[(i + 1) * width + j] >= matrix[i * width + j + 1]) i++
    else j++
  }
  gap(x.length, y.length)
  function display(tokens: string[], same: Set<number>) {
    return tokens
      .map((t, i) => (same.has(i) || !t.trim() ? h(t) : '<mark>' + h(t) + '</mark>'))
      .join('')
      .replaceAll('</mark> <mark>', ' ')
  }
  return {
    changes,
    readings: [display(left, keepLeft), display(right, keepRight)],
    status:
      matrix[0] === x.length && matrix[0] === y.length ? 'Only spacing differs' : 'Changed words and punctuation',
  }
}
/** Pair up short excerpts even on a one-column screen. The gap label is
 * editorial and only appears in this index, never in a source or export. */
export function variants(changes: Difference[], titles: string[]) {
  const labels = titles.map((title) => h(title.length > 100 ? title.slice(0, 97) + '…' : title))
  const items = changes.slice(0, 40).map((pair, i) => {
    const cells = pair.map(
      ({ before, value, after }, side) =>
        '<div><dt>' +
        (side ? 'B' : 'A') +
        ' · ' +
        labels[side] +
        '</dt><dd dir="auto">' +
        h(before) +
        (value ? '<mark>' + h(value) + '</mark>' : '<em>no text here</em>') +
        h(after) +
        '</dd></div>',
    )
    return '<li><span class="caption">' + (i + 1) + '</span><dl>' + cells.join('') + '</dl></li>'
  })
  return (
    '<details class="variants"><summary>' +
    changes.length +
    (changes.length === 1 ? ' difference in context' : ' differences in context') +
    '</summary><p class="caption">Nearby changes are grouped. Spacing is ignored. Repeated words can line up more than one way.' +
    (changes.length > items.length ? ' Showing the first ' + items.length + ' groups.' : '') +
    '</p><ol>' +
    items.join('') +
    '</ol></details>'
  )
}
