/**
 * What a copy of a great many cells puts on the clipboard.
 *
 * Univer reads every copied cell three times through its interceptors, spells
 * its format out in the HTML, and keeps two objects for it: a column of half a
 * million rows took many seconds and gigabytes. Here each cell is read once, a
 * format is written once as a class (as Excel does), and the cells for a paste
 * inside the app are read when they are needed.
 */
import {
  extractPureTextFromCell,
  getEmptyCell,
  handleStyleToString,
  ObjectMatrix,
  Tools,
  type ICellData,
  type IRange,
  type Nullable,
  type Worksheet,
} from '@univerjs/core'
import type { ISheetClipboardHook } from '@univerjs/sheets-ui'

import type { Rows } from './cell-restyle'
import { a1FormulaToR1C1, escapeHtmlAttr } from './formula-clipboard'
import { displayedField } from './clipboard-tsv'
import type { HeldCells } from './held-cells'

export interface CopyContent {
  readonly copyId: string
  readonly html: string
  readonly plain: string
  readonly matrixFragment: ObjectMatrix<ICellData>
  readonly discreteRange: { readonly rows: number[]; readonly cols: number[] }
}

/** One string cannot hold more than half a billion characters, and the programs
 * that take HTML in give up long before that. */
const MAX_HTML = 1 << 27

const MARKUP = /[&<>\uFEFF]/

