/**
 * file-book.ts: a file that is words (Markdown, a web page, a Word document, plain text, code) as the Reader reads a
 * book, and the same words as the document that the file becomes when somebody writes on it. Both are made here, so that
 * a passage marked in the one is found in the other.
 *
 * Nothing in a file reaches the page as markup: HTML goes through the allowlist of epub-book.ts, and the rest is
 * escaped and built from the few elements below.
 */
import type { FileViewerKind } from '../cell/files-viewers/registry.js'
import { decodeText, looksBinary } from '../cell/files-viewers/text.js'
import { codeDocument, markdownHtml, normalizeNewlines, prettyJson } from '../cell/files-viewers/words.js'
import { readHtmlBook, type ReaderBook, type ReaderChapter } from '../cell/reader/epub-book.js'
import { countWords } from './native-book.js'

/** It was called a text and is none. */
export class NoWords extends Error {}
export const isNoWords = (error: unknown): boolean => error instanceof NoWords

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function wordsOf(kind: FileViewerKind, bytes: Uint8Array): string {
  if (looksBinary(bytes)) throw new NoWords()
  const text = normalizeNewlines(decodeText(bytes).text)
  return kind.viewer === 'json' ? prettyJson(text, kind.lines === true).text : text
}

export async function fileBook(kind: FileViewerKind, bytes: Uint8Array, filename: string): Promise<ReaderBook> {
  switch (kind.viewer) {
    case 'docx': {
      const { docxHtml } = await import('../cell/files-viewers/docx.js')
      return readHtmlBook((await docxHtml(bytes)).html, filename.replace(/\.docx$/i, ''))
    }
    case 'markdown': return readHtmlBook(markdownHtml(wordsOf(kind, bytes)), filename)
    case 'html': return readHtmlBook(wordsOf(kind, bytes), filename)
    case 'text': return bookOf(filename, plainParts(wordsOf(kind, bytes)))
    default: return bookOf(filename, await codeParts(wordsOf(kind, bytes), kind.language ?? (kind.viewer === 'json' ? 'json' : null)))
  }
}

/** What is written as the document of the file. Nothing for a kind that the importer reads by itself. */
export function fileDocument(kind: FileViewerKind, bytes: Uint8Array): { readonly content: string; readonly format: 'markdown' | 'html' | 'plain' } | { readonly tiptapJson: unknown } | null {
  switch (kind.viewer) {
    case 'docx': return null
    case 'markdown': return { content: wordsOf(kind, bytes), format: 'markdown' }
    case 'html': return { content: wordsOf(kind, bytes), format: 'html' }
    case 'text': return { content: wordsOf(kind, bytes), format: 'plain' }
    default: return { tiptapJson: codeDocument(wordsOf(kind, bytes), kind.language ?? (kind.viewer === 'json' ? 'json' : null)) }
  }
}

interface Part { readonly title: string; readonly html: string; readonly text: string }

function bookOf(title: string, parts: readonly Part[]): ReaderBook {
  const chapters = parts.map((part, index): ReaderChapter => ({
    index, id: `part-${index + 1}`, path: '', title: part.title || title, html: part.html, wordCount: countWords(part.text), linear: true, language: '', pages: [],
  }))
  return {
    title, author: '', language: '', publisher: '', cover: null, chapters, tocSource: 'spine', version: '',
    toc: chapters.length > 1 ? chapters.map(({ title: label, index }) => ({ label, chapterIndex: index, anchor: null, children: [] })) : [],
  }
}

const PART_WORDS = 6000

/** Lines of one width, broken by whoever typed them: prose, which may be broken again to fit the page. */
function typedToWidth(lines: readonly string[]): boolean {
  const full = lines.slice(0, -1)
  return full.length > 0 && full.every((line) => line.length >= 50 && line.length <= 90 && !/^\s|\s{3,}|\t/.test(line))
}

/** Plain text, in its paragraphs. Lines that somebody set by hand (verse, a list, a log) stay as they are. */
function plainParts(text: string): Part[] {
  const parts: { html: string[]; text: string[]; words: number }[] = [{ html: [], text: [], words: 0 }]
  for (const piece of text.split(/\n[ \t]*\n+/)) {
    const paragraph = piece.replace(/^\n+|\s+$/g, '')
    if (!paragraph) continue
    const words = countWords(paragraph)
    let part = parts[parts.length - 1]!
    if (part.words && part.words + words > PART_WORDS) parts.push(part = { html: [], text: [], words: 0 })
    part.html.push(`<p class="${typedToWidth(paragraph.split('\n')) ? 'rd-typed' : 'rd-lines'}">${escape(paragraph)}</p>`)
    part.text.push(paragraph)
    part.words += words
  }
  return parts.map(({ html, text: said }, index) => ({ title: parts.length > 1 ? said[0]?.trim().split('\n')[0]!.slice(0, 80) ?? String(index + 1) : '', html: html.join(''), text: said.join('\n\n') }))
}

const PART_LINES = 800

/** Code, line by line: the numbers are drawn, and are no part of the text that is marked or copied. */
async function codeParts(code: string, language: string | null): Promise<Part[]> {
  // The colours are a help. Without them it is the same text.
  const colored = language ? await import('../cell/files-viewers/highlight.js').then(({ highlightCode }) => highlightCode(code, language), () => null) : null
  const ranges = [...colored ?? []].sort((a, b) => a.from - b.from)
  let next = 0
  let at = 0
  const lines = code.replace(/\n$/, '').split('\n').map((line) => {
    const end = at + line.length
    let html = ''
    let done = at
    while (next < ranges.length && ranges[next]!.from < end) {
      const { from, to, className } = ranges[next]!
      const [start, stop] = [Math.max(from, done), Math.min(to, end)]
      if (stop > start) {
        html += escape(code.slice(done, start)) + `<span class="${escape(className)}">${escape(code.slice(start, stop))}</span>`
        done = stop
      }
      if (to > end) break
      next += 1
    }
    html += escape(code.slice(done, end))
    at = end + 1
    return { html, text: line }
  })
  const parts: Part[] = []
  for (let first = 0; first < lines.length; first += PART_LINES) {
    const some = lines.slice(first, first + PART_LINES)
    parts.push({
      title: lines.length > PART_LINES ? `${first + 1}–${first + some.length}` : '',
      html: `<pre class="rd-code" style="--first:${first}"><code>${some.map(({ html }) => `<span class="rd-line">${html}\n</span>`).join('')}</code></pre>`,
      text: some.map(({ text }) => text).join('\n'),
    })
  }
  return parts
}
