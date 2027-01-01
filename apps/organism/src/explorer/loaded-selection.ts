// A download and a query must see the same statements. Large repeated
// terms may expand far beyond the size of the interned term dictionary.
const maxBytes = 16_000_000
const sample = '# Sophia | Partial sample of the loaded graphs | '
const selection = '# Sophia | Loaded selection | '
const bytes = new TextEncoder()

export function savedSample(text: string): boolean {
  return text.startsWith(sample)
}

export function serializeSelection<T>(
  rows: readonly T[],
  line: (row: T) => string,
  partial: boolean,
  opened: string,
): string {
  const chunks: string[] = []
  let current = (partial ? sample : selection) + rows.length + ' statements | opened ' + opened + '\n'
  let remaining = maxBytes
  function flush() {
    remaining -= bytes.encode(current).length
    if (remaining < 0) throw limit()
    chunks.push(current)
    current = ''
  }
  const limit = () => Error('This selection exceeds 16 MB as N-Quads. Choose fewer graphs and try again.')
  for (const row of rows) {
    const text = line(row)
    if (text.length + current.length + 1 > remaining) throw limit()
    current += text + '\n'
    if (current.length >= 65536) flush()
  }
  if (current) flush()
  return chunks.join('')
}
