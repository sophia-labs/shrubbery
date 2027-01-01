/**
 * vocab-views.ts: what a vocabulary looks like: a list of them, and one in full. Both are templates over values that
 * somebody has read already (@shrubbery/source/emporium): nothing here reads anything. The elements that do are in
 * vocabularies.ts, and the rules of appearance in styles.ts.
 */

import { t } from '@shrubbery/nucleus'
import { html, nothing, type TemplateResult } from 'lit'
import type { VocabPack, VocabSummary } from '@shrubbery/render'
import { isOlder, vocabKey } from '@shrubbery/source/emporium'

import '@shrubbery/components'

/** Shorten a 64-hex content hash for a chip/badge label (keeps the full in title). */
export function shortSha(sha: string | undefined): string {
  return sha ? sha.slice(0, 8) : '—'
}

export interface VocabCatalogueViewOptions {
  /** How many classes each has, by `vocabKey`. One that is absent is not guessed at. */
  readonly classCounts?: Readonly<Record<string, number>>
  /** The one that is open, by `vocabKey`. */
  readonly active?: string
  /** A narrow list beside the open one: without the namespace, which the open one shows. */
  readonly compact?: boolean
  readonly onOpen?: (name: string, version?: string) => void
}

/**
 * The vocabularies, a card each: name and title, version, number of classes, namespace, and the hash of its content.
 * Asked of a graph, the graph's own come first and apart from the built-in ones.
 */
export function renderVocabCatalogue(
  vocabs: readonly VocabSummary[],
  opts: VocabCatalogueViewOptions = {},
): TemplateResult {
  if (vocabs.length === 0) {
    return html`
      <div class="vocab-catalogue" data-empty="true">
        <p class="vocab-empty">${t('No vocabularies here.')}</p>
      </div>
    `
  }
  const own = vocabs.filter((vocab) => vocab.source === 'domain')
  const builtIn = vocabs.filter((vocab) => vocab.source !== 'domain')
  const grid = (rows: readonly VocabSummary[]): TemplateResult => html`
    <div class="vocab-catalogue__grid">${rows.map((vocab) => renderVocabCard(vocab, opts))}</div>`
  if (!vocabs.some((vocab) => vocab.source !== undefined)) {
    return html`
      <div class="vocab-catalogue">
        <div class="vocab-catalogue__intro">${t('{count} vocabularies', { count: vocabs.length })}</div>
        ${grid(vocabs)}
      </div>
    `
  }
  return html`
    <div class="vocab-catalogue">
      ${own.length > 0 ? html`<section data-vocabs="own"><h2>${t('This workspace')}</h2>${grid(own)}</section>` : nothing}
      ${builtIn.length > 0 ? html`<section data-vocabs="built-in"><h2>${t('Built in')}</h2>${grid(builtIn)}</section>` : nothing}
    </div>
  `
}

function renderVocabCard(
  v: VocabSummary,
  opts: VocabCatalogueViewOptions,
): TemplateResult {
  const key = vocabKey(v)
  const classCount = opts.classCounts?.[key]
  const older = isOlder(v)
  const sha = html`<mn-badge state="success" glyph="#" label=${shortSha(v.sha)} hint=${`sha256 ${v.sha}`}></mn-badge>`
  return html`
    <mn-card
      class="vocab-card"
      data-vocab=${v.name}
      data-version=${v.version}
      data-open=${opts.active === key ? 'true' : nothing}
      interactive
      label=${t('Open {name}', { name: v.name })}
      @mn-card-activate=${() => opts.onOpen?.(v.name, older ? v.version : undefined)}
    >
      <div slot="header" class="vocab-card__header">
        <span class="vocab-card__name">${v.name}</span>
        ${v.title !== v.name ? html`<span class="vocab-card__title">${v.title}</span>` : nothing}
      </div>
      <div class="vocab-card__chips">
        <mn-chip tone="accent" glyph="v" label=${v.version} hint=${t('version {version}', { version: v.version })}></mn-chip>
        ${older ? html`<mn-chip tone="muted" label=${t('older version')}></mn-chip>` : nothing}
        ${classCount !== undefined
          ? html`<mn-chip tone="muted" label=${t('{count} classes', { count: classCount })}></mn-chip>`
          : nothing}
        ${opts.compact ? sha : html`<mn-chip tone="neutral" label=${v.namespace} hint=${v.namespace}></mn-chip>`}
      </div>
      ${opts.compact ? nothing : html`<div slot="footer" class="vocab-card__footer">${sha}</div>`}
    </mn-card>
  `
}

