/// A format given to a whole rectangle of cells, written in one pass over the
/// sheet: formatting a column of half a million rows is one edit, not half a
/// million.

import type { WorkbookStyleEdit } from '../shared/edit-schemas'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '../shared/grid-bounds'
import { cellEnd, nextCell, rangesOverRows, rowSpans, sheetDataSpan } from './xlsx-rows'

export interface RangeStyle {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
  readonly style?: WorkbookStyleEdit | undefined
  /// Back to the default format (xf 0) before `style` applies.
  readonly styleReset?: boolean | undefined
  /// The range runs over the full height of the sheet, where the format of the
  /// blank cells is the one of their column (`set-col-style`).
  readonly wholeColumns?: boolean | undefined
}

/// `lastRow` and `lastColumn` are those of the cells that were added.
export function applyRangeStyles(
  worksheetXml: string,
  ranges: readonly RangeStyle[],
  resolveStyle: (baseXfIndex: number, delta: WorkbookStyleEdit) => number,
): { xml: string; lastRow: number; lastColumn: number } {
  const added = { lastRow: -1, lastColumn: -1 }
  const edits = ranges
    .map((range) => ({
      ...range,
      endRow: Math.min(range.endRow, MAX_GRID_ROWS - 1),
      endColumn: Math.min(range.endColumn, MAX_GRID_COLUMNS - 1),
      known: new Map<number, number>(),
    }))
    .filter((range) => range.startRow <= range.endRow && range.startColumn <= range.endColumn)
  if (edits.length === 0) return { xml: worksheetXml, ...added }
  type Edit = (typeof edits)[number]

  const styled = (edit: Edit, base: number): number => {
    let index = edit.known.get(base)
    if (index === undefined) {
      const from = edit.styleReset ? 0 : base
      index = edit.style ? resolveStyle(from, edit.style) : from
      edit.known.set(base, index)
    }
    return index
  }
  const covers = (edit: Edit, column: number): boolean =>
    column >= edit.startColumn && column <= edit.endColumn

  const editsOver = rangesOverRows(edits)

  const columnStyles = readColumnStyles(worksheetXml)
  /// The cells from `column` up to `end` that the row lacks and that get a format.
  const missingCells = (
    row: number,
    over: readonly Edit[],
    column: number,
    end: number,
    rowStyle: number | null,
  ): string => {
    let cells = ''
    for (let at = column; at < end;) {
      const here = over.filter((edit) => covers(edit, at))
      if (here.length === 0) {
        at = over.reduce(
          (first, edit) => (edit.startColumn > at ? Math.min(first, edit.startColumn) : first),
          end,
        )
        continue
      }
      // The column's own format shows in a blank cell, unless its row has one.
      if (rowStyle !== null || here.some((edit) => !edit.wholeColumns)) {
        const base = rowStyle ?? columnStyles(at)
        const index = here.reduce((style, edit) => styled(edit, style), base)
        if (index !== base) {
          cells += `<c r="${columnLetters(at)}${row + 1}" s="${index}"/>`
          added.lastRow = Math.max(added.lastRow, row)
          added.lastColumn = Math.max(added.lastColumn, at)
        }
      }
      at += 1
    }
    return cells
  }

  const firstRow = edits.reduce((first, edit) => Math.min(first, edit.startRow), Infinity)
  const lastRow = edits.reduce((last, edit) => Math.max(last, edit.endRow), 0)
  /// The rows where a format begins that gives blank cells one of their own.
  const starts = edits.flatMap((edit) => (edit.wholeColumns ? [] : [edit.startRow]))
  starts.sort((a, b) => a - b)
  const newRow = (row: number): string => {
    const cells = missingCells(row, editsOver(row), 0, MAX_GRID_COLUMNS, null)
    return cells === '' ? '' : `<row r="${row + 1}">${cells}</row>`
  }
  /// The rows from `first` to `last` that the sheet lacks. Nothing is asked of
  /// rows that only whole columns run over.
  let upcoming = 0
  const newRows = (first: number, last: number): string[] => {
    const rows: string[] = []
    for (let row = first; row <= Math.min(last, lastRow); row += 1) {
      const over = editsOver(row)
      if (over.some((edit) => !edit.wholeColumns)) {
        const xml = newRow(row)
        if (xml !== '') rows.push(xml)
        continue
      }
      while (upcoming < starts.length && starts[upcoming]! <= row) upcoming += 1
      row = Math.max(row, (starts[upcoming] ?? Infinity) - 1)
    }
    return rows
  }

  const sheetData = sheetDataSpan(worksheetXml)
  if (!sheetData) {
    const empty = /<sheetData\s*\/>/
    const rows = newRows(firstRow, lastRow)
    if (rows.length === 0) return { xml: worksheetXml, ...added }
    const xml = worksheetXml.replace(empty, () => `<sheetData>${rows.join('')}</sheetData>`)
    return { xml, ...added }
  }

  const parts: string[] = []
  let cursor = 0
  let expected = firstRow
  for (const span of rowSpans(worksheetXml, sheetData.start, sheetData.end)) {
    if (span.row > expected) {
      const rows = newRows(expected, span.row - 1)
      if (rows.length > 0) {
        parts.push(worksheetXml.slice(cursor, span.open), ...rows)
        cursor = span.open
      }
    }
    expected = Math.max(expected, span.row + 1)
    if (span.row > lastRow) break
    const over = editsOver(span.row)
    if (over.length === 0) continue
    const rowStyle = readRowStyle(worksheetXml, span.open, span.openEnd)
    const blanks = rowStyle !== null || over.some((edit) => !edit.wholeColumns)
    const selfClosing = span.openEnd === span.end
    const insert = (place: number, cells: string): void => {
      if (cells === '') return
      if (selfClosing) {
        const tag = worksheetXml.slice(span.open, span.openEnd - 2)
        parts.push(worksheetXml.slice(cursor, span.open), `${tag}>${cells}</row>`)
        cursor = span.end
      } else {
        parts.push(worksheetXml.slice(cursor, place), cells)
        cursor = place
      }
    }
    let column = 0
    let at = span.openEnd
    for (;;) {
      const cell = selfClosing ? null : nextCell(worksheetXml, at, span.cellsEnd)
      if (blanks) {
        const end = cell ? cell.column : MAX_GRID_COLUMNS
        insert(cell ? cell.open : at, missingCells(span.row, over, column, end, rowStyle))
      }
      if (!cell) break
      column = cell.column + 1
      at = cellEnd(worksheetXml, cell.openEnd)
      const attribute = styleAttribute(worksheetXml, cell.open, cell.openEnd)
      const base = attribute ? Number(worksheetXml.slice(attribute.start, attribute.end)) : 0
      let index = base
      let touched = false
      for (const edit of over) {
        if (!covers(edit, cell.column)) continue
        index = styled(edit, index)
        touched = true
      }
      if (!touched || (attribute && index === base)) continue
      const place = attribute?.start ?? addressEnd(worksheetXml, cell.open, cell.openEnd)
      parts.push(worksheetXml.slice(cursor, place), attribute ? String(index) : ` s="${index}"`)
      cursor = attribute?.end ?? place
    }
  }
  const rows = newRows(expected, lastRow)
  if (rows.length > 0) {
    parts.push(worksheetXml.slice(cursor, sheetData.end), ...rows)
    cursor = sheetData.end
  }
  parts.push(worksheetXml.slice(cursor))
  return { xml: parts.join(''), ...added }
}

