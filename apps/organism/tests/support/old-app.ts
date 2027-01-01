/** What the old Garden desktop app left on a computer: a model key and a conversation, in the files it wrote. All invented. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const OLD_APP_KEY = 'sk-fake-the-old-app-kept'
export const OLD_CHAT_TITLE = 'Which pear keeps longest?'

/** The environment of a gardend that looks for the old app in `dir`, and asks no Keychain. */
export const oldAppEnv = (dir: string): Record<string, string> => ({ GARDEN_OLD_APP_PROFILE: dir, GARDEN_KEYCHAIN_SERVICE: 'off', SOPHIA_OPENROUTER_API_KEY: '' })

export function writeOldApp(dir: string): string {
  mkdirSync(join(dir, 'chat'), { recursive: true })
  writeFileSync(join(dir, 'provider-keys.json'), JSON.stringify({ schema_version: 1, keys: { openrouter: OLD_APP_KEY } }))
  const at = Date.parse('2026-08-03T09:00:00Z')
  const file = join(dir, 'chat', 'an-old-session.json')
  writeFileSync(file, JSON.stringify({
    session_id: 'an-old-session', graph_id: 'garden', created_at: '2026-08-03T09:00:00Z', updated_at: '2026-08-03T09:02:00Z',
    messages: [
      { role: 'user', timestamp: at, content: [{ type: 'text', text: OLD_CHAT_TITLE }] },
      { role: 'assistant', timestamp: at + 60_000, model: 'example/orchard-1', provider: 'openrouter', content: [
        { type: 'text', text: 'Your notes say the winter ones.' },
        { type: 'toolCall', id: 'call-1', name: 'search_documents', arguments: { query: 'winter pears' } },
      ] },
      { role: 'toolResult', timestamp: at + 61_000, toolCallId: 'call-1', toolName: 'search_documents', isError: false, content: [{ type: 'text', text: 'Winter pears: two pages.' }] },
      { role: 'assistant', timestamp: at + 90_000, model: 'example/orchard-1', provider: 'openrouter', content: [{ type: 'text', text: 'Two pages agree: pick them in October.' }] },
    ],
  }))
  return file
}
