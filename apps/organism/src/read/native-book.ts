/**
 * native-book.ts: a document of the graph, as the Reader reads a book. The Reader knows PDF pages and the chapters of a
 * book; a document written here becomes such a book, so that reading, marking, finding and the margin are one thing for
 * all three. The text is rebuilt from the document's own Y types through the table below, every word escaped: nothing in
 * a document reaches the page as markup.
 *
 * The Y types are read by shape (as document-quote-sources.ts does), so no copy of yjs is assumed.
 */
import type { ReaderBook, ReaderChapter, ReaderTocEntry } from '../cell/reader/epub-book.js'

interface DeltaOp {
  readonly insert?: unknown
  readonly attributes?: Readonly<Record<string, unknown>> | null
}
interface TextLike { toDelta(): readonly DeltaOp[] }
interface ElementLike {
  readonly nodeName?: string
  getAttribute(name: string): unknown
  toArray(): readonly unknown[]
}

const isText = (value: unknown): value is TextLike => typeof (value as Partial<TextLike> | null)?.toDelta === 'function'
const isElement = (value: unknown): value is ElementLike => {
  const element = value as Partial<ElementLike> | null
  return typeof element?.getAttribute === 'function' && typeof element.toArray === 'function' && !isText(value)
}

export interface NativeBookInput {
  readonly title: string
  readonly language?: string
  /** What a stored picture is drawn from, once it has been fetched with the reader's own sign-in. */
  readonly picture?: (src: string) => string | null
}

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const word = (value: unknown): string => typeof value === 'string' ? value : ''

/** The marks that change how words look. A comment's own mark is not drawn: the Reader paints comments over the text. */
const MARKS: readonly (readonly [string, string])[] = [
  ['bold', 'strong'], ['strong', 'strong'], ['italic', 'em'], ['em', 'em'], ['underline', 'u'], ['strike', 's'],
  ['code', 'code'], ['superscript', 'sup'], ['subscript', 'sub'],
]

function inline(ops: readonly DeltaOp[]): string {
  return ops.map(({ insert, attributes }) => {
    if (isElement(insert)) return atom(insert)
    if (typeof insert !== 'string') return ''
    let out = escape(insert).replace(/\n/g, '<br>')
    for (const [mark, tag] of MARKS) if (attributes?.[mark]) out = `<${tag}>${out}</${tag}>`
    const href = word((attributes?.link as { href?: unknown } | null | undefined)?.href)
    return /^(https?:|mailto:)/i.test(href) ? `<a href="${escape(href)}" data-rd-external>${out}</a>` : out
  }).join('')
}

/** Something that stands in a line and has no words of its own in the text. */
function atom(element: ElementLike): string {
  const at = (...names: string[]): string => names.map((name) => word(element.getAttribute(name))).find(Boolean) ?? ''
  switch (element.nodeName) {
    case 'hardBreak': return '<br>'
    case 'wikilink': {
      const label = escape(at('blockPreview', 'label') || 'Untitled')
      const target = at('targetDocId')
      return target
        ? `<a href="#" data-rd-doc="${escape(target)}"${at('targetGraphId') ? ` data-rd-graph="${escape(at('targetGraphId'))}"` : ''}>${label}</a>`
        : label
    }
    case 'mathInline': return `<code class="math">${escape(at('src'))}</code>`
    case 'citation': return escape(at('citation'))
    case 'tagChip': return escape(`#${at('name')}`)
    case 'footnote': return at('content') ? `<small class="rd-footnote"> (${escape(at('content'))})</small>` : ''
    default: return children(element)
  }
}

function children(element: ElementLike): string {
  return element.toArray().map((child) => isText(child) ? inline(child.toDelta()) : isElement(child) ? atom(child) : '').join('')
}

const plain = (html: string): string => html.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** Words, for the length of a chapter. Japanese and Chinese put no space between theirs: two characters count as one. */
export function countWords(text: string): number {
  const han = text.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g)?.length ?? 0
  return Math.ceil(han / 2) + (text.replace(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g, ' ').match(/\S+/g)?.length ?? 0)
}

interface Block { readonly html: string; readonly text: string; readonly level: number; readonly anchor: string }

