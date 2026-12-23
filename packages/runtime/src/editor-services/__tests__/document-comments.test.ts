import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  commentsFromYMap,
  createDocumentCommentsSource,
  type DocumentCommentData,
} from '../document-comments.js'

const baseComment: DocumentCommentData = {
  text: 'Needs a citation',
  author: 'Vera',
  authorId: 'user-vera',
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
  resolved: false,
  quotedText: 'selected text',
  documentPosition: 12,
  blockId: 'block-a',
}

describe('document comments source', () => {
  it('projects Garden-compatible Y.Map comment data to workspace comments', () => {
    const doc = new Y.Doc()
    const map = doc.getMap<DocumentCommentData>('comments')
    map.set('comment-a', baseComment)

    expect(commentsFromYMap(map)).toEqual([
      {
        id: 'comment-a',
        author: 'Vera',
        text: 'Needs a citation',
        quotedText: 'selected text',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
        resolved: false,
        documentPosition: 12,
        blockId: 'block-a',
      },
    ])
  })

  it('exposes reactive get/subscribe plus set/update/delete over Y.Map comments', () => {
    const source = createDocumentCommentsSource(new Y.Doc())
    const snapshots: string[][] = []
    const unsubscribe = source.subscribe((comments) => {
      snapshots.push(comments.map((comment) => `${comment.id}:${comment.text}:${comment.resolved}`))
    })

    source.set('comment-a', baseComment)
    expect(source.get().map((comment) => comment.id)).toEqual(['comment-a'])

    expect(source.update('comment-a', {
      text: 'Updated',
      resolved: true,
      updatedAt: 1700000001000,
    })).toBe(true)
    expect(source.update('missing', { text: 'Nope' })).toBe(false)
    expect(source.get()[0]).toMatchObject({
      id: 'comment-a',
      text: 'Updated',
      resolved: true,
      updatedAt: 1700000001000,
    })

    expect(source.delete('comment-a')).toEqual({ existed: true, marked: false })
    expect(source.delete('comment-a')).toEqual({ existed: false, marked: false })
    expect(source.get()).toEqual([])
    expect(snapshots).toEqual([
      ['comment-a:Needs a citation:false'],
      ['comment-a:Updated:true'],
      [],
    ])

    unsubscribe()
    source.set('comment-b', baseComment)
    expect(snapshots).toHaveLength(3)
    source.destroy()
  })

  it('takes the mark off the text with the comment, in one change, and leaves every other mark', () => {
    const doc = new Y.Doc()
    const text = (...runs: readonly (readonly [string | object, Record<string, unknown>?])[]) => {
      const made = new Y.XmlText()
      made.applyDelta(runs.map(([insert, attributes]) => ({ insert, ...(attributes ? { attributes } : {}) })))
      return made
    }
    const element = (name: string, ...children: (Y.XmlElement | Y.XmlText)[]) => {
      const made = new Y.XmlElement(name)
      made.insert(0, children)
      return made
    }
    const flat = text(
      ['The low marsh ', undefined],
      ['floods', { commentMark: { commentId: 'a' }, bold: {} }],
      [new Y.XmlElement('hardBreak'), { commentMark: { commentId: 'a' } }],
      [' every tide', { 'commentMark--x1': { commentId: 'a' }, 'commentMark--x2': { commentId: 'b' } }],
    )
    const nested = text(['crabs', { commentMark: { commentId: 'a' } }], [' and mussels', { commentMark: { commentId: 'b' } }])
    doc.getXmlFragment('content').insert(0, [element('paragraph', flat), element('bulletList', element('listItem', element('paragraph', nested)))])
    const source = createDocumentCommentsSource(doc)
    source.set('a', baseComment)
    let changes = 0
    doc.on('update', () => { changes += 1 })

    expect(source.delete('a')).toEqual({ existed: true, marked: true })
    expect(changes).toBe(1)
    expect(flat.toDelta().map((op: { attributes?: object }) => op.attributes ?? null)).toEqual([
      null, { bold: {} }, null, { 'commentMark--x2': { commentId: 'b' } },
    ])
    expect(nested.toDelta()).toEqual([
      { insert: 'crabs' }, { insert: ' and mussels', attributes: { commentMark: { commentId: 'b' } } },
    ])
    expect(source.delete('a')).toEqual({ existed: false, marked: false })
  })

  it('observes external writes to the same comments map', () => {
    const doc = new Y.Doc()
    const source = createDocumentCommentsSource(doc)
    const seen: string[][] = []
    source.subscribe((comments) => seen.push(comments.map((comment) => comment.id)))

    doc.getMap<DocumentCommentData>('comments').set('external-comment', baseComment)

    expect(source.get().map((comment) => comment.id)).toEqual(['external-comment'])
    expect(seen).toEqual([['external-comment']])
    source.destroy()
  })
})

describe('who wrote a comment', () => {
  const entry: DocumentCommentData = {
    ...baseComment,
    author: 'Owner',
    authorId: 'owner',
    claimedAuthor: 'Field reader',
    agentLabel: 'Reviewer-2',
    agentApp: 'Claude',
  }

  it('carries what the engine recorded, and marks the viewer\'s own credential', () => {
    const source = createDocumentCommentsSource(new Y.Doc(), { viewerIds: () => ['owner'] })
    source.set('c', entry)
    expect(source.get()[0]).toMatchObject({ author: 'Owner', claimedAuthor: 'Field reader', agentLabel: 'Reviewer-2', agentApp: 'Claude', forViewer: true })
    source.set('other', { ...baseComment, authorId: 'user:someone' })
    expect(source.get()[1]).not.toHaveProperty('forViewer')
    source.destroy()
  })

  it('drops the claimed names when the words are rewritten, and keeps them when they are not', () => {
    const source = createDocumentCommentsSource(new Y.Doc())
    source.set('c', entry)
    source.update('c', { text: entry.text, resolved: true })
    expect(source.get()[0]).toMatchObject({ claimedAuthor: 'Field reader', agentLabel: 'Reviewer-2' })
    source.update('c', { text: 'Rewritten here' })
    expect(source.get()[0]).not.toHaveProperty('claimedAuthor')
    expect(source.get()[0]).not.toHaveProperty('agentLabel')
    expect(source.get()[0]).not.toHaveProperty('agentApp')
    source.destroy()
  })
})
