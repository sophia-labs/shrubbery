/** The six views of the Nidra page, and the one the address opens. */
export const TABS = [
  { id: 'ask', label: 'Ask' },
  { id: 'questions', label: 'Questions' },
  { id: 'catalog', label: 'Catalog' },
  { id: 'glossary', label: 'Glossary' },
  { id: 'sources', label: 'Sources' },
  { id: 'settings', label: 'Settings' },
] as const

export type TabId = (typeof TABS)[number]['id']

export function tabFrom(value: string | null | undefined): TabId {
  return TABS.some(tab => tab.id === value) ? (value as TabId) : 'ask'
}
