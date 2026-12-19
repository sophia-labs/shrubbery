import type { Dataset, readSource } from './source.js'
export function showWorkspace(
  app: HTMLElement,
  data: Dataset,
  options: {
    title: string
    book: unknown[]
    openFile?: boolean
    focus?: string
    more?: () => void
    results?: () => void
    read: ReturnType<typeof readSource>
    choose: () => void
  },
): () => void