/** How the RELATIONSHIPS section is presented: as an edge LIST or as a layered GRAPH. */
export type RelationshipsView = 'list' | 'graph'

/** Options for the pack-detail view. */
export interface VocabPackViewOptions {
  /** Fired when the "back to catalogue" affordance is activated. */
  readonly onBack?: () => void
  /**
   * Which face the RELATIONSHIPS section shows: the iter-5a edge LIST
   * (mn-relations) or the iter-6b layered class GRAPH (mn-graph). Both consume the
   * SAME relationship read-model (pack.relationships); the graph also takes the
   * pack's classes as its node set. Defaults to 'list'. The shell owns the toggle
   * state and re-renders on change (this view stays pure).
   */
  readonly relationshipsView?: RelationshipsView
  /** Fired when the list/graph toggle is activated, with the requested view. */
  readonly onRelationshipsView?: (view: RelationshipsView) => void
  /** Fired when a class node/card is activated in the GRAPH (deep-link the class). */
  readonly onClassSelect?: (cls: string) => void
  /** The class that the address names. */
  readonly activeClass?: string
}

/** One vocabulary in full: its numbers, prefixes, rules for names, relationships, and every class with its predicates. */
export function renderVocabPack(
  pack: VocabPack,
  opts: VocabPackViewOptions = {},
): TemplateResult {
  const predCount = pack.predicateCount ?? pack.classes.reduce((n, c) => n + c.predicates.length, 0)
  const relCount = pack.relationshipCount ?? pack.relationships?.length ?? 0
  return html`
    <div class="vocab-pack" data-vocab=${pack.name}>
      ${opts.onBack
        ? html`<div class="vocab-pack__nav">
            <mn-badge
              interactive
              state="neutral"
              glyph="←"
              label=${t('catalogue')}
              hint=${t('Back to the vocabularies')}
              @mn-badge-action=${() => opts.onBack?.()}
            ></mn-badge>
          </div>`
        : nothing}

      <mn-card class="vocab-pack__head">
        <div slot="header" class="vocab-pack__title">
          <span class="vocab-pack__name">${pack.name}</span>
          <span class="vocab-pack__subtitle">${pack.title}</span>
        </div>
        ${pack.description ? html`<p class="vocab-pack__desc">${pack.description}</p>` : nothing}
        <div class="vocab-pack__chips">
          <mn-chip tone="accent" glyph="v" label=${pack.version} hint=${t('version {version}', { version: pack.version })}></mn-chip>
          <mn-chip tone="neutral" label=${pack.namespace} hint=${pack.namespace}></mn-chip>
          ${pack.sha
            ? html`<mn-badge state="success" glyph="#" label=${shortSha(pack.sha)} hint=${`sha256 ${pack.sha}`}></mn-badge>`
            : nothing}
        </div>
        ${renderPackStats(pack.classes.length, predCount, relCount)}
        ${renderNamespaceTable(pack.namespaces)}
      </mn-card>

      ${renderMinting(pack.minting)}
      ${renderRelationships(pack.relationships ?? [], pack.classes, opts)}

      <div class="vocab-pack__classes">
        ${pack.classes.length === 0
          ? html`<p class="vocab-empty">${t('This vocabulary has no classes.')}</p>`
          : pack.classes.map((cls) => renderClassCard(cls, opts))}
      </div>
    </div>
  `
}

