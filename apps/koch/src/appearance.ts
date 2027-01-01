import { isVisualIdentitySkin, type Theme, type VisualIdentitySkin } from '@shrubbery/tokens'

/**
 * Koch wears what the Sophia app wears: on a shared origin both read one settings record, whose rules live in
 * apps/organism/src/cell/settings-service.ts. No skin there means the default, Sophia. A 'garden' without the
 * `skinDefault` mark is a former default that the app moves to Sophia, so it reads as Sophia here too.
 */
const KEY = 'shrubbery.organism.settings.v1'
const SKIN_DEFAULT_MARK = 2
type AppearanceStorage = Pick<Storage, 'getItem' | 'setItem'> | null

function record(storage: AppearanceStorage): Record<string, unknown> {
  const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}')
  return saved !== null && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, unknown> : {}
}

export function readAppearance(storage: AppearanceStorage): { skin: VisualIdentitySkin, theme: Theme } {
  try {
    const saved = record(storage)
    const formerDefault = saved.skin === 'garden' && saved.skinDefault === undefined
    return {
      skin: isVisualIdentitySkin(saved.skin) && !formerDefault ? saved.skin : 'emporium',
      theme: saved.theme === 'dark' ? 'dark' : 'light',
    }
  } catch {
    return { skin: 'emporium', theme: 'light' }
  }
}

/** A skin written here was chosen, so it carries the mark; a theme alone leaves the mark to the app. */
export function persistAppearance(storage: AppearanceStorage, patch: { skin?: VisualIdentitySkin, theme?: Theme }): void {
  try {
    storage?.setItem(KEY, JSON.stringify({ ...record(storage), ...patch, ...(patch.skin ? { skinDefault: SKIN_DEFAULT_MARK } : {}) }))
  } catch { /* appearance remains live even when browser storage is unavailable */ }
}
