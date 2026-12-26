import { Gunzip } from 'fflate'

export type GraphArchiveManifest = Readonly<Record<string, unknown>>

const BLOCK = 512
const READ_BYTES = 64 * 1024
/** The engine bounds every list in the manifest; far more than this is not one. */
const MANIFEST_MAX_BYTES = 8 * 1024 * 1024

/**
 * The manifest of a graph archive gardend made: `manifest.json`, the first member of the `.tar.gz`.
 * Only the start of the archive is read. `null` when it does not begin with one.
 */
export async function readGraphArchiveManifest(archive: Blob): Promise<GraphArchiveManifest | null> {
  let unpacked = new Uint8Array(0)
  const gunzip = new Gunzip(chunk => {
    const joined = new Uint8Array(unpacked.length + chunk.length)
    joined.set(unpacked)
    joined.set(chunk, unpacked.length)
    unpacked = joined
  })
  const decoder = new TextDecoder()
  const field = (start: number, length: number): string =>
    decoder.decode(unpacked.subarray(start, start + length)).split('\0')[0]!.trim()
  try {
    for (let offset = 0; offset < archive.size; offset += READ_BYTES) {
      const end = offset + READ_BYTES
      gunzip.push(new Uint8Array(await archive.slice(offset, end).arrayBuffer()), end >= archive.size)
      if (unpacked.length < BLOCK) continue
      const size = Number.parseInt(field(124, 12), 8)
      if (field(0, 100) !== 'manifest.json' || !(size <= MANIFEST_MAX_BYTES)) return null
      if (unpacked.length < BLOCK + size) continue
      const manifest: unknown = JSON.parse(decoder.decode(unpacked.subarray(BLOCK, BLOCK + size)))
      return manifest && typeof manifest === 'object' && !Array.isArray(manifest)
        ? manifest as GraphArchiveManifest
        : null
    }
  } catch {
    // Not a gzip, or not JSON: there is no manifest to read.
  }
  return null
}

/** Whether every byte of a gzip arrived as it was sent: its last bytes hold the length and the checksum of all it packs. */
export async function isWholeGzip(archive: Blob): Promise<boolean> {
  // A browser that cannot unpack cannot tell, and that is no fault of the archive.
  if (typeof DecompressionStream === 'undefined') return true
  try {
    await archive.stream().pipeThrough(new DecompressionStream('gzip')).pipeTo(new WritableStream())
    return true
  } catch {
    return false
  }
}
