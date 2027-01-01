/**
 * shell-navigation.test.ts: `open` runs its handler at once, and answers every
 * request, including the ones nobody handles and the ones a handler drops.
 */
import { describe, expect, it } from 'vitest'
import { createShellNavigation, type NavigationRequest } from '../shell-navigation.js'

const request: NavigationRequest = { target: { kind: 'document', graphId: 'g', documentId: 'd' }, at: { blockId: 'b' } }

describe('createShellNavigation', () => {
  it('runs the handler for the target kind synchronously, with the whole request', async () => {
    const seen: NavigationRequest[] = []
    const navigation = createShellNavigation({
      document: (received) => {
        seen.push(received)
        return { status: 'opened', leafId: 'centre' }
      },
    })
    const outcome = navigation.open(request)
    expect(seen).toEqual([request])
    await expect(outcome).resolves.toEqual({ status: 'opened', leafId: 'centre' })
  })

  it('runs an async handler up to its first await inside open', async () => {
    const steps: string[] = []
    const navigation = createShellNavigation({
      tag: async () => {
        steps.push('started')
        await Promise.resolve()
        steps.push('finished')
        return { status: 'opened', leafId: null }
      },
    })
    const outcome = navigation.open({ target: { kind: 'tag', graphId: 'g', tagName: 't' } })
    expect(steps).toEqual(['started'])
    await outcome
    expect(steps).toEqual(['started', 'finished'])
  })

  it('refuses a kind with no handler as unsupported', async () => {
    const navigation = createShellNavigation({})
    await expect(navigation.open(request)).resolves.toEqual({ status: 'refused', reason: 'unsupported' })
    await expect(navigation.open({ target: { kind: 'place', place: 'home', graphId: 'g' } }))
      .resolves.toEqual({ status: 'refused', reason: 'unsupported' })
  })

  it('turns a throwing handler into a refusal and one console error', async () => {
    const reports: unknown[][] = []
    const navigation = createShellNavigation({
      document: () => {
        throw new Error('no editor')
      },
    }, (...report) => reports.push(report))
    await expect(navigation.open(request)).resolves.toEqual({ status: 'refused', reason: 'invalid' })
    expect(reports).toEqual([[expect.stringContaining('document'), new Error('no editor')]])
  })

  it('never rejects when the handler does', async () => {
    const reports: unknown[][] = []
    const navigation = createShellNavigation(
      { document: () => Promise.reject(new Error('engine gone')) },
      (...report) => reports.push(report),
    )
    await expect(navigation.open(request)).resolves.toEqual({ status: 'refused', reason: 'invalid' })
    expect(reports).toHaveLength(1)
  })
})