function renderPackStats(
  classCount: number,
  predicateCount: number,
  relationshipCount: number,
): TemplateResult {
  return html`
    <div class="vocab-pack__stats">
      <mn-chip
        tone="muted"
        glyph="◫"
        label=${t('{count} classes', { count: classCount })}
      ></mn-chip>
      <mn-chip
        tone="muted"
        glyph="·"
        label=${t('{count} predicates', { count: predicateCount })}
      ></mn-chip>
      <mn-chip
        tone="muted"
        glyph="→"
        label=${t('{count} relationships', { count: relationshipCount })}
      ></mn-chip>
      <mn-sparkline
        class="vocab-pack__stats-spark"
        .values=${[classCount, relationshipCount, predicateCount]}
        hint=${t('classes, relationships, predicates')}
      ></mn-sparkline>
    </div>
  `
}

/** The pack's prefix → namespace table (only when the contract carried one). */
function renderNamespaceTable(
  namespaces: VocabPack['namespaces'],
): TemplateResult | typeof nothing {
  if (!namespaces) return nothing
  const entries = Object.entries(namespaces).sort(([a], [b]) => a.localeCompare(b))
  if (entries.length === 0) return nothing
  return html`
    <table class="vocab-pack__ns">
      <thead>
        <tr><th>${t('prefix')}</th><th>${t('namespace')}</th></tr>
      </thead>
      <tbody>
        ${entries.map(
          ([prefix, ns]) => html`<tr>
            <td><mn-chip tone="muted" label=${prefix || '(base)'}></mn-chip></td>
            <td class="vocab-pack__ns-uri">${ns}</td>
          </tr>`,
        )}
      </tbody>
    </table>
  `
}

/**
 * The pack-level MINTING rules — the slug rule (pattern / replacement / case) +
 * the per-template subject-URI and doc-id rules, as a real table. Absent when the
 * contract declares none (honest, not a faked empty section).
 */
function renderMinting(
  minting: VocabPack['minting'],
): TemplateResult | typeof nothing {
  if (!minting) return nothing
  const uriRules = minting.uriRules ? Object.entries(minting.uriRules) : []
  const docIdRules = minting.docIdRules ? Object.entries(minting.docIdRules) : []
  const hasSlug =
    minting.slugPattern !== undefined ||
    minting.slugReplacement !== undefined ||
    minting.slugLowercase !== undefined
  if (!hasSlug && uriRules.length === 0 && docIdRules.length === 0) return nothing
  return html`
    <mn-card class="vocab-pack__minting" data-section="minting">
      <div slot="header" class="vocab-pack__section-head">
        <span>${t('Minting')}</span>
        <mn-chip tone="muted" label=${t('slug · uri · doc-id rules')}></mn-chip>
      </div>
      <div class="vocab-pack__minting-body">
        ${hasSlug
          ? html`<div class="vocab-pack__slug">
              ${minting.slugPattern !== undefined
                ? html`<mn-chip tone="neutral" glyph="/" label=${t('pattern {pattern}', { pattern: minting.slugPattern })}></mn-chip>`
                : nothing}${minting.slugReplacement !== undefined
                ? html`<mn-chip tone="neutral" label=${`→ ${minting.slugReplacement || '∅'}`}></mn-chip>`
                : nothing}${minting.slugLowercase !== undefined
                ? html`<mn-chip
                    tone=${minting.slugLowercase ? 'accent' : 'muted'}
                    label=${minting.slugLowercase ? t('lowercase') : t('case kept')}
                  ></mn-chip>`
                : nothing}
            </div>`
          : nothing}${renderMintRuleTable(t('subject URI rules'), uriRules)}${renderMintRuleTable(t('doc-id rules'), docIdRules)}
      </div>
    </mn-card>
  `
}

