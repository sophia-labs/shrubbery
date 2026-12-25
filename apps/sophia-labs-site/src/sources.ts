/** Where the page's examples come from. The addresses are those of the example records, so the page and the reader cite the same ones. */
import { quartos, exampleContext } from '../../organism/src/explorer/quartos.ts'
import { sources as darwin } from '../../organism/src/explorer/darwin-sources.ts'
import { correspondence } from '../../organism/src/explorer/correspondence.ts'
import { titleStudy } from '../../organism/src/explorer/title-study.ts'

export const letters = correspondence().correspondence!.references
export const titles = titleStudy().claimStudy!.references
export { quartos, darwin, exampleContext }

/** Every external address the pages may link to besides site.config.json's (check-links.ts holds them to it). */
export const SOURCE_URLS: readonly string[] = [
  exampleContext, ...[...quartos, ...darwin, ...letters, ...titles].map(({ url }) => url),
]
