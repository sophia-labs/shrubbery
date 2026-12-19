import type { Dataset, readSource } from './source.js'
export function showWorkspace(
  app: HTMLElement,
  data: Dataset,
  options: {
    title: string
    read: ReturnType<typeof readSource>
    choose: () => void
  },
): () => void
