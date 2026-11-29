import { describe, expect, it } from 'vitest'
import '../index.js'
import { conductRows, permissionsOf, CONDUCT_DEFAULTS, type GvAgentCard, type GvAgentProfilePage } from '../index.js'
import { BASHO, CATALOGUE, FERRIS, MODES, NOW, PROFILES, QUILL } from '../fixtures/index.js'

const text = (el: Element) => (el.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')

describe('an agent’s own conduct beside the home’s', () => {
  it('marks a value stricter by each rule’s own sense of strict', () => {
    const rows = conductRows(PROFILES[QUILL.agentUri]!.conduct)
    const by = Object.fromEntries(rows.map(r => [r.rule, r]))
    expect(by.repeatLimit).toMatchObject({ own: '1', home: '2', stricter: true })
    expect(by.maxAgentTurnsWithoutPerson).toMatchObject({ own: '4', stricter: true })
    expect(by.agentsMayAddressAgents).toMatchObject({ own: 'only in a thread a person is in', stricter: false })
    expect(by.maxPairVolleys).toMatchObject({ own: null, home: '4', stricter: false })
    expect(conductRows({ minSecondsBetweenTurns: 20 }).find(r => r.rule === 'minSecondsBetweenTurns')!.stricter).toBe(true)
    expect(conductRows({ agentsMayAddressAgents: 'never' })[0]!.stricter).toBe(true)
    expect(conductRows({ maxPairVolleys: 9 }).find(r => r.rule === 'maxPairVolleys')!.stricter).toBe(false)
    expect(rows).toHaveLength(Object.keys(CONDUCT_DEFAULTS).length)
  })

  it('sums what an agent’s modes allow, approval gates apart', () => {
    const builder = MODES.filter(m => FERRIS.modeIris.includes(m.iri))
    expect(permissionsOf(builder)).toEqual({ may: ['read_document', 'search_documents'], asks: ['create_document', 'write_document'], writes: true })
    expect(permissionsOf(MODES.filter(m => m.iri === BASHO.defaultModeIri)).writes).toBe(false)
  })
})

describe('profile card and page', () => {
  it('the card says the bio in the agent’s words and opens the page', async () => {
    const card = document.createElement('gv-agent-card') as GvAgentCard
    Object.assign(card, { agent: BASHO, profile: PROFILES[BASHO.agentUri], now: NOW })
    document.body.append(card); await card.updateComplete
    expect(text(card)).toContain('in its own words')
    expect(text(card)).toContain('6 threads')
    let opened = ''
    card.addEventListener('gv-profile-open', e => { opened = (e as CustomEvent).detail.agentUri })
    card.shadowRoot!.querySelector<HTMLButtonElement>('button.primary')!.click()
    expect(opened).toBe(BASHO.agentUri)
  })

  it('the page keeps the two voices apart and still carries the dossier', async () => {
    const page = document.createElement('gv-agent-profile') as GvAgentProfilePage
    Object.assign(page, { agent: FERRIS, profile: PROFILES[FERRIS.agentUri], modes: MODES, catalogue: CATALOGUE, now: NOW })
    document.body.append(page); await page.updateComplete
    expect(text(page)).toContain('It has not written about itself yet.')
    expect(text(page)).toContain('Written by the owner')
    expect(text(page)).toContain('has not drawn itself yet')
    expect(text(page)).toContain('after a person approves')
    expect(page.shadowRoot!.querySelector('choreo-agent-profile')).not.toBeNull()
  })
})
