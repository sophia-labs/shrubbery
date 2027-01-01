/**
 * beside.ts: two of Koch's panes as faces of their own, which need nothing but a graph: the characters of the lesson,
 * which can be heard, and the record. They read and never write. Practice has a run to keep and stays on Koch's page.
 */
import '@shrubbery/components'
import { LocaleController, localeSource, t } from '@shrubbery/nucleus'
import type { FaceMountContext, FaceView } from '@shrubbery/runtime/layout/types'
import { LitElement, css, html, nothing } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { actorOfUser, type KochActor } from './actor.js'
import { WebAudioMorsePlayer } from './audio.js'
import { curriculumFace, progressFace } from './faces.js'
import { lessonCharacters, type KochCharacter } from './koch.js'
import {
  loadGraphPerformance,
  loadPreferences,
  loadProgress,
  loadUnconverted,
  type GraphPerformanceSnapshot,
  type LearnerPreferences,
  type ProgressSnapshot,
} from './progress.js'
import type { KochFaceEngine } from './shell.js'
import { kochSource } from './source.js'
import { kochFaceStyles } from './styles.js'

interface KochRecord {
  readonly graphId: string
  readonly actor: KochActor
  readonly progress: ProgressSnapshot
  readonly preferences: LearnerPreferences
  readonly performance: GraphPerformanceSnapshot
}

export async function readBeside(engine: KochFaceEngine, graphId: string): Promise<KochRecord> {
  const source = kochSource({
    async callTool(name, args) {
      const answer = await engine.mcp.toolsCall(name, args) as { isError?: boolean; structuredContent?: unknown; content?: readonly { text?: string }[] }
      if (answer.isError) throw new Error(answer.content?.[0]?.text ?? `${name} failed`)
      return answer.structuredContent ?? JSON.parse(answer.content?.[0]?.text ?? 'null')
    },
  }, graphId)
  const actor = actorOfUser(engine.auth?.userId() ?? '')
  const older = await loadUnconverted(source, graphId)
  const [progress, preferences, performance] = await Promise.all([
    loadProgress(source, graphId, actor.id, older),
    loadPreferences(source, graphId, actor.id, older),
    loadGraphPerformance(source, graphId, older, actor),
  ])
  return { graphId, actor, progress, preferences, performance }
}

@customElement('koch-beside')
export class KochBeside extends LitElement {
  protected readonly _locale = new LocaleController(this)
  @property({ attribute: false }) face!: 'characters' | 'record'
  @property({ attribute: false }) record!: KochRecord
  @state() private chosen: KochCharacter | null = null
  @state() private notation: boolean | null = null
  @state() private soundError = ''
  private readonly player = new WebAudioMorsePlayer()

  static styles = [kochFaceStyles, css`:host { display: flex; flex-direction: column; height: 100%; } .koch-face { flex: 1 1 auto; }`]

  disconnectedCallback(): void {
    this.player.stop()
    super.disconnectedCallback()
  }

  render() {
    const { graphId, actor, progress, preferences, performance } = this.record
    return this.face === 'characters'
      ? html`${curriculumFace(this, {
          lesson: progress.currentLesson,
          selectedCharacter: this.chosen ?? lessonCharacters(progress.currentLesson).at(-1)!,
          showNotation: this.notation ?? preferences.showNotation,
          busy: false,
          progress,
          onCharacterSelect: (character) => {
            this.chosen = character
            this.soundError = ''
            void this.player.play(character, preferences.settings).catch((error: unknown) => { this.soundError = error instanceof Error ? error.message : String(error) })
          },
          onNotationChange: (show) => { this.notation = show },
        })}${this.soundError ? html`<p class="inline-error" role="alert">${t('Sound: {error}', { error: this.soundError })}</p>` : nothing}`
      : progressFace(this, {
          progress,
          actor,
          activity: 'receive',
          room: { graphId, title: graphId, role: 'viewer' },
          nameDraft: '',
          performance,
          accessGrants: [],
          canWrite: false,
          roomBusy: false,
          onNameDraftChange: () => undefined,
        })
  }
}

export function mountKochFace(face: 'characters' | 'record', { target, descriptor, lease, host }: FaceMountContext): FaceView {
  const element = document.createElement('koch-beside') as KochBeside
  element.face = face
  element.record = lease.value as KochRecord
  const name = (): void => host.setHeader({ title: face === 'characters' ? t('Morse characters') : t('Morse practice'), icon: 'audio-lines', status: '' })
  name()
  const stop = localeSource.subscribe(name)
  target.replaceChildren(element)
  return {
    focus: () => false,
    blur() {},
    resize() {},
    serialize: () => descriptor,
    dispose() { stop(); element.remove() },
  }
}
