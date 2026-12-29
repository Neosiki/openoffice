/** What the text dialogs are made of: the card with its OK, tabs, a field with step buttons, a check that can be mixed. */
import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { EMU_PER, UNIT_STEP, formatLength, parseLengthEmu } from '@genoffice/ui/measurement'
import { useI18n } from '../i18n/locale'
import { unitSuffixes, useMeasurementUnit } from '../measurement-unit'
import { useModalDialog } from './modal-dialog'

/**
 * A dialog over the slide. It leaves a text edit under it open (`data-keep-edit`): what it changes is
 * the text selected there. Enter in a field is OK.
 */
export function DialogCard({
  title,
  onClose,
  onOk,
  ok,
  okDisabled = false,
  cancel,
  className = '',
  aside,
  children,
}: {
  title: string
  onClose: () => void
  onOk: () => void
  /** what the main button says; OK when left out */
  ok?: string
  okDisabled?: boolean
  cancel?: string
  className?: string
  /** a button on the other side from OK and Cancel */
  aside?: ReactNode
  children: ReactNode
}) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t } = useI18n()
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || okDisabled || e.nativeEvent.isComposing) return
    if (!(e.target instanceof HTMLInputElement)) return
    e.preventDefault()
    onOk()
  }
  return (
    <div className="modal-backdrop" data-keep-edit="">
      <div
        className={`modal ${className}`}
        {...dialogProps}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        <div className="modal-actions">
          {aside}
          <button onClick={onClose}>{cancel ?? t('ribbonCancel')}</button>
          <button className="primary" disabled={okDisabled} onClick={onOk}>
            {ok ?? t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The tabs of a dialog over the panel of the one picked. */
export function DialogTabs<K extends string>({
  tabs,
  value,
  onPick,
  children,
}: {
  tabs: ReadonlyArray<readonly [value: K, label: string]>
  value: K
  onPick: (value: K) => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <>
      <div
        className="dlg-tabs"
        role="tablist"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
          const next = tabs[tabs.findIndex(([v]) => v === value) + step]
          if (!step || !next) return
          onPick(next[0])
          document.getElementById(`${id}-${next[0]}`)?.focus()
        }}
      >
        {tabs.map(([v, label]) => (
          <button
            key={v}
            id={`${id}-${v}`}
            role="tab"
            aria-selected={v === value}
            aria-controls={`${id}-panel`}
            tabIndex={v === value ? 0 : -1}
            onClick={() => onPick(v)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${value}`}>
        {children}
      </div>
    </>
  )
}

/** A value typed as text, or stepped with the arrow keys and the buttons at its end. */
export function StepField({
  label,
  value,
  onChange,
  step,
  disabled,
  invalid,
  autoFocus,
  bare,
}: {
  label: string
  value: string
  onChange: (text: string) => void
  /** the text one step up or down; null at the end of the range */
  step: (dir: 1 | -1) => string | null
  disabled?: boolean
  invalid?: boolean
  autoFocus?: boolean
  /** the text beside the field says what it is: no label is drawn over it */
  bare?: boolean
}) {
  const go = (dir: 1 | -1) => {
    const next = step(dir)
    if (next !== null) onChange(next)
  }
  return (
    <label>
      {!bare && label}
      <span className={`dlg-step${disabled ? ' disabled' : ''}${invalid ? ' invalid' : ''}`}>
        <input
          type="text"
          inputMode="decimal"
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-label={bare ? label : undefined}
          aria-invalid={invalid || undefined}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
            if (!dir) return
            e.preventDefault()
            go(dir)
          }}
        />
        {([1, -1] as const).map((dir) => (
          // the field keeps the focus, and the keyboard has the arrow keys
          <button
            key={dir}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => go(dir)}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
              <path
                d={dir > 0 ? 'M5.5 14.75 12 8.25l6.5 6.5' : 'M5.5 9.25 12 15.75l6.5-6.5'}
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ))}
      </span>
    </label>
  )
}

/** A check box; null while what is picked has both. */
export function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean | null
  onChange: (on: boolean) => void
}) {
  return (
    <label className="dlg-check">
      <input
        type="checkbox"
        checked={checked === true}
        ref={(el) => {
          if (el) el.indeterminate = checked === null
        }}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

/** The number in `text` moved by `by` within the range, a blank or unreadable one counting from `from`. */
export function stepNumber(
  text: string,
  by: number,
  { min = -Infinity, max = Infinity, from = 0 } = {},
): string | null {
  const now = parseFloat(text.replace(',', '.'))
  const next = Math.round(((Number.isFinite(now) ? now : from) + by) * 100) / 100
  return next < min || next > max ? null : String(next)
}

const TWIPS_PER_EMU = 1 / 635

/** Lengths as they are typed and stepped in the unit of the window; EMU is what a file holds. */
export function useLengths() {
  const { t } = useI18n()
  const unit = useMeasurementUnit()
  const suffixes = unitSuffixes(t)
  const show = (emu: number | null) =>
    emu === null ? '' : formatLength(emu * TWIPS_PER_EMU, unit, suffixes[unit])
  const parse = (text: string) => parseLengthEmu(text, unit, suffixes)
  const step = (text: string, dir: 1 | -1) => {
    const next = (parse(text) ?? 0) + dir * UNIT_STEP[unit] * EMU_PER[unit]
    return next < 0 ? null : show(next)
  }
  return { show, parse, step }
}
