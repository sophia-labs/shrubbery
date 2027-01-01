import { html, nothing } from 'lit'
import type { HojaComposerDetail, HojaEditor } from '@shrubbery/hoja'
import type { WorkspaceBoundFaceDefinition } from '@shrubbery/runtime/layout'
import { localeSource, t, toEpochMs } from '@shrubbery/nucleus'
import type { ResourceLocator } from '@shrubbery/nucleus/layout'
import { KOCH_FACE_IDS } from './face-ids.js'
import {
  KOCH_SEQUENCE,
  MORSE,
  lessonCharacters,
  normalizeCopy,
  type CopyScore,
  type KochCharacter,
  type PracticePrompt,
  type PracticeSettings,
} from './koch.js'
import type { KeyingScore } from './keying.js'
import type {
  GraphPerformanceSnapshot,
  PracticeActivity,
  ProgressSnapshot,
} from './progress.js'
import type { KochActor } from './actor.js'
import type { KochRoom, KochRoomAccessGrant } from './backend.js'

export type KochPracticePhase = 'ready' | 'playing' | 'copying' | 'sending' | 'saving' | 'review'

export interface KochPracticeFaceValue {
  readonly backendOnline: boolean
  readonly practiceAllowed: boolean
  readonly practiceDisabledReason: string
  readonly activity: PracticeActivity
  readonly phase: KochPracticePhase
  readonly lesson: number
  readonly highestLesson: number
  readonly settings: PracticeSettings
  readonly prompt: PracticePrompt | null
  readonly copy: string
  readonly score: CopyScore | KeyingScore | null
  readonly keyedPattern: string
  readonly keyedCharacterCount: number
  readonly keyDown: boolean
  readonly sessionId: string
  readonly unlocked: boolean
  readonly saveError: string
  readonly audioError: string
  readonly onStart: () => void
  readonly onActivityChange: (activity: PracticeActivity) => void
  readonly onReplay: () => void
  readonly onCancel: () => void
  readonly onSubmit: () => void
  readonly onFinishSend: () => void
  readonly onKeyDown: () => void
  readonly onKeyUp: () => void
  readonly onRetrySave: () => void
  /** Keys reach practice only while its own pane has the focus. */
  readonly onPaneKeyDown: (event: KeyboardEvent) => void
  readonly onPaneKeyUp: (event: KeyboardEvent) => void
  readonly onPaneFocusOut: (event: FocusEvent) => void
  /** Nothing of this learner is in the graph yet. */
  readonly firstRun: boolean
  readonly onCopyChange: (detail: HojaComposerDetail) => void
  readonly onLessonChange: (lesson: number) => void
  readonly onRunLengthChange: (count: number) => void
  readonly onCharacterWpmChange: (value: number) => void
  readonly onEffectiveWpmChange: (value: number) => void
  readonly onToneChange: (value: number) => void
}

export interface KochCurriculumFaceValue {
  readonly lesson: number
  readonly selectedCharacter: KochCharacter
  readonly showNotation: boolean
  readonly busy: boolean
  readonly progress: ProgressSnapshot
  readonly onCharacterSelect: (character: KochCharacter) => void
  readonly onNotationChange: (show: boolean) => void
}

export interface KochProgressFaceValue {
  readonly progress: ProgressSnapshot
  readonly actor: KochActor
  readonly activity: PracticeActivity
  readonly room: Pick<KochRoom, 'graphId' | 'title' | 'role'>
  readonly nameDraft: string
  readonly performance: GraphPerformanceSnapshot | null
  readonly accessGrants: readonly KochRoomAccessGrant[]
  readonly canWrite: boolean
  readonly roomBusy: boolean
  readonly onNameDraftChange: (name: string) => void
  /** Absent where the record is only read: beside a document. */
  readonly onSaveName?: () => void
  readonly onCopyInvite?: () => void
}

function acceptsKochProjectionResource(
  locator: ResourceLocator,
  kind: 'course' | 'learner',
): boolean {
  return locator.kind === 'iri'
    && locator.iri.startsWith('urn:mnemosyne:local:graph:')
    && locator.iri.includes(`:projection:koch-morse:${kind}:`)
}

