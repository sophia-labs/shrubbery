import type { Dataset, readSource } from './source.js'
import type { Destination } from './notebook.js'
export type ViewOptions = {
  title: string
  book: unknown[]
  openFile?: boolean
  localTitle?: string
  includeMentions?: boolean
  destination?: Destination
  keepSelection?: (data: string, count: number) => Promise<boolean>
  client?: import('./client.js').ClientAddress
  focus?: string
  initial?: 'compare' | 'reports' | 'routes' | 'explore' | 'table' | 'query'
  more?: () => void
  results?: () => void
  read: ReturnType<typeof readSource>
  choose: (customize?: boolean) => void
  passages?: (previous?: import('./collection.js').Transcription[]) => void
  record?: (id: string, label: string) => void
}
export function showWorkspace(app: HTMLElement, data: Dataset, options: ViewOptions): () => void
