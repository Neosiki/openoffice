/**
 * Fitting a column to the widest of all its cells.
 *
 * Univer lays every cell out as a document to know its width. That takes so long
 * that it looks at ten thousand rows about the screen only, and a longer value
 * further down stays cut off. Here the text of every cell is estimated from the
 * widths of its characters, and the widest few are measured as Univer does it.
 */
import { CellValueType, type ICellData, type Nullable, type Worksheet } from '@univerjs/core'
import { getFontStyleString, SpreadsheetSkeleton } from '@univerjs/engine-render'

import type { Rows } from './cell-restyle'

/// Below this Univer's own way is quick.
const MANY_ROWS = 200
/// How many cells of each format are measured, and how many rows in any case:
/// those about the top and on the screen have what no text tells (filter
/// buttons, arrows of lists).
const MEASURED = 8
const TOP_ROWS = 50
/// As in Univer.
const MAX_WIDTH = 2000

type ShownCell = ICellData & {
  fontRenderExtension?: { leftOffset?: number; rightOffset?: number }
}

interface ColumnSkeleton {
  readonly worksheet: Worksheet
  getColWidth(column: number): number
  visibleRangeByViewportKey(key: string): Nullable<{ startRow: number; endRow: number }>
  _calculateColWidth(column: number): number
  _getMeasuredWidthByCell(cell: ICellData, row: number, column: number, width: number): number
}

/** About how wide texts are in a font, from what its characters measure. */
export class TextWidths {
  private readonly latin: number[] = []
  private readonly others = new Map<string, number>()

  constructor(private readonly measure: (text: string) => number) {}

  of(text: string): number {
    let width = 0
    for (let at = 0; at < text.length; at += 1) {
      const code = text.charCodeAt(at)
      if (code < 128) width += this.latin[code] ??= this.measure(text.charAt(at))
      else {
        const char = text.charAt(at)
        let known = this.others.get(char)
        if (known === undefined) this.others.set(char, (known = this.measure(char)))
        width += known
      }
    }
    return width
  }
}

/** The rows with the largest numbers of those offered. */
export class Widest {
  readonly rows: number[] = []
  private readonly widths: number[] = []

  constructor(private readonly count: number) {}

  offer(row: number, width: number): void {
    const { rows, widths } = this
    if (widths.length === this.count && width <= widths.at(-1)!) return
    let at = widths.length
    while (at > 0 && widths[at - 1]! < width) at -= 1
    widths.splice(at, 0, width)
    rows.splice(at, 0, row)
    if (widths.length > this.count) {
      widths.pop()
      rows.pop()
    }
  }
}

/** The longest line of a text. */
function longestLine(text: string): string {
  if (!/[\r\n]/.test(text)) return text
  return text
    .split(/[\r\n]+/)
    .reduce((longest, line) => (line.length > longest.length ? line : longest), '')
}

let canvas: CanvasRenderingContext2D | null = null

function widthsIn(font: string): TextWidths {
  canvas ??= document.createElement('canvas').getContext('2d')
  const context = canvas!
  return new TextWidths((text) => {
    context.font = font
    return context.measureText(text).width
  })
}

/** The rows where a merge takes the cell of the column away. */
export function mergedRows(sheet: Worksheet, column: number): Set<number> {
  const merged = new Set<number>()
  for (const { startRow, endRow, startColumn, endColumn } of sheet.getMergeData()) {
    if (column < startColumn || column > endColumn) continue
    // Like Excel: a cell over several columns has no say in the width of one.
    const from = startColumn === endColumn ? startRow + 1 : startRow
    for (let row = from; row <= endRow; row += 1) merged.add(row)
  }
  return merged
}

/** The rows whose cells may be the widest of the column. */
export function widestRows(
  sheet: Worksheet,
  column: number,
  length: number,
  merged: ReadonlySet<number> = new Set(),
  widthsOf: (font: string) => TextWidths = widthsIn,
): Set<number> {
  const rows = sheet.getCellMatrix().getMatrix() as Rows
  interface Look {
    readonly widths: TextWidths
    readonly widest: Widest
    readonly plain: boolean
    /** What a number shows as, by the number. */
    readonly shown: Map<ICellData['v'], string>
  }
  const looks = new Map<ICellData['s'], Look>()
  const lookOf = (row: number, cell: ICellData): Look => {
    let look = looks.get(cell.s)
    if (!look) {
      const style = sheet.getComposedCellStyleByCellData(row, column, cell)
      const pattern = style?.n?.pattern
      look = {
        widths: widthsOf(getFontStyleString(style).fontString),
        widest: new Widest(MEASURED),
        plain: !pattern || pattern === 'General',
        shown: new Map(),
      }
      looks.set(cell.s, look)
    }
    return look
  }
  for (let row = 0; row < length; row += 1) {
    const cell = rows[row]?.[column]
    if (!cell || merged.has(row)) continue
    const { v, p, t } = cell
    if (!p && (v === null || v === undefined || v === '')) continue
    if (!sheet.getRowVisible(row)) continue
    const look = lookOf(row, cell)
    let text: string
    if (p) text = p.body?.dataStream ?? ''
    else if (typeof v === 'string' && t !== CellValueType.NUMBER) text = v
    else if (look.plain && t !== CellValueType.BOOLEAN) text = String(v)
    else {
      let known = look.shown.get(v)
      if (known === undefined) {
        known = String(sheet.getCell(row, column)?.v ?? '')
        look.shown.set(v, known)
      }
      text = known
    }
    look.widest.offer(row, look.widths.of(longestLine(text)))
  }
  return new Set([...looks.values()].flatMap(({ widest }) => widest.rows))
}

export function installColumnAutofit(
  proto: ColumnSkeleton = SpreadsheetSkeleton.prototype as unknown as ColumnSkeleton,
): void {
  const original = proto._calculateColWidth
  proto._calculateColWidth = function (this: ColumnSkeleton, column) {
    const { worksheet: sheet } = this
    const length = sheet.getCellMatrix().getLength()
    if (length < MANY_ROWS) return original.call(this, column)
    const merged = mergedRows(sheet, column)
    const candidates = widestRows(sheet, column, length, merged)
    const visible = this.visibleRangeByViewportKey('viewMain')
    for (const [first, end] of [
      [0, TOP_ROWS],
      [visible?.startRow ?? 0, visible?.endRow ?? 0],
    ] as const) {
      for (let row = first; row <= Math.min(end, length - 1); row += 1) candidates.add(row)
    }
    const now = this.getColWidth(column)
    let width = 0
    for (const row of candidates) {
      if (merged.has(row) || !sheet.getRowVisible(row)) continue
      const cell = sheet.getCell(row, column) as Nullable<ShownCell>
      if (!cell) continue
      const { leftOffset = 0, rightOffset = 0 } = cell.fontRenderExtension ?? {}
      const measured =
        this._getMeasuredWidthByCell(cell, row, column, now) + leftOffset + rightOffset
      width = Math.max(width, measured)
      if (width >= MAX_WIDTH) return MAX_WIDTH
    }
    return width === 0 ? now : Math.max(2, width)
  }
}
