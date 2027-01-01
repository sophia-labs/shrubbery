/**
 * koch-course.ts: the whole course in one graph, in whatever frame holds it: Sophia's (register.ts) or Koch's own page
 * (koch-app.ts). Opening it only reads. The first thing saved (a finished run, a setting) makes the graph ready for it.
 */
import { LitElement, css, html, nothing, type PropertyValues } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import type { HojaComposerDetail, HojaEditor } from '@shrubbery/hoja'
import { LocaleController, t } from '@shrubbery/nucleus'
import type { LayoutDocument } from '@shrubbery/nucleus/layout'
import {
  defineWorkspaceSurfaceElement,
  type SurfaceRatioChange,
  type WorkspaceSurfaceElement,
  type WorkspaceSurfaceModel,
} from '@shrubbery/runtime/layout'
import { normalizeDisplayName, rememberActorName, type KochActor } from './actor.js'
import { WebAudioMorsePlayer, WebAudioStraightKey } from './audio.js'
import type { KochRoomAccessGrant, KochRoomRole } from './backend.js'
import {
  KOCH_FACE_CATALOGUE,
  type KochCurriculumFaceValue,
  type KochPracticeFaceValue,
  type KochPracticePhase,
  type KochProgressFaceValue,
} from './faces.js'
import {
  DEFAULT_SETTINGS,
  generatePrompt,
  lessonCharacters,
  scoreCopy,
  type KochCharacter,
  type PracticePrompt,
  type PracticeSettings,
} from './koch.js'
import { StraightKeyCapture, scoreKeying, targetDitMs } from './keying.js'
import { buildDefaultKochLayout, loadKochLayout, persistKochLayout, upgradeDefaultKochLayout } from './layout.js'
import {
  EMPTY_PROGRESS,
  ensureKochInformationModel,
  loadGraphPerformance,
  loadPreferences,
  loadProgress,
  loadUnconverted,
  savePreferences,
  saveSession,
  type GraphPerformanceSnapshot,
  type KochMutationClient,
  type LearnerPreferences,
  type PracticeActivity,
  type PracticeScore,
  type ProgressSnapshot,
} from './progress.js'
import type { KochSource } from './source.js'
import { kochFaceStyles } from './styles.js'
import { assertGraphId } from './vocabulary.js'

/** Where the course is practised, and by whom. Another graph is another element. */
export interface KochPlace {
  readonly graphId: string
  readonly title: string
  readonly role: KochRoomRole
  readonly actor: KochActor
  readonly source: KochSource
  readonly writer: KochMutationClient
  /** The address that opens this course in this graph. */
  readonly link: string
  /** Read again this often, for the runs of other people. Absent: when the window is looked at again. */
  readonly pollMs?: number
}

export interface KochStatus {
  readonly lesson: number
  readonly activity: PracticeActivity
  readonly phase: KochPracticePhase
  readonly state: 'connecting' | 'online' | 'error'
}

/** Sent whenever what a frame says of the course has changed. */
export const KOCH_STATUS_EVENT = 'koch-status'

const SURFACE_TAG = 'koch-practice-surface'
if (!customElements.get(SURFACE_TAG)) defineWorkspaceSurfaceElement(SURFACE_TAG, KOCH_FACE_CATALOGUE)

const words = (error: unknown): string => error instanceof Error ? error.message : String(error)

@customElement('koch-course')
export class KochCourse extends LitElement {
  protected readonly _locale = new LocaleController(this)
  @property({ attribute: false }) place!: KochPlace
  /** People who may open the graph and have not practised yet (Koch's own page knows them). */
  @property({ attribute: false }) accessGrants: readonly KochRoomAccessGrant[] = []
  @state() backend: KochStatus['state'] = 'connecting'
  @state() private backendError = ''
  @state() private notice = ''
  @state() private activity: PracticeActivity = 'receive'
  @state() private phase: KochPracticePhase = 'ready'
  @state() private progress: ProgressSnapshot = EMPTY_PROGRESS
  @state() private lesson = 2
  @state() private settings: PracticeSettings = DEFAULT_SETTINGS
  @state() private prompt: PracticePrompt | null = null
  @state() private copy = ''
  @state() private score: PracticeScore | null = null
  @state() private saveError = ''
  @state() private audioError = ''
  @state() private unlocked = false
  @state() private selectedCharacter: KochCharacter = 'M'
  @state() private showNotation = false
  @state() private layoutDocument!: LayoutDocument
  @state() private actor!: KochActor
  @state() private nameDraft = ''
  @state() private performance: GraphPerformanceSnapshot | null = null
  @state() private busy = false
  @state() private keyedPattern = ''
  @state() private keyedCharacterCount = 0
  @state() private keyDown = false

