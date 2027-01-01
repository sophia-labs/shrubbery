import { afterEach, describe, expect, it } from 'vitest'
import { keepBeside, readBeside } from '../beside-document.js'

const beside = { graph: 'notes', documentId: 'first', faceId: 'tides.reading' }

describe('the face kept beside a document', () => {
  afterEach(() => sessionStorage.clear())

  it('is read back as it was kept, and forgotten when there is none', () => {
    keepBeside(sessionStorage, { ...beside, params: { at: 3 } })
    expect(readBeside(sessionStorage, () => true)).toEqual({ ...beside, params: { at: 3 } })
    keepBeside(sessionStorage, null)
    expect(readBeside(sessionStorage, () => true)).toBeNull()
  })

  it('is not read when this build has no such face, or when what is kept is something else', () => {
    keepBeside(sessionStorage, beside)
    expect(readBeside(sessionStorage, faceId => faceId === 'other')).toBeNull()
    for (const key of Object.keys(sessionStorage)) sessionStorage.setItem(key, '{"graph":1')
    expect(readBeside(sessionStorage, () => true)).toBeNull()
    expect(readBeside(null, () => true)).toBeNull()
  })
})
