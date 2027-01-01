import { useEffect, useState } from 'react'
import type { Lang } from '@genoffice/i18n'
import { Sheet } from '../components/Sheet'
import { Button, Stepper, StickyActions } from '../ds'
import { translateMobile } from '../i18n'
import { translateHwpTable } from '../i18n/hwpTable'
import { SPLIT_MAX, SPLIT_MIN } from './hwpTableModel'
import './HwpTableSheet.css'

export interface TableSize {
  readonly rows: number
  readonly cols: number
}

export interface HwpInsertTableSheetProps {
  readonly open: boolean
  readonly lang: Lang
  readonly onClose: () => void
  readonly onInsert: (size: TableSize) => void
}

const STORAGE_KEY = 'ieum.mobile.hwpNewTable'
const FIRST_SIZE: TableSize = { rows: 3, cols: 3 }

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && Number(value) >= SPLIT_MIN && Number(value) <= SPLIT_MAX

/** The size of the last table put in, which the next one starts from. */
function lastSize(): TableSize {
  try {
    const [rows, cols] = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown[]
    return isCount(rows) && isCount(cols) ? { rows, cols } : FIRST_SIZE
  } catch {
    return FIRST_SIZE
  }
}

function rememberSize({ rows, cols }: TableSize): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([rows, cols]))
  } catch {
    // storage full or unavailable: the next table starts from the first size
  }
}

const PICTURE = { width: 200, height: 104 }
/** Lines closer than this would run into one another. */
const LINE_GAP = 4

/** The table as it will be divided; of a very large one as many lines as can be told apart. */
function TablePicture({ rows, cols }: TableSize) {
  const { width, height } = PICTURE
  const lines = (length: number, count: number) => {
    const shown = Math.min(count, Math.floor(length / LINE_GAP))
    return Array.from({ length: shown - 1 }, (_, i) => Math.round((length * (i + 1)) / shown) + 0.5)
  }
  const d = [
    `M.5 .5H${width - 0.5}V${height - 0.5}H.5Z`,
    ...lines(height, rows).map((y) => `M.5 ${y}H${width - 0.5}`),
    ...lines(width, cols).map((x) => `M${x} .5V${height - 0.5}`),
  ].join('')
  return (
    <div className="mobile-hwp-new-table" aria-hidden="true">
      <svg width={width} height={height}>
        <path d={d} data-testid="hwp-insert-table-picture" />
      </svg>
    </div>
  )
}

/** Modal bottom sheet that asks for the rows and columns of a new table. */
export function HwpInsertTableSheet({ open, lang, onClose, onInsert }: HwpInsertTableSheetProps) {
  const [size, setSize] = useState(FIRST_SIZE)
  const { rows, cols } = size
  useEffect(() => {
    if (open) setSize(lastSize())
  }, [open])

  const t = (key: Parameters<typeof translateHwpTable>[1]) => translateHwpTable(lang, key)
  const title = translateMobile(lang, 'insertTable')

  return (
    <Sheet
      open={open}
      title={title}
      closeLabel={t('close')}
      onClose={onClose}
      initialDetent="auto"
      testId="hwp-insert-table-sheet"
    >
      <div className="mobile-hwp-split-sheet">
        <TablePicture rows={rows} cols={cols} />
        <div className="mobile-hwp-split-row">
          <span className="mobile-hwp-split-label">{t('splitRows')}</span>
          <Stepper
            label={t('splitRows')}
            value={rows}
            min={SPLIT_MIN}
            max={SPLIT_MAX}
            onChange={(next) => setSize({ rows: next, cols })}
            decreaseLabel={t('splitRowsDec')}
            increaseLabel={t('splitRowsInc')}
            decreaseTestId="hwp-insert-table-rows-dec"
            increaseTestId="hwp-insert-table-rows-inc"
          />
        </div>
        <div className="mobile-hwp-split-row">
          <span className="mobile-hwp-split-label">{t('splitCols')}</span>
          <Stepper
            label={t('splitCols')}
            value={cols}
            min={SPLIT_MIN}
            max={SPLIT_MAX}
            onChange={(next) => setSize({ rows, cols: next })}
            decreaseLabel={t('splitColsDec')}
            increaseLabel={t('splitColsInc')}
            decreaseTestId="hwp-insert-table-cols-dec"
            increaseTestId="hwp-insert-table-cols-inc"
          />
        </div>
        <StickyActions>
          <Button variant="secondary" wide onClick={onClose} data-testid="hwp-insert-table-cancel">
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            wide
            onClick={() => {
              rememberSize(size)
              onClose()
              onInsert(size)
            }}
            data-testid="hwp-insert-table-apply"
          >
            {title}
          </Button>
        </StickyActions>
      </div>
    </Sheet>
  )
}