  private readonly player = new WebAudioMorsePlayer()
  private readonly keyer = new WebAudioStraightKey()
  private keyingCapture: StraightKeyCapture | null = null
  private characterTimer: ReturnType<typeof setTimeout> | null = null
  private playbackTimer: ReturnType<typeof setTimeout> | null = null
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private preferenceTimer: ReturnType<typeof setTimeout> | null = null
  private playbackSerial = 0
  private sessionId = ''
  private sessionCompletedAt = ''
  private preferenceWrites: Promise<void> = Promise.resolve()
  private ready: Promise<void> | null = null

  static styles = [kochFaceStyles, css`
    :host { display: block; height: 100%; min-height: 0; color: var(--mn-color-text-primary); background: var(--mn-color-surface-base); font-family: var(--mn-font-chrome, system-ui, sans-serif); }

    .stage { position: relative; height: 100%; min-width: 0; min-height: 0; overflow: hidden; }

    koch-practice-surface [data-layout-grid-interior='true'] {
      gap: 0 !important;
      min-height: 100%;
      grid-template-columns: repeat(4, minmax(260px, 1fr)) !important;
      grid-auto-rows: minmax(620px, 1fr) !important;
      align-content: stretch !important;
    }

    /* One rule between two panes, and no box round any. */
    koch-practice-surface [data-layout-grid-cell-id] { border: 0; border-radius: 0; background: var(--mn-color-surface-base); box-shadow: none; }
    koch-practice-surface [data-layout-grid-cell-id] + [data-layout-grid-cell-id] { border-inline-start: 1px solid var(--mn-color-border-default); }

    .backend-error { position: absolute; inset: var(--mn-space-5, 20px); z-index: 5; align-self: start; bottom: auto; }
    .backend-error p { margin: 0 0 var(--mn-space-3, 12px); }

    .notice {
      position: absolute;
      right: var(--mn-space-5, 20px);
      bottom: var(--mn-space-5, 20px);
      z-index: 6;
      display: flex;
      align-items: center;
      gap: var(--mn-space-3, 12px);
      max-width: min(480px, calc(100% - 40px));
      padding: var(--mn-space-3, 12px);
      border: 1px solid var(--mn-color-border-default);
      border-radius: var(--mn-flat-control-radius, var(--mn-radius-surface, 8px));
      background: var(--mn-color-surface-base);
      color: var(--mn-color-text-primary);
      box-shadow: var(--mn-flat-float-shadow, var(--mn-shadow-card, 0 4px 18px rgb(0 0 0 / 0.12)));
      font-size: var(--mn-text-sm, 13px);
      overflow-wrap: anywhere;
    }

    @media (max-width: 1160px) {
      koch-practice-surface [data-layout-grid-interior='true'] {
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        grid-auto-rows: minmax(430px, auto) !important;
        align-content: start !important;
      }
      koch-practice-surface [data-layout-grid-cell-id='practice'] { grid-column: 1 / -1 !important; }
      koch-practice-surface [data-layout-grid-cell-id] + [data-layout-grid-cell-id] { border-block-start: 1px solid var(--mn-color-border-default); }
      koch-practice-surface [data-layout-grid-cell-id='practice'] + [data-layout-grid-cell-id] { border-inline-start: 0; }
    }

    @media (max-width: 720px) {
      koch-practice-surface [data-layout-grid-interior='true'] { grid-template-columns: minmax(0, 1fr) !important; }
      koch-practice-surface [data-layout-grid-cell-id] { grid-column: 1 !important; border-inline-start: 0 !important; }
    }
  `]

  private get canWrite(): boolean {
    return this.place.role !== 'viewer'
  }

