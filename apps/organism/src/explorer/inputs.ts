import { startWorker } from './start-worker.ts'
import type { LocalInput } from './files.js'
import type { Dataset } from './source.js'

export const accept = '.nt,.nq,.ttl,.trig,.json,.csv,.tsv'
const formats = new Map([
  ['nt', 'application/n-triples'],
  ['nq', 'application/n-quads'],
  ['ttl', 'text/turtle'],
  ['trig', 'application/trig'],
  ['csv', 'csv'],
  ['tsv', 'tsv'],
  ['json', 'json'],
])
async function readFile(file: File, signal: AbortSignal, alongside?: LocalInput): Promise<Dataset> {
  const format = formats.get(file.name.split('.').pop()?.toLowerCase() || '')
  if (!format || file.size > 16000000)
    throw Error('Choose a Turtle, TriG, N-Quads, N-Triples, CSL JSON, CSV or TSV file up to 16 MB.')
  const text = await file.text()
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    // Plain bibliographies and tables do not need an RDF parser.
    const reader = startWorker(!['json', 'csv', 'tsv'].includes(format))
    // Allow three more seconds per MB for a large import. Still bounded
    // to a minute and cancellable, including on a thermally limited device.
    const budgetMs = Math.min(60_000, 12_000 + Math.ceil(file.size * 0.003))
    const timer = setTimeout(() => end('File import timed out. Try a smaller file.'), budgetMs)
    const cancel = () => end('Cancelled')
    function end(message?: string) {
      clearTimeout(timer)
      reader.terminate()
      signal.removeEventListener('abort', cancel)
      if (message) reject(Error(message))
    }
    signal.addEventListener('abort', cancel, { once: true })
    reader.onmessage = ({ data }) => {
      if (data.error) return end(data.error)
      if (!data.dataset?.rows?.length) return end('The file has no statements.')
      if (data.dataset.rows.length > 120000) return end('Choose a file with at most 120,000 statements.')
      end()
      resolve(data.dataset)
    }
    reader.onerror = () => end('The file reader could not start.')
    try {
      reader.postMessage({ file: text, format, alongside, name: file.name })
    } catch {
      end('Could not send the files to the local reader. Try a smaller selection.')
    }
  })
}
export async function readFiles(files: File[], signal: AbortSignal, first?: LocalInput): Promise<LocalInput> {
  if (!files.length || files.length + (first ? 1 : 0) > 2) throw Error('Choose one or two files.')
  let result = first
  for (const file of files) {
    const dataset = await readFile(file, signal, result)
    signal.throwIfAborted()
    result = { dataset, name: result ? result.name + ' ↔ ' + file.name : file.name }
  }
  return result!
}

/** Explicit work only. This separate worker never receives a query,
 * workspace address, or credentials. */
export function checkForms(terms: Dataset['terms'], signal: AbortSignal) {
  return new Promise<NonNullable<Dataset['indexForms']>>((resolve, reject) => {
    signal.throwIfAborted()
    const reader = startWorker()
    const timer = setTimeout(() => finish('The full spelling check timed out.'), 60000)
    const cancel = () => finish('Check cancelled.')
    function finish(error?: string) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      reader.terminate()
      if (error) reject(Error(error))
    }
    signal.addEventListener('abort', cancel, { once: true })
    reader.onmessage = ({ data }) => {
      if (!(data.forms instanceof Map)) return finish('Could not verify the spellings in this file.')
      finish()
      resolve(data.forms)
    }
    reader.onerror = () => finish('Could not start the local spelling check.')
    try {
      reader.postMessage({ checkForms: terms })
    } catch {
      finish('The spelling check could not load these terms.')
    }
  })
}
