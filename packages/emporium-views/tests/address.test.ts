import { describe, expect, it } from 'vitest'
import { parseRoute, routeCrumbs, routePath, routeToHash, type Route } from '../src/address.js'

describe('where one is among the vocabularies', () => {
  const places: readonly Route[] = [
    { kind: 'catalogue' },
    { kind: 'pack', pack: 'workflow' },
    { kind: 'class', pack: 'some pack', cls: 'Some/Class' },
  ]
  it('reads the same as a path and after a #', () => {
    for (const place of places) {
      expect(parseRoute(routePath(place))).toEqual(place)
      expect(parseRoute(routeToHash(place))).toEqual(place)
    }
  })
  it('keeps the version that the address names', () => {
    expect(parseRoute('/emporium/orchard/Tree', '2')).toEqual({ kind: 'class', pack: 'orchard', cls: 'Tree', version: '2' })
    expect(routeCrumbs({ kind: 'class', pack: 'orchard', cls: 'Tree', version: '2' }, 'Vocabularies')[1]).toEqual({
      label: 'orchard', route: { kind: 'pack', pack: 'orchard', version: '2' },
    })
  })
  it('is the list for an address that is not one of its own', () => {
    for (const address of ['', '/', '#/elsewhere/x', '/emporium/']) expect(parseRoute(address)).toEqual({ kind: 'catalogue' })
    expect(parseRoute('/emporium/50%')).toEqual({ kind: 'pack', pack: '50%' })
  })
})
