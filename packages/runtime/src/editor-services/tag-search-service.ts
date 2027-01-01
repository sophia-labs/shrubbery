/**
 * tag-search-service.ts — host-side tag suggestions over the workspace projection.
 *
 * The editor kernel emits only a structural `open-tag-picker` event. This
 * service owns the read side: core Garden tags plus the tags blocks of the
 * current graph carry (tagged-blocks.ts).
 */

import type { EditorScope, RestClient } from '@shrubbery/nucleus'
import {
  CORE_TAGS,
  filterTagSuggestions,
  mergeTagSources,
  type TagSuggestion,
} from '@shrubbery/editor-kernel'
import { normalizeStoredTagName, taggedBlockCounts, taggedBlocksSparql } from './tagged-blocks.js'

interface SolutionsResult {
  rows?: Array<Record<string, string>>
}

export interface TagSearchService {
  suggest(query: string): Promise<TagSuggestion[]>
}

export function normalizeTagSuggestionName(value: string): string | null {
  return normalizeStoredTagName(value)
}

export function tagSuggestionListSparql(graphId: string): string {
  return taggedBlocksSparql(graphId)
}

export function tagSuggestionsFromRows(rows: readonly Record<string, string>[]): TagSuggestion[] {
  return taggedBlockCounts(rows).map(({ name }) => ({ name, isCore: false }))
}

export function makeTagSearchService(
  rest: RestClient,
  getScope: () => EditorScope,
): TagSearchService {
  return {
    async suggest(query: string): Promise<TagSuggestion[]> {
      const graphId = getScope().graphId
      if (!graphId) return filterTagSuggestions(CORE_TAGS, query)
      const result = (await rest.query(graphId, tagSuggestionListSparql(graphId))) as SolutionsResult
      return filterTagSuggestions(
        mergeTagSources(CORE_TAGS, tagSuggestionsFromRows(result.rows ?? [])),
        query,
      )
    },
  }
}
