import { afterEach, describe, expect, it } from 'vitest'
import { localeSource } from '@shrubbery/nucleus'
import { displayValue, sentenceForm } from '../display-value.js'
import '../mn-relations.js'
import '../mn-ops-health-page.js'
import '../mn-research-source-chip.js'
import '../choreo-agent-profile.js'

afterEach(() => localeSource.set('en'))

describe('what a reader sees for a stored value', () => {
  it('is its catalog entry, in the reader\'s language', () => {
    expect(['ok', 'write', '20min', 'weekly', 'semantic wire'].map(displayValue)).toEqual(['OK', 'Write', '20 min', 'Week', 'Semantic wire'])
    localeSource.set('ja')
    expect(displayValue('ok')).toBe('正常')
    expect(displayValue('degraded')).toBe('性能低下')
  })

  it('is the stored words as a sentence when the catalog has none', () => {
    expect(['in-progress', 'journalArticle', 'being'].map(displayValue)).toEqual(['In progress', 'Journal article', 'Being'])
  })

  it('is left alone when it is an id or a code', () => {
    for (const stored of ['CrashLoopBackOff', '1.4.2', 'a1b2c3d4', 'urn:sophia:mode:x', '']) expect(sentenceForm(stored)).toBe(stored)
  })
})

describe('the stored value', () => {
  it('stays in the hooks beside its display form', async () => {
    const relations = document.createElement('mn-relations')
    relations.relations = [{ from: 'A', to: 'B', predicate: 'supports', kind: 'wire' }]
    document.body.append(relations)
    await relations.updateComplete
    const edge = relations.shadowRoot!.querySelector('.edge')!
    expect(edge.classList.contains('wire')).toBe(true)
    expect(edge.querySelector('.kind')!.textContent).toBe('Wire')
    expect(edge.querySelector('.pred')!.textContent).toBe('supports')

    const chip = document.createElement('mn-research-source-chip')
    chip.kind = 'preprint'
    document.body.append(chip)
    await chip.updateComplete
    expect(chip.shadowRoot!.querySelector('.label')!.textContent).toBe('Preprint')
    chip.label = 'arXiv:2101.1'
    await chip.updateComplete
    expect(chip.shadowRoot!.querySelector('.label')!.textContent).toBe('arXiv:2101.1')
  })
})
