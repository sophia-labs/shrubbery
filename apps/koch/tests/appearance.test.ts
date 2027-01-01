import { describe, expect, it } from 'vitest'
import { persistAppearance, readAppearance } from '../src/appearance.js'

const KEY = 'shrubbery.organism.settings.v1'
class MemoryStorage {
  private readonly values = new Map<string, string>()
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
}
const holding = (value: string): MemoryStorage => { const storage = new MemoryStorage(); storage.setItem(KEY, value); return storage }

describe("Koch reads the app's settings record as the app does", () => {
  it('wears Sophia when no skin was chosen, or the record cannot be read', () => {
    for (const storage of [null, new MemoryStorage(), holding('{"theme":"light"}'), holding('{"skin":"no-such"}'), holding('not json'), holding('[]')]) {
      expect(readAppearance(storage)).toEqual({ skin: 'emporium', theme: 'light' })
    }
  })

  it('takes an unmarked garden for the former default, and a marked one for a choice', () => {
    expect(readAppearance(holding('{"skin":"garden","theme":"dark"}'))).toEqual({ skin: 'emporium', theme: 'dark' })
    expect(readAppearance(holding('{"skin":"garden","skinDefault":2}')).skin).toBe('garden')
    expect(readAppearance(holding('{"skin":"98"}')).skin).toBe('98')
  })

  it('marks a skin chosen here, and leaves an old record for the app to settle when only the theme changes', () => {
    const chosen = holding('{"density":"compact"}')
    persistAppearance(chosen, { skin: 'garden' })
    expect(JSON.parse(chosen.getItem(KEY)!)).toEqual({ density: 'compact', skin: 'garden', skinDefault: 2 })
    expect(readAppearance(chosen).skin).toBe('garden')
    const old = holding('{"skin":"garden"}')
    persistAppearance(old, { theme: 'dark' })
    expect(JSON.parse(old.getItem(KEY)!)).toEqual({ skin: 'garden', theme: 'dark' })
  })
})
