import { icon } from './icons.js'

const impressions = {
  hamlet: 'hamlet', letters: 'mail', nietzsche: 'book-open', claims: 'claims',
} as const

export function readerPlate(kind: keyof typeof impressions) {
  return icon(impressions[kind], { size: 39 })
}
