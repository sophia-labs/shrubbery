/**
 * register.ts: Koch in Sophia. Organism's boot calls it; the course itself is loaded when its page or a face is opened.
 */
import { localeSource, t } from '@shrubbery/nucleus'
import { SOPHIA_APPS } from '@shrubbery/components/app-registry'
import { noFaceParams } from '@shrubbery/runtime/layout/types'
import type { KochStatus } from './koch-course.js'
import type { KochShellHost } from './shell.js'

export function register(host: KochShellHost): void {
  const { id, icon, stage } = SOPHIA_APPS.koch!
  let header: HTMLElement | null = null
  let status: KochStatus | null = null

  /** The lesson and what the run is doing, on the row under the bar. */
  const say = async (): Promise<void> => {
    if (!header) return
    if (!status || status.state !== 'online') { header.replaceChildren(); return }
    const [{ kochPhaseLabel }, { lessonCharacters }] = await Promise.all([import('./faces.js'), import('./koch.js')])
    if (!header || !status) return
    const lesson = document.createElement('strong')
    lesson.dataset.kochLesson = String(status.lesson)
    lesson.textContent = t('Lesson {n}', { n: status.lesson })
    const characters = document.createElement('span')
    characters.textContent = lessonCharacters(status.lesson).join(' ')
    const phase = document.createElement('span')
    phase.dataset.kochPhase = status.phase
    phase.setAttribute('role', 'status')
    phase.style.marginInlineStart = 'auto'
    phase.textContent = `${status.activity === 'send' ? t('koch.sending') : t('koch.receiving')} · ${kochPhaseLabel(status.phase)}`
    header.replaceChildren(lesson, characters, phase)
  }

  host.addRoute({
    id,
    icon,
    label: SOPHIA_APPS.koch!.label,
    get description() { return SOPHIA_APPS.koch!.description },
    ...(stage ? { stage } : {}),
    header(row) {
      header = row
      const stop = localeSource.subscribe(() => void say())
      return () => { stop(); header = null; status = null }
    },
    async mount(place, context) {
      const { mountKoch } = await import('./route.js')
      return mountKoch(place, context, (now) => { status = now; void say() })
    },
  })

  for (const face of ['characters', 'record'] as const) {
    host.addFace({
      registration: {
        faceId: `koch.${face}`,
        persistence: 'persistent-relocatable',
        resourceAdapterId: `koch.${face}-of-graph`,
        accepts: (locator) => locator.kind === 'document',
        paramsSchema: noFaceParams,
        constraints: () => ({ minWidth: 240, minHeight: 240, overflow: 'clip' }),
        async mount(context) {
          const { mountKochFace } = await import('./beside.js')
          return mountKochFace(face, context)
        },
      },
      adapters: (engine) => [{
        adapterId: `koch.${face}-of-graph`,
        shape: 'derived',
        accepts: (locator) => locator.kind === 'document',
        resourceKey: (locator) => JSON.stringify(['koch', face, locator.kind === 'document' ? locator.graphId : null]),
        async compute(locator) {
          if (locator.kind !== 'document') throw new Error('koch: a face of Koch stands beside a document')
          const { readBeside } = await import('./beside.js')
          return readBeside(engine(), locator.graphId)
        },
      }],
      catalogue: {
        get title() { return face === 'characters' ? t('Morse characters') : t('Morse practice') },
        get about() { return face === 'characters' ? t('The Morse characters of your lesson, to hear one at a time.') : t('Your Morse practice in this graph, and everybody else’s.') },
      },
    })
  }

  host.addCommands((['characters', 'record'] as const).map((face) => ({
    id: `koch.${face}-beside`,
    get label() { return face === 'characters' ? t('Morse characters beside this document') : t('Morse practice beside this document') },
    category: 'Go',
    icon,
    keywords: ['koch', 'morse', 'cw'],
    surfaces: ['palette'],
    when: ({ documentId }) => documentId !== null,
    run({ graphId, documentId }, shell) {
      if (graphId && documentId) void shell.navigation.open({ target: { kind: 'document', graphId, documentId }, view: { faceId: `koch.${face}` } })
    },
  })))
}
