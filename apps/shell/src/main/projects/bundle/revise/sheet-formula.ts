/**
 * Formulas of a workbook whose rows move: what they say afterwards, and the ranges that take
 * new rows in although those stand at their edge.
 */
import {
  shiftFormulaRefs,
  splitFormulaForRewrite,
} from '@genoffice/xlsx-gateway/domain/formula-shift'
import { parseCell, type CellPosition } from '../files/sheet-refs'
import { reachesOutOfWorkbook } from './formula-outside'

/** Rows put in below row `after`, or `count` rows taken out from row `after + 1` on */
export interface RowMove {
  sheet: string
  kind: 'insert' | 'delete'
  after: number
  count: number
}

/** New rows that hold something in these columns */
export interface NewRows {
  sheet: string
  after: number
  count: number
  columns: ReadonlySet<number>
}

/** A cell or a range as a formula names it: `'My sheet'!$B$2:C9` */
const REFERENCE =
  /(?<![\p{L}\p{N}_.\\$!:\]])(?:(?:'((?:[^']|'')+)'|([\p{L}\p{N}_.]+))!)?(\$?[A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?[A-Za-z]{1,3})(\$?)(\d{1,7}))?(?![\p{L}\p{N}_.\\(!])/gu

interface Reference {
  /** undefined: the sheet the formula is on */
  sheet?: string
  from: CellPosition
  to: CellPosition
  /** `$` before the last row: it stays when the formula is filled down */
  isEndFixed: boolean
}

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Leaves what stands in quotes, and the columns of tables, as they are */
const outsideTexts = (formula: string, change: (part: string) => string): string =>
  splitFormulaForRewrite(formula)
    .map((part, n) => (n % 2 === 1 ? part : change(part)))
    .join('')

/** `write` gives a range other first and last rows; null leaves it */
function withRanges(
  formula: string,
  write: (reference: Reference, isRange: boolean) => { first: number; last: number } | null,
): string {
  return outsideTexts(formula, (part) =>
    part.replace(
      REFERENCE,
      (all: string, quoted, bare, column, fixed, row, endColumn, endFixed, endRow) => {
        const from = parseCell(`${column}${row}`.toUpperCase())
        const to = endColumn ? parseCell(`${endColumn}${endRow}`.toUpperCase()) : from
        if (!from || !to) return all
        const sheet = quoted?.replaceAll("''", "'") ?? bare
        const reference = {
          ...(sheet !== undefined && { sheet }),
          from,
          to,
          isEndFixed: endFixed === '$',
        }
        const rows = write(reference, Boolean(endColumn))
        if (!rows) return all
        const start = all.slice(
          0,
          all.length - `${column}${fixed}${row}:${endColumn}${endFixed}${endRow}`.length,
        )
        return `${start}${column}${fixed}${rows.first}:${endColumn}${endFixed}${rows.last}`
      },
    ),
  )
}

/** Whether a formula on the sheet `own` reads a cell of `sheet`, by itself or in a range */
export function readsCell(
  formula: string,
  own: string,
  sheet: string,
  { row, column }: CellPosition,
): boolean {
  let found = false
  withRanges(formula, ({ sheet: named, from, to }) => {
    found ||=
      isSame(named ?? own, sheet) &&
      Math.min(from.row, to.row) <= row &&
      Math.max(from.row, to.row) >= row &&
      Math.min(from.column, to.column) <= column &&
      Math.max(from.column, to.column) >= column
    return null
  })
  return found
}

export const namesCells = (formula: string): boolean => {
  let found = false
  withRanges(formula, ({ sheet }) => {
    found ||= sheet === undefined
    return null
  })
  return found
}

/** After the rows of a sheet moved. `own`: the sheet the formula is on */
export function moved(
  formula: string,
  own: string,
  { sheet, kind, after, count }: RowMove,
): string {
  if (!isSame(own, sheet) && !formula.includes('!')) return formula
  const op = {
    op: `${kind}_rows` as 'insert_rows' | 'delete_rows',
    sheetId: '',
    row: after + 1,
    count,
  }
  return shiftFormulaRefs(formula, op, isSame(own, sheet), sheet).formula
}

/**
 * A sum over the rows above takes in the ones put in right below them, as the program does it
 * when a person types there. `side`: which edge of a range the new rows stand at. `ownRow`: the
 * row of the formula; a running total ends in its own row and stays as it is.
 */
export function grown(
  formula: string,
  own: { sheet: string; row: number },
  { sheet, after, count, columns }: NewRows,
  side: 'end' | 'start',
): string {
  const isOwn = isSame(own.sheet, sheet)
  return withRanges(formula, ({ sheet: named, from, to, isEndFixed }, isRange) => {
    const isHere = named === undefined ? isOwn : isSame(named, sheet)
    // cells side by side, such as the headings a formula looks through, are no list
    const isList = from.row < to.row || (from.row === to.row && from.column === to.column)
    if (!isRange || !isHere || !isList) return null
    let isFilled = false
    for (const column of columns) isFilled ||= column >= from.column && column <= to.column
    if (!isFilled) return null
    if (side === 'end') {
      if (to.row !== after || (isOwn && own.row === to.row && !isEndFixed)) return null
      return { first: from.row, last: to.row + count }
    }
    return from.row === after + count + 1 ? { first: after + 1, last: to.row } : null
  })
}

const ROW_OF_ITS_OWN = /\{row\}/gi

export const namesItsRow = (formula: string): boolean => /\{row\}/i.test(formula)

export const inRow = (formula: string, row: number): string =>
  outsideTexts(formula, (part) => part.replace(ROW_OF_ITS_OWN, String(row)))

/** What an AI may not write as a formula, whatever the cell */
export function formulaProblem(formula: string): string | null {
  if (formula.length > 8000) return 'The formula is too long.'
  if (/[\u0000-\u001f]/.test(formula)) return 'The formula holds a control character.' // eslint-disable-line no-control-regex
  if (!/\S/.test(formula)) return 'There is nothing after the `=`.'
  if (!reachesOutOfWorkbook(formula)) return null
  return 'A formula works with the cells of this workbook only: no links, no other files, no web functions, no INDIRECT. Name cells by their addresses (C2:C9), not by the columns of a table.'
}
