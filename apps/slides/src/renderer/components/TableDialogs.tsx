/** Split Cells… and Custom Margins… of the Table Layout tab. */
import { useState } from 'react'
import { useI18n } from '../i18n/locale'
import type { CellMargins } from '../table-commands'
import { DialogCard, StepField, stepNumber, useLengths } from './dialog-parts'

/** PowerPoint's limit for a table */
const MAX_LINES = 75
const MARGIN_SIDES = [
  ['l', 'paneInsetL'],
  ['r', 'paneInsetR'],
  ['t', 'paneInsetT'],
  ['b', 'paneInsetB'],
] as const

const countIn = (text: string): number | null => {
  const n = Number(text.trim() || NaN)
  return Number.isInteger(n) && n >= 1 && n <= MAX_LINES ? n : null
}

/** How many columns and rows each cell picked becomes */
export function SplitCellsDialog({
  onApply,
  onClose,
}: {
  onApply: (cols: number, rows: number) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [cols, setCols] = useState('2')
  const [rows, setRows] = useState('1')
  const [c, r] = [countIn(cols), countIn(rows)]
  const field = (label: string, value: string, set: (text: string) => void, first: boolean) => (
    <StepField
      label={label}
      value={value}
      autoFocus={first}
      invalid={countIn(value) === null}
      onChange={set}
      step={(dir) => stepNumber(value, dir, { min: 1, max: MAX_LINES, from: 1 })}
    />
  )
  return (
    <DialogCard
      title={t('ribbonTblSplitCells')}
      onClose={onClose}
      okDisabled={c === null || r === null || (c === 1 && r === 1)}
      onOk={() => c !== null && r !== null && onApply(c, r)}
    >
      <div className="dlg-two-col">
        {field(t('ribbonTableColsLabel'), cols, setCols, true)}
        {field(t('ribbonTableRowsLabel'), rows, setRows, false)}
      </div>
    </DialogCard>
  )
}

/** The four margins of the cells picked; one left blank, where they differ, stays as each cell has it */
export function CellMarginsDialog({
  initial,
  onApply,
  onClose,
}: {
  initial: Record<keyof CellMargins, number | null>
  onApply: (margins: Partial<CellMargins>) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { show, parse, step } = useLengths()
  const [text, setText] = useState(() => ({
    l: show(initial.l),
    r: show(initial.r),
    t: show(initial.t),
    b: show(initial.b),
  }))
  // a field left as it opened keeps what the file says, not what its rounded text would come to
  const entered = MARGIN_SIDES.filter(([k]) => text[k] !== show(initial[k]) && text[k].trim()).map(
    ([k]) => [k, parse(text[k])] as const,
  )
  const bad = entered.filter(([, emu]) => emu === null || emu < 0).map(([k]) => k)
  return (
    <DialogCard
      title={t('ribbonCellMargins')}
      onClose={onClose}
      okDisabled={bad.length > 0}
      onOk={() => (entered.length ? onApply(Object.fromEntries(entered)) : onClose())}
    >
      {[0, 2].map((from) => (
        <div key={from} className="dlg-two-col">
          {MARGIN_SIDES.slice(from, from + 2).map(([k, label]) => (
            <StepField
              key={k}
              label={t(label)}
              value={text[k]}
              autoFocus={k === 'l'}
              invalid={bad.includes(k)}
              onChange={(value) => setText((was) => ({ ...was, [k]: value }))}
              step={(dir) => step(text[k], dir)}
            />
          ))}
        </div>
      ))}
    </DialogCard>
  )
}
