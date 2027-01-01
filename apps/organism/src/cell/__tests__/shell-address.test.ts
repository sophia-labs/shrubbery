import { describe, expect, it } from 'vitest'
import { addressOfPlace, createShellAddress, graphOfAddress, NOWHERE, placeOfAddress, shellTitle, type ShellPlace } from '../shell-address.js'

const at = (path: string): URL => new URL(path, 'https://garden.example.test')
const path = (url: URL): string => `${url.pathname}${url.search}${url.hash}`

describe('the place in an address', () => {
  it('reads the app and the one thing open, and the Explorer\'s first links', () => {
    expect(placeOfAddress(at('/g/notes?app=choreograph&wf=draft'))).toEqual({ ...NOWHERE, app: 'choreograph', wf: 'draft' })
    expect(placeOfAddress(at('/?graph=notes&doc=a'))).toEqual({ ...NOWHERE, doc: 'a' })
    expect(placeOfAddress(at('/g/notes?explorerDocument=a'))).toEqual({ ...NOWHERE, doc: 'a' })
    expect(placeOfAddress(at('/g/notes?app=garden')).app).toBeNull()
    expect(placeOfAddress(at('/g/notes?app=%3Cb%3E')).app).toBeNull()
  })

  it('reads the graph in both forms', () => {
    expect(graphOfAddress(at('/g/notes?graph=other'))).toBe('notes')
    expect(graphOfAddress(at('/?graph=notes'))).toBe('notes')
    expect(graphOfAddress(at('/'))).toBeNull()
  })

  it('names the graph whenever it names a place, keeps the owner, the token and what it does not know', () => {
    expect(path(addressOfPlace(at('/#key=k'), { ...NOWHERE, doc: 'a' }, 'notes'))).toBe('/?doc=a&graph=notes#key=k')
    expect(path(addressOfPlace(at('/g/notes?owner=user%3Ao&perf=1'), { ...NOWHERE, app: 'flow' }, 'notes'))).toBe('/g/notes?owner=user%3Ao&perf=1&app=flow')
    // Nothing open: an address that named no graph is left as it is.
    expect(path(addressOfPlace(at('/'), NOWHERE, 'notes'))).toBe('/')
    expect(path(addressOfPlace(at('/g/notes?explorerDocument=a'), { ...NOWHERE, doc: 'a' }, 'notes'))).toBe('/g/notes?doc=a')
    expect(path(addressOfPlace(at('/g/notes?wf=x&wfinput=%7B%7D'), { ...NOWHERE, wf: 'x' }, 'notes'))).toBe('/g/notes?wf=x&wfinput=%7B%7D')
    expect(path(addressOfPlace(at('/g/notes?wf=x&wfinput=%7B%7D'), NOWHERE, 'notes'))).toBe('/g/notes')
  })
})

describe('the one writer', () => {
  // happy-dom has a real history and a real location: the page's own are used.
  const turn = () => new Promise(resolve => setTimeout(resolve, 0))
  function desk(start: string) {
    window.history.replaceState(null, '', start)
    let now: { place: ShellPlace; graphId: string } | null = { place: NOWHERE, graphId: 'notes' }
    const address = createShellAddress({ window, now: () => now })
    return {
      address,
      show(place: Partial<ShellPlace>, graphId = 'notes') { now = { place: { ...NOWHERE, ...place }, graphId } },
      covered() { now = null },
      here: () => `${window.location.pathname}${window.location.search}`,
    }
  }

  it('a person\'s move is a step; the arrival, a consequence and a second look are not', async () => {
    const { address, show, here } = desk('/g/notes')
    const before = window.history.length
    show({ doc: 'a' })
    address.moved()
    await turn()
    expect([here(), window.history.length - before]).toEqual(['/g/notes?doc=a', 0])
    show({ doc: 'b' })
    address.moved()
    address.moved()
    await turn()
    expect([here(), window.history.length - before]).toEqual(['/g/notes?doc=b', 1])
    address.moved()
    await turn()
    expect(window.history.length - before).toBe(1)
    show({ doc: 'a' })
    address.follow()
    await turn()
    expect([here(), window.history.length - before]).toEqual(['/g/notes?doc=a', 1])
  })

  it('passing through several states in one turn is one step, and back where it was is none', async () => {
    const { address, show, here } = desk('/g/notes')
    address.moved()
    await turn()
    const before = window.history.length
    show({})
    address.moved()
    show({ wb: 'board' })
    address.moved()
    await turn()
    expect([here(), window.history.length - before]).toEqual(['/g/notes?wb=board', 1])
    show({})
    address.moved()
    show({ wb: 'board' })
    address.moved()
    await turn()
    expect(window.history.length - before).toBe(1)
  })

  it('leaves the address alone while another page lies over the desk', async () => {
    const { address, covered, here } = desk('/settings?graph=notes')
    covered()
    address.moved()
    await turn()
    expect(here()).toBe('/settings?graph=notes')
  })

  it('another graph is the arrival in it, not a step within the first', async () => {
    const { address, show, here } = desk('/g/notes?doc=a')
    show({ doc: 'a' })
    address.moved()
    await turn()
    const before = window.history.length
    show({}, 'other')
    address.moved()
    await turn()
    expect([here(), window.history.length - before]).toEqual(['/g/other', 0])
  })

  it('carries a detail with the place, and says what it is about to write', async () => {
    const { address, show, here } = desk('/g/notes')
    show({ doc: 'a' })
    address.set('b', 'block-1')
    address.moved()
    expect(address.get('b')).toBe('block-1')
    address.settle()
    expect(here()).toBe('/g/notes?b=block-1&doc=a')
  })
})

it('a window is named after what is open in it, then the workspace, then Sophia', () => {
  expect(shellTitle({ app: 'Sophia Desk', open: 'Letter', workspace: 'Notes' })).toBe('Letter · Notes · Sophia')
  expect(shellTitle({ app: 'Compute', workspace: 'Notes' })).toBe('Compute · Notes · Sophia')
  expect(shellTitle({ app: 'Sophia Desk', workspace: 'Notes' })).toBe('Sophia Desk · Notes')
  expect(shellTitle({ app: 'Settings' })).toBe('Settings · Sophia')
})
