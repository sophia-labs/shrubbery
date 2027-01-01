/**
 * reader-room-scenes.mts: a real gardend on a throwaway profile with something to read in it, and the app's pages in
 * front of it. Every text is in the public domain: Thoreau's Walden (1854) and Natsume Soseki's Kusamakura (1906).
 */
import { writeFileSync } from 'node:fs'
import { createServer as createSocketServer, type AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { createServer } from 'vite'
import { LoopbackMcpClient } from '../src/cell/loopback-mcp.js'
import { resolveGardendBin, spawnGardend, type GardendCell } from '../src/cell/spawn-gardend.js'
import { pdfBytes, type PdfRow } from '../src/cell/__tests__/pdf-test-fixtures.js'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const GRAPH = 'reading'
export const OTHER = 'desk'

export const WOODS = 'I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach, and not, when I came to die, discover that I had not lived. I did not wish to live what was not life, living is so dear; nor did I wish to practise resignation, unless it was quite necessary. I wanted to live deep and suck out all the marrow of life, to live so sturdily and Spartan-like as to put to rout all that was not life, to cut a broad swath and shave close, to drive life into a corner, and reduce it to its lowest terms, and, if it proved to be mean, why then to get the whole and genuine meanness of it, and publish its meanness to the world; or if it were sublime, to know it by experience, and be able to give a true account of it in my next excursion.'
export const ANTS = 'Still we live meanly, like ants; though the fable tells us that we were long ago changed into men; like pygmies we fight with cranes; it is error upon error, and clout upon clout, and our best virtue has for its occasion a superfluous and evitable wretchedness. Our life is frittered away by detail. An honest man has hardly need to count more than his ten fingers, or in extreme cases he may add his ten toes, and lump the rest. Simplicity, simplicity, simplicity! I say, let your affairs be as two or three, and not a hundred or a thousand; instead of a million count half a dozen, and keep your accounts on your thumb nail.'
export const STREAM = 'Time is but the stream I go a-fishing in. I drink at it; but while I drink I see the sandy bottom and detect how shallow it is. Its thin current slides away, but eternity remains. I would drink deeper; fish in the sky, whose bottom is pebbly with stars. I cannot count one. I know not the first letter of the alphabet. I have always been regretting that I was not as wise as the day I was born.'
export const MORNING = 'Every morning was a cheerful invitation to make my life of equal simplicity, and I may say innocence, with Nature herself. I have been as sincere a worshipper of Aurora as the Greeks. I got up early and bathed in the pond; that was a religious exercise, and one of the best things which I did. The morning, which is the most memorable season of the day, is the awakening hour. Then there is least somnolence in us; and for an hour, at least, some part of us awakes which slumbers all the rest of the day and night.'
export const SOLITUDE = 'This is a delicious evening, when the whole body is one sense, and imbibes delight through every pore. I go and come with a strange liberty in Nature, a part of herself. As I walk along the stony shore of the pond in my shirt sleeves, though it is cool as well as cloudy and windy, and I see nothing special to attract me, all the elements are unusually congenial to me. The bullfrogs trump to usher in the night, and the note of the whippoorwill is borne on the rippling wind from over the water.'
const PARAGRAPHS = [MORNING, WOODS, ANTS, STREAM]

/** Lines of about the width of a printed page, in a face every PDF reader has. */
export function printedPages(title: string, paragraphs: readonly string[], repeats = 1): Uint8Array {
  const pages: PdfRow[][] = [[]]
  let y = 640
  const line = (text: string, x = 78): void => {
    if (y < 92) { pages.push([]); y = 708 }
    pages[pages.length - 1]!.push({ x, y, size: 12.6, text })
    y -= 18.4
  }
  pages[0]!.push({ x: 306 - title.length * 4.1, y: 690, size: 17, text: title })
  for (let round = 0; round < repeats; round += 1) {
    for (const paragraph of paragraphs) {
      let words = ''
      let first = true
      for (const word of `${paragraph}`.split(' ')) {
        if (`${words} ${word}`.length > (first ? 78 : 82)) { line(words, first ? 97 : 78); first = false; words = word }
        else words = words ? `${words} ${word}` : word
      }
      line(words, first ? 97 : 78)
    }
  }
  return pdfBytes(pages, pages.map(() => ({ mediaBox: [0, 0, 612, 792] })), 'Times-Roman')
}

export function bookBytes(title = 'Walden'): Uint8Array {
  const chapter = (name: string, paragraphs: readonly string[]): string => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>${name}</title></head><body><h2>${name}</h2>${paragraphs.map((text) => `<p>${text}</p>`).join('')}</body></html>`
  const names = ['Where I Lived, and What I Lived For', 'Solitude', 'The Ponds']
  return zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OEBPS/book.opf': strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${title}</dc:identifier><dc:title>${title}</dc:title><dc:creator>Henry David Thoreau</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${names.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${names.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`),
    'OEBPS/nav.xhtml': strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${names.map((name, i) => `<li><a href="c${i}.xhtml">${name}</a></li>`).join('')}</ol></nav></body></html>`),
    'OEBPS/c0.xhtml': strToU8(chapter(names[0]!, PARAGRAPHS)),
    'OEBPS/c1.xhtml': strToU8(chapter(names[1]!, [SOLITUDE, STREAM, MORNING])),
    'OEBPS/c2.xhtml': strToU8(chapter(names[2]!, [MORNING, SOLITUDE, WOODS])),
  })
}

export const PILLOW = [
  '山路を登りながら、こう考えた。',
  '智に働けば角が立つ。情に棹させば流される。意地を通せば窮屈だ。とかくに人の世は住みにくい。',
  '住みにくさが高じると、安い所へ引き越したくなる。どこへ越しても住みにくいと悟った時、詩が生れて、画が出来る。',
  '人の世を作ったものは神でもなければ鬼でもない。やはり向う三軒両隣りにちらちらするただの人である。ただの人が作った人の世が住みにくいからとて、越す国はあるまい。あれば人でなしの国へ行くばかりだ。人でなしの国は人の世よりもなお住みにくかろう。',
  '越す事のならぬ世が住みにくければ、住みにくい所をどれほどか、寛容て、束の間の命を、束の間でも住みよくせねばならぬ。ここに詩人という天職が出来て、ここに画家という使命が降る。あらゆる芸術の士は人の世を長閑にし、人の心を豊かにするが故に尊とい。',
]

export interface ReaderServer {
  readonly origin: string
  readonly cell: GardendCell
  readonly mcp: LoopbackMcpClient
  call(tool: string, args: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>>
  operation(kind: string, documentId: string, payload: Readonly<Record<string, unknown>>, graphId?: string): Promise<Record<string, unknown>>
  /** A file the graph keeps, and no document of it. */
  putFile(artifactId: string, label: string, bytes: Uint8Array, mimeType: string, filename: string): Promise<void>
  comments(documentId: string, graphId?: string): Promise<readonly Record<string, unknown>[]>
  documents(graphId?: string): Promise<readonly { id: string; title: string }[]>
  close(): Promise<void>
}

const freePort = (): Promise<number> => new Promise((found, fail) => {
  const probe = createSocketServer().once('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => found(port))
  })
})

export async function startReaderServer(): Promise<ReaderServer> {
  const cell = await spawnGardend({ bin: resolveGardendBin(), readyTimeoutMs: 45_000 })
  try {
    const mcp = new LoopbackMcpClient({ mcpUrl: cell.mcpUrl, healthUrl: `${cell.apiUrl}/health`, token: cell.token, origin: 'http://127.0.0.1' })
    const call: ReaderServer['call'] = async (tool, args) => {
      const answer = await mcp.toolsCall(tool, { ...args }) as { structuredContent?: Record<string, unknown>; content?: { text?: string }[] }
      return answer.structuredContent ?? JSON.parse(answer.content?.[0]?.text ?? '{}') as Record<string, unknown>
    }
    const operation: ReaderServer['operation'] = (kind, documentId, payload, graphId = GRAPH) =>
      call('crdt_operation', { graphId, kind, documentId, payload: { documentId, ...payload } })
    const send = async (method: string, path: string, body: unknown): Promise<void> => {
      const response = await fetch(`${cell.apiUrl}${path}`, { method, headers: { Authorization: `Bearer ${cell.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    }
    const putFile: ReaderServer['putFile'] = async (artifactId, label, bytes, mimeType, filename) => {
      await send('POST', `/artifacts/${GRAPH}/${artifactId}/revisions`, { dataBase64: Buffer.from(bytes).toString('base64'), mimeType, filename, label })
      await send('PUT', `/navigation/${GRAPH}/artifacts/${artifactId}`, { label, originalFilename: filename, mimeType, status: 'ready', storageKey: `local://artifacts/${artifactId}/original/${filename}` })
    }
    await call('create_graph', { graphId: GRAPH, title: 'Library' })
    await call('create_graph', { graphId: OTHER, title: 'Home' })
    const write = (documentId: string, title: string, content: string, graphId = GRAPH): Promise<unknown> =>
      operation('document.write', documentId, { title, content, format: 'markdown' }, graphId)
    await write('walden-notes', 'Walden, the second chapter', `# Walden, the second chapter\n\n${MORNING}\n\n${WOODS}\n\n## On simplicity\n\n${ANTS}\n\n- One thing at a time\n- Accounts on a thumb nail\n\n1. First the pond\n2. Then the woods\n\n> ${STREAM}\n\n${SOLITUDE}`)
    await write('kusamakura', '草枕', `# 草枕\n\n${PILLOW.join('\n\n')}`)
    await write('of-the-day', 'Of the day', `${STREAM}\n\n${MORNING}`, OTHER)
    await putFile('walden-pdf', 'Walden', printedPages('Where I Lived, and What I Lived For', PARAGRAPHS, 3), 'application/pdf', 'walden.pdf')
    await putFile('walden-epub', 'Walden, a book', bookBytes(), 'application/epub+zip', 'walden.epub')

    const manifest = join(cell.profileDir, 'reader-loopback.json')
    writeFileSync(manifest, JSON.stringify({ apiUrl: cell.apiUrl, mcpUrl: cell.mcpUrl, token: cell.token, port: cell.manifest.port, graphId: GRAPH }))
    process.env.GARDEND_LOOPBACK_MANIFEST = manifest
    process.env.SHRUBBERY_CELL_PROXY_TIMEOUT_MS = '20000'
    const vite = await createServer({
      root: appDir, configFile: resolve(appDir, 'vite.config.ts'), logLevel: 'error',
      server: { host: '127.0.0.1', port: await freePort(), strictPort: true, hmr: false },
    })
    await vite.listen()
    return {
      cell, mcp, call, operation, putFile,
      origin: `http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`,
      comments: async (documentId, graphId = GRAPH) => (await call('read_document', { graphId, documentId })).comments as Record<string, unknown>[] ?? [],
      documents: async (graphId = GRAPH) => ((await call('list_documents', { graphId })).documents as { id?: string; documentId?: string; title: string }[])
        .map((document) => ({ id: document.id ?? document.documentId ?? '', title: document.title })),
      async close() { await vite.close(); await cell.kill() },
    }
  } catch (error) {
    await cell.kill()
    throw error
  }
}
