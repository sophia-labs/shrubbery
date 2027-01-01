import { describe, expect, it } from 'vitest'
import { localeSource, localizeLabel } from '@shrubbery/nucleus'
import { zoteroNotice, zoteroPossible, type ZoteroState } from '../zotero-connection.js'
import {
  artifactIdFromZoteroKey,
  isZoteroSourceId,
  normalizeCitationSearchItem,
  normalizeZoteroAnnotation,
  normalizeZoteroItem,
  zoteroKeyFromArtifactId,
} from '../zotero-source.js'

describe('a source and its document', () => {
  it('names one from the other, as documents already cited are named', () => {
    expect(zoteroKeyFromArtifactId('zot-TIDEPOOL')).toBe('TIDEPOOL')
    expect(zoteroKeyFromArtifactId('TIDEPOOL')).toBe('TIDEPOOL')
    expect(artifactIdFromZoteroKey('TIDEPOOL')).toBe('zot-TIDEPOOL')
    expect(artifactIdFromZoteroKey('zot-TIDEPOOL')).toBe('zot-TIDEPOOL')
  })

  it('does not take every document that begins with zot- for a source', () => {
    expect(isZoteroSourceId('zot-TIDES001')).toBe(true)
    for (const id of ['zot-', 'zot-notes', 'zot-tidepool', 'zot-TIDEPOOL2', 'TIDEPOOL', 'zot-TIDE/../']) expect(isZoteroSourceId(id), id).toBe(false)
  })

  it('reads what the service sends, and survives what it does not', () => {
    expect(normalizeZoteroItem({
      key: 'TIDEPOOL',
      data: { title: 'Salt and patience', itemType: 'journalArticle', date: 'April 2019', tags: ['Salt marsh', 'salt marsh', { tag: 'Zonation' }] },
      meta: { creatorSummary: 'Okonkwo and Lind' },
    }, 'other')).toEqual({
      key: 'TIDEPOOL', title: 'Salt and patience', label: null, itemType: 'journalArticle', creatorSummary: 'Okonkwo and Lind',
      year: '2019', abstractNote: null, tags: ['Salt marsh', 'Zonation'],
    })
    expect(normalizeZoteroItem(null, 'TIDEPOOL')).toMatchObject({ key: 'TIDEPOOL', title: null, tags: [] })
    expect(normalizeZoteroAnnotation({ key: 'TIDEMARK', text: ' The pannes ', page: '12' })).toEqual({
      key: 'TIDEMARK', kind: 'annotation', text: 'The pannes', comment: null, color: null, page: '12',
    })
    expect(normalizeZoteroAnnotation({ text: 'no key' })).toBeNull()
    expect(normalizeCitationSearchItem({ key: 'FERNBOOK', title: 'Ferns', year: '1987' })).toEqual({
      key: 'FERNBOOK', title: 'Ferns', citation: null, itemType: null, creatorSummary: null, year: '1987',
    })
    expect(normalizeCitationSearchItem({ title: 'no key' })).toBeNull()
  })
})

describe('why Zotero cannot be read', () => {
  const states: ZoteroState[] = [
    'empty', 'not-installed', 'not-running', 'api-off', 'too-old', 'too-slow', 'error', 'open-failed', 'needs-mac',
    'service-missing', 'service-stopped', 'service-starting', 'service-failed', 'owner-only', 'unreachable', 'hosted', 'not-found',
  ]

  it('has its own words for each state, in both languages', () => {
    expect(zoteroNotice({ state: 'ready' })).toBeNull()
    const notices = states.map(state => zoteroNotice({ state })!)
    expect(new Set(notices.map(notice => notice.title)).size).toBe(states.length)
    localeSource.set('ja')
    try {
      for (const { title, description, action } of notices) {
        for (const words of [title, description, ...(action ? [action.label] : [])]) expect(localizeLabel(words)).not.toBe(words)
      }
    } finally {
      localeSource.set('en')
    }
  })

  it('offers nothing to press where nothing here can help, and hides the buttons for Zotero there', () => {
    const helpless = states.filter(state => !zoteroNotice({ state })!.action)
    expect(helpless).toEqual(['service-missing', 'owner-only', 'hosted'])
    expect(states.filter(state => !zoteroPossible({ state }))).toEqual(helpless)
    expect(zoteroPossible(null)).toBe(false)
  })
})
