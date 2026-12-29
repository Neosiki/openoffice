/**
 * A blank cell that gets content takes over the format of its row or column.
 *
 * Univer shows the font and the fill of the line through the cell, but not its
 * number format, and the file has no such thing: a cell that is written there
 * without a format has the default one. So the format is written with the
 * content, as Excel does.
 */
import {
  isICellData,
  IUniverInstanceService,
  type ICellData,
  type ICommand,
  type IRange,
  type IStyleData,
  type Nullable,
  type Styles,
  type Worksheet,
} from '@univerjs/core'
import {
  getSheetCommandTarget,
  SetRangeValuesCommand,
  SheetsSelectionsService,
} from '@univerjs/sheets'

import { journalSuppression, type UniverRuntime } from './univer-state'

type Cells = Record<number, Record<number, ICellData>>

interface ValuesParams {
  readonly unitId?: string
  readonly subUnitId?: string
  readonly range?: IRange
  readonly value?: ICellData | ICellData[][] | Cells
}

const hasContent = (cell: Nullable<ICellData>): boolean =>
  (cell?.v ?? cell?.f ?? cell?.si ?? cell?.p ?? '') !== ''

/** The cells with the formats they take over; null: none does. */
export function withLineFormats(
  sheet: Worksheet,
  styles: Styles,
  value: NonNullable<ValuesParams['value']>,
  ranges: readonly IRange[],
): Cells | null {
  let changed = false
  const cells: Cells = {}
  const put = (row: number, column: number, cell: Nullable<ICellData>): void => {
    if (cell === undefined) return
    const line = (cells[row] ??= {})
    line[column] = cell as ICellData
    if (!hasContent(cell) || sheet.getCellRaw(row, column)?.s) return
    const format = sheet.getRowStyle(row) || sheet.getColumnStyle(column)
    if (!format) return
    const styleOf = (style: Nullable<IStyleData | string>): Nullable<IStyleData> =>
      typeof style === 'string' ? styles.get(style) : style
    changed = true
    line[column] = { ...cell, s: { ...styleOf(format), ...styleOf(cell?.s) } }
  }
  if (!Array.isArray(value) && !isICellData(value)) {
    for (const [row, line] of Object.entries(value as Cells)) {
      for (const [column, cell] of Object.entries(line ?? {}))
        put(Number(row), Number(column), cell)
    }
    return changed ? cells : null
  }
  for (const { startRow, endRow, startColumn, endColumn } of ranges) {
    for (let row = startRow; row <= endRow; row += 1) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        const cell = Array.isArray(value) ? value[row - startRow]?.[column - startColumn] : value
        put(row, column, cell)
      }
    }
  }
  return changed ? cells : null
}

export function installLineFormats(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const command = SetRangeValuesCommand as ICommand<ValuesParams>
  const original = command.handler
  const formatted = (params: ValuesParams): ValuesParams => {
    const target = getSheetCommandTarget(injector.get(IUniverInstanceService), params)
    if (!target || !params.value) return params
    const selected = injector.get(SheetsSelectionsService).getCurrentSelections()
    const ranges = params.range ? [params.range] : selected.map(({ range }) => range)
    const styles = target.workbook.getStyles()
    const value = withLineFormats(target.worksheet, styles, params.value, ranges)
    return value ? { ...params, value } : params
  }
  const handler: typeof original = (accessor, params, options) =>
    // What the app installs from the file comes with its formats.
    original(accessor, params && !journalSuppression.active ? formatted(params) : params, options)
  Object.assign(command, { handler })
  return {
    dispose: () => {
      Object.assign(command, { handler: original })
    },
  }
}
