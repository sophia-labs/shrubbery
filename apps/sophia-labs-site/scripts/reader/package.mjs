import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'

const instructions = `Sophia Reader

Open Sophia.html in a recent desktop browser. No network needed.

Try the Hamlet comparison, or open your own sources. Keep a finding
to collect evidence. Choose Save notebook file before closing the tab.

To resume, open Sophia.html again and choose your .sophia.json notebook.
It contains evidence and notes. Keep the source files for new searches.
Use Share a copy to send selected findings. Review the contents first.

Links to original scans and other sites need a connection. Garden is a
separate online workspace. Opening this reader does not sign you in or
sync any files.
`

export async function pack(dist, scratch) {
  const files = {
    'Read me.txt': strToU8(instructions),
    'Sophia.html': await readFile(resolve(scratch, 'Sophia.html')),
    'NOTICE.txt': await readFile(resolve(dist, 'try/NOTICE.txt')),
  }
  const bytes = zipSync(files, { mtime: new Date(2026, 0, 1), level: 9 })
  const copy = unzipSync(bytes)
  if (Object.keys(copy).length !== Object.keys(files).length ||
      Object.keys(files).some(name => !copy[name] || !Buffer.from(copy[name]).equals(files[name]))) {
    throw Error('Check the offline reader archive')
  }
  await writeFile(resolve(dist, 'Sophia-reader.zip'), bytes, { flag: 'wx' })
  console.log('Offline reader', bytes.length, 'bytes')
}