  connectedCallback(): void {
    super.connectedCallback()
    this.actor = this.place.actor
    this.nameDraft = this.actor.displayName
    document.addEventListener('visibilitychange', this.lookAgain)
    void this.load()
  }

  disconnectedCallback(): void {
    this.stopPlayback()
    this.stopKeying()
    document.removeEventListener('visibilitychange', this.lookAgain)
    if (this.pollTimer) clearInterval(this.pollTimer)
    if (this.preferenceTimer) this.writePreferences()
    super.disconnectedCallback()
  }

  protected updated(changed: PropertyValues): void {
    if (['lesson', 'activity', 'phase', 'backend'].some((name) => changed.has(name))) {
      const detail: KochStatus = { lesson: this.lesson, activity: this.activity, phase: this.phase, state: this.backend }
      this.dispatchEvent(new CustomEvent(KOCH_STATUS_EVENT, { detail, bubbles: true, composed: true }))
    }
    if (changed.has('backend') && this.backend === 'online') this.focusPrimaryAction()
    if (!changed.has('phase')) return
    if (this.phase === 'playing' || this.phase === 'copying') this.focusInPane((pane) => pane.querySelector<HojaEditor>('hoja-editor'))
    if (this.phase === 'sending') this.focusInPane((pane) => pane.querySelector<HTMLElement>('.straight-key'))
    if (this.phase === 'review' || this.phase === 'ready') this.focusPrimaryAction()
  }

