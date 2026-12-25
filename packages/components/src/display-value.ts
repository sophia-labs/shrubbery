import { localizeLabel, t, type MessageKey } from '@shrubbery/nucleus'

/** A stored name made of words only ("in-progress", "journalArticle") reads as a sentence; an id or a code stays. */
export function sentenceForm(stored: string): string {
  if (!/^[a-z][A-Za-z]*(?:[-_ ][A-Za-z]+)*$/.test(stored)) return stored
  const words = stored.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * What a reader sees for a machine value ("degraded", "write", "20min"): its catalog entry under `value.`, or the
 * stored word in sentence form. The stored value itself stays where code reads it (classes, `data-*`, events).
 */
export function displayValue(stored: string): string {
  const key = `value.${stored.toLowerCase()}`
  const known = localizeLabel(key)
  return known === key ? localizeLabel(sentenceForm(stored)) : t(key as MessageKey)
}