function decorateTarget(target: HTMLElement, face: 'practice' | 'curriculum' | 'progress'): void {
  target.dataset.kochFace = face
  target.style.overflow = 'hidden'
  target.style.background = 'var(--mn-color-surface-base, #fff)'
}

export function kochPhaseLabel(phase: KochPracticePhase): string {
  switch (phase) {
    case 'playing': return t('signal playing')
    case 'copying': return t('koch.finishCopy')
    case 'sending': return t('koch.keying')
    case 'saving': return t('koch.recording')
    case 'review': return t('run complete')
    case 'ready': return t('koch.ready')
  }
}

function roleLabel(role: KochRoom['role']): string {
  return role === 'owner' ? t('owner') : role === 'editor' ? t('editor') : t('viewer')
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}

function filedAge(value: string, readAt: number): string {
  const instant = toEpochMs(value)
  if (instant === null) return ''
  const minutes = Math.min(0, Math.round((instant - readAt) / 60_000))
  const words = new Intl.RelativeTimeFormat(localeSource.get(), { numeric: 'auto' })
  return minutes > -60 ? words.format(minutes, 'minute')
    : minutes > -1440 ? words.format(Math.round(minutes / 60), 'hour')
      : words.format(Math.round(minutes / 1440), 'day')
}

function learnerActorId(learnerId: string): string {
  const encoded = learnerId.split(':').at(-1) ?? learnerId
  try { return decodeURIComponent(encoded) } catch { return encoded }
}

function grouped(value: string, size = 5): string {
  const clean = normalizeCopy(value)
  const groups: string[] = []
  for (let index = 0; index < clean.length; index += size) groups.push(clean.slice(index, index + size))
  return groups.join(' ')
}

