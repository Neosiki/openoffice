/**
 * The shared inline question card. It draws the checked view of one A2UI
 * `createSurface` message (`validateQuestionSurface` in `@genoffice/agent-core`)
 * in a fixed app layout: title, description, the inputs top to bottom, the
 * footer text, then the app's Send and Skip buttons. Every ChoicePicker gets an
 * app-added "decide for me" choice at the end. All model text is plain text.
 *
 * `AiQuestionCardReadOnly` draws a card that can no longer be answered: a
 * stored record (answered, skipped, answers only) or the questions alone.
 */
import React from 'react'
import type { Lang } from '@genoffice/i18n'
import type {
  QuestionCardAnswer,
  QuestionSurfaceView,
  RecordedAnswer,
  RecordedAnswerLine,
} from '@genoffice/agent-core'
import { questionCardTitleText, recordedAnswerText } from './question-answer-text'
import { QuestionFields, useQuestionForm } from './question-form'
import { questionCardText } from './strings-question-card'
import './ai-question-card.css'

/** `open` is the only state that can be answered. */
export type QuestionCardStatus = 'open' | 'submitted' | 'skipped' | 'superseded'

/** What Send hands back: every input not left to the AI, and the ids left to it. */
export type QuestionCardSubmission = Extract<QuestionCardAnswer, { kind: 'submit' }>

/**
 * What a read-only card shows. The first three match the drawable kinds of
 * `readQuestionRecord`, so a stored record can be passed as it is.
 */
export type QuestionCardReadOnlyContent =
  /** Questions and the chosen answers; inputs without an entry show the no-answer word. */
  | {
      readonly kind: 'answered'
      readonly view: QuestionSurfaceView
      readonly answers: Readonly<Record<string, RecordedAnswer>>
    }
  /** A skipped card; the questions are listed when they are known. */
  | { readonly kind: 'skipped'; readonly view?: QuestionSurfaceView | undefined }
  /** Answers left without their questions. */
  | { readonly kind: 'answers-only'; readonly lines: readonly RecordedAnswerLine[] }
  /** The questions alone, with no state (a reopened text block). */
  | { readonly kind: 'questions'; readonly view: QuestionSurfaceView }

export interface AiQuestionCardProps {
  readonly view: QuestionSurfaceView
  readonly status: QuestionCardStatus
  readonly lang: Lang
  /** The answer given, shown once the card is `submitted`. */
  readonly answer?: QuestionCardAnswer | undefined
  readonly onSubmit?: ((answer: QuestionCardSubmission) => void) | undefined
  readonly onSkip?: (() => void) | undefined
}

export interface AiQuestionCardReadOnlyProps {
  readonly lang: Lang
  readonly content: QuestionCardReadOnlyContent
}

export function AiQuestionCardPending({ lang }: { readonly lang: Lang }): React.JSX.Element {
  return (
    <div className="ai-qcard-pending" role="status">
      {questionCardText(lang, 'preparing')}
    </div>
  )
}

// ── shared pieces ───────────────────────────────────────────

function CardHeader({
  title,
  badge,
}: {
  readonly title: string
  readonly badge?: string | undefined
}): React.JSX.Element {
  return (
    <div className="ai-qcard-header">
      <span className="ai-qcard-title" dir="auto">
        {title}
      </span>
      {badge && <span className="ai-qcard-badge">{badge}</span>}
    </div>
  )
}

function Description({
  className,
  text,
}: {
  readonly className: string
  readonly text?: string | undefined
}): React.JSX.Element | null {
  if (!text) return null
  return (
    <p className={className} dir="auto">
      {text}
    </p>
  )
}

// ── read-only ───────────────────────────────────────────────

function SummaryRow({
  label,
  text,
  muted,
}: {
  readonly label: string
  readonly text?: string | undefined
  readonly muted?: boolean | undefined
}): React.JSX.Element {
  return (
    <li className="ai-qcard-summary-row">
      <span className="ai-qcard-summary-label" dir="auto">
        {label}
      </span>
      {text !== undefined && (
        <span
          className={`ai-qcard-summary-answer${muted ? ' ai-qcard-summary-muted' : ''}`}
          dir="auto"
        >
          {text}
        </span>
      )}
    </li>
  )
}

/** The question rows without answers; choice lists show their option labels. */
function QuestionRows({ view }: { readonly view: QuestionSurfaceView }): React.JSX.Element {
  return (
    <ul className="ai-qcard-summary">
      {view.inputs.map((input) => (
        <SummaryRow
          key={input.id}
          label={input.label}
          text={
            input.kind === 'ChoicePicker' ? input.options.map((o) => o.label).join(', ') : undefined
          }
          muted
        />
      ))}
    </ul>
  )
}

