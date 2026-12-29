import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import type { ProjectId } from '@genoffice/project-store'
import {
  SHARED_LIMITS,
  type SaveSharedResult,
  type SharedKind,
  type SharedRow,
} from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'
import { useI18n } from '../locale'
import { doneText } from './done-text'
import { CURRENCIES, currencyLabel, currencyOf, fieldValue } from './format-value'

type SharedKey = ProjectTabKeys['shared']
export type InvalidField = Extract<SaveSharedResult, { status: 'invalid' }>['field']

const KINDS: readonly { kind: SharedKind; label: SharedKey; invalid: SharedKey }[] = [
  { kind: 'date', label: 'kindDate', invalid: 'invalidDate' },
  { kind: 'time', label: 'kindTime', invalid: 'invalidTime' },
  { kind: 'amount', label: 'kindAmount', invalid: 'invalidAmount' },
  { kind: 'text', label: 'kindText', invalid: 'invalidText' },
]

/** What is wrong with a field, as main judged it */
export function invalidKey(field: InvalidField, kind: SharedKind): SharedKey {
  if (field === 'name') return 'invalidName'
  if (field === 'short') return 'invalidShort'
  if (field === 'currency') return 'invalidCurrency'
  return KINDS.find((each) => each.kind === kind)?.invalid ?? 'invalidText'
}

export interface ValueFieldProps {
  id?: string
  /** when no label element names the field */
  label?: string
  kind: SharedKind
  raw: string
  onRaw: (raw: string) => void
  currency: string
  /** without it the currency is told beside the field and stays as it is */
  onCurrency?: (currency: string) => void
  invalid: InvalidField | null
  /** the id of the sentence about what is wrong */
  describedBy: string
}

/** The field of one kind of value: a date, a time, an amount with its currency, or a line of text */
export function ValueField(props: ValueFieldProps): ReactElement {
  const { kind, currency, invalid, onCurrency } = props
  const tx = useProjectTabText('shared')
  const { lang } = useI18n()
  const known = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]
  return (
    <>
      <input
        id={props.id}
        aria-label={props.label}
        className="project-input"
        data-field="value"
        type={kind === 'date' || kind === 'time' ? kind : 'text'}
        inputMode={kind === 'amount' ? 'numeric' : undefined}
        maxLength={kind === 'text' ? SHARED_LIMITS.textChars : undefined}
        // four digits of a year; without it the field takes six
        max={kind === 'date' ? '9999-12-31' : undefined}
        autoComplete="off"
        value={props.raw}
        aria-invalid={invalid === 'value'}
        aria-describedby={invalid === 'value' ? props.describedBy : undefined}
        onChange={(event) => props.onRaw(event.target.value)}
      />
      {kind === 'amount' && !onCurrency && (
        <span className="project-faint">{currencyLabel(currency, lang)}</span>
      )}
      {kind === 'amount' && onCurrency && (
        <select
          className="project-input project-currency"
          data-field="currency"
          aria-label={tx('currency')}
          value={currency}
          aria-invalid={invalid === 'currency'}
          aria-describedby={invalid === 'currency' ? props.describedBy : undefined}
          onChange={(event) => onCurrency(event.target.value)}
        >
          {known.map((code) => (
            <option key={code} value={code}>
              {currencyLabel(code, lang)}
            </option>
          ))}
        </select>
      )}
    </>
  )
}

export interface SharedEditorProps {
  projectId: ProjectId
  /** the item to change; a new one without it */
  row?: SharedRow
  /** ISO 4217, for a new amount */
  defaultCurrency: string
  aiOn: boolean
  /** done when the editor may go; until then nothing is saved again */
  onSaved: (result: Extract<SaveSharedResult, { status: 'ok' }>) => Promise<void>
  /** takes the item off the list; false when that did not work */
  onRemove?: () => Promise<boolean>
  onClose: () => void
}

const fieldOf = (row: SharedRow | undefined): string => (row ? fieldValue(row.kind, row) : '')