export function practiceFace(
  target: HTMLElement,
  value: KochPracticeFaceValue,
): unknown {
  decorateTarget(target, 'practice')
  const canCopy = value.phase === 'playing' || value.phase === 'copying'
  const active = canCopy || value.phase === 'sending'
  const settingsDisabled = active || value.phase === 'saving'
  const count = normalizeCopy(value.copy).length
  const newest = lessonCharacters(value.lesson).at(-1)
  const passed = (value.score?.accuracy ?? 0) >= 0.9
  const status = kochPhaseLabel(value.phase)
  const sendScore = value.score?.activity === 'send' ? value.score : null
  const receiveScore = value.score?.activity === 'receive' ? value.score : null

  return html`
    <section class="koch-face koch-practice" tabindex="-1" data-practice-pane aria-label=${value.activity === 'send' ? t('Morse sending practice') : t('Morse receiving practice')} @keydown=${value.onPaneKeyDown} @keyup=${value.onPaneKeyUp} @focusout=${value.onPaneFocusOut}>
      <mn-panel-header title=${value.activity === 'send' ? t('koch.sending') : t('koch.receiving')}>
        <mn-badge
          slot="actions"
          size="sm"
          .state=${active ? 'active' : value.saveError ? 'danger' : 'neutral'}
          .glyph=${active ? '◉' : ''}
          .label=${status}
        ></mn-badge>
      </mn-panel-header>

      <div class="practice-scroll">
        ${!value.practiceAllowed
          ? html`<p class="inline-state mn-kind" data-kind="state">${value.practiceDisabledReason}</p>`
          : nothing}
        ${value.practiceAllowed && value.firstRun && value.backendOnline
          ? html`<p class="first-run">${t('Practising here saves your progress in this graph.')}</p>`
          : nothing}
        <header class="practice-heading">
          <div class="lesson-summary">
            <p class="face-kicker">${value.activity === 'send' ? t('Sending lesson') : t('Receiving lesson')}</p>
            <h1>${t('Lesson {n}', { n: value.lesson })}</h1>
            <p class="active-alphabet" aria-label=${t('Characters in this lesson: {characters}', { characters: lessonCharacters(value.lesson).join(', ') })}>
              ${lessonCharacters(value.lesson).map((character) => html`<span class=${character === newest ? 'newest' : ''}>${character}</span>`)}
            </p>
            <p class="lesson-method">${value.activity === 'send'
              ? t('Key the shown text with Space or the straight key on screen. Accuracy and rhythm are scored separately.')
              : t('Hear each character at full speed; slower spacing gives you room to copy.')}</p>
          </div>
          <div class="practice-options">
            <fieldset ?disabled=${settingsDisabled}>
              <legend>${t('koch.activity')}</legend>
              <div class="segmented activity-switch">
                ${(['receive', 'send'] as const).map((activity) => html`
                  <button
                    type="button"
                    aria-pressed=${value.activity === activity ? 'true' : 'false'}
                    @click=${() => value.onActivityChange(activity)}
                  >${activity === 'receive' ? t('Receive') : t('koch.send')}</button>
                `)}
              </div>
            </fieldset>
            <label>
              <span>${t('koch.lesson')}</span>
              <select
                .value=${String(value.lesson)}
                ?disabled=${settingsDisabled}
                @change=${(event: Event) => value.onLessonChange(Number((event.currentTarget as HTMLSelectElement).value))}
              >
                ${Array.from({ length: Math.max(1, value.highestLesson - 1) }, (_, index) => index + 2).map((lesson) => html`
                  <option value=${lesson} .selected=${lesson === value.lesson}>${t('{n}, up to {character}', { n: lesson, character: KOCH_SEQUENCE[lesson - 1]! })}</option>
                `)}
              </select>
            </label>
            <fieldset ?disabled=${settingsDisabled}>
              <legend>${t('Run length')}</legend>
              <div class="segmented">
                ${[10, 25, 50].map((length) => html`
                  <button
                    type="button"
                    aria-pressed=${value.settings.characterCount === length ? 'true' : 'false'}
                    @click=${() => value.onRunLengthChange(length)}
                  >${length}</button>
                `)}
              </div>
            </fieldset>
          </div>
        </header>

        <section class="receiver-controls ${value.activity === 'send' ? 'sending-controls' : ''}" aria-label=${value.activity === 'send' ? t('Sending settings') : t('Receiving settings')}>
          <label>
            <span><span>${value.activity === 'send' ? t('Keying speed') : t('Character speed')}</span><strong>${value.settings.characterWpm} WPM</strong></span>
            <input type="range" min="15" max="35" step="1" .value=${String(value.settings.characterWpm)} ?disabled=${settingsDisabled} @input=${(event: Event) => value.onCharacterWpmChange(Number((event.currentTarget as HTMLInputElement).value))} />
          </label>
          ${value.activity === 'receive' ? html`
            <label>
              <span><span>${t('Effective speed')}</span><strong>${value.settings.effectiveWpm} WPM</strong></span>
              <input type="range" min="5" .max=${String(value.settings.characterWpm)} step="1" .value=${String(value.settings.effectiveWpm)} ?disabled=${settingsDisabled} @input=${(event: Event) => value.onEffectiveWpmChange(Number((event.currentTarget as HTMLInputElement).value))} />
            </label>
          ` : nothing}
          <label>
            <span><span>${t('koch.tone')}</span><strong>${value.settings.toneHz} Hz</strong></span>
            <input type="range" min="400" max="900" step="25" .value=${String(value.settings.toneHz)} ?disabled=${settingsDisabled} @input=${(event: Event) => value.onToneChange(Number((event.currentTarget as HTMLInputElement).value))} />
          </label>
        </section>

        <mn-card class="copy-card ${value.activity === 'send' ? 'send-card' : ''}">
          <div slot="header" class="copy-card-header">
            <span class=${value.phase === 'playing' ? 'active-signal' : ''}>${status}</span>
            <span>${value.activity === 'send' ? value.keyedCharacterCount : count} / ${value.settings.characterCount}</span>
          </div>
          ${value.activity === 'receive'
            ? html`
                <div class="copy-instruction">
                  <strong>${value.phase === 'playing'
                    ? t('Listen and type now.')
                    : value.phase === 'copying'
                      ? t('The signal has ended. Finish your copy.')
                      : value.phase === 'saving'
                        ? t('Saving this run…')
                        : t('Type what you hear.')}</strong>
                  <span>${t('Spaces are optional.')}</span>
                </div>
                <hoja-editor
                  posture="composer"
                  .valueKey=${value.sessionId || 'standing-by'}
                  .value=${value.copy}
                  .disabled=${!canCopy}
                  .label=${t('Your copy')}
                  .placeholder=${value.phase === 'ready' || value.phase === 'review'
                    ? t('Your copy will appear here')
                    : t('Type as the sounds arrive')}
                  @hoja-change=${(event: CustomEvent<HojaComposerDetail>) => value.onCopyChange(event.detail)}
                  @hoja-submit=${(event: CustomEvent<HojaComposerDetail>) => {
                    value.onCopyChange(event.detail)
                    value.onSubmit()
                  }}
                ></hoja-editor>
              `
            : html`
                <div class="copy-instruction">
                  <strong>${value.phase === 'sending'
                    ? t('Hold Space for each dot and dash, and leave a gap between letters.')
                    : value.phase === 'saving'
                      ? t('Saving this run…')
                      : t('Send the characters that appear here.')}</strong>
                  ${t('The dots and dashes are not shown during a run.')}
                </div>
                <div class="send-target" aria-label=${t('Text to send')}>
                  ${(value.prompt?.plain ?? 'READY').split('').map((character, index) => html`
                    <span class=${index < value.keyedCharacterCount ? 'complete' : index === value.keyedCharacterCount && value.phase === 'sending' ? 'current' : ''}>${character}</span>
                  `)}
                </div>
                <div class="straight-key-station">
                  <div class="live-pattern" aria-live="polite">
                    <span>${t('Current character')}</span>
                    <code>${value.keyedPattern || '· · ·'}</code>
                  </div>
                  <button
                    class="straight-key ${value.keyDown ? 'pressed' : ''}"
                    type="button"
                    aria-label=${t('Straight key: press and hold')}
                    aria-pressed=${value.keyDown ? 'true' : 'false'}
                    ?disabled=${value.phase !== 'sending'}
                    @contextmenu=${(event: Event) => event.preventDefault()}
                    @pointerdown=${(event: PointerEvent) => {
                      event.preventDefault()
                      ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
                      value.onKeyDown()
                    }}
                    @pointerup=${(event: PointerEvent) => { event.preventDefault(); value.onKeyUp() }}
                    @pointercancel=${() => value.onKeyUp()}
                  ><span aria-hidden="true"></span><strong>${value.keyDown ? t('Key down') : t('Press and hold')}</strong></button>
                </div>
              `}
          <div slot="footer" class="copy-actions">
            ${value.phase === 'ready' || value.phase === 'review'
              ? html`
                  <mn-button
                    data-primary-run
                    size="lg"
                    icon="play"
                    shortcut="Space"
                    .disabled=${!value.backendOnline || !value.practiceAllowed}
                    @click=${value.onStart}
                  >${value.activity === 'send' ? t('Start sending') : t('Start a run of {n}', { n: value.settings.characterCount })}</mn-button>
                `
              : value.activity === 'send'
                ? html`
                    <mn-button icon="check" shortcut="Enter" .loading=${value.phase === 'saving'} @click=${value.onFinishSend}>${t('Finish run')}</mn-button>
                    <mn-button variant="ghost" icon="stop" shortcut="Esc" .disabled=${value.phase === 'saving'} @click=${value.onCancel}>${t('Stop run')}</mn-button>
                    <span class="key-help">${t('Space is the straight key')}</span>
                  `
                : html`
                  <mn-button icon="check" shortcut="Enter" .loading=${value.phase === 'saving'} @click=${value.onSubmit}>${t('Check copy')}</mn-button>
                  <mn-button variant="secondary" icon="rotate-ccw" .disabled=${value.phase === 'saving'} @click=${value.onReplay}>${t('koch.replay')}</mn-button>
                  <mn-button variant="ghost" icon="stop" shortcut="Esc" .disabled=${value.phase === 'saving'} @click=${value.onCancel}>${t('Stop run')}</mn-button>
                `}
            <span class="key-help">${t('Shift+Enter adds a line')}</span>
          </div>
        </mn-card>

        ${value.audioError ? html`<p class="inline-error" role="alert">${t('Sound: {error}', { error: value.audioError })}</p>` : nothing}

        ${value.phase === 'review' && value.score
          ? html`
              <mn-card class="review-card">
                <div slot="header" class="review-header">
                  <span>${value.saveError ? t('This run is not saved') : t('Run saved in this graph')}</span>
                  <strong class=${passed ? 'passed' : ''}>${percent(value.score.accuracy)}</strong>
                </div>
                <dl class="copy-review">
                  <dt>${t('koch.target')}</dt><dd><code>${grouped(value.score.expected)}</code></dd>
                  <dt>${value.score.activity === 'send' ? t('koch.readAs') : t('Your copy')}</dt><dd><code>${grouped(value.score.entered) || '—'}</code></dd>
                  <dt>${t('koch.result')}</dt><dd>${t('{n} of {total} correct', { n: value.score.correct, total: value.score.total })}</dd>
                  ${sendScore ? html`
                    <dt>${t('Element length')}</dt><dd>${percent(sendScore.durationScore)}</dd>
                    <dt>${t('koch.spacing')}</dt><dd>${percent(sendScore.spacingScore)}</dd>
                    <dt>${t('koch.consistency')}</dt><dd>${percent(sendScore.consistencyScore)}</dd>
                    <dt>${t('koch.timing')}</dt><dd><strong>${percent(sendScore.timingScore)}</strong></dd>
                  ` : nothing}
                </dl>
                <p class="threshold-copy">
                  ${receiveScore
                    ? passed
                      ? value.unlocked ? t('Passed. Lesson {n} is now open.', { n: value.lesson }) : t('Passed: 90% or better.')
                      : t('Below 90%. Repeat these characters.')
                    : t('Sending is scored on its own. Receiving is what opens the next lesson.')}
                </p>
                ${value.saveError ? html`<p class="inline-error" role="alert">${value.saveError}</p>` : nothing}
                <div slot="footer" class="copy-actions">
                  <mn-button data-primary-run icon="play" shortcut="Space" @click=${value.onStart}>${value.unlocked ? t('Start lesson {n}', { n: value.lesson }) : t('Repeat run')}</mn-button>
                  ${value.saveError
                    ? html`<mn-button variant="secondary" icon="refresh" @click=${value.onRetrySave}>${t('Save again')}</mn-button>`
                    : nothing}
                </div>
              </mn-card>
            `
          : nothing}
      </div>
    </section>
  `
}