/** One labeled template→rule table (shared by uri-rules and doc-id-rules). */
function renderMintRuleTable(
  caption: string,
  rules: ReadonlyArray<readonly [string, string]>,
): TemplateResult | typeof nothing {
  if (rules.length === 0) return nothing
  return html`
    <table class="vocab-pack__mint">
      <thead>
        <tr><th colspan="2">${caption}</th></tr>
        <tr><th>${t('template')}</th><th>${t('rule')}</th></tr>
      </thead>
      <tbody>
        ${rules
          .slice()
          .sort(([a], [b]) => a.localeCompare(b))
          .map(
            ([tpl, rule]) => html`<tr>
              <td><mn-chip tone="muted" label=${tpl}></mn-chip></td>
              <td class="vocab-pack__mint-rule">${rule}</td>
            </tr>`,
          )}
      </tbody>
    </table>
  `
}

/** Every link from class to class, as a list or as a graph. Absent when there are none. */
function renderRelationships(
  relationships: NonNullable<VocabPack['relationships']>,
  classes: VocabPack['classes'],
  opts: VocabPackViewOptions = {},
): TemplateResult | typeof nothing {
  if (relationships.length === 0) return nothing
  const view: RelationshipsView = opts.relationshipsView ?? 'list'
  const predicateEdges = relationships.filter((r) => r.kind === 'predicate')
  const wireEdges = relationships.filter((r) => r.kind === 'wire')
  return html`
    <mn-card class="vocab-pack__relationships" data-section="relationships" data-rel-view=${view}>
      <div slot="header" class="vocab-pack__section-head">
        <span>${t('Relationships')}</span>
        <mn-chip
          tone="muted"
          label=${t('{count} links', { count: relationships.length })}
        ></mn-chip>
        <span class="vocab-pack__rel-toggle" role="group" aria-label=${t('Relationships view')}>
          <button
            class="vocab-pack__rel-toggle-btn ${view === 'list' ? 'is-active' : ''}"
            data-rel-view-btn="list"
            aria-pressed=${view === 'list' ? 'true' : 'false'}
            @click=${() => opts.onRelationshipsView?.('list')}
          >${t('List')}</button>
          <button
            class="vocab-pack__rel-toggle-btn ${view === 'graph' ? 'is-active' : ''}"
            data-rel-view-btn="graph"
            aria-pressed=${view === 'graph' ? 'true' : 'false'}
            @click=${() => opts.onRelationshipsView?.('graph')}
          >${t('Graph')}</button>
        </span>
      </div>
      ${view === 'graph'
        ? renderRelationshipsGraph(relationships, classes, opts)
        : html`<div class="vocab-pack__rel-groups">
            ${predicateEdges.length > 0
              ? html`<div class="vocab-pack__rel-group" data-rel-kind="predicate">
                  <div class="vocab-pack__rel-label">${t('class → class (predicate ranges)')}</div>
                  <mn-relations .relations=${predicateEdges}></mn-relations>
                </div>`
              : nothing}${wireEdges.length > 0
              ? html`<div class="vocab-pack__rel-group" data-rel-kind="wire">
                  <div class="vocab-pack__rel-label">${t('CRDT wires (doc connections)')}</div>
                  <mn-relations .relations=${wireEdges}></mn-relations>
                </div>`
              : nothing}
          </div>`}
    </mn-card>
  `
}

/** The same links drawn, with the classes that none of them touches. */
function renderRelationshipsGraph(
  relationships: NonNullable<VocabPack['relationships']>,
  classes: VocabPack['classes'],
  opts: VocabPackViewOptions,
): TemplateResult {
  const nodes = classes.map((c) => ({ id: c.name }))
  return html`
    <div class="vocab-pack__rel-graph" data-rel-kind="graph">
      <div class="vocab-pack__rel-label">${t('class graph (predicate ranges + CRDT wires)')}</div>
      <mn-graph
        interactive
        hint=${t('class graph (predicate ranges + CRDT wires)')}
        .nodes=${nodes}
        .edges=${relationships}
        @mn-graph-node-select=${(e: CustomEvent) => opts.onClassSelect?.(e.detail.id)}
      ></mn-graph>
    </div>
  `
}

/**
 * One class card — REQUIRED vs OPTIONAL predicates grouped, each with datatype +
 * multi + closed-enum values, plus the class's subject-minting rule.
 */
