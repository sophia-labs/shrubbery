import { describe, expect, it } from 'vitest'
import {
  createDefaultSettingsService,
  persistAppearancePreferences,
  readAppearancePreferences,
  readEditorMaterialPreference,
  readEditorTypePreferences,
  readValueGutterPreference,
  defaultRightPanelOnLaunch,
  readRightPanelOnLaunchPreference,
  applyEditorTypePreferences,
  resolveThemePreference,
} from '../settings-service.js'
import { PhanesControlApi } from '../phanes-control-api.js'

class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem'> {
  readonly values = new Map<string, string>()
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
}

describe('DefaultOrganismSettingsService', () => {
  it('gives the note room on a small desktop and respects explicit launch choices', () => {
    const local = { __TAURI_INTERNALS__: {}, location: { hostname: '127.0.0.1' }, innerWidth: 1280 }
    expect(defaultRightPanelOnLaunch(local)).toBe(false)
    expect(defaultRightPanelOnLaunch({ ...local, innerWidth: 1440 })).toBe(true)
    expect(defaultRightPanelOnLaunch({ innerWidth: 1280 })).toBe(true)
    const storage = new MemoryStorage()
    for (const rightPanelOnLaunch of [false, true]) {
      storage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ rightPanelOnLaunch }))
      expect(readRightPanelOnLaunchPreference(storage)).toBe(rightPanelOnLaunch)
    }
  })

  it('publishes the shell-owned Phanes workbench only after explicit session authorization', async () => {
    const phanesControl = new PhanesControlApi({
      async callTool() { throw new Error('not called while projecting settings') },
    }, { allowed: () => true, refresh: async () => true, assertAllowed: async () => {} })
    const service = createDefaultSettingsService({
      runtimeMode: 'hosted',
      phanesControl,
    })

    const phanes = (await service.load()).sections.find(section => section.id === 'phanes')
    expect(service.phanesControl).toBe(phanesControl)
    expect(phanes).toMatchObject({
      id: 'phanes',
      wide: true,
      contentSlot: 'phanes-control',
    })
    expect(phanes?.description).toContain('standalone /phanes and /roles')
  })

  it('publishes only settings backed by this runtime instead of disabled placeholders', async () => {
    const service = createDefaultSettingsService({
      runtimeMode: 'hosted',
      userName: 'Vera',
      userEmail: 'vera@example.test',
      apiBaseUrl: 'https://api.example.test',
      mcpUrl: 'https://api.example.test/g/graph/mcp',
    })
    const snapshot = await service.load()
    expect(snapshot.userEmail).toBe('vera@example.test')
    expect(snapshot.sections.map(section => section.id)).toEqual([
      'account', 'appearance', 'interface', 'api-mcp',
    ])
    expect(snapshot.sections.flatMap(section => [
      ...(section.toggles ?? []).map(setting => setting.id),
      ...(section.selects ?? []).map(setting => setting.id),
    ])).not.toEqual(expect.arrayContaining(['density', 'restoreLastDocument', 'autoSync']))
    expect(snapshot.sections.find(section => section.id === 'api-mcp')?.metrics).toEqual([
      { id: 'api-base', label: 'API base', value: 'https://api.example.test' },
      { id: 'mcp-url', label: 'MCP endpoint', value: 'https://api.example.test/g/graph/mcp' },
    ])
    expect(snapshot.sections.flatMap(section => section.actions ?? [])).toEqual([])
  })

  it('persists controlled toggle/select changes and reflects them after reload', async () => {
    const storage = new MemoryStorage()
    const service = createDefaultSettingsService({ runtimeMode: 'local', storage })
    await service.toggle({ sectionId: 'appearance', settingId: 'reducedMotion', checked: true })
    await service.select({ sectionId: 'appearance', settingId: 'editorMaterial', value: 'classic-word' })
    await service.select({ sectionId: 'appearance', settingId: 'theme', value: 'dark' })
    const snapshot = await service.load()
    const appearance = snapshot.sections.find(section => section.id === 'appearance')!
    expect(appearance.toggles?.find(toggle => toggle.id === 'reducedMotion')?.checked).toBe(true)
    expect(appearance.selects?.find(select => select.id === 'editorMaterial')?.value).toBe('classic-word')
    expect(appearance.selects?.find(select => select.id === 'theme')?.value).toBe('dark')
    expect(readEditorMaterialPreference(storage)).toBe('classic-word')
    expect(storage.values.size).toBe(1)

    await service.select({ sectionId: 'appearance', settingId: 'editorMaterial', value: 'continuous' })
    expect(readEditorMaterialPreference(storage)).toBe('continuous')
  })

  it('publishes and persists the shared Garden, Sophia, 98, Glass, Mithras, and Hotdog Stand identity cycle', async () => {
    const storage = new MemoryStorage()
    const service = createDefaultSettingsService({ runtimeMode: 'local', storage })
    const initial = await service.load()
    const skin = initial.sections.find(section => section.id === 'appearance')
      ?.selects?.find(select => select.id === 'skin')
    expect(skin?.options).toEqual([
      { value: 'garden', label: 'Garden' },
      { value: 'emporium', label: 'Sophia' },
      { value: '98', label: '98' },
      { value: 'glass', label: 'Glass' },
      { value: 'mithras', label: 'Mithras' },
      { value: 'hotdog-stand', label: 'Hotdog Stand' },
    ])

    await service.select({ sectionId: 'appearance', settingId: 'skin', value: '98' })
    expect(readAppearancePreferences(storage)).toEqual({ skin: '98', theme: 'system' })
    expect((await service.load()).sections.find(section => section.id === 'appearance')
      ?.selects?.find(select => select.id === 'skin')?.value).toBe('98')

    persistAppearancePreferences(storage, { skin: 'emporium', theme: 'dark' })
    expect(readAppearancePreferences(storage)).toEqual({ skin: 'emporium', theme: 'dark' })
    expect(resolveThemePreference('system', true)).toBe('dark')
    expect(resolveThemePreference('system', false)).toBe('light')
  })

  it('migrates the former Sophia spelling and overwrites unknown stored identities', () => {
    const storage = new MemoryStorage()
    storage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ skin: 'sophia' }))
    expect(readAppearancePreferences(storage).skin).toBe('emporium')
    storage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ skin: 'not-a-skin' }))
    expect(readAppearancePreferences(storage).skin).toBe('emporium')
    expect(JSON.parse(storage.getItem('shrubbery.organism.settings.v1') ?? '{}')).not.toHaveProperty('skin')
  })

  it('wears Sophia until a skin is chosen, and keeps every choice, Garden included', async () => {
    const key = 'shrubbery.organism.settings.v1'
    const stored = (storage: MemoryStorage) => JSON.parse(storage.getItem(key) ?? '{}')
    const never = new MemoryStorage()
    expect(readAppearancePreferences(never).skin).toBe('emporium')
    expect(never.getItem(key), 'reading stores nothing').toBeNull()

    // Changing something else writes the record, and does not turn the default into a choice.
    persistAppearancePreferences(never, { theme: 'dark' })
    const service = createDefaultSettingsService({ runtimeMode: 'local', storage: never })
    await service.toggle({ sectionId: 'interface', settingId: 'panelLabels', checked: false })
    expect(stored(never)).toMatchObject({ theme: 'dark', panelLabels: false })
    expect(stored(never)).not.toHaveProperty('skin')
    expect(readAppearancePreferences(never)).toEqual({ skin: 'emporium', theme: 'dark' })
    expect((await service.load()).sections.find(section => section.id === 'appearance')
      ?.selects?.find(select => select.id === 'skin')?.value).toBe('emporium')

    for (const skin of ['garden', 'emporium', '98', 'glass', 'mithras', 'hotdog-stand'] as const) {
      const chrome = new MemoryStorage()
      persistAppearancePreferences(chrome, { skin })
      persistAppearancePreferences(chrome, { theme: 'light' })
      expect(stored(chrome).skin).toBe(skin)
      expect(readAppearancePreferences(chrome)).toEqual({ skin, theme: 'light' })
      const settings = new MemoryStorage()
      await createDefaultSettingsService({ runtimeMode: 'local', storage: settings })
        .select({ sectionId: 'appearance', settingId: 'skin', value: skin })
      expect(readAppearancePreferences(settings).skin).toBe(skin)
    }
  })

  it('moves an unmarked garden record to Sophia once, and keeps Garden when it is chosen after that', async () => {
    const key = 'shrubbery.organism.settings.v1'
    const storage = new MemoryStorage()
    const stored = () => JSON.parse(storage.getItem(key) ?? '{}')
    storage.setItem(key, JSON.stringify({ skin: 'garden', theme: 'dark', density: 'compact', panelLabels: false }))
    expect(readAppearancePreferences(storage)).toEqual({ skin: 'emporium', theme: 'dark' })
    expect(stored()).toMatchObject({ skin: 'emporium', skinDefault: 2, theme: 'dark', density: 'compact', panelLabels: false })

    // Each read below stands for a reload: the state is read from storage every time.
    await createDefaultSettingsService({ runtimeMode: 'local', storage })
      .select({ sectionId: 'appearance', settingId: 'skin', value: 'garden' })
    for (let reload = 0; reload < 3; reload++) expect(readAppearancePreferences(storage).skin).toBe('garden')
    persistAppearancePreferences(storage, { theme: 'light' })
    expect(readAppearancePreferences(storage)).toEqual({ skin: 'garden', theme: 'light' })
    expect(stored()).toMatchObject({ skin: 'garden', skinDefault: 2 })
  })

  it('marks every other record from before the change and leaves its skin alone', () => {
    const key = 'shrubbery.organism.settings.v1'
    for (const skin of ['98', 'glass', 'emporium', 'mithras', 'hotdog-stand'] as const) {
      const storage = new MemoryStorage()
      storage.setItem(key, JSON.stringify({ skin, theme: 'system' }))
      expect(readAppearancePreferences(storage).skin).toBe(skin)
      expect(JSON.parse(storage.getItem(key) ?? '{}')).toMatchObject({ skin, skinDefault: 2 })
    }
    const none = new MemoryStorage()
    none.setItem(key, JSON.stringify({ theme: 'dark' }))
    expect(readAppearancePreferences(none)).toEqual({ skin: 'emporium', theme: 'dark' })
    expect(JSON.parse(none.getItem(key) ?? '{}')).toEqual({ theme: 'dark' })
  })

  it('marks a record only beside a skin, so an older build cannot pin its own default', async () => {
    const key = 'shrubbery.organism.settings.v1'
    // What the build before the change does with any theme change: its defaults, skin included, under the record.
    const olderBuildSetsTheme = (storage: MemoryStorage, theme: string): void => {
      storage.setItem(key, JSON.stringify({ skin: 'garden', ...JSON.parse(storage.getItem(key) ?? '{}'), theme }))
    }
    const stored = (storage: MemoryStorage) => JSON.parse(storage.getItem(key) ?? '{}')

    const byChrome = new MemoryStorage()
    persistAppearancePreferences(byChrome, { theme: 'dark' })
    const bySettings = new MemoryStorage()
    await createDefaultSettingsService({ runtimeMode: 'local', storage: bySettings })
      .select({ sectionId: 'appearance', settingId: 'theme', value: 'dark' })
    const markedAlone = new MemoryStorage()
    markedAlone.setItem(key, JSON.stringify({ skinDefault: 2, theme: 'dark' }))
    expect(readAppearancePreferences(markedAlone)).toEqual({ skin: 'emporium', theme: 'dark' })

    for (const storage of [byChrome, bySettings, markedAlone]) {
      expect(stored(storage)).not.toHaveProperty('skinDefault')
      olderBuildSetsTheme(storage, 'light')
      expect(stored(storage)).toMatchObject({ skin: 'garden', theme: 'light' })
      // The reader never chose Garden, and sees Sophia.
      expect(readAppearancePreferences(storage)).toEqual({ skin: 'emporium', theme: 'light' })
      expect(stored(storage)).toMatchObject({ skin: 'emporium', skinDefault: 2 })
    }
  })

  it('persists the editor font, line width and text size, and rejects values outside the catalog', async () => {
    const storage = new MemoryStorage()
    const service = createDefaultSettingsService({ runtimeMode: 'local', storage })
    expect(readEditorTypePreferences(storage)).toEqual({ editorFont: 'default', lineWidth: 'default', textSize: '100' })
    await service.select({ sectionId: 'appearance', settingId: 'editorFont', value: 'source-sans' })
    await service.select({ sectionId: 'appearance', settingId: 'lineWidth', value: 'narrow' })
    await service.select({ sectionId: 'appearance', settingId: 'textSize', value: '125' })
    expect(readEditorTypePreferences(storage)).toEqual({ editorFont: 'source-sans', lineWidth: 'narrow', textSize: '125' })
    const appearance = (await service.load()).sections.find(section => section.id === 'appearance')!
    expect(appearance.selects?.find(select => select.id === 'editorFont')?.value).toBe('source-sans')
    expect(appearance.selects?.find(select => select.id === 'editorFont')?.options.map(option => option.value))
      .toEqual(['default', 'literata', 'source-sans'])

    await service.select({ sectionId: 'appearance', settingId: 'editorFont', value: 'comic-sans' })
    await service.select({ sectionId: 'appearance', settingId: 'textSize', value: '400' })
    await service.select({ sectionId: 'appearance', settingId: 'lineWidth', value: 'toString' })
    expect(readEditorTypePreferences(storage)).toEqual({ editorFont: 'default', lineWidth: 'default', textSize: '100' })
  })

  it('keeps the revised value gutter off until Appearance turns it on', async () => {
    const storage = new MemoryStorage()
    const service = createDefaultSettingsService({ runtimeMode: 'local', storage })
    expect(readValueGutterPreference(storage)).toBe(false)
    const toggle = (await service.load()).sections.find(section => section.id === 'appearance')!
      .toggles?.find(candidate => candidate.id === 'valueGutter')
    expect(toggle?.checked).toBe(false)
    await service.toggle({ sectionId: 'appearance', settingId: 'valueGutter', checked: true })
    expect(readValueGutterPreference(storage)).toBe(true)
    await service.toggle({ sectionId: 'appearance', settingId: 'valueGutter', checked: false })
    expect(readValueGutterPreference(storage)).toBe(false)
  })

  it('writes editor typography as root custom properties and removes them at default', () => {
    const props = new Map<string, string>()
    const root = { style: {
      setProperty: (name: string, value: string | null) => { props.set(name, value ?? '') },
      removeProperty: (name: string) => { props.delete(name); return '' },
    } }
    applyEditorTypePreferences({ editorFont: 'literata', lineWidth: 'full', textSize: '110' }, root)
    expect(props.get('--mn-editor-font')).toContain("'Literata Variable'")
    expect(props.get('--mn-editor-line-width')).toBe('10000px')
    expect(props.get('--mn-editor-text-scale')).toBe('1.1')
    applyEditorTypePreferences({ editorFont: 'default', lineWidth: 'default', textSize: '100' }, root)
    expect(props.size).toBe(0)
  })

  it('migrates the former paperPage boolean without losing an opted-in page', async () => {
    const storage = new MemoryStorage()
    storage.setItem('shrubbery.organism.settings.v1', JSON.stringify({ paperPage: true }))
    expect(readEditorMaterialPreference(storage)).toBe('paper')
    const snapshot = await createDefaultSettingsService({ runtimeMode: 'local', storage }).load()
    const material = snapshot.sections.find(section => section.id === 'appearance')
      ?.selects?.find(select => select.id === 'editorMaterial')
    expect(material?.value).toBe('paper')
  })

  it('configures and deletes native provider keys without exposing their values in rows', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
    let configured = false
    const invoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      calls.push({ command, args })
      if (command === 'provider_key_status') return { openrouter: configured } as T
      if (command === 'store_provider_key') configured = true
      if (command === 'delete_provider_key') configured = false
      return undefined as T
    }
    const service = createDefaultSettingsService({
      runtimeMode: 'local',
      invoke,
      promptSecret: () => 'sk-secret-value',
    })
    await service.secret({ sectionId: 'local-ai', secretId: 'openrouter', action: 'configure' })
    let snapshot = await service.load()
    expect(snapshot.sections.find(section => section.id === 'api-keys')).toBeUndefined()
    expect(snapshot.sections.find(section => section.id === 'local-ai')?.title).toBe('Local AI')
    expect(snapshot.sections.find(section => section.id === 'local-ai')?.secrets?.[0].configured).toBe(true)
    expect(JSON.stringify(snapshot)).not.toContain('sk-secret-value')
    expect(calls).toContainEqual({
      command: 'store_provider_key',
      args: { provider: 'openrouter', apiKey: 'sk-secret-value' },
    })

    await service.secret({ sectionId: 'local-ai', secretId: 'openrouter', action: 'delete' })
    snapshot = await service.load()
    expect(snapshot.sections.find(section => section.id === 'local-ai')?.secrets?.[0].configured).toBe(false)
  })

  it('projects a hosted Choreograph credential store as account-scoped OpenRouter only', async () => {
    let configured = false
    const writes: string[] = []
    const service = createDefaultSettingsService({
      runtimeMode: 'hosted',
      apiBaseUrl: 'https://api.example.test/g/graph-a',
      mcpUrl: 'https://api.example.test/g/graph-a/mcp',
      providerSecrets: {
        providers: ['openrouter'],
        storageLabel: 'Choreograph account secret store',
        async status() { return { openrouter: configured } },
        async store(provider, secret) {
          expect(provider).toBe('openrouter')
          writes.push(secret)
          configured = true
        },
        async delete(provider) {
          expect(provider).toBe('openrouter')
          configured = false
        },
      },
      promptSecret: () => 'hosted-sentinel-secret',
    })

    let snapshot = await service.load()
    expect(snapshot.sections.map(section => section.id)).toEqual([
      'account', 'appearance', 'interface', 'api-keys', 'api-mcp',
    ])
    expect(snapshot.sections.find(section => section.id === 'local-ai')).toBeUndefined()
    expect(snapshot.sections.find(section => section.id === 'api-keys')?.secrets?.map(secret => secret.id)).toEqual(['openrouter'])

    await service.secret({ sectionId: 'api-keys', secretId: 'openrouter', action: 'configure' })
    snapshot = await service.load()
    expect(snapshot.sections.find(section => section.id === 'api-keys')?.secrets?.[0].configured).toBe(true)
    expect(JSON.stringify(snapshot)).not.toContain('hosted-sentinel-secret')
    expect(writes).toEqual(['hosted-sentinel-secret'])

    await service.secret({ sectionId: 'api-keys', secretId: 'openrouter', action: 'delete' })
    snapshot = await service.load()
    expect(snapshot.sections.find(section => section.id === 'api-keys')?.secrets?.[0].configured).toBe(false)
  })
})
