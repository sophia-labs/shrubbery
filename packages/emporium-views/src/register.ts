/**
 * register.ts: the vocabularies in Sophia, as a page and as two faces that stand beside a document. Organism's boot calls
 * it. Nothing is loaded or read before one of them opens.
 */
import { SOPHIA_APPS } from '@shrubbery/components/app-registry'
import { t } from '@shrubbery/nucleus'
import { closedParamsSchema, noFaceParams } from '@shrubbery/runtime/layout/types'
import type { EmporiumShellHost } from './shell.js'

export const CATALOGUE_FACE = 'emporium.catalogue'
export const VOCABULARY_FACE = 'emporium.vocabulary'

export function register(host: EmporiumShellHost): void {
  const { id, icon } = SOPHIA_APPS.emporium!
  let head: HTMLElement | null = null

  host.addRoute({
    id,
    icon,
    label: SOPHIA_APPS.emporium!.label,
    get description() { return SOPHIA_APPS.emporium!.description },
    header(row) {
      head = row
      return () => { head = null }
    },
    async mount(place, context) {
      const { mountEmporium } = await import('./in-sophia.js')
      return mountEmporium(place, head, context)
    },
  })

  for (const faceId of [CATALOGUE_FACE, VOCABULARY_FACE]) {
    const adapterId = `${faceId}-of-graph`
    host.addFace({
      registration: {
        faceId,
        persistence: 'persistent-relocatable',
        resourceAdapterId: adapterId,
        accepts: (locator) => locator.kind === 'document' || locator.kind === 'graph',
        paramsSchema: faceId === CATALOGUE_FACE
          ? noFaceParams
          : closedParamsSchema({
              name: { type: 'string' },
              version: { type: 'string', optional: true },
              class: { type: 'string', optional: true },
            }),
        constraints: () => ({ minWidth: 240, minHeight: 200, overflow: 'clip' }),
        async mount(context) {
          const { mountVocabularies } = await import('./in-sophia.js')
          return mountVocabularies(context)
        },
      },
      adapters: (engine) => [{
        adapterId,
        shape: 'derived',
        accepts: (locator) => locator.kind === 'document' || locator.kind === 'graph',
        resourceKey: (locator) => JSON.stringify([faceId, 'graphId' in locator ? locator.graphId : null]),
        async compute(locator) {
          if (!('graphId' in locator)) throw new Error('emporium: a face is of a graph')
          const { storeOf } = await import('./in-sophia.js')
          return storeOf((name, args) => engine().mcp.toolsCall(name, args), locator.graphId)
        },
      }],
      catalogue: faceId === CATALOGUE_FACE
        ? {
            get title() { return t('Vocabularies') },
            get about() { return t('The vocabularies of this workspace and the built-in ones.') },
          }
        : {
            get title() { return t('Vocabulary') },
            get about() { return t('One vocabulary, by its name.') },
          },
    })
  }

  host.addCommands([{
    id: 'emporium.beside',
    get label() { return t('Vocabularies beside this document') },
    category: 'Go',
    icon,
    keywords: ['emporium', 'ontology', 'types', 'classes'],
    surfaces: ['palette'],
    when: ({ documentId }) => documentId !== null,
    run({ graphId, documentId }, shell) {
      if (graphId && documentId) void shell.navigation.open({ target: { kind: 'document', graphId, documentId }, view: { faceId: CATALOGUE_FACE } })
    },
  }])
}