function htmlText(text: string): string {
  if (!MARKUP.test(text) || text.trim() === '') return text
  return text
    .replace(/&/g, '&amp;')
    .replace(/\uFEFF/g, '')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Names for what stands in the style attribute of cells. */
class Classes {
  readonly rules: string[] = []
  private readonly byStyle = new Map<string, string>()

  nameOf(style: string): string {
    let name = this.byStyle.get(style)
    if (name === undefined) {
      name = `c${this.byStyle.size}`
      this.byStyle.set(style, name)
      this.rules.push(`.${name}{${style.replace(/[<>{}]/g, '')}}`)
    }
    return name
  }
}

export interface CopySource {
  readonly sheet: Worksheet
  readonly rows: number[]
  readonly cols: number[]
  /** Up to which of the rows there is something to write out. */
  readonly lastRow: number
  /** How a cell's formula reads, if it has one. */
  readonly formulaAt: (row: number, column: number) => string | null
  /** Univer's own hook, for cells that take more than their text. */
  readonly own: ISheetClipboardHook | undefined
  /** Cells that need not be asked for from the view. */
  readonly held: HeldCells | null
}

/** The HTML and the text of the cells. The HTML is empty when it would be too long. */
export function clipboardText(source: CopySource, copyId: string): { html: string; plain: string } {
  const { sheet, rows, cols, lastRow, formulaAt, own, held } = source
  const classes = new Classes()
  const { anchors, covered } = mergedCells(sheet, rows, cols)
  const cells = sheet.getCellMatrix().getMatrix() as Rows
  const height = sheet.getConfig().defaultRowHeight
  const composed = new Map<string, string>()
  const byColumn = new Map(cols.map((column) => [column, new Map<string, string>()]))

  /// The style attribute of a cell, made once for every cell that looks alike.
  const styleOf = (row: number, column: number, shown: Nullable<ICellData>): string => {
    const { s, themeStyle, interceptorStyle } = (shown ?? {}) as {
      s?: ICellData['s']
      themeStyle?: unknown
      interceptorStyle?: unknown
    }
    const style = (): string =>
      handleStyleToString(sheet.getComposedCellStyleByCellData(row, column, shown))
    if (themeStyle || interceptorStyle || (s && typeof s === 'object')) return style()
    const line = sheet.getRowStyle(row)
    const styles = line ? composed : byColumn.get(column)!
    const key = line
      ? `${s ?? ''} ${column} ${typeof line === 'object' ? JSON.stringify(line) : line}`
      : (s ?? '')
    let known = styles.get(key)
    if (known === undefined) styles.set(key, (known = style()))
    return known
  }

  const htmlRows: string[] = []
  const plainRows: string[] = []
  let length = 0
  for (const row of rows) {
    if (row > lastRow) break
    const fields: string[] = []
    let markup = ''
    for (const column of cols) {
      const key = anchors.size + covered.size > 0 ? `${row}:${column}` : ''
      if (key && covered.has(key)) {
        fields.push('')
        continue
      }
      const raw = cells[row]?.[column]
      const isHeld = held !== null && held.has(row, column, raw)
      const shown = isHeld ? raw : sheet.getCell(row, column)
      const known = isHeld && raw ? (held.textOf(raw, column) ?? '') : undefined
      fields.push(raw ? displayedField(raw, isHeld ? known : shown?.v) : '')
      if (length > MAX_HTML) continue
      const anchor = key ? anchors.get(key) : undefined
      let attributes = ''
      if (anchor) {
        const { rowSpan, colSpan } = anchor
        const given = own?.onCopyCellStyle?.(row, column, rowSpan, colSpan) ?? {}
        for (const [name, value] of Object.entries(given)) attributes += ` ${name}="${value}"`
      } else {
        const style = styleOf(row, column, shown)
        if (style) attributes = ` class="${classes.nameOf(style)}"`
      }
      const formula = raw || shown ? formulaAt(row, column) : null
      if (formula) {
        attributes +=
          ` x:fmla="${escapeHtmlAttr(formula)}"` +
          ` data-sheets-formula="${escapeHtmlAttr(a1FormulaToR1C1(formula, row, column))}"` +
          ` data-ieum-origin="${row},${column}"`
      }
      const text = shown?.p
        ? (own?.onCopyCellContent?.(row, column) ?? '')
        : htmlText(isHeld ? (known ?? '') : extractPureTextFromCell(shown))
      markup += `<td${attributes}>${text}</td>`
    }
    plainRows.push(fields.join('\t'))
    if (length > MAX_HTML) continue
    const high = sheet.getRowHeight(row)
    markup = `<tr${high === height ? '' : ` style="height: ${high}px;"`}>${markup}</tr>`
    length += markup.length
    htmlRows.push(markup)
  }
  const plain = plainRows.join('\n')
  if (length > MAX_HTML) return { html: '', plain }
  const widths = cols.map((column) => `<col  width="${sheet.getColumnWidth(column)}" />`)
  // Every row on a line of its own: programs, Univer among them, search the HTML
  // with patterns that run on to the end of the line.
  const html =
    `<google-sheets-html-origin><style>tr{height: ${height}px;}${classes.rules.join('')}</style>` +
    `<table data-copy-id="${copyId}" xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none">` +
    `<colgroup>${widths.join('')}</colgroup>\n<tbody>${htmlRows.join('\n')}</tbody></table>`
  return { html, plain }
}

/** The merged cells among the rows and columns: their first cells, and the others. */
function mergedCells(
  sheet: Worksheet,
  rows: readonly number[],
  cols: readonly number[],
): { anchors: Map<string, { rowSpan: number; colSpan: number }>; covered: Set<string> } {
  const anchors = new Map<string, { rowSpan: number; colSpan: number }>()
  const covered = new Set<string>()
  const [top, bottom, left, right] = [rows[0]!, rows.at(-1)!, cols[0]!, cols.at(-1)!]
  for (const merge of sheet.getMergeData()) {
    const { startRow, endRow, startColumn, endColumn } = merge
    if (startRow > bottom || endRow < top || startColumn > right || endColumn < left) continue
    const lastColumn = Math.min(endColumn, right)
    for (let row = Math.max(startRow, top); row <= Math.min(endRow, bottom); row += 1) {
      for (let column = Math.max(startColumn, left); column <= lastColumn; column += 1) {
        if (row === startRow && column === startColumn) {
          const [rowSpan, colSpan] = [endRow - startRow + 1, endColumn - startColumn + 1]
          anchors.set(`${row}:${column}`, { rowSpan, colSpan })
        } else covered.add(`${row}:${column}`)
      }
    }
  }
  return { anchors, covered }
}

/** The copied cells as Univer keeps them for a paste, read at the first need. */
export function lateCells(read: () => ObjectMatrix<ICellData>): {
  readonly matrix: ObjectMatrix<ICellData>
  /** Reads them now, as they are about to change; whether that was not done yet. */
  take(): boolean
  readonly taken: boolean
} {
  const matrix = new ObjectMatrix<ICellData>()
  let rows: Rows | null = null
  const take = (): boolean => {
    if (rows) return false
    rows = read().getMatrix() as Rows
    return true
  }
  Object.defineProperty(matrix, '_matrix', {
    configurable: true,
    get: () => {
      take()
      return rows
    },
    set: (given: Rows) => {
      rows = given
    },
  })
  return {
    matrix,
    take,
    get taken() {
      return rows !== null
    },
  }
}

/** The cells as Univer's own copy keeps them. */
export function copiedCells(
  { sheet, rows, cols, formulaAt }: CopySource,
  keepsValue: (formula: string) => boolean,
): ObjectMatrix<ICellData> {
  const cells = sheet.getCellMatrix().getMatrix() as Rows
  const { anchors, covered } = mergedCells(sheet, rows, cols)
  const merged = anchors.size > 0
  const copied: Record<number, Record<number, ICellData>> = {}
  rows.forEach((row, down) => {
    const line: Record<number, ICellData> = (copied[down] = {})
    cols.forEach((column, right) => {
      const cell = cells[row]?.[column]
      const next = getEmptyCell() as ICellData
      line[right] = next
      const key = merged ? `${row}:${column}` : ''
      if (!cell || (merged && covered.has(key))) return
      const { v, t, s, p, custom } = cell
      Object.assign(next, { v, t, s, p: p ? Tools.deepClone(p) : null })
      if (custom) next.custom = Tools.deepClone(custom)
      if (merged && anchors.has(key)) Object.assign(next, anchors.get(key))
      const formula = formulaAt(row, column)
      if (formula && !keepsValue(formula)) next.f = formula
    })
  })
  return new ObjectMatrix(copied)
}

/** A range that goes on for whole columns ends, for other programs, with the content. */
export function lastContentRow(sheet: Worksheet, range: IRange, wholeColumns: boolean): number {
  if (!wholeColumns) return range.endRow
  const cells = sheet.getCellMatrix().getMatrix() as Rows
  for (
    let row = Math.min(range.endRow, sheet.getCellMatrix().getLength() - 1);
    row >= 0;
    row -= 1
  ) {
    for (let column = range.startColumn; column <= range.endColumn; column += 1) {
      const cell = cells[row]?.[column]
      if ((cell?.v ?? cell?.p ?? cell?.f ?? cell?.si ?? null) !== null) return row
    }
  }
  return range.startRow
}
