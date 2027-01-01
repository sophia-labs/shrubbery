import { describe, expect, it } from 'vitest'
import { encodeViewState, leafAddress } from '../address.js'

const read = (query: string) => leafAddress(new URL(`http://127.0.0.1/leaf.html${query}`))
const DOCUMENT = 'resource=document&graph=marsh&document=year'

describe('leafAddress', () => {
  it('reads a fixed subject', () => {
    expect(read(`?face=doc.history&${DOCUMENT}`)).toEqual({
      kind: 'leaf',
      appearance: { skin: 'emporium', theme: 'light', width: null, height: null },
      faceId: 'doc.history',
      subject: { kind: 'document', graphId: 'marsh', documentId: 'year' },
      first: null,
      params: {},
      viewState: null,
    })
  })

  it('makes the resource the first value of a followed channel', () => {
    expect(read(`?face=doc.history&follow=active-document/left&${DOCUMENT}`)).toMatchObject({
      subject: { kind: 'channel', channel: 'active-document/left' },
      first: { kind: 'document', graphId: 'marsh', documentId: 'year' },
    })
    expect(read('?face=doc.history&follow=active-document')).toMatchObject({ kind: 'leaf', first: null })
  })

  it('spells every kind with its own fields', () => {
    const subject = (query: string) => (read(`?face=x&${query}`) as { subject?: unknown }).subject
    expect(subject('resource=graph&graph=g&subject-iri=http%3A%2F%2Fa%2Fb')).toEqual({ kind: 'graph', graphId: 'g', subjectIri: 'http://a/b' })
    expect(subject('resource=graph&graph=g')).toEqual({ kind: 'graph', graphId: 'g' })
    expect(subject('resource=query&graph=g&query=q&revision=2')).toEqual({ kind: 'query', graphId: 'g', queryId: 'q', revision: '2' })
    expect(subject('resource=chat&graph=g&session=s')).toEqual({ kind: 'chat', graphId: 'g', sessionId: 's' })
    expect(subject('resource=iri&iri=urn%3Ax')).toEqual({ kind: 'iri', iri: 'urn:x' })
    expect(subject('resource=artifact&graph=g&artifact=a')).toEqual({ kind: 'artifact', graphId: 'g', artifactId: 'a' })
    expect(subject('resource=tag&graph=g&tag-name=tides')).toEqual({ kind: 'tag', graphId: 'g', tagName: 'tides' })
    expect(subject('resource=wire&graph=g&wire=w1')).toEqual({ kind: 'wire', graphId: 'g', wireId: 'w1' })
    expect(subject('resource=comment&graph=g&document=d&comment=c1')).toEqual({ kind: 'comment', graphId: 'g', documentId: 'd', commentId: 'c1' })
    expect(subject('resource=block&graph=g&document=d&block=b1')).toEqual({ kind: 'block', graphId: 'g', documentId: 'd', blockId: 'b1' })
    expect(subject('resource=folder&graph=g&folder=f1')).toEqual({ kind: 'folder', graphId: 'g', folderId: 'f1' })

  })

  it('carries params, view state in any script, and the box', () => {
    const viewState = { subjectKey: 'k', state: { note: 'été 湿地 🦀', newerId: 'live' } }
    const encoded = encodeViewState(viewState)
    expect(encoded).toMatch(/^[\w-]+$/)
    const params = encodeURIComponent('{"before":5}')
    expect(read(`?face=x&${DOCUMENT}&params=${params}&state=${encoded}&skin=98&theme=dark&width=360&height=640`)).toMatchObject({
      params: { before: 5 },
      viewState,
      appearance: { skin: '98', theme: 'dark', width: 360, height: 640 },
    })
  })

  it('lists the faces when none is named, in the appearance asked for', () => {
    expect(read('?theme=dark')).toMatchObject({ kind: 'list', appearance: { theme: 'dark' } })
  })

  it.each([
    ['resource', '?face=x'],
    ['resource', '?face=x&resource=page'],
    ['resource', '?face=x&resource=toString'],
    ['document', '?face=x&resource=document&graph=g'],
    ['graph', '?face=x&resource=document&document=d'],
    ['follow', '?face=x&follow=weather'],
    ['params', `?face=x&${DOCUMENT}&params=%7B`],
    ['params', `?face=x&${DOCUMENT}&params=%5B1%5D`],
    ['state', `?face=x&${DOCUMENT}&state=%25%25`],
    ['state', `?face=x&${DOCUMENT}&state=${btoa('{"a":1}').replace(/=/g, '')}`],
    ['skin', '?skin=velvet'],
    ['theme', `?face=x&${DOCUMENT}&theme=dusk`],
    ['width', '?width=12.5'],
    ['height', '?height=0'],
    ['documnet', `?face=x&${DOCUMENT}&documnet=y`],
    ['graph', `?face=x&${DOCUMENT}&graph=other`],
  ])('names the parameter that is wrong: %s in %s', (parameter, query) => {
    const address = read(query)
    expect(address).toMatchObject({ kind: 'bad', parameter })
    expect((address as { problem: string }).problem).toMatch(/\.$/)
  })

  it('keeps the appearance it could read when something else is wrong', () => {
    expect(read('?face=x&theme=dark')).toMatchObject({ kind: 'bad', appearance: { theme: 'dark' } })
  })
})
