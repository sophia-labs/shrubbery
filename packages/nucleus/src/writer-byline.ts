/**
 * How a writer is named wherever their words are shown: what the engine recorded, in its own degree of certainty.
 *
 * `author` is the name gardend signed from the credential. `agentLabel` and `claimedAuthor` are what the caller
 * called itself: unverified, so always printed with "(claimed)". `agentApp` is the connected app the door proved.
 * Nothing here says whether a writer is a person or a program, because an unmarked write does not say. So an
 * unclaimed write on the viewer's own credential reads "Name (you)": the sign-in is theirs, whoever held it.
 */
import { t } from './i18n/index.js'

export interface RecordedWriter {
  readonly author?: string | null
  readonly claimedAuthor?: string | null
  readonly agentLabel?: string | null
  readonly agentApp?: string | null
  /** `service:<id>` when a delegated service wrote on the person's credential. */
  readonly authorVia?: string | null
  /** The credential that wrote is the one the viewer is signed in with. */
  readonly forViewer?: boolean
}

/** The name the writer gave itself, if it gave one. */
export function claimedWriterName(writer: RecordedWriter): string | null {
  return writer.agentLabel?.trim() || writer.claimedAuthor?.trim() || null
}

export function writerByline(writer: RecordedWriter): string {
  const claimed = claimedWriterName(writer)
  const signer = writer.author?.trim() || ''
  const app = writer.agentApp?.trim() || null
  const viaApp = app ? t('via {app}', { app }) : null
  if (!claimed) {
    // A service writing on the viewer's credential is not the viewer.
    const mine = writer.forViewer && signer && !writer.authorVia
    return [mine ? t('{name} (you)', { name: signer }) : signer || t('Writer not recorded'), viaApp].filter(Boolean).join(', ')
  }
  const parts = [t('{name} (claimed)', { name: claimed }), viaApp]
  if (writer.forViewer) {
    // "for you" drops the signed name, so the service it carried ("Owner via vehicle") is said on its own.
    const service = writer.authorVia?.replace(/^service:/, '').trim()
    if (service && service !== app) parts.push(t('via {app}', { app: service }))
    parts.push(t('for you'))
  } else if (signer) {
    parts.push(t('for {name}', { name: signer }))
  }
  return parts.filter(Boolean).join(', ')
}