function renderClassCard(cls: VocabPack['classes'][number], opts: VocabPackViewOptions = {}): TemplateResult {
  const required = cls.predicates.filter((p) => p.required)
  const optional = cls.predicates.filter((p) => !p.required)
  return html`
    <mn-card class="vocab-class" data-class=${cls.name}>
      <div slot="header" class="vocab-class__header">
        ${opts.onClassSelect
          ? html`<button type="button" class="vocab-class__name" aria-current=${opts.activeClass === cls.name ? 'true' : nothing} @click=${() => opts.onClassSelect?.(cls.name)}>${cls.name}</button>`
          : html`<span class="vocab-class__name">${cls.name}</span>`}
        ${cls.label && cls.label !== cls.name ? html`<span class="vocab-card__title">${cls.label}</span>` : nothing}
        <mn-chip
          tone="muted"
          label=${t('{count} predicates', { count: cls.predicates.length })}
        ></mn-chip>
        ${required.length > 0
          ? html`<mn-chip tone="warning" glyph="!" label=${t('{n} required', { n: required.length })}></mn-chip>`
          : nothing}
      </div>

      ${cls.description ? html`<p class="vocab-pack__desc">${cls.description}</p>` : nothing}
      ${cls.subjectRule
        ? html`<div class="vocab-class__subject">
            <mn-chip tone="muted" glyph="⌖" label=${t('subject')}></mn-chip>
            <span class="vocab-class__subject-rule">${cls.subjectRule}</span>
          </div>`
        : nothing}

      ${cls.predicates.length === 0
        ? html`<p class="vocab-empty">${t('No predicates.')}</p>`
        : html`<div class="vocab-class__groups">
            ${renderPredGroup('required', required)}${renderPredGroup('optional', optional)}
          </div>`}
    </mn-card>
  `
}

/**
 * One predicate group (required | optional) — a real table of predicates with
 * datatype, the required/multi flags, and any CLOSED-ENUM allowed-value chips.
 */
function renderPredGroup(
  group: 'required' | 'optional',
  preds: ReadonlyArray<VocabPack['classes'][number]['predicates'][number]>,
): TemplateResult | typeof nothing {
  if (preds.length === 0) return nothing
  return html`
    <div class="vocab-class__group" data-pred-group=${group}>
      <div class="vocab-class__group-label">${group === 'required' ? t('required') : t('optional')}</div>
      <table class="vocab-class__preds">
        <thead>
          <tr><th>${t('predicate')}</th><th>${t('datatype')}</th><th>${t('flags / enum')}</th></tr>
        </thead>
        <tbody>
          ${preds.map(
            (pred) => html`<tr data-pred=${pred.name}>
              <td>
                <mn-chip
                  tone=${pred.relatesTo ? 'accent' : 'neutral'}
                  glyph=${pred.relatesTo ? '→' : ''}
                  label=${pred.name}
                  hint=${pred.relatesTo ? t('links to {name}', { name: pred.relatesTo }) : pred.name}
                ></mn-chip>
              </td>
              <td class="vocab-class__dt">${pred.datatype ?? '—'}</td>
              <td><div class="vocab-class__flags">
                ${group === 'required'
                  ? html`<mn-badge state="warning" glyph="!" label=${t('required')}></mn-badge>`
                  : nothing}
                ${pred.multi
                  ? html`<mn-chip tone="accent" label=${t('multi')}></mn-chip>`
                  : nothing}
                ${pred.relatesTo
                  ? html`<mn-chip tone="accent" glyph="→" label=${pred.relatesTo}></mn-chip>`
                  : nothing}
                ${pred.enumValues && pred.enumValues.length > 0
                  ? html`<span class="vocab-class__enum" data-enum=${pred.name}>
                      ${pred.enumValues.map(
                        (v) => html`<mn-chip tone="muted" dashed label=${v}></mn-chip>`,
                      )}
                    </span>`
                  : nothing}
              </div></td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>
  `
}
