/**
 * A text file's words, made ready to be shown: Markdown as HTML, JSON laid out, code as one block. No editor here, so that
 * the Reader, which loads none, reads a file as the Files viewers do.
 */
import { Marked } from 'marked'

export function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
}

/** One code block in the reader schema (an empty file is an empty block). */
export function codeDocument(text: string, language: string | null): unknown {
  const body = normalizeNewlines(text)
  return { type: 'doc', content: [{ type: 'codeBlock', attrs: { language }, content: body ? [{ type: 'text', text: body }] : [] }] }
}

const marked = new Marked({ gfm: true, breaks: false })

/** Markdown → HTML; the HTML then goes through the reader schema (raw HTML in the Markdown included: same allowlist). */
export function markdownHtml(text: string): string {
  return marked.parse(normalizeNewlines(text), { async: false }) as string
}

/** JSON pretty-printed (JSON Lines: each record), or the text as it is with a note when it does not parse. */
export function prettyJson(text: string, lines: boolean): { readonly text: string; readonly note: string | null } {
  if (lines) {
    const out: string[] = []
    let bad = 0
    for (const line of normalizeNewlines(text).split('\n')) {
      if (!line.trim()) continue
      try { out.push(JSON.stringify(JSON.parse(line), null, 2)) } catch { bad++; out.push(line) }
    }
    return { text: out.join('\n'), note: bad ? `${bad} ${bad === 1 ? 'line is' : 'lines are'} not valid JSON and ${bad === 1 ? 'is' : 'are'} shown as written.` : null }
  }
  try {
    return { text: JSON.stringify(JSON.parse(text), null, 2), note: null }
  } catch (error) {
    return { text, note: `Not valid JSON (${error instanceof Error ? error.message : String(error)}); shown as written.` }
  }
}
