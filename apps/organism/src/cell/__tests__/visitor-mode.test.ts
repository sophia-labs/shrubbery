import { describe, expect, it } from 'vitest'
import {
  ownedDocumentIds,
  parseVisitorFences,
  readAccountIdToken,
  visitorDocumentAccess,
  visitorDropRefusal,
  visitorOwns,
  visitorSidebarRefusal,
  type VisitorState,
} from '../visitor-mode.js'

const ACCOUNT = 'acct-0011223344556677'
const fence = { graphId: 'cow-tools-guide', folderId: 'moo', account: ACCOUNT, name: 'Moo Fan', color: '#16a34a' }
const writer: VisitorState = { kind: 'account', fence, signInUrl: 'https://cow-tools.example/' }
const reader: VisitorState = { kind: 'anonymous', fence: null, signInUrl: 'https://cow-tools.example/' }

// The graph's index: the visitors' folder `moo` with `moo-sub`, and `guide` elsewhere.
const at = (parentId: string | null, kind: 'folder' | 'document' = 'document') => ({ kind, parentId })
const entries = new Map(Object.entries({
  moo: at(null, 'folder'),
  mine: at('moo'),
  theirs: at('moo'),
  owners: at('moo'),
  'moo-sub': at('moo', 'folder'),
  'mine-deep': at('moo-sub'),
  elsewhere: at(null, 'folder'),
  guide: at('elsewhere'),
  'moved-out': at('elsewhere'),
}))
const entry = (id: string) => entries.get(id) ?? null

// gardend's get_workspace: each document row's extra.createdBy.
const workspace = { documents: [
  { id: 'mine', title: 'My note', extra: { createdBy: ACCOUNT, createdByName: 'Moo Fan' } },
  { id: 'mine-deep', createdBy: ACCOUNT },
  { id: 'moved-out', extra: { createdBy: ACCOUNT } },
  { id: 'theirs', extra: { createdBy: 'acct-ffffffffffffffff' } },
  { id: 'owners' },
  { id: 'guide' },
] }
const owned = ownedDocumentIds(workspace, ACCOUNT)

describe('visitor mode', () => {
  it('reads ownership from gardend\'s workspace rows', () => {
    expect([...owned].sort()).toEqual(['mine', 'mine-deep', 'moved-out'])
  })

  it('owns only its documents inside the fence', () => {
    expect(visitorOwns(entry, 'cow-tools-guide', 'mine', writer, owned)).toBe(true)
    expect(visitorOwns(entry, 'cow-tools-guide', 'mine-deep', writer, owned)).toBe(true)
    expect(visitorOwns(entry, 'cow-tools-guide', 'theirs', writer, owned)).toBe(false)
    expect(visitorOwns(entry, 'cow-tools-guide', 'owners', writer, owned)).toBe(false)
    expect(visitorOwns(entry, 'cow-tools-guide', 'guide', writer, owned)).toBe(false)
    expect(visitorOwns(entry, 'cow-tools-guide', 'moved-out', writer, owned), 'moved out by the owner: read-only').toBe(false)
    expect(visitorOwns(entry, 'other-graph', 'mine', writer, owned)).toBe(false)
    expect(visitorOwns(entry, 'cow-tools-guide', 'mine', reader, owned)).toBe(false)
  })

  it('opens only its own documents for editing, never offering Make Editable', () => {
    const mine = visitorDocumentAccess(entry, 'cow-tools-guide', 'mine', writer, 'Moo', owned)
    expect(mine).toMatchObject({ readOnly: false, makeEditable: false })
    const guide = visitorDocumentAccess(entry, 'cow-tools-guide', 'guide', writer, 'Moo', owned)
    expect(guide.readOnly).toBe(true)
    expect(guide.makeEditable).toBe(false)
    expect(visitorDocumentAccess(entry, 'cow-tools-guide', 'guide', reader, 'Moo', owned).readOnlyLabel).toContain('sign in')
  })

  it('offers the sidebar only what gardend would take', () => {
    const say = (action: string, nodeId?: string, visitor = writer) =>
      visitorSidebarRefusal({ action, ...(nodeId ? { nodeId } : {}) } as never, entry, 'cow-tools-guide', visitor, 'Moo', owned)
    expect(say('new-document')).toBeNull()
    expect(say('new-document', undefined, reader)).toContain('Sign in')
    expect(say('new-folder')).not.toBeNull()
    expect(say('upload')).not.toBeNull()
    expect(say('rename', 'mine')).toBeNull()
    expect(say('delete', 'mine')).toBeNull()
    expect(say('rename', 'theirs')).not.toBeNull()
    expect(say('delete', 'guide')).not.toBeNull()
    expect(say('node-menu', 'owners')).not.toBeNull()
    expect(say('refresh')).toBeNull()
  })

  it('drags only its own documents, and only inside the fence', () => {
    const drop = (sourceId: string, parentId: string | null) =>
      visitorDropRefusal({ sourceId } as never, entry, 'cow-tools-guide', writer, parentId, owned)
    expect(drop('mine', 'moo-sub')).toBeNull()
    expect(drop('mine', 'elsewhere')).not.toBeNull()
    expect(drop('mine', null)).not.toBeNull()
    expect(drop('theirs', 'moo-sub')).not.toBeNull()
  })

  it('reads the fence gardend lists, and the ID token the site left (while it is fresh)', () => {
    expect(parseVisitorFences([{ graphId: 'g', folderId: 'f', account: ACCOUNT, name: 'Moo Fan', color: '#16a34a' }, { graphId: 'x' }]))
      .toEqual([{ graphId: 'g', folderId: 'f', account: ACCOUNT, name: 'Moo Fan', color: '#16a34a' }])
    const jwt = (exp: number) => `eyJhbGciOiJSUzI1NiJ9.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.c2ln`
    const now = 1_800_000_000_000
    const fresh = jwt(now / 1000 + 3600)
    const storage = (value: unknown) => ({ getItem: (key: string) => (key === 'cow-tools.account.tokens' ? JSON.stringify(value) : null) })
    expect(readAccountIdToken('cow-tools.account.tokens', [storage({ id_token: fresh })], now)).toBe(fresh)
    expect(readAccountIdToken('cow-tools.account.tokens', [storage({ id_token: jwt(now / 1000 + 30) })], now), 'about to expire').toBeNull()
    expect(readAccountIdToken('cow-tools.account.tokens', [null, storage({ access_token: fresh })], now)).toBeNull()
    expect(readAccountIdToken(null, [storage({ id_token: fresh })], now)).toBeNull()
  })
})