function ReadOnlyCard({
  lang,
  content,
  status,
}: {
  readonly lang: Lang
  readonly content: QuestionCardReadOnlyContent
  /** The state badge; none for `questions` content of a reopened text block. */
  readonly status?: Exclude<QuestionCardStatus, 'open'> | undefined
}): React.JSX.Element {
  const view = 'view' in content ? content.view : undefined
  const badge =
    status === 'submitted'
      ? questionCardText(lang, 'statusSubmitted')
      : status === 'skipped'
        ? questionCardText(lang, 'statusSkipped')
        : status === 'superseded'
          ? questionCardText(lang, 'statusSuperseded')
          : undefined
  const title =
    content.kind === 'answers-only'
      ? questionCardText(lang, 'answersOnlyTitle')
      : questionCardTitleText(lang, view)
  return (
    <div
      className="ai-qcard ai-qcard-locked"
      data-testid="ai-question-card"
      data-status={status ?? 'read-only'}
      data-content={content.kind}
    >
      <CardHeader title={title} badge={badge} />
      {content.kind === 'answers-only' ? (
        <>
          <p className="ai-qcard-desc">{questionCardText(lang, 'answersOnlyNote')}</p>
          <ul className="ai-qcard-summary">
            {content.lines.map((line, i) => {
              const text = recordedAnswerText(lang, undefined, line.answer)
              return line.id !== undefined ? (
                <SummaryRow key={i} label={line.id} text={text} />
              ) : (
                <SummaryRow key={i} label={text} />
              )
            })}
          </ul>
        </>
      ) : (
        <>
          <Description className="ai-qcard-desc" text={view?.description} />
          {content.kind === 'answered' ? (
            <ul className="ai-qcard-summary">
              {content.view.inputs.map((input) => (
                <SummaryRow
                  key={input.id}
                  label={input.label}
                  text={recordedAnswerText(lang, input, content.answers[input.id])}
                />
              ))}
            </ul>
          ) : (
            view && <QuestionRows view={view} />
          )}
          <Description className="ai-qcard-footer" text={view?.footer} />
        </>
      )}
    </div>
  )
}

/** A card that can no longer be answered: a stored record, or the questions alone. */
export function AiQuestionCardReadOnly({
  lang,
  content,
}: AiQuestionCardReadOnlyProps): React.JSX.Element {
  const status =
    content.kind === 'answered' ? 'submitted' : content.kind === 'skipped' ? 'skipped' : undefined
  return <ReadOnlyCard lang={lang} content={content} status={status} />
}

function recordedAnswersOf(
  view: QuestionSurfaceView,
  answer: QuestionCardSubmission,
): Record<string, RecordedAnswer> {
  const decided = new Set(answer.decideForMe)
  const out: Record<string, RecordedAnswer> = {}
  for (const input of view.inputs) {
    if (decided.has(input.id)) out[input.id] = { kind: 'decideForMe' }
    else if (Object.prototype.hasOwnProperty.call(answer.answers, input.id)) {
      out[input.id] = { kind: 'value', value: answer.answers[input.id]! }
    }
  }
  return out
}

function closedContent(
  view: QuestionSurfaceView,
  status: Exclude<QuestionCardStatus, 'open'>,
  answer: QuestionCardAnswer | undefined,
): QuestionCardReadOnlyContent {
  if (status === 'submitted' && answer?.kind === 'submit') {
    return { kind: 'answered', view, answers: recordedAnswersOf(view, answer) }
  }
  if (status === 'skipped') return { kind: 'skipped', view }
  return { kind: 'questions', view }
}

// ── open card ───────────────────────────────────────────────

function OpenCard({
  view,
  lang,
  onSubmit,
  onSkip,
}: {
  readonly view: QuestionSurfaceView
  readonly lang: Lang
  readonly onSubmit?: ((answer: QuestionCardSubmission) => void) | undefined
  readonly onSkip?: (() => void) | undefined
}): React.JSX.Element {
  const form = useQuestionForm(view)
  return (
    <div className="ai-qcard" data-testid="ai-question-card" data-status="open">
      <CardHeader title={questionCardTitleText(lang, view)} />
      <Description className="ai-qcard-desc" text={view.description} />
      <QuestionFields view={view} lang={lang} form={form} />
      <Description className="ai-qcard-footer" text={view.footer} />
      <div className="ai-qcard-actions">
        <button
          type="button"
          className="ai-qcard-btn-primary"
          disabled={!form.isComplete}
          onClick={() => form.isComplete && onSubmit?.(form.submission())}
        >
          {questionCardText(lang, 'send')}
        </button>
        <button type="button" className="ai-qcard-btn-secondary" onClick={() => onSkip?.()}>
          {questionCardText(lang, 'skipLetAi')}
        </button>
      </div>
    </div>
  )
}

/**
 * A card starts over from its starting values when it is given a different view.
 * Keyed by content, not identity: a parent that re-reads the same block on every
 * render must not wipe what the person is entering.
 */
function keyOfView(view: QuestionSurfaceView): string {
  return JSON.stringify(view)
}

export function AiQuestionCard({
  view,
  status,
  lang,
  answer,
  onSubmit,
  onSkip,
}: AiQuestionCardProps): React.JSX.Element {
  if (status !== 'open') {
    return (
      <ReadOnlyCard lang={lang} content={closedContent(view, status, answer)} status={status} />
    )
  }
  return (
    <OpenCard key={keyOfView(view)} view={view} lang={lang} onSubmit={onSubmit} onSkip={onSkip} />
  )
}