function blocksOf(content: readonly unknown[], input: NativeBookInput): Block[] {
  let nth = 0
  let ordered: number[] = []
  const block = (element: ElementLike): string => {
    const id = word(element.getAttribute('data-block-id')) || word(element.getAttribute('blockId'))
    const key = ` id="rd-b${nth += 1}"${id ? ` data-block="${escape(id)}"` : ''}`
    const inner = (): string => element.toArray().map((child) => isText(child) ? inline(child.toDelta()) : isElement(child) ? block(child) : '').join('')
    if (element.nodeName !== 'listItem') ordered = []
    switch (element.nodeName) {
      case 'paragraph': return `<p${key}>${children(element)}</p>`
      case 'heading': {
        const level = Math.min(6, Math.max(1, Number(element.getAttribute('level')) || 1))
        return `<h${level}${key}>${children(element)}</h${level}>`
      }
      case 'blockquote': return `<blockquote${key}>${inner()}</blockquote>`
      case 'codeBlock': return `<pre${key}><code>${children(element)}</code></pre>`
      case 'horizontalRule': return '<hr>'
      case 'mathBlock': return `<pre${key} class="math"><code>${escape(word(element.getAttribute('src')))}</code></pre>`
      case 'image': {
        const src = word(element.getAttribute('src'))
        const drawn = /^data:image\//i.test(src) ? src : input.picture?.(src) ?? null
        const alt = escape(word(element.getAttribute('alt')))
        return drawn ? `<figure${key}><img src="${escape(drawn)}" alt="${alt}"></figure>` : alt ? `<p${key} class="rd-absent">${alt}</p>` : ''
      }
      case 'listItem': {
        // The outline is flat: an item says its own depth, and its number is where it stands among its kind.
        const depth = Math.max(0, Number(element.getAttribute('indent')) || 0)
        const type = word(element.getAttribute('listType')) || 'bullet'
        ordered = ordered.slice(0, depth + 1)
        for (let i = ordered.length; i <= depth; i += 1) ordered.push(0)
        ordered[depth] = type === 'ordered' ? ordered[depth]! + 1 : 0
        const checked = String(element.getAttribute('checked')) === 'true'
        const sign = type === 'ordered' ? `${ordered[depth]}.` : type === 'task' ? (checked ? '☑' : '☐') : '•'
        const keep = ordered
        const html = `<div${key} class="rd-item" data-sign="${sign}" style="--depth:${depth}">${inner()}</div>`
        ordered = keep
        return html
      }
      case 'table': return `<table${key}><tbody>${inner()}</tbody></table>`
      case 'tableRow': return `<tr>${inner()}</tr>`
      case 'tableHeader': return `<th>${inner()}</th>`
      case 'tableCell': return `<td>${inner()}</td>`
      default: {
        const words = inner()
        return words ? `<div${key}>${words}</div>` : ''
      }
    }
  }
  return content.filter(isElement).map((element): Block => {
    const anchor = `rd-b${nth + 1}`
    const html = block(element)
    return { html, text: plain(html), level: element.nodeName === 'heading' ? Number(element.getAttribute('level')) || 1 : 0, anchor }
  }).filter(({ html }) => html)
}

/** A document longer than this is read a part at a time, as a book is a chapter at a time. */
const LONG = 4000

export function nativeBook(content: readonly unknown[], input: NativeBookInput): ReaderBook {
  const blocks = blocksOf(content, input)
  // A first heading that says the title again is the title.
  const named = blocks.find(({ text }) => text)
  if (!(named?.level === 1 && named.text.toLowerCase() === input.title.trim().toLowerCase())) {
    blocks.unshift({ html: `<h1 class="rd-title">${escape(input.title)}</h1>`, text: input.title, level: 0, anchor: '' })
  }
  const words = blocks.map(({ text }) => countWords(text))
  const total = words.reduce((sum, count) => sum + count, 0)
  const top = Math.min(...blocks.slice(1).filter(({ level }) => level > 0).map(({ level }) => level), 7)

  const parts: { first: number; last: number }[] = [{ first: 0, last: 0 }]
  blocks.forEach(({ level }, index) => {
    const part = parts[parts.length - 1]!
    if (total > LONG && index > 1 && level === top) parts.push({ first: index, last: index })
    else part.last = index
  })
  const chapterOf = (index: number): number => parts.findIndex(({ last }) => index <= last)
  const chapters = parts.map(({ first, last }, index): ReaderChapter => ({
    index,
    id: blocks[first]?.anchor || 'start',
    path: '',
    title: blocks.slice(first, last + 1).find(({ level }) => level > 0)?.text || input.title,
    html: blocks.slice(first, last + 1).map(({ html }) => html).join(''),
    wordCount: words.slice(first, last + 1).reduce((sum, count) => sum + count, 0),
    linear: true,
    language: input.language ?? '',
    pages: [],
  }))

  interface Entry extends ReaderTocEntry { readonly children: Entry[] }
  const toc: Entry[] = []
  const open: { level: number; entry: Entry }[] = []
  blocks.forEach(({ level, text, anchor }, index) => {
    if (!level || !text) return
    const entry: Entry = { label: text, chapterIndex: chapterOf(index), anchor, children: [] }
    while (open.length && open[open.length - 1]!.level >= level) open.pop()
    ;(open[open.length - 1]?.entry.children ?? toc).push(entry)
    open.push({ level, entry })
  })
  return {
    title: input.title, author: '', language: input.language ?? '', publisher: '', cover: null,
    toc, chapters, tocSource: 'nav', version: '',
  }
}

/** The addresses of the pictures a document keeps, each once. */
export function picturesOf(content: readonly unknown[]): string[] {
  const found = new Set<string>()
  const walk = (value: unknown): void => {
    if (!isElement(value)) return
    if (value.nodeName === 'image') found.add(word(value.getAttribute('src')))
    value.toArray().forEach(walk)
  }
  content.forEach(walk)
  found.delete('')
  return [...found]
}

/** The language a text is written in, as far as hyphens and line breaks need to know. */
export function languageOf(text: string): string {
  const sample = text.slice(0, 4000)
  const kana = sample.match(/[\u3040-\u30ff]/g)?.length ?? 0
  if (kana > sample.length / 20) return 'ja'
  // A short title in Chinese characters alone: upright too.
  return sample.length < 40 && /^[\u3400-\u9fff\s]+$/.test(sample) ? 'ja' : ''
}
