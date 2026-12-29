/**
 * One format for a great many cells.
 *
 * Most cells of a sheet share a few styles. What the format makes of a style is
 * asked of Univer once, and every cell that has it gets the answer.
 */
import {
  ObjectMatrix,
  Tools,
  type IAccessor,
  type ICellData,
  type IStyleData,
  type Styles,
  type Worksheet,
} from '@univerjs/core'
import { SetRangeValuesMutation } from '@univerjs/sheets'

import type { CellSpan } from './formula-runs'

export type Rows = Record<number, Record<number, ICellData> | undefined>
export type StyleRef = string | IStyleData | undefined

/** There was no cell. */
export const NO_CELL = null

export interface Stretch<T> {
  readonly column: number
  readonly row: number
  count: number
  readonly what: T
}

/** What stood in cells that are gone over row by row. */
export class Stretches<T> {
  readonly all: Stretch<T>[] = []
  private readonly last = new Map<number, Stretch<T>>()

  add(row: number, column: number, what: T): void {
    const last = this.last.get(column)
    if (last && last.what === what && last.row + last.count === row) {
      last.count += 1
      return
    }
    const next = { column, row, count: 1, what }
    this.all.push(next)
    this.last.set(column, next)
  }
}

/** A style after `given` was set on top of it, as Univer's own mutation makes it. */
function restyled(styles: Styles, cell: ICellData, given: IStyleData | null): ICellData {
  const cells = new ObjectMatrix<ICellData>({ 0: { 0: cell } })
  const sheet = { getCellMatrix: () => cells }
  const workbook = { getStyles: () => styles, getSheetBySheetId: () => sheet }
  const accessor = { get: () => ({ getUnit: () => workbook }) }
  void SetRangeValuesMutation.handler(accessor as unknown as IAccessor, {
    unitId: '',
    subUnitId: '',
    cellValue: { 0: { 0: { s: given } } },
  })
  return cells.getValue(0, 0) ?? {}
}

export interface RestyledCells {
  readonly styles: readonly Stretch<StyleRef | typeof NO_CELL>[]
  /** Cells whose text has formats of its own, whole. */
  readonly rich: readonly (readonly [row: number, column: number, cell: ICellData])[]
  readonly columns: readonly (readonly [column: number, style: StyleRef])[]
}

/**
 * Gives every cell of the spans a format, null for the default one, and tells
 * what they had. `columns`: the spans are whole columns, whose blank cells show
 * the format of the column.
 */
export function restyle(
  styles: Styles,
  sheet: Worksheet,
  {
    spans,
    style,
    columns,
  }: { spans: readonly CellSpan[]; style: IStyleData | null; columns: boolean },
): RestyledCells {
  const before = new Stretches<StyleRef | typeof NO_CELL>()
  const rich: [number, number, ICellData][] = []
  const known = new Map<StyleRef, StyleRef>()
  const after = (now: StyleRef): StyleRef => {
    if (!known.has(now)) {
      known.set(now, restyled(styles, now === undefined ? {} : { s: now }, style).s ?? undefined)
    }
    return known.get(now)
  }
  const matrix = sheet.getCellMatrix()
  const rows = matrix.getMatrix() as Rows
  for (const { startRow, endRow, startColumn, endColumn } of spans) {
    for (let row = startRow; row <= endRow; row += 1) {
      const cells = rows[row]
      for (let column = startColumn; column <= endColumn; column += 1) {
        const cell = cells?.[column]
        if (!cell) {
          if (columns) continue
          const blank = after(undefined)
          if (blank === undefined) continue
          before.add(row, column, NO_CELL)
          matrix.setValue(row, column, { s: blank })
        } else if (cell.p) {
          rich.push([row, column, Tools.deepClone(cell)])
          restyled(styles, cell, style)
        } else {
          const now = cell.s ?? undefined
          before.add(row, column, now)
          const next = after(now)
          if (next === undefined) delete cell.s
          else cell.s = next
        }
      }
    }
  }
  const columnsBefore: [number, StyleRef][] = []
  if (columns) {
    const manager = sheet.getColumnManager()
    for (const { startColumn, endColumn } of spans) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        const data = manager.getColumnOrCreate(column)
        const now = data.s ?? undefined
        columnsBefore.push([column, now])
        data.s = after(now)
      }
    }
  }
  return { styles: before.all, rich, columns: columnsBefore }
}
