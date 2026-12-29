/**
 * Fits rows without laying out every cell in them.
 *
 * After a change to many rows Univer measures each cell of each of them: it
 * composes the cell's style, runs the display interceptors and asks for the
 * height, empty cells included. Clearing a column of half a million rows kept
 * the window frozen for most of a minute that way. But the height of text that
 * neither wraps nor turns depends on its font alone, so it is worked out once
 * per style here, and only the other cells are measured.
 */
import {
  WrapStrategy,
  type ICellData,
  type IStyleData,
  type Nullable,
  type Worksheet,
} from '@univerjs/core'
import {
  DEFAULT_PADDING_DATA,
  FontCache,
  getFontStyleString,
  SpreadsheetSkeleton,
} from '@univerjs/engine-render'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'

import type { UniverRuntime } from './univer-state'

/// Univer's MAXIMUM_ROW_HEIGHT.
const MAX_ROW_HEIGHT_PX = 2000

export interface RowFitSkeletonLike {
  worksheet: Pick<
    Worksheet,
    | 'getCellMatrix'
    | 'getRowStyle'
    | 'getColumnStyle'
    | 'getComposedCellStyleByCellData'
    | 'getMergeData'
    | 'getMergedCell'
    | 'getUnitId'
    | 'getSheetId'
  >
  /// Gone once the workbook is closed.
  _worksheetData: { defaultRowHeight: number }
  calculateAutoHeightForCell(row: number, column: number): Nullable<number>
  _calculateRowAutoHeight(row: number): number
  calculateAutoHeightInRange(ranges: unknown, current?: unknown): unknown[]
}

/// What the height of a cell in this style goes by, or null when its text has
/// to be laid out.
interface PlainFont {
  readonly fontCache: string
  readonly paddingY: number
}

function plainFontOf(style: IStyleData): PlainFont | null {
  if (style.tb === WrapStrategy.WRAP || style.tr?.a || style.tr?.v) return null
  const padding = (style.pd?.t ?? DEFAULT_PADDING_DATA.t) + (style.pd?.b ?? DEFAULT_PADDING_DATA.b)
  return { fontCache: getFontStyleString(style).fontCache, paddingY: padding }
}

const patched = new WeakSet<RowFitSkeletonLike>()

export function installPlainRowHeights(
  /// Columns whose cells may draw something with a height of its own.
  measuredColumns: (worksheet: RowFitSkeletonLike['worksheet']) => (column: number) => boolean,
  proto: RowFitSkeletonLike = SpreadsheetSkeleton.prototype as unknown as RowFitSkeletonLike,
): void {
  if (patched.has(proto)) return
  patched.add(proto)
  // The heights still to be worked out when a workbook closes (a save closes
  // and opens it) are asked for afterwards, of a sheet that has let go of its
  // rows.
  const inRange = proto.calculateAutoHeightInRange
  proto.calculateAutoHeightInRange = function (this: RowFitSkeletonLike, ranges, current) {
    return this._worksheetData ? inRange.call(this, ranges, current) : []
  }
  const original = proto._calculateRowAutoHeight
  /// By style id and column style; a style id never changes its meaning.
  const fonts = new WeakMap<object, Map<string, PlainFont | null>>()
  const plainFont = (
    skeleton: RowFitSkeletonLike,
    row: number,
    column: number,
    cell: ICellData,
  ): PlainFont | null => {
    const { worksheet } = skeleton
    if (typeof cell.s !== 'string' && cell.s) return null
    const matrix = worksheet.getCellMatrix()
    let known = fonts.get(matrix)
    if (!known) fonts.set(matrix, (known = new Map()))
    const own = cell.s ?? ''
    // A column's default style shows through where the cell sets nothing.
    const key = worksheet.getColumnStyle(column) ? `${own}|${column}` : own
    let font = known.get(key)
    if (font === undefined) {
      font = plainFontOf(worksheet.getComposedCellStyleByCellData(row, column, cell))
      known.set(key, font)
    }
    return font
  }
  proto._calculateRowAutoHeight = function (this: RowFitSkeletonLike, row) {
    const { worksheet } = this
    // Merged cells and a row's own default style: rare, and measured in full.
    if (worksheet.getRowStyle(row)) return original.call(this, row)
    const hasMerges = worksheet.getMergeData().length > 0
    const { defaultRowHeight } = this._worksheetData
    let height = defaultRowHeight
    const cells = worksheet.getCellMatrix().getRow(row)
    if (!cells) return height
    const measured = measuredColumns(worksheet)
    for (const key in cells) {
      const column = Number(key)
      const cell = cells[column]
      if (!cell) continue
      if (hasMerges && worksheet.getMergedCell(row, column)) return original.call(this, row)
      const font = cell.p || measured(column) ? null : plainFont(this, row, column, cell)
      if (font) {
        if (cell.v === undefined || cell.v === null) continue
        const box = FontCache.getMeasureText('A', font.fontCache)
        const own = box.fontBoundingBoxAscent + box.fontBoundingBoxDescent + font.paddingY
        if (own > height) height = own
        continue
      }
      const own = this.calculateAutoHeightForCell(row, column)
      if (own && own > height) height = own
    }
    return Math.min(height, MAX_ROW_HEIGHT_PX)
  }
}

/// Dropdown tags and the like say themselves how high their cell must be.
export function columnsWithValidation(
  runtime: UniverRuntime,
): (worksheet: RowFitSkeletonLike['worksheet']) => (column: number) => boolean {
  const model = runtime.univer.__getInjector().get(SheetDataValidationModel)
  return (worksheet) => {
    const rules = model.getRules(worksheet.getUnitId(), worksheet.getSheetId())
    if (rules.length === 0) return () => false
    return (column) =>
      rules.some((rule) =>
        rule.ranges.some((range) => column >= range.startColumn && column <= range.endColumn),
      )
  }
}