export function curriculumFace(
  target: HTMLElement,
  value: KochCurriculumFaceValue,
): unknown {
  decorateTarget(target, 'curriculum')
  const pattern = MORSE[value.selectedCharacter]
  const symbolic = pattern.replaceAll('.', '·').replaceAll('-', '−').split('').join(' ')
  const spoken = pattern.split('').map((part) => part === '.' ? 'dit' : 'dah').join(' ')
  const stats = new Map(value.progress.characterStats.map((stat) => [stat.character, stat]))

  return html`
    <section class="koch-face koch-curriculum" aria-label=${t('Characters')}>
      <mn-panel-header .title=${t('Characters')} .count=${lessonCharacters(value.lesson).length}></mn-panel-header>
      <div class="face-scroll">
        <mn-card class="character-card">
          <div slot="header" class="character-card-header">
            <span>${t('Character {n} of {total}', { n: KOCH_SEQUENCE.indexOf(value.selectedCharacter) + 1, total: KOCH_SEQUENCE.length })}</span>
            <mn-button size="xs" variant="ghost" icon="volume-2" .disabled=${value.busy} @click=${() => value.onCharacterSelect(value.selectedCharacter)}>${t('koch.hear')}</mn-button>
          </div>
          <div class="character-detail">
            <strong>${value.selectedCharacter}</strong>
            ${value.showNotation
              ? html`<code>${symbolic}</code><span>${spoken}</span>`
              : html`<span class="notation-hidden">${t('Notation hidden: learn the sound as one unit.')}</span>`}
          </div>
          <label slot="footer" class="notation-toggle">
            <input
              type="checkbox"
              .checked=${value.showNotation}
              @change=${(event: Event) => value.onNotationChange((event.currentTarget as HTMLInputElement).checked)}
            />
            <span>${t('Show dit–dah breakdown')}</span>
          </label>
        </mn-card>

        <section class="active-set">
          <div class="section-heading">
            <strong>${t('In this lesson')}</strong>
            <span>${t('Newest: {character}', { character: lessonCharacters(value.lesson).at(-1)! })}</span>
          </div>
          <div class="character-grid active-character-grid" role="list" aria-label=${t('In this lesson')}>
            ${lessonCharacters(value.lesson).map((character, index) => {
              const selected = character === value.selectedCharacter
              const current = index === value.lesson - 1
              const stat = stats.get(character)
              return html`
                <button
                  type="button"
                  class="character learned ${current ? 'current' : ''} ${selected ? 'selected' : ''}"
                  aria-pressed=${selected ? 'true' : 'false'}
                  aria-label=${stat ? t('{character}, {percent} correct', { character, percent: percent(stat.accuracy) }) : character}
                  title=${stat ? t('{n} of {total} correct', { n: stat.correct, total: stat.seen }) : t('Not practised yet')}
                  ?disabled=${value.busy}
                  @click=${() => value.onCharacterSelect(character)}
                >${character}</button>
              `
            })}
          </div>
        </section>

        <details class="sequence-disclosure">
          <summary>${t('All the characters, in order')} <span>${KOCH_SEQUENCE.length}</span></summary>
          <div class="character-grid full-character-grid" role="list" aria-label=${t('All the characters, in order')}>
            ${KOCH_SEQUENCE.map((character, index) => {
              const learned = index < value.lesson
              const current = index === value.lesson - 1
              const selected = character === value.selectedCharacter
              const stat = stats.get(character)
              return html`
                <button
                  type="button"
                  class="character ${learned ? 'learned' : 'future'} ${current ? 'current' : ''} ${selected ? 'selected' : ''}"
                  aria-pressed=${selected ? 'true' : 'false'}
                  aria-label=${stat ? t('{character}, {percent} correct', { character, percent: percent(stat.accuracy) }) : character}
                  title=${t('Lesson {n}', { n: Math.max(2, index + 1) })}
                  ?disabled=${value.busy}
                  @click=${() => value.onCharacterSelect(character)}
                >${character}</button>
              `
            })}
          </div>
        </details>

        <p class="method-note">${t('New characters enter one at a time. Character rhythm stays fast; spacing supplies the thinking time.')}</p>
      </div>
    </section>
  `
}

