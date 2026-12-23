import { writerByline } from '@shrubbery/nucleus'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { commentAuthorFor } from '../comment-author.js'
import { commentsFromYMap, type DocumentCommentData } from '@shrubbery/runtime/editor-services/document-comments'

const nobody = { visitor: null, hosted: null, selfHostEmail: null }

describe('the name a typed comment is stored under', () => {
  it('is the writer, never "You"', () => {
    expect(commentAuthorFor({ ...nobody, visitor: { fence: { name: 'Ana', account: 'acct-1' } } }))
      .toEqual({ author: 'Ana', authorId: 'acct-1' })
    expect(commentAuthorFor({ ...nobody, hosted: { userId: 'u-1', name: 'Ana Ruiz' } }))
      .toEqual({ author: 'Ana Ruiz', authorId: 'user:u-1' })
    expect(commentAuthorFor({ ...nobody, selfHostEmail: 'ana@example.org' }))
      .toEqual({ author: 'ana@example.org', authorId: 'ana@example.org' })
    expect(commentAuthorFor(nobody)).toEqual({ author: 'Owner', authorId: 'owner' })
  })

  it('reads "(you)" to its writer and by name to anyone else', () => {
    const doc = new Y.Doc()
    const map = doc.getMap<DocumentCommentData>('comments')
    map.set('c', {
      ...commentAuthorFor({ ...nobody, hosted: { userId: 'u-1', name: 'Ana Ruiz' } }),
      text: 'Cite this', createdAt: 1, updatedAt: 1, resolved: false,
    })
    expect(writerByline(commentsFromYMap(map, ['u-1', 'user:u-1'])[0]!)).toBe('Ana Ruiz (you)')
    expect(writerByline(commentsFromYMap(map, ['user:u-2'])[0]!)).toBe('Ana Ruiz')
  })

  it('does not say "(you)" for what a service wrote on the viewer\'s credential', () => {
    expect(writerByline({ author: 'Owner via vehicle', authorVia: 'service:vehicle', forViewer: true }))
      .toBe('Owner via vehicle')
  })
})