/// Where the value of a cell's `s` attribute is in its start tag.
function styleAttribute(
  xml: string,
  open: number,
  openEnd: number,
): { start: number; end: number } | null {
  // In the tag alone: a sheet without styles would be searched to its end.
  const at = xml.slice(open, openEnd).search(/\ss="/)
  if (at === -1) return null
  const start = open + at + 4
  return { start, end: xml.indexOf('"', start) }
}

function addressEnd(xml: string, open: number, openEnd: number): number {
  const address = /\sr="[^"]*"/.exec(xml.slice(open, openEnd))
  return address ? open + address.index + address[0].length : open + 2
}

function readRowStyle(xml: string, open: number, openEnd: number): number | null {
  const tag = xml.slice(open, openEnd)
  if (!/\scustomFormat="(?:1|true)"/.test(tag)) return null
  const style = /\ss="([0-9]+)"/.exec(tag)?.[1]
  return style === undefined ? null : Number(style)
}

/// The format of each column (`<col style>`), 0 where it has none.
export function readColumnStyles(xml: string): (column: number) => number {
  const section = /<cols\b[^>]*>([\s\S]*?)<\/cols>/.exec(xml.slice(0, xml.indexOf('<sheetData')))
  const columns = [...(section?.[1] ?? '').matchAll(/<col\b[^>]*>/g)].flatMap(([tag]) => {
    const read = (name: string): number =>
      Number(new RegExp(`\\s${name}="([0-9]+)"`).exec(tag)?.[1] ?? 0)
    const style = read('style')
    return style === 0 ? [] : [{ min: read('min') - 1, max: read('max') - 1, style }]
  })
  return (column) => columns.find(({ min, max }) => column >= min && column <= max)?.style ?? 0
}

function columnLetters(column: number): string {
  let letters = ''
  for (let left = column + 1; left > 0; left = Math.floor((left - 1) / 26)) {
    letters = String.fromCharCode(65 + ((left - 1) % 26)) + letters
  }
  return letters
}
