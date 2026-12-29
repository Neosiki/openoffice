/** Cells and formulas for the tests of the app's own calculation, and what Excel made of them. */
import { readFileSync } from 'node:fs'
import { CellValueType, type ICellData } from '@univerjs/core'

import { parseAddress } from '@genoffice/xlsx-gateway/domain/cell-address'
import {
  Findings,
  type CellRows,
  type SheetView,
  type WorkbookView,
} from '../src/renderer/formula-areas'
import { compileFormula, type Evaluate } from '../src/renderer/formula-compile'
import { parseFormula } from '../src/renderer/formula-parse'
import { isError, UNSURE } from '../src/renderer/formula-scalars'

export type Plain = string | number | boolean | null

/** One JSON value a line, written down from Excel. */
export function fromExcel<Case>(name: string): Case[] {
  const text = readFileSync(new URL(`./data/${name}.jsonl`, import.meta.url), 'utf8')
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Case)
}

export function cellOf(value: Plain | undefined): ICellData | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'boolean') return { v: value ? 1 : 0, t: CellValueType.BOOLEAN }
  return { v: value, t: typeof value === 'number' ? CellValueType.NUMBER : CellValueType.STRING }
}

/** Cells by address, or line by line from A1 on. */
export function rowsOf(
  cells: Readonly<Record<string, ICellData | Plain>> | readonly (readonly Plain[])[],
): CellRows {
  const rows: CellRows = {}
  const put = (row: number, column: number, cell: ICellData | undefined): void => {
    if (cell) (rows[row] ??= {})[column] = cell
  }
  if (Array.isArray(cells)) {
    ;(cells as readonly (readonly Plain[])[]).forEach((line, row) =>
      line.forEach((value, column) => put(row, column, cellOf(value))),
    )
  } else {
    for (const [address, value] of Object.entries(cells)) {
      const { row, column } = parseAddress(address)
      put(row, column, typeof value === 'object' && value ? (value as ICellData) : cellOf(value))
    }
  }
  return rows
}

export interface Workbook {
  readonly rows: CellRows
  readonly sheet: SheetView
  readonly view: WorkbookView
}

export function workbookOf(rows: CellRows, more: Partial<WorkbookView> = {}): Workbook {
  const lastRow = Math.max(0, ...Object.keys(rows).map(Number))
  const lastColumn = Math.max(
    0,
    ...Object.values(rows).flatMap((cells) => Object.keys(cells ?? {}).map(Number)),
  )
  const sheet: SheetView = { id: 'data', rows, lastRow, lastColumn }
  const view: WorkbookView = {
    sheet: (name) => (name.toLowerCase() === 'data' ? sheet : undefined),
    names: new Map(),
    date1904: false,
    now: () => 46_000.25,
    hidden: () => () => 0,
    isSubtotal: () => () => false,
    ...more,
  }
  return { rows, sheet, view }
}

/** The formula as the app calculates it in the rows it was filled into; null: it does not. */
export function compiled(
  { sheet, view }: Workbook,
  text: string,
  host: { readonly firstRow: number; readonly lastRow: number; readonly column?: number },
  spills = true,
): Evaluate | null {
  const node = parseFormula(text)
  const place = { sheet, column: 20, ...host }
  return node && compileFormula(node, place, view, new Findings(false), spills)
}

export const NOT_KNOWN = 'left to the engine'

/** What the app makes of a formula in one cell. */
export function resultOf(
  workbook: Workbook,
  text: string,
  { row = 0, column = 20, spills = true } = {},
): Plain {
  const evaluate = compiled(workbook, text, { firstRow: row, lastRow: row, column }, spills)
  if (!evaluate) return NOT_KNOWN
  try {
    const value = evaluate(row)
    return isError(value) ? value.code : value
  } catch (error) {
    if (error !== UNSURE) throw error
    return NOT_KNOWN
  }
}

/** Whether two results are the same as far as Excel shows them. */
export const isAlike = (a: Plain, b: Plain): boolean =>
  a === b ||
  (typeof a === 'number' &&
    typeof b === 'number' &&
    Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-14)
