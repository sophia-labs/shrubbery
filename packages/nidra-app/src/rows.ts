/**
 * The rows an answer carries. The engine sends `sql_response_from_db` as an array of JSON STRINGS, each
 * an array of row objects (one string per statement it ran); stored history carries plain row arrays.
 */

export type Row = Record<string, unknown>

function asRows(value: unknown, into: Row[]): boolean {
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return true
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return false
    }
    return asRows(parsed, into)
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item)) into.push(item as Row)
      else if (typeof item === 'string' || Array.isArray(item)) {
        if (!asRows(item, into)) return false
      } else into.push({ value: item })
    }
    return true
  }
  if (value && typeof value === 'object') {
    into.push(value as Row)
    return true
  }
  return value === null || value === undefined
}

/** Every row of an answer, or null when the value is not rows at all. */
export function rowsFromDb(value: unknown): Row[] | null {
  if (value === null || value === undefined) return null
  const rows: Row[] = []
  return asRows(value, rows) ? rows : null
}

/** The table's columns: every key of every row, in the order first seen. */
export function columnsOf(rows: readonly Row[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) seen.add(key)
  return [...seen]
}

/** A cell as text: nothing for null, JSON for structures, the value otherwise. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** Numbers line up on the right. */
export function isNumeric(value: unknown): boolean {
  return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && /^-?\d+(\.\d+)?$/.test(value.trim()))
}
