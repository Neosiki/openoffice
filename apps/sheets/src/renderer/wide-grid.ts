/**
 * Cells worked out one by one, written over a great range as one change
 * (wide-edits.ts): what a paste, a series and Paste Special have in common.
 */
import {
  IUniverInstanceService,
  Tools,
  type ICellData,
  type IDocumentData,
  type IStyleData,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'

import { rowSpans, takesContent, type DiscreteRange, type Place } from './cell-tiles'
import type { Rows } from './cell-restyle'
import { plainCellValue, type RangeContent } from './edit-journal'
import type { CellSpan } from './formula-runs'
import { growGridTo } from './grid-growth'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { WIDE_CELLS, type WideEdits, type WriteChange } from './wide-edits'

export type CellValue = RangeContent['value']

/** What a cell gets. Without any of these it keeps what it has. */
export interface GridCell {
  readonly value?: CellValue
  readonly formula?: string | undefined
  readonly p?: IDocumentData | undefined
}

/** By their place among the rows and columns of the target. */
type At<T> = (down: number, right: number) => T

/** The content of a great many cells: a formula filled down is one range. */
export function contentsOver(
  { rows, cols }: DiscreteRange,
  cellAt: At<GridCell | null>,
): Pick<WriteChange, 'contents' | 'rich'> {
  type Content = WriteChange['contents'][number]
  const contents: Content[] = []
  const rich: (readonly [row: number, column: number, cell: ICellData])[] = []
  const width = cols.length
  let offset = 0
  for (const [startRow, endRow] of rowSpans(rows)) {
    const count = endRow - startRow + 1
    const cells = new Array<CellValue | undefined>(count * width).fill(undefined)
    cols.forEach((column, right) => {
      let open: (Content & { endRow: number }) | null = null
      for (let step = 0; step < count; step += 1) {
        const { value, formula, p } = cellAt(offset + step, right) ?? {}
        const row = startRow + step
        if (!formula) {
          open = null
          if (p) rich.push([row, column, { p, v: String(value ?? '') }])
          else cells[step * width + right] = value
        } else if (open && offsetFormulaRefs(open.formula!, row - open.startRow, 0) === formula) {
          open.endRow = row
        } else {
          const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
          open = { ...cell, value: null, formula }
          contents.push(open)
        }
      }
    })
    offset += count
    if (cells.every((value) => value === undefined)) continue
    const values = { cells, width, row: 0, column: 0 }
    const [startColumn, endColumn] = [cols[0]!, cols.at(-1)!]
    contents.push({ startRow, endRow, startColumn, endColumn, value: null, values })
  }
  return { contents, rich }
}

/** A format, and what it was made from: cells for which that is the same have the same one. */
export interface GridLook {
  readonly from: readonly unknown[]
  style(): IStyleData | null
}

/** The formats of a great many cells, down the columns as far as they are the same. */
export function formatsOver(
  { rows, cols }: DiscreteRange,
  lookAt: At<GridLook | null>,
): WriteChange['formats'] {
  type Format = CellSpan & { endRow: number; readonly style: IStyleData | null }
  const formats: Format[] = []
  cols.forEach((column, right) => {
    let open: { readonly format: Format; readonly from: readonly unknown[] } | null = null
    rows.forEach((row, down) => {
      const look = lookAt(down, right)
      if (!look) {
        open = null
        return
      }
      const { from } = look
      const goesOn =
        open?.format.endRow === row - 1 && open.from.every((part, at) => part === from[at])
      if (goesOn) open!.format.endRow = row
      else {
        const span = { startRow: row, endRow: row, startColumn: column, endColumn: column }
        open = { format: { ...span, style: look.style() }, from }
        formats.push(open.format)
      }
    })
  })
  return formats
}

/** The format a cell shows, and what that comes from. */
export function looksOf(
  sheet: Worksheet,
): (row: number, column: number) => { from: readonly unknown[]; style: IStyleData | null } {
  const cells = sheet.getCellMatrix().getMatrix() as Rows
  const known = new Map<unknown, Map<unknown, Map<unknown, IStyleData | null>>>()
  return (row, column) => {
    const own = cells[row]?.[column]?.s
    const [line, above] = [sheet.getRowStyle(row), sheet.getColumnStyle(column)]
    const from = [own, line, above]
    if (!own && !line && !above) return { from, style: null }
    const byLine = known.get(own) ?? new Map<unknown, Map<unknown, IStyleData | null>>()
    const byColumn = byLine.get(line) ?? new Map<unknown, IStyleData | null>()
    known.set(own, byLine)
    byLine.set(line, byColumn)
    if (!byColumn.has(above)) {
      const cell = own ? { s: own } : null
      byColumn.set(above, sheet.getComposedCellStyleByCellData(row, column, cell))
    }
    return { from, style: byColumn.get(above)! }
  }
}

/**
 * Writes cells as they would be given to `setValues` (null: it stays), and
 * formats to join with those there, as one step to undo; undefined: too few of
 * them, or this is not the way for them.
 */
export function writeCells(
  ctx: {
    readonly runtime: UniverRuntime
    readonly state: LazyWorkbookState | null
    readonly edits: WideEdits | null | undefined
  },
  { unitId, subUnitId }: Place,
  target: DiscreteRange,
  cellAt: At<Nullable<Omit<ICellData, 's'>>>,
  styleAt: At<ICellData['s']> = () => null,
): boolean | undefined {
  const { rows, cols } = target
  if (!ctx.edits || rows.length * cols.length < WIDE_CELLS) return undefined
  if (!takesContent(ctx.runtime, ctx.state, unitId, subUnitId)) return undefined
  const instances = ctx.runtime.univer.__getInjector().get(IUniverInstanceService)
  const workbook = instances.getUnit<Workbook>(unitId)
  const sheet = workbook?.getSheetBySheetId(subUnitId)
  if (!workbook || !sheet) return undefined
  const change = contentsOver(target, (down, right) => {
    const cell = cellAt(down, right)
    if (!cell || (cell.v === undefined && !cell.f && !cell.p)) return null
    if (cell.f) return { formula: cell.f }
    const p = cell.p ? Tools.deepClone(cell.p) : undefined
    return { value: (plainCellValue(cell.v, cell.t) as CellValue) ?? null, p }
  })
  // Formulas of a small workbook are the engine's, which wide edits do not reach.
  const isSmall = ctx.state!.formulaMode
  if (isSmall && change.contents.some(({ formula }) => formula !== undefined)) return undefined
  if (!growGridTo(ctx.runtime, subUnitId, rows.at(-1)! + 1, cols.at(-1)! + 1)) return undefined
  const lookAt = looksOf(sheet)
  const styles = workbook.getStyles()
  const formats = formatsOver(target, (down, right) => {
    const given = styleAt(down, right)
    if (!given) return null
    const there = lookAt(rows[down]!, cols[right]!)
    const own = () => (typeof given === 'string' ? styles.get(given) : given)
    return { from: [given, ...there.from], style: () => ({ ...there.style, ...own() }) }
  })
  const [startColumn, endColumn] = [cols[0]!, cols.at(-1)!]
  const areas = rowSpans(rows).map(([startRow, endRow]) => ({
    ...{ startRow, endRow, startColumn, endColumn },
  }))
  return ctx.edits.write({ unitId, sheetId: subUnitId }, { areas, ...change, formats })
}
