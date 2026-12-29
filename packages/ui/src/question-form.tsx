/**
 * The inputs of a question surface without a frame: what they hold (`useQuestionForm`)
 * and how they are drawn (`QuestionFields`). The question card puts its own buttons
 * under them, and so does a screen that asks the same questions in another place.
 */
import React, { useId, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import type {
  ChoicePickerInput,
  QuestionAnswerValue,
  QuestionCardAnswer,
  QuestionInput,
  QuestionSurfaceView,
  SliderInput,
  TextFieldInput,
} from '@genoffice/agent-core'
import { questionCardText } from './strings-question-card'
import './ai-question-card.css'

function isEmptyAnswer(value: QuestionAnswerValue | undefined): boolean {
  if (value === undefined) return true
  if (Array.isArray(value)) return value.length === 0
  return typeof value === 'string' && !value.trim()
}

interface FormState {
  readonly values: Readonly<Record<string, QuestionAnswerValue>>
  /** ChoicePicker ids left to the AI. */
  readonly decided: ReadonlySet<string>
}

function initialState(view: QuestionSurfaceView): FormState {
  const values: Record<string, QuestionAnswerValue> = {}
  for (const input of view.inputs) values[input.id] = input.initial
  return { values, decided: new Set() }
}

/** Numbers only: an optional minus, digits and one decimal point. */
const NUMBER_TEXT = /^-?\d*(?:\.\d*)?$/

/** a number field holding only a sign or a point has no number in it yet */
const NUMBER_UNFINISHED = /^-?\.?$/

/** the value an input sends: a number field's unfinished entry counts as empty */
function settledValue(
  input: QuestionInput,
  value: QuestionAnswerValue | undefined,
): QuestionAnswerValue | undefined {
  if (input.kind === 'TextField' && input.variant === 'number' && typeof value === 'string') {
    return NUMBER_UNFINISHED.test(value.trim()) ? '' : value
  }
  return value
}

function FieldLabel({
  id,
  input,
  lang,
  blanks,
}: {
  readonly id: string
  readonly input: QuestionInput
  readonly lang: Lang
  readonly blanks: boolean
}): React.JSX.Element {
  return (
    <div className="ai-qcard-label" id={id}>
      <span dir="auto">{input.label}</span>
      {input.required && !blanks && (
        <span className="ai-qcard-req">{questionCardText(lang, 'requiredMark')}</span>
      )}
    </div>
  )
}

function ChoicePickerField({
  input,
  labelId,
  lang,
  value,
  decided,
  onPick,
  onDecide,
}: {
  readonly input: ChoicePickerInput
  readonly labelId: string
  readonly lang: Lang
  readonly value: readonly string[]
  readonly decided: boolean
  readonly onPick: (optionValue: string) => void
  /** without it there is no "decide for me" */
  readonly onDecide?: (() => void) | undefined
}): React.JSX.Element {
  const single = input.variant === 'mutuallyExclusive'
  const role = single ? 'radio' : 'checkbox'
  return (
    <div
      className="ai-qcard-options"
      role={single ? 'radiogroup' : 'group'}
      aria-labelledby={input.accessibilityLabel ? undefined : labelId}
      aria-label={input.accessibilityLabel}
    >
      {input.options.map((opt) => {
        const selected = !decided && value.includes(opt.value)
        return (
          <button
            key={opt.value}
            type="button"
            role={role}
            aria-checked={selected}
            className={`ai-qcard-opt${selected ? ' ai-qcard-opt-selected' : ''}`}
            dir="auto"
            onClick={() => onPick(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
      {onDecide && (
        <button
          type="button"
          role={role}
          aria-checked={decided}
          data-decide-for-me=""
          className={`ai-qcard-opt ai-qcard-opt-decide${decided ? ' ai-qcard-opt-selected' : ''}`}
          onClick={onDecide}
        >
          {questionCardText(lang, 'decideForMe')}
        </button>
      )}
    </div>
  )
}

function TextFieldControl({
  input,
  labelId,
  value,
  onChange,
}: {
  readonly input: TextFieldInput
  readonly labelId: string
  readonly value: string
  readonly onChange: (text: string) => void
}): React.JSX.Element {
  const shared = {
    className: 'ai-qcard-input',
    dir: 'auto' as const,
    value,
    placeholder: input.placeholder,
    'aria-labelledby': input.accessibilityLabel ? undefined : labelId,
    'aria-label': input.accessibilityLabel,
  }
  if (input.variant === 'longText') {
    return <textarea {...shared} rows={3} onChange={(e) => onChange(e.target.value)} />
  }
  const number = input.variant === 'number'
  return (
    <input
      {...shared}
      type="text"
      inputMode={number ? 'decimal' : undefined}
      onChange={(e) => {
        const next = e.target.value
        if (number && !NUMBER_TEXT.test(next)) return
        onChange(next)
      }}
    />
  )
}

function SliderControl({
  input,
  labelId,
  value,
  onChange,
}: {
  readonly input: SliderInput
  readonly labelId: string
  readonly value: number
  readonly onChange: (n: number) => void
}): React.JSX.Element {
  // A2UI `steps` is the number of divisions; without it the slider is continuous
  const step = input.steps ? (input.max - input.min) / input.steps : 'any'
  return (
    <div className="ai-qcard-slider">
      <input
        type="range"
        min={input.min}
        max={input.max}
        step={step}
        value={value}
        aria-labelledby={input.accessibilityLabel ? undefined : labelId}
        aria-label={input.accessibilityLabel}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n)) onChange(n)
        }}
      />
      <output className="ai-qcard-slider-value" dir="auto">
        {String(value)}
      </output>
    </div>
  )
}

type QuestionSubmission = Extract<QuestionCardAnswer, { kind: 'submit' }>

export interface QuestionForm {
  readonly state: FormState
  /** Every question may stay without an answer, and none is left to the AI */
  readonly blanks: boolean
  readonly setValue: (id: string, value: QuestionAnswerValue) => void
  readonly pick: (input: ChoicePickerInput, optionValue: string) => void
  readonly decide: (input: ChoicePickerInput) => void
  /** Nothing that must be answered is still open */
  readonly isComplete: boolean
  /** The answers as they are now */
  readonly submission: () => QuestionSubmission
}

/** What the person has entered for one view. It starts over with another mount only */
export function useQuestionForm(view: QuestionSurfaceView, blanks = false): QuestionForm {
  const [state, setState] = useState<FormState>(() => initialState(view))

  const setValue = (id: string, value: QuestionAnswerValue) =>
    setState((prev) => ({ ...prev, values: { ...prev.values, [id]: value } }))

  const pick = (input: ChoicePickerInput, optionValue: string) =>
    setState((prev) => {
      const current = prev.decided.has(input.id) ? [] : (prev.values[input.id] as readonly string[])
      let next: string[]
      if (input.variant === 'mutuallyExclusive') {
        // pressed again, the choice is taken back: nothing else empties the answer there
        next = blanks && current.includes(optionValue) ? [] : [optionValue]
      } else if (current.includes(optionValue)) next = current.filter((v) => v !== optionValue)
      else next = [...current, optionValue]
      const decided = new Set(prev.decided)
      decided.delete(input.id)
      return { values: { ...prev.values, [input.id]: next }, decided }
    })

  const decide = (input: ChoicePickerInput) =>
    setState((prev) => {
      const decided = new Set(prev.decided)
      // a single-choice group keeps its choice like a radio; a multi-choice group toggles
      if (decided.has(input.id) && input.variant === 'multipleSelection') decided.delete(input.id)
      else decided.add(input.id)
      return { values: { ...prev.values, [input.id]: [] }, decided }
    })

  const isComplete = view.inputs.every(
    (input) =>
      blanks ||
      !input.required ||
      state.decided.has(input.id) ||
      !isEmptyAnswer(settledValue(input, state.values[input.id])),
  )

  const submission = (): QuestionSubmission => {
    const answers: Record<string, QuestionAnswerValue> = {}
    const decideForMe: string[] = []
    for (const input of view.inputs) {
      if (state.decided.has(input.id)) decideForMe.push(input.id)
      else answers[input.id] = settledValue(input, state.values[input.id]) ?? input.initial
    }
    return { kind: 'submit', answers, decideForMe }
  }

  return { state, blanks, setValue, pick, decide, isComplete, submission }
}

/** The questions of a view, top to bottom */
export function QuestionFields({
  view,
  lang,
  form,
}: {
  readonly view: QuestionSurfaceView
  readonly lang: Lang
  readonly form: QuestionForm
}): React.JSX.Element {
  const { state, blanks, setValue, pick, decide } = form
  const baseId = useId()
  return (
    <>
      {view.inputs.map((input, index) => {
        const labelId = `${baseId}-q${index}`
        const value = state.values[input.id] ?? input.initial
        return (
          <div
            className="ai-qcard-field"
            key={input.id}
            data-input-id={input.id}
            data-kind={input.kind}
          >
            {input.kind !== 'CheckBox' && (
              <FieldLabel id={labelId} input={input} lang={lang} blanks={blanks} />
            )}
            {input.description && (
              <span className="ai-qcard-field-desc" dir="auto">
                {input.description}
              </span>
            )}
            {input.kind === 'ChoicePicker' && (
              <ChoicePickerField
                input={input}
                labelId={labelId}
                lang={lang}
                value={Array.isArray(value) ? value : []}
                decided={state.decided.has(input.id)}
                onPick={(v) => pick(input, v)}
                onDecide={blanks ? undefined : () => decide(input)}
              />
            )}
            {input.kind === 'CheckBox' && (
              <label className="ai-qcard-check">
                <input
                  type="checkbox"
                  checked={value === true}
                  aria-label={input.accessibilityLabel}
                  onChange={(e) => setValue(input.id, e.target.checked)}
                />
                <span dir="auto">{input.label}</span>
              </label>
            )}
            {input.kind === 'TextField' && (
              <TextFieldControl
                input={input}
                labelId={labelId}
                value={typeof value === 'string' ? value : ''}
                onChange={(text) => setValue(input.id, text)}
              />
            )}
            {input.kind === 'Slider' && (
              <SliderControl
                input={input}
                labelId={labelId}
                value={typeof value === 'number' ? value : input.initial}
                onChange={(n) => setValue(input.id, n)}
              />
            )}
          </div>
        )
      })}
    </>
  )
}