/** Adding or changing one shared item, in its place in the list */
export function SharedEditor(props: SharedEditorProps): ReactElement {
  const { row, projectId, aiOn } = props
  const tx = useProjectTabText('shared')
  const shell = useProjectTabText('shell')
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const [kind, setKind] = useState<SharedKind>(row?.kind ?? 'date')
  const [name, setName] = useState(row?.name ?? '')
  const [raw, setRaw] = useState(fieldOf(row))
  const [currency, setCurrency] = useState(row ? currencyOf(row) : props.defaultCurrency)
  /** null until the person writes one: the item's own goes on only while the value has it in it */
  const [ownShort, setShort] = useState<string | null>(null)
  const kept = row?.short ?? ''
  const short = ownShort ?? (raw.includes(kept) || raw === fieldOf(row) ? kept : '')
  const [ai, setAi] = useState(row?.ai ?? true)
  const [invalid, setInvalid] = useState<InvalidField | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const busy = useRef(false)

  const kindName = tx(KINDS.find((each) => each.kind === kind)!.label)
  const focusField = (field: string): void =>
    form.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()

  useEffect(() => {
    if (row) return focusField('value')
    form.current?.querySelector<HTMLElement>('input[type="radio"]:checked')?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- where typing starts, once
  }, [])
  useEffect(() => {
    if (invalid) focusField(invalid)
  }, [invalid])
  useEffect(() => {
    if (removing) form.current?.querySelector<HTMLElement>('[data-remove-no]')?.focus()
  }, [removing])

  const once = async (action: () => Promise<void>): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setProblem(null)
    try {
      await action()
    } catch {
      setProblem(shell('failed'))
    }
    busy.current = false
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    void once(async () => {
      setInvalid(null)
      const result = await window.projectBundleApi?.saveShared({
        projectId,
        shared: {
          ...(row && { id: row.id }),
          kind,
          name: name.trim() || kindName,
          raw,
          ...(kind === 'amount' && { currency }),
          ...(kind === 'text' && short.trim() && { short: short.trim() }),
          ai,
        },
      })
      if (result?.status === 'ok') await props.onSaved(result)
      else if (result?.status === 'invalid') setInvalid(result.field)
      else setProblem(doneText(shell, result?.status))
    })
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (removing) setRemoving(false)
    else props.onClose()
  }

  const errorId = `${id}-error`
  const error = (field: InvalidField): ReactElement | null =>
    invalid === field ? (
      <p id={errorId} className="project-field-error" role="alert">
        {tx(invalidKey(field, kind))}
      </p>
    ) : null

  return (
    <form
      ref={form}
      className="project-editor"
      noValidate
      aria-label={row ? `${tx('edit')}: ${row.name}` : tx('add')}
      onSubmit={submit}
      onKeyDown={onKeyDown}
    >
      {!row && (
        <fieldset className="project-field">
          <legend>{tx('kind')}</legend>
          <div className="project-kinds">
            {KINDS.map((each) => (
              <label key={each.kind}>
                <input
                  type="radio"
                  name={`${id}-kind`}
                  checked={kind === each.kind}
                  onChange={() => {
                    setKind(each.kind)
                    // a date is no time: what one field held means nothing to the next
                    setRaw('')
                    setInvalid(null)
                  }}
                />
                {tx(each.label)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="project-field">
        <label htmlFor={`${id}-name`}>{tx('name')}</label>
        <div className="project-field-line">
          <input
            id={`${id}-name`}
            className="project-input"
            data-field="name"
            autoComplete="off"
            maxLength={SHARED_LIMITS.nameChars}
            placeholder={kindName}
            value={name}
            aria-invalid={invalid === 'name'}
            aria-describedby={invalid === 'name' ? errorId : undefined}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        {error('name')}
      </div>
      <div className="project-field">
        <label htmlFor={`${id}-value`}>{tx('value')}</label>
        <div className="project-field-line">
          <ValueField
            // a field of another kind is another field
            key={kind}
            id={`${id}-value`}
            kind={kind}
            raw={raw}
            onRaw={setRaw}
            currency={currency}
            onCurrency={setCurrency}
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
              aria-describedby={invalid === 'short' ? errorId : `${id}-short`}
              onChange={(event) => setShort(event.target.value)}
            />
          )}
        </div>
        {kind === 'text' && (
          <p id={`${id}-short`} className="project-field-hint">
            {tx('short')}: {tx('shortHint')}
          </p>
        )}
        {error('value')}
        {error('currency')}
        {error('short')}
      </div>
      {aiOn && (
        <label className="project-switch">
          <input
            type="checkbox"
            role="switch"
            checked={ai && !row?.heldBack}
            disabled={!!row?.heldBack}
            onChange={(event) => setAi(event.target.checked)}
          />
          {tx('sendToAi')}
        </label>
      )}
      {problem && (
        <p className="project-field-error" role="alert">
          {problem}
        </p>
      )}
      {removing ? (
        <div className="project-editor-foot" role="group" aria-label={tx('remove')}>
          <p>{tx('removeAsk')}</p>
          <button
            type="button"
            className="project-button"
            data-remove-no=""
            onClick={() => setRemoving(false)}
          >
            {tx('removeNo')}
          </button>
          <button
            type="button"
            className="project-button is-danger"
            onClick={() =>
              void once(async () => {
                if (!(await props.onRemove?.())) setRemoving(false)
              })
            }
          >
            {tx('removeYes')}
          </button>
        </div>
      ) : (
        <div className="project-editor-foot">
          {props.onRemove && (
            <button type="button" className="project-link" onClick={() => setRemoving(true)}>
              {tx('remove')}
            </button>
          )}
          <span className="project-space" />
          <button type="button" className="project-button" onClick={props.onClose}>
            {tx('cancel')}
          </button>
          <button type="submit" className="project-button is-primary">
            {tx(row ? 'save' : 'saveNew')}
          </button>
        </div>
      )}
    </form>
  )
}
