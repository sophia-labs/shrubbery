/** A document destination and the right to offer creation are supplied by the shell for the selected
 * workspace. File data and the extension URL are never authority for a write. */
export interface NotebookWorkspace {
  readonly writable: boolean
  readonly graphId: string
  readonly label: string
  /** A read-only external client gets a canonical address. It never receives
   * the active session's credentials or the ability to write a document. */
  readonly rdf?: {
    readonly gateway: string
    readonly owner: string
    readonly generation: number
    readonly isCurrent: () => boolean
  }
  /** User-requested, browser-only storage of an already loaded selection. */
  readonly keepSelection?: (data: string, count: number) => Promise<boolean>
  readonly documentHref: (id: string) => string
  readonly isCurrent: () => boolean
}

export function linkableDocumentId(id: string): boolean {
  return /^[\p{L}\p{N}._:-]{1,256}$/u.test(id) && id !== '.' && id !== '..'
}
