import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import { SHARED_LIMITS, type SharedRow } from '@genoffice/project-store/bundle-api'
import type { WorkValue } from '@genoffice/project-store/work-api'
import { useProjectTabText } from '../../i18n/project-tab'
import { useI18n } from '../../locale'
import { currencyOf } from '../format-value'
import { ValueField, invalidKey } from '../SharedEditor'
import { rawOf } from './plan-value'
import { useWorkText } from './work-text'

export interface ValueChange {
  raw: string
  short?: string
}

export interface PlanValuesProps {
  values: readonly WorkValue[]
  /** the shared content as it is now, for what an unchanged value is written as */
  shared: readonly SharedRow[]
  /** nothing changes while [Start] is on its way */
  locked: boolean
  /** the id of the value that is being changed */
  editing: string | null
  onEditing: (id: string | null) => void
  /** main could not read the value at `editing` */
  refused: boolean
  onChange: (id: string, change: ValueChange) => Promise<'ok' | 'invalid' | 'failed'>
}

/** The shared content every document of the plan gets: what stays, what is new, what changes */
export function PlanValues(props: PlanValuesProps): ReactElement {
  const { values, shared, editing, onEditing } = props
  const tx = useWorkText()
  const sharedText = useProjectTabText('shared')
  return (
    <section className="project-section" aria-labelledby="work-values">
      <div className="project-section-head">
        <h2 id="work-values">{sharedText('title')}</h2>
        <p>{tx('valuesLead')}</p>
      </div>
      <div className="project-frame">
        <ul className="project-rows" aria-labelledby="work-values">
          {values.map((value) => (
            <li key={value.id} data-row={`value:${value.id}`}>
              <div className="project-shared">
                <span className="project-shared-name">{value.name}</span>
                <span className="project-shared-value">
                  <ValueText value={value} />
                </span>
                <span className="project-shared-end">
                  <button
                    type="button"
                    className="project-link"
                    data-row-main=""
                    aria-expanded={editing === value.id}
                    aria-label={`${sharedText('edit')}: ${value.name}`}
                    onClick={() => {
                      if (!props.locked) onEditing(editing === value.id ? null : value.id)
                    }}
                  >
                    {sharedText('edit')}
                  </button>
                </span>
              </div>
              {value.keptFromAi && <p className="project-shared-note">{tx('valueKept')}</p>}
              {editing === value.id && (
                <ValueEditor
                  value={value}
                  row={shared.find(({ id }) => id === value.sharedId)}
                  refused={props.refused}
                  onChange={(change) => props.onChange(value.id, change)}
                  onClose={() => onEditing(null)}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** A value that stays, one to add, or the current one and what it becomes */
function ValueText({ value: { now, to, short } }: { value: WorkValue }): ReactElement {
  const tx = useWorkText()
  const proposal = useProjectTabText('proposal')
  const sharedText = useProjectTabText('shared')
  const held = <strong dir="auto">{to ?? now}</strong>
  return (
    <>
      {to !== undefined && now === undefined && (
        <span className="project-faint">{tx('valueNew')} </span>
      )}
      {to !== undefined && now !== undefined && (
        <>
          <bdi className="project-faint">{now}</bdi>{' '}
          <span className="work-arrow project-faint" aria-hidden="true">
            →
          </span>{' '}
          <span className="project-said">{proposal('becomes')} </span>
        </>
      )}
      {held}
      {short && <span className="project-faint"> {sharedText('shortForm', { short })}</span>}
    </>
  )
}

interface ValueEditorProps {
  value: WorkValue
  row: SharedRow | undefined
  refused: boolean
  onChange: (change: ValueChange) => Promise<'ok' | 'invalid' | 'failed'>
  onClose: () => void
}

/** Changing one value for these documents, in its place in the list */
function ValueEditor({ value, row, refused, onChange, onClose }: ValueEditorProps): ReactElement {
  const { kind } = value
  const tx = useProjectTabText('shared')
  const shell = useProjectTabText('shell')
  const { lang } = useI18n()
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const [first] = useState(() => rawOf(value, row, lang))
  const [raw, setRaw] = useState(first)
  /** null until the person writes one: the value's own goes on only while the value has it in it */
  const [ownShort, setShort] = useState<string | null>(null)
  const kept = value.short ?? ''
  const short = ownShort ?? (raw.includes(kept) || raw === first ? kept : '')
  const [invalid, setInvalid] = useState<'value' | 'short' | null>(refused ? 'value' : null)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)

  const focusField = (field: string): void =>
    form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
  useEffect(() => focusField(invalid ?? 'value'), [invalid])

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy.current) return
    setFailed(false)
    const said = short.trim()
    if (kind === 'text' && said && said.length < SHARED_LIMITS.shortMinChars) {
      return setInvalid('short')
    }
    if (!refused && raw === first && short === kept) return onClose()
    busy.current = true
    setInvalid(null)
    const result = await onChange({ raw, ...(kind === 'text' && said && { short: said }) })
    if (result === 'invalid') setInvalid('value')
    if (result === 'failed') setFailed(true)
    busy.current = false
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    onClose()
  }

  const errorId = `${id}-error`
  return (
    <form
      ref={form}
      className="project-editor"
      noValidate
      aria-label={`${tx('edit')}: ${value.name}`}
      onSubmit={(event) => void submit(event)}
      onKeyDown={onKeyDown}
    >
      <div className="project-field">
        <label htmlFor={`${id}-value`}>{tx('value')}</label>
        <div className="project-field-line">
          <ValueField
            id={`${id}-value`}
            kind={kind}
            raw={raw}
            onRaw={setRaw}
            currency={currencyOf(value)}
            invalid={invalid}
            describedBy={errorId}
          />
          {kind === 'text' && (
            <input
              className="project-input project-short"
              data-field="short"
              aria-label={tx('short')}
              title={tx('shortHint')}
              placeholder={tx('short')}
              autoComplete="off"
              maxLength={SHARED_LIMITS.shortChars}
              value={short}
              aria-invalid={invalid === 'short'}
              aria-describedby={invalid === 'short' ? errorId : undefined}
              onChange={(event) => setShort(event.target.value)}
            />
          )}
        </div>
        {invalid && (
          <p id={errorId} className="project-field-error" role="alert">
            {tx(invalidKey(invalid, kind))}
          </p>
        )}
      </div>
      {failed && (
        <p className="project-field-error" role="alert">
          {shell('failed')}
        </p>
      )}
      <div className="project-editor-foot">
        <button type="button" className="project-button" onClick={onClose}>
          {tx('cancel')}
        </button>
        <button type="submit" className="project-button">
          {tx('save')}
        </button>
      </div>
    </form>
  )
}