  private paneKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && (this.phase === 'playing' || this.phase === 'copying' || this.phase === 'sending')) {
      event.preventDefault()
      event.stopPropagation()
      this.cancelPractice()
      return
    }
    // A button of the pane answers its own keys, except the straight key, which is keyed with Space.
    const control = event.composedPath().find((node): node is HTMLElement => node instanceof HTMLElement
      && node.matches('input, textarea, select, button, summary, a, hoja-editor, mn-button, [contenteditable="true"]'))
    const other = control && !control.matches('.straight-key')
    if (this.phase === 'sending') {
      if (event.code === 'Space' && !other) {
        event.preventDefault()
        if (!event.repeat) this.beginKeyingElement()
      } else if (event.key === 'Enter' && !other) {
        event.preventDefault()
        void this.finishSendingRun()
      }
      return
    }
    if (event.code !== 'Space' || other || (this.phase !== 'ready' && this.phase !== 'review')) return
    event.preventDefault()
    this.startPractice()
  }

  private paneKeyUp(event: KeyboardEvent): void {
    if (event.code !== 'Space' || this.phase !== 'sending' || !this.keyDown) return
    event.preventDefault()
    this.endKeyingElement()
  }

  async load(): Promise<void> {
    this.backend = 'connecting'
    this.backendError = ''
    try {
      const { graphId, source } = this.place
      assertGraphId(graphId)
      this.layoutDocument = buildDefaultKochLayout(graphId, undefined, this.actor.id)
      const [{ progress, performance, preferences }, layout] = await Promise.all([
        this.readRecord(),
        loadKochLayout(source, graphId, this.actor.id),
      ])
      this.progress = progress
      this.performance = performance
      this.lesson = progress.currentLesson
      this.selectedCharacter = lessonCharacters(progress.currentLesson).at(-1)!
      this.settings = preferences.settings
      this.showNotation = preferences.showNotation
      if (preferences.name) {
        this.actor = { ...this.actor, displayName: preferences.name }
        this.nameDraft = preferences.name
      }
      this.layoutDocument = this.upgraded(layout.document)
      this.backend = 'online'
      if (this.place.pollMs && !this.pollTimer) {
        this.pollTimer = setInterval(() => void this.refresh(), this.place.pollMs)
      }
    } catch (error) {
      this.backend = 'error'
      this.backendError = words(error)
    }
  }

  /** Everything Koch knows of this graph: what it holds now, and what an older Koch left there unconverted. */
  private async readRecord(): Promise<{ progress: ProgressSnapshot, performance: GraphPerformanceSnapshot, preferences: LearnerPreferences }> {
    const { graphId, source } = this.place
    // Runs from before learners had names belong to whoever converts them, which a viewer cannot do.
    const older = await loadUnconverted(source, graphId, this.canWrite ? this.actor : undefined)
    const [progress, performance, preferences] = await Promise.all([
      loadProgress(source, graphId, this.actor.id, older),
      loadGraphPerformance(source, graphId, older, this.actor),
      loadPreferences(source, graphId, this.actor.id, older),
    ])
    return { progress, performance, preferences }
  }

  /** An older built-in arrangement is shown as today's. It is stored again only when the person changes it. */
  private upgraded(document: LayoutDocument): LayoutDocument {
    return upgradeDefaultKochLayout(document, this.place.graphId, document.updatedAt, this.actor.id).document
  }

  private readonly lookAgain = (): void => {
    if (!this.place.pollMs && document.visibilityState === 'visible') void this.refresh()
  }

  private async refresh(): Promise<void> {
    if (this.backend !== 'online' || this.phase === 'saving') return
    try {
      const { graphId, source } = this.place
      const [layout, { performance }] = await Promise.all([loadKochLayout(source, graphId, this.actor.id), this.readRecord()])
      this.performance = performance
      if (layout.source !== 'graph') return
      const document = this.upgraded(layout.document)
      if (JSON.stringify(document) !== JSON.stringify(this.layoutDocument)) this.layoutDocument = document
    } catch (error) {
      this.notice = t('Could not read the latest results: {error}', { error: words(error) })
    }
  }

  /** The course, the learner and older runs, written once and only because something is about to be saved. */
  private prepared(): Promise<void> {
    const { writer, source, graphId } = this.place
    return this.ready ??= ensureKochInformationModel(writer, source, graphId, this.actor).catch((error) => {
      this.ready = null
      throw error
    })
  }

  private practiceBinding(): KochPracticeFaceValue {
    return {
      backendOnline: this.backend === 'online',
      practiceAllowed: this.canWrite,
      practiceDisabledReason: t('You can look at this graph but not change it. To practise here, ask its owner to make you an editor.'),
      firstRun: this.progress.sessions.length === 0,
      activity: this.activity,
      phase: this.phase,
      lesson: this.lesson,
      highestLesson: this.progress.currentLesson,
      settings: this.settings,
      prompt: this.prompt,
      copy: this.copy,
      score: this.score,
      keyedPattern: this.keyedPattern,
      keyedCharacterCount: this.keyedCharacterCount,
      keyDown: this.keyDown,
      sessionId: this.sessionId,
      unlocked: this.unlocked,
      saveError: this.saveError,
      audioError: this.audioError,
      onStart: () => this.startPractice(),
      onActivityChange: (activity) => this.setActivity(activity),
      onReplay: () => this.replay(),
      onCancel: () => this.cancelPractice(),
      onSubmit: () => void this.submitCopy(),
      onFinishSend: () => void this.finishSendingRun(),
      onKeyDown: () => this.beginKeyingElement(),
      onKeyUp: () => this.endKeyingElement(),
      onPaneKeyDown: (event) => this.paneKeyDown(event),
      onPaneKeyUp: (event) => this.paneKeyUp(event),
      onPaneFocusOut: () => this.endKeyingElement(),
      onRetrySave: () => void this.retrySave(),
      onCopyChange: (detail) => this.updateCopy(detail),
      onLessonChange: (lesson) => this.setLesson(lesson),
      onRunLengthChange: (count) => this.setRunLength(count),
      onCharacterWpmChange: (value) => this.setCharacterWpm(value),
      onEffectiveWpmChange: (value) => this.setEffectiveWpm(value),
      onToneChange: (value) => this.setTone(value),
    }
  }

  private curriculumBinding(): KochCurriculumFaceValue {
    return {
      lesson: this.lesson,
      selectedCharacter: this.selectedCharacter,
      showNotation: this.showNotation,
      busy: this.phase === 'playing' || this.phase === 'copying' || this.phase === 'sending' || this.phase === 'saving',
      progress: this.progress,
      onCharacterSelect: (character) => this.hearCharacter(character),
      onNotationChange: (show) => {
        this.showNotation = show
        this.schedulePreferenceSave()
      },
    }
  }

  private progressBinding(): KochProgressFaceValue {
    return {
      progress: this.progress,
      actor: this.actor,
      activity: this.activity,
      room: this.place,
      nameDraft: this.nameDraft,
      performance: this.performance,
      accessGrants: this.accessGrants,
      canWrite: this.canWrite,
      roomBusy: this.busy,
      onNameDraftChange: (name) => { this.nameDraft = name },
      onSaveName: () => void this.saveActorName(),
      onCopyInvite: () => void this.copyLink(),
    }
  }

  private surfaceModel(): WorkspaceSurfaceModel<null> {
    const document = this.layoutDocument
    const bindings = new Map<string, unknown>([
      ['practice', this.practiceBinding()],
      ['curriculum', this.curriculumBinding()],
      ['progress', this.progressBinding()],
    ])
    return {
      build: () => ({ document, bindings, metadata: null }),
      onRatioChange: (change) => this.handleRatioChange(change),
    }
  }

  private handleRatioChange(change: SurfaceRatioChange): void {
    this.layoutDocument = change.document
    if (change.phase !== 'commit') return
    if (!this.canWrite) {
      this.notice = t('You can look at this graph but not change it, so this arrangement is not kept.')
      return
    }
    void persistKochLayout(this.place.writer, this.place.graphId, change.document, this.actor.id)
      .then(() => { this.notice = '' })
      .catch((error) => { this.notice = t('The arrangement is not saved: {error}', { error: words(error) }) })
  }

  /** The focus is moved for a person who is practising, never taken from another pane. */
  private practising(): boolean {
    const root = this.renderRoot as ShadowRoot
    const active = root.activeElement
    return active ? active.closest('[data-practice-pane]') !== null : document.activeElement === document.body
  }

  private focusInPane(find: (pane: HTMLElement) => HTMLElement | null | undefined): void {
    if (!this.practising()) return
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const pane = this.renderRoot.querySelector<HTMLElement>('[data-practice-pane]')
      if (pane) (find(pane) ?? pane).focus({ preventScroll: true })
    }))
  }

  private focusPrimaryAction(): void {
    this.focusInPane((pane) => pane.querySelector('mn-button[data-primary-run]')?.shadowRoot?.querySelector<HTMLElement>('button:not([disabled])'))
  }

  private stopPlayback(): void {
    this.playbackSerial += 1
    if (this.playbackTimer) clearTimeout(this.playbackTimer)
    this.playbackTimer = null
    this.player.stop()
  }

  private stopKeying(): void {
    if (this.characterTimer) clearTimeout(this.characterTimer)
    this.characterTimer = null
    this.keyer.stop()
    this.keyDown = false
  }

  private beginKeyingElement(): void {
    if (this.phase !== 'sending' || !this.keyingCapture) return
    if (this.characterTimer) clearTimeout(this.characterTimer)
    this.characterTimer = null
    if (!this.keyingCapture.keyDown()) return
    this.keyDown = true
    void this.keyer.press(this.settings.toneHz).catch((error) => {
      this.audioError = words(error)
    })
  }

  private endKeyingElement(): void {
    if (this.phase !== 'sending' || !this.keyingCapture) return
    const element = this.keyingCapture.keyUp()
    if (!element) return
    this.keyer.release()
    this.keyDown = false
    this.keyedPattern = this.keyingCapture.livePattern
    if (this.characterTimer) clearTimeout(this.characterTimer)
    this.characterTimer = setTimeout(
      () => this.closeKeyedCharacter(),
      // Two units is the midpoint between a one-unit intra-character gap and
      // the canonical three-unit character gap. Close here, then assess the
      // learner's actual next-key gap against three units.
      this.keyingCapture.ditMs * 2,
    )
  }

  private closeKeyedCharacter(): void {
    if (this.characterTimer) clearTimeout(this.characterTimer)
    this.characterTimer = null
    const character = this.keyingCapture?.closeCharacter()
    if (!character) return
    this.keyedCharacterCount = this.keyingCapture?.characterCount ?? 0
    this.keyedPattern = this.keyingCapture?.livePattern ?? ''
    if (this.prompt && this.keyedCharacterCount >= this.prompt.plain.length) {
      void this.finishSendingRun()
    }
  }

  private async playText(text: string, trackPractice: boolean): Promise<void> {
    this.stopPlayback()
    this.audioError = ''
    const serial = this.playbackSerial
    try {
      const timeline = await this.player.play(text, this.settings)
      if (!trackPractice) return
      this.phase = 'playing'
      this.playbackTimer = setTimeout(() => {
        if (serial === this.playbackSerial && this.phase === 'playing') this.phase = 'copying'
      }, timeline.durationSeconds * 1_000)
    } catch (error) {
      this.audioError = words(error)
      if (trackPractice) this.phase = 'copying'
    }
  }

  private startPractice(): void {
    if (this.backend !== 'online' || !this.canWrite) return
    this.prompt = generatePrompt(this.lesson, this.settings)
    this.copy = ''
    this.score = null
    this.saveError = ''
    this.audioError = ''
    this.unlocked = false
    this.keyedPattern = ''
    this.keyedCharacterCount = 0
    this.keyDown = false
    this.sessionId = crypto.randomUUID()
    this.sessionCompletedAt = ''
    if (this.activity === 'send') {
      this.stopPlayback()
      this.keyingCapture = new StraightKeyCapture(targetDitMs(this.settings.characterWpm))
      this.phase = 'sending'
    } else {
      this.keyingCapture = null
      void this.playText(this.prompt.grouped, true)
    }
  }

  private replay(): void {
    if (this.prompt) void this.playText(this.prompt.grouped, true)
  }

  private cancelPractice(): void {
    if (this.phase !== 'playing' && this.phase !== 'copying' && this.phase !== 'sending') return
    this.stopPlayback()
    this.stopKeying()
    this.phase = 'ready'
    this.prompt = null
    this.copy = ''
    this.score = null
    this.sessionId = ''
    this.sessionCompletedAt = ''
    this.audioError = ''
    this.keyingCapture = null
    this.keyedPattern = ''
    this.keyedCharacterCount = 0
    this.focusPrimaryAction()
  }

  private hearCharacter(character: KochCharacter): void {
    if (this.phase === 'playing' || this.phase === 'copying' || this.phase === 'sending' || this.phase === 'saving') return
    this.selectedCharacter = character
    void this.playText(character, false)
  }

  private updateCopy(detail: HojaComposerDetail): void {
    this.copy = detail.value.toUpperCase()
  }

  private async submitCopy(): Promise<void> {
    if (this.activity !== 'receive' || !this.prompt || this.phase === 'saving' || this.phase === 'review') return
    this.stopPlayback()
    this.score = scoreCopy(this.prompt.plain, this.copy)
    this.sessionCompletedAt ||= new Date().toISOString()
    await this.fileCurrentRun()
  }

  private async finishSendingRun(): Promise<void> {
    if (this.activity !== 'send' || !this.prompt || !this.keyingCapture || this.phase !== 'sending') return
    if (this.keyingCapture.isDown) this.endKeyingElement()
    if (this.characterTimer) clearTimeout(this.characterTimer)
    this.characterTimer = null
    this.keyingCapture.closeCharacter()
    this.keyedCharacterCount = this.keyingCapture.characterCount
    if (this.keyedCharacterCount === 0) {
      this.notice = t('Key at least one character before you finish.')
      return
    }
    this.stopKeying()
    this.score = scoreKeying(this.prompt.plain, this.keyingCapture.snapshot())
    this.sessionCompletedAt ||= new Date().toISOString()
    await this.fileCurrentRun()
  }

  private async retrySave(): Promise<void> {
    if (!this.prompt || !this.score) return
    await this.fileCurrentRun()
  }

  private async fileCurrentRun(): Promise<void> {
    if (!this.prompt || !this.score) return
    this.phase = 'saving'
    this.saveError = ''
    const oldUnlockedLesson = this.progress.currentLesson
    const practicedLesson = this.lesson
    try {
      await this.prepared()
      await saveSession(this.place.writer, this.place.graphId, {
        prompt: this.prompt,
        score: this.score,
        settings: this.settings,
        id: this.sessionId,
        completedAt: this.sessionCompletedAt,
        actor: this.actor,
      })
      const { progress, performance } = await this.readRecord()
      this.progress = progress
      this.performance = performance
      this.unlocked = this.score.activity === 'receive' && progress.currentLesson > oldUnlockedLesson
      this.lesson = this.unlocked ? progress.currentLesson : practicedLesson
      if (this.unlocked) this.selectedCharacter = lessonCharacters(progress.currentLesson).at(-1)!
    } catch (error) {
      this.saveError = words(error)
    } finally {
      this.phase = 'review'
    }
  }

  private setLesson(lesson: number): void {
    this.lesson = Math.max(2, Math.min(this.progress.currentLesson, lesson))
    this.selectedCharacter = lessonCharacters(this.lesson).at(-1)!
  }

  private setActivity(activity: PracticeActivity): void {
    if (this.phase !== 'ready' && this.phase !== 'review') return
    this.activity = activity
    this.phase = 'ready'
    this.prompt = null
    this.score = null
    this.copy = ''
    this.saveError = ''
    this.audioError = ''
    this.keyedPattern = ''
    this.keyedCharacterCount = 0
  }

  private setRunLength(characterCount: number): void {
    this.settings = { ...this.settings, characterCount }
    this.schedulePreferenceSave()
  }

  private setCharacterWpm(characterWpm: number): void {
    this.settings = {
      ...this.settings,
      characterWpm,
      effectiveWpm: Math.min(characterWpm, this.settings.effectiveWpm),
    }
    this.schedulePreferenceSave()
  }

  private setEffectiveWpm(effectiveWpm: number): void {
    this.settings = { ...this.settings, effectiveWpm }
    this.schedulePreferenceSave()
  }

  private setTone(toneHz: number): void {
    this.settings = { ...this.settings, toneHz }
    this.schedulePreferenceSave()
  }

  private schedulePreferenceSave(): void {
    if (!this.canWrite) return
    if (this.preferenceTimer) clearTimeout(this.preferenceTimer)
    this.preferenceTimer = setTimeout(() => this.writePreferences(), 450)
  }

  private writePreferences(): void {
    if (this.preferenceTimer) clearTimeout(this.preferenceTimer)
    this.preferenceTimer = null
    const preferences = { settings: this.settings, showNotation: this.showNotation }
    this.preferenceWrites = this.preferenceWrites
      .then(() => this.prepared())
      .then(() => savePreferences(this.place.writer, this.place.graphId, preferences, this.actor))
      .then(() => { this.notice = '' })
      .catch((error) => { this.notice = t('Your settings are not saved: {error}', { error: words(error) }) })
  }

  private async saveActorName(): Promise<void> {
    if (!this.canWrite) return
    this.busy = true
    const actor = { ...this.actor, displayName: normalizeDisplayName(this.nameDraft, this.actor.id) }
    try {
      await this.prepared()
      await savePreferences(this.place.writer, this.place.graphId, { settings: this.settings, showNotation: this.showNotation }, actor)
      this.actor = actor
      this.nameDraft = actor.displayName
      rememberActorName(actor)
      await this.refresh()
      this.notice = t('Your name in this graph is now {name}.', { name: actor.displayName })
    } catch (error) {
      this.notice = t('Your name is not saved: {error}', { error: words(error) })
    } finally {
      this.busy = false
    }
  }

  private async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.place.link)
      this.notice = t('Link copied. It opens for people who may open this graph.')
    } catch {
      this.notice = this.place.link
    }
  }

  render() {
    return html`
      <main class="stage">
        ${this.layoutDocument ? html`<koch-practice-surface .model=${this.surfaceModel()}></koch-practice-surface>` : nothing}
        ${this.backendError
          ? html`<div class="backend-error" role="alert">
              <p>${t('Koch cannot read this graph: {error}', { error: this.backendError })}</p>
              <mn-button size="xs" variant="secondary" icon="refresh" @click=${() => void this.load()}>${t('Try again')}</mn-button>
            </div>`
          : nothing}
        ${this.notice
          ? html`
              <div class="notice" role="status">
                <span>${this.notice}</span>
                <mn-button size="xs" variant="ghost" icon="x" aria-label=${t('Dismiss')} @click=${() => { this.notice = '' }}></mn-button>
              </div>
            `
          : nothing}
      </main>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'koch-course': KochCourse
    'koch-practice-surface': WorkspaceSurfaceElement<null>
  }
}
