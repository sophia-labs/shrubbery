/** Settings, Zotero: whether this Sophia can read a Zotero library, why not if it cannot, and what to do about it. */
import { formatNumber, t, type ShrubberyContract } from '@shrubbery/nucleus'
import type { MnSettingsSection } from '@shrubbery/components'
import { actOnZotero, checkZotero, zoteroNotice, type ZoteroConnection } from './zotero-connection.js'

const ACTION = 'zotero-'

export class ZoteroSettings {
  private connection: ZoteroConnection | null = null
  private busy: Promise<void> | null = null
  private readonly listeners = new Set<() => void>()

  constructor(
    private readonly contract: Pick<ShrubberyContract, 'auth' | 'runtime'>,
    private readonly graphId: string,
  ) {}

  /** Asks once, and does not keep the rest of Settings waiting for the answer. */
  ensureLoaded(): void {
    if (!this.connection) void this.run('check')
  }

  handles(actionId: string): boolean {
    return actionId.startsWith(ACTION)
  }

  async action(actionId: string): Promise<void> {
    await this.run(actionId.slice(ACTION.length))
  }

  private run(action: string): Promise<void> {
    this.busy ??= (async () => {
      this.connection = action === 'check'
        ? await checkZotero(this.contract, this.graphId)
        : await actOnZotero(this.contract, this.graphId, action)
      this.busy = null
      this.changed()
    })()
    this.changed()
    return this.busy
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  section(): MnSettingsSection {
    const { connection } = this
    const busy = this.busy !== null
    const notice = connection ? zoteroNotice(connection) : null
    const here = connection?.state !== 'hosted' && connection?.state !== 'service-missing' && connection?.state !== 'owner-only'
    const act = notice?.action
    return {
      id: 'zotero',
      title: 'Zotero',
      get description() { return t('Cite the sources in your Zotero library, and read your notes on them here.') },
      metrics: [
        {
          id: 'zotero-connection',
          get label() { return t('Connection') },
          value: !connection ? t('Checking Zotero…') : notice ? t(notice.title as never) : t('Connected'),
          tone: !connection ? 'neutral' : connection.state === 'ready' ? 'success' : here ? 'warning' : 'neutral',
        },
        ...(connection?.total !== undefined ? [{ id: 'zotero-total', get label() { return t('Sources in My Library') }, value: formatNumber(connection.total) }] : []),
        ...(connection?.version ? [{ id: 'zotero-version', get label() { return t('Zotero version') }, value: connection.version }] : []),
      ],
      actions: connection && (act || here)
        ? [{
            id: ACTION + (act?.id ?? 'check'),
            get label() { return t((busy ? 'Checking Zotero…' : act?.label ?? 'Check again') as never) },
            get description() { return notice ? t(notice.description as never) : t('Sophia reads My Library while Zotero is open. It changes nothing in Zotero.') },
            icon: 'refresh-cw',
            disabled: busy,
          }]
        : [],
      notes: [
        ...(notice && !act && !here ? [notice.description] : []),
        ...(here ? [
          t('Type /cite in a document, or press ⇧⌘C, to cite a source. Citing saves its title, authors, year and links in the graph, where everyone with access to the graph can read them.'),
          t('Notes, highlights and PDFs stay in Zotero until you copy a passage into a note.'),
        ] : []),
      ],
    }
  }
}