export function progressFace(
  target: HTMLElement,
  value: KochProgressFaceValue,
): unknown {
  decorateTarget(target, 'progress')
  const recent = value.progress.sessions.slice(0, 8)
  const weakest = value.progress.characterStats.slice(0, 5)
  const testimony = value.progress.testimony
  const standings = (value.performance?.standings ?? [])
    .filter((entry) => entry.activity === value.activity)
    .sort((left, right) => right.bestScore - left.bestScore || right.averageScore - left.averageScore)
  const rank = new Map(standings.map((entry, index) => [entry.learnerId, index + 1]))
  const performancePeople = value.performance?.participants ?? []
  const people = [...performancePeople]
  for (const grant of value.accessGrants) {
    if (people.some((person) => learnerActorId(person.learnerId) === grant.userId)) continue
    people.push({
      learnerId: grant.userId,
      displayName: grant.displayName?.trim() || grant.email?.trim() || grant.userId,
      receive: null,
      send: null,
    })
  }

  return html`
    <section class="koch-face koch-progress" aria-label=${t('Practice record')}>
      <mn-panel-header .title=${t('People in {graph}', { graph: value.room.title })} .count=${people.length}>
      </mn-panel-header>
      <div class="face-scroll">
        ${value.onSaveName || value.onCopyInvite ? html`<mn-card class="room-card">
          <div slot="header" class="room-heading">
            <div>
              <strong class="mn-kind" data-kind="identity">${value.room.title}</strong>
              <span class="mn-kind" data-kind="state">${roleLabel(value.room.role)}</span>
            </div>
            ${value.onCopyInvite ? html`<mn-button class="mn-kind" data-kind="affordance" size="xs" variant="ghost" icon="link" @click=${value.onCopyInvite}>${t('Copy link')}</mn-button>` : nothing}
          </div>
          <code class="room-reference mn-kind" data-kind="reference">${value.room.graphId}</code>
          <p class="mn-kind" data-kind="prose">${t('Practise alone; a run that you finish is saved here, and everyone who can open this graph can see it.')}</p>
          ${value.onSaveName ? html`
          <div class="room-fields">
            <label>
              <span>${t('Display name')}</span>
              <input
                type="text"
                autocomplete="off"
                .value=${value.nameDraft}
                ?disabled=${value.roomBusy || !value.canWrite}
                placeholder=${t('Your display name')}
                @input=${(event: Event) => value.onNameDraftChange((event.target as HTMLInputElement).value)}
                @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) value.onSaveName?.() }}
              />
              <mn-button size="xs" variant="secondary" .disabled=${value.roomBusy || !value.canWrite} @click=${value.onSaveName}>${t('Save name')}</mn-button>
            </label>
          </div>
          ` : nothing}
        </mn-card>` : nothing}

        <section class="record-section people-section">
          <div class="section-heading">
            <h2>${t('Results in this graph')}</h2>
          </div>
          ${people.length === 0
            ? html`<p class="empty-copy mn-kind" data-kind="state">${t('Nobody has practised in this graph yet.')}</p>`
            : html`
                <ol class="people-list">
                  ${people.map((person) => {
                    const personActorId = learnerActorId(person.learnerId)
                    const self = personActorId === value.actor.id
                    const grant = value.accessGrants.find((candidate) => candidate.userId === personActorId)
                    const current = value.activity === 'send' ? person.send : person.receive
                    const last = [person.receive?.lastCompletedAt, person.send?.lastCompletedAt]
                      .filter((candidate): candidate is string => Boolean(candidate))
                      .sort()
                      .at(-1) ?? ''
                    return html`
                    <li class=${self ? 'self' : ''}>
                      <div class="person-heading">
                        <span class="person-rank mn-kind" data-kind="state">${current ? `#${rank.get(person.learnerId) ?? '–'}` : grant ? roleLabel(grant.role) : ''}</span>
                        <strong class="mn-kind" data-kind="identity">${person.displayName}</strong>
                        ${self ? html`<span class="self-mark mn-kind" data-kind="state">${t('koch.you')}</span>` : nothing}
                      </div>
                      <div class="person-performance">
                        <div>
                          <span>${t('Receive')}</span>
                          ${person.receive
                            ? html`<strong class="mn-kind" data-kind="metric"><span class="mn-kind-value">${percent(person.receive.bestScore)}</span></strong>
                                <small class="mn-kind" data-kind="testimony">${t('{count} runs · lesson {lesson} · {n}/{total}', { count: person.receive.runs, lesson: person.receive.highestLesson, n: person.receive.correct, total: person.receive.total })}</small>`
                            : html`<em class="mn-kind" data-kind="state">${t('none yet')}</em>`}
                        </div>
                        <div>
                          <span>${t('koch.send')}</span>
                          ${person.send
                            ? html`<strong class="mn-kind" data-kind="metric"><span class="mn-kind-value">${percent(person.send.bestScore)}</span></strong>
                                <small class="mn-kind" data-kind="testimony">${person.send.bestTimingScore === null ? t('{count} runs', { count: person.send.runs }) : t('{count} runs · {percent} timing', { count: person.send.runs, percent: percent(person.send.bestTimingScore) })}</small>`
                            : html`<em class="mn-kind" data-kind="state">${t('none yet')}</em>`}
                        </div>
                      </div>
                      ${last && value.performance
                        ? html`<time class="person-asof mn-kind" data-kind="testimony" datetime=${last}>${t('last practised {age}', { age: filedAge(last, value.performance.readAt) })}</time>`
                        : nothing}
                    </li>
                  `})}
                </ol>
              `}
        </section>

        <div class="stat-grid">
          ${value.activity === 'send' ? html`
            <div><strong>${value.progress.sendSessions}</strong><span>${t('runs sent')}</span></div>
            <div><strong>${percent(value.progress.bestSendAccuracy)}</strong><span>${t('best accuracy')}</span></div>
            <div><strong>${percent(value.progress.bestTimingScore)}</strong><span>${t('best timing')}</span></div>
            <div><strong>${value.progress.currentLesson}</strong><span>${t('open lesson')}</span></div>
          ` : html`
            <div><strong>${value.progress.totalCopied}</strong><span>${t('characters copied')}</span></div>
            <div><strong>${percent(value.progress.overallAccuracy)}</strong><span>${t('koch.overall')}</span></div>
            <div><strong>${percent(value.progress.bestAccuracy)}</strong><span>${t('best run')}</span></div>
            <div><strong>${value.progress.currentLesson}</strong><span>${t('open lesson')}</span></div>
          `}
        </div>

        <section class="record-section">
          <h2>${t('Recent practice')}</h2>
          ${recent.length === 0
            ? html`<p class="empty-copy">${t('No runs yet.')}</p>`
            : html`
                <ol class="session-list">
                  ${recent.map((session) => html`
                    <li>
                      <span>${session.lesson}</span>
                      <strong>${percent(session.accuracy)}</strong>
                      <small>${session.activity === 'send' ? t('koch.send') : t('Receive')} · ${session.correct}/${session.total}</small>
                      <time datetime=${session.completedAt}>${new Date(session.completedAt).toLocaleDateString(localeSource.get(), { month: 'short', day: 'numeric' })}</time>
                    </li>
                  `)}
                </ol>
              `}
        </section>

        <section class="record-section">
          <h2>${value.activity === 'send' ? t('Practise receiving these') : t('Practise these')}</h2>
          ${weakest.length === 0
            ? html`<p class="empty-copy">${t('Shown after your first run.')}</p>`
            : html`
                <div class="character-stats">
                  ${weakest.map((stat) => html`
                    <div>
                      <strong>${stat.character}</strong>
                      <progress max="1" .value=${stat.accuracy} aria-label=${`${stat.character}: ${percent(stat.accuracy)}`}></progress>
                      <span>${stat.correct}/${stat.seen}</span>
                    </div>
                  `)}
                </div>
              `}
        </section>

        <p class="unlock-rule">${t('A run at 90% or better opens the next character.')}</p>

        ${testimony
          ? html`
              <details class="testimony">
                <summary>${t('Where this is kept')}</summary>
                <dl>
                  <dt>${t('koch.source')}</dt><dd>${testimony.adapter}</dd>
                  <dt>${t('Triples')}</dt><dd>${testimony.tripleCount}</dd>
                  <dt>${t('Read at')}</dt><dd>${new Date(testimony.readAt).toLocaleTimeString(localeSource.get())}</dd>
                  <dt>${t('Graph')}</dt><dd><code>${testimony.graphIri}</code></dd>
                </dl>
              </details>
            `
          : nothing}
      </div>
    </section>
  `
}

export const KOCH_FACE_CATALOGUE = [
  {
    faceId: KOCH_FACE_IDS.practice,
    persistence: 'persistent-relocatable',
    accepts: (locator) => acceptsKochProjectionResource(locator, 'learner'),
    constraints: () => ({ minWidth: 320, minHeight: 430, overflow: 'clip' }),
    render: (target, value) => practiceFace(target, value as KochPracticeFaceValue),
    focus: (target) => {
      const editor = target.querySelector<HojaEditor>('hoja-editor')
      if (!editor) return false
      editor.focus()
      return true
    },
  },
  {
    faceId: KOCH_FACE_IDS.curriculum,
    persistence: 'persistent-relocatable',
    accepts: (locator) => acceptsKochProjectionResource(locator, 'course'),
    constraints: () => ({ minWidth: 240, minHeight: 330, overflow: 'clip' }),
    render: (target, value) => curriculumFace(target, value as KochCurriculumFaceValue),
  },
  {
    faceId: KOCH_FACE_IDS.progress,
    persistence: 'persistent-relocatable',
    accepts: (locator) => acceptsKochProjectionResource(locator, 'learner'),
    constraints: () => ({ minWidth: 260, minHeight: 350, overflow: 'clip' }),
    render: (target, value) => progressFace(target, value as KochProgressFaceValue),
  },
] satisfies readonly WorkspaceBoundFaceDefinition[]
