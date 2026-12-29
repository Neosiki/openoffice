/// The rows of a range in another order, as a sort leaves them. The cells of a
/// row go to another row with their content and format; the rows themselves
/// (height, visibility, the cells beside the range) stay where they are.

import { sortedFormulaRefs } from '../domain/formula-shift'
import { MAX_GRID_ROWS } from '../shared/grid-bounds'
import { decodeXmlText } from './xlsx-escapes'
import { cellEnd, nextCell, rowSpans, sheetDataSpan, type RowSpan } from './xlsx-rows'
import {
  materializeSharedFormulaGroups,
  StructuralShiftError,
  type CellArea,
} from './xlsx-structure'

export interface ReorderRowsOp {
  readonly kind: 'reorder-rows'
  readonly area: CellArea
  /// For each row of the area, from the top: the row its cells came from.
  readonly from: readonly number[]
}

/// Where the cells of the area are in one row.
interface Cells extends RowSpan {
  readonly first: number
  readonly last: number
}

export function reorderRows(worksheetXml: string, { area, from }: ReorderRowsOp): string {
  assertSameRows(area, from)
  const inArea = ({ row, column }: { row: number; column: number }): boolean =>
    row >= area.startRow &&
    row <= area.endRow &&
    column >= area.startColumn &&
    column <= area.endColumn
  const xml = materializeSharedFormulaGroups(
    worksheetXml,
    ({ anchor, followers }) => inArea(anchor) || followers.some(inArea),
    () => false,
    'throw',
  )
  const sheetData = sheetDataSpan(xml)
  if (!sheetData) return xml

  const rows: (Cells | undefined)[] = new Array(from.length)
  let above = -1
  let bodyStart = sheetData.end
  let bodyEnd = sheetData.end
  for (const span of rowSpans(xml, sheetData.start, sheetData.end)) {
    if (!(span.row > above)) {
      throw new StructuralShiftError('The rows of the sheet are not in order — sort aborted.')
    }
    above = span.row
    if (span.row < area.startRow) continue
    bodyStart = Math.min(bodyStart, span.open)
    if (span.row > area.endRow) {
      bodyEnd = span.open
      break
    }
    rows[span.row - area.startRow] = { ...span, ...cellsWithin(xml, span, area) }
  }

  const parts: string[] = [xml.slice(0, bodyStart)]
  let cursor = bodyStart
  for (let at = 0; at < from.length; at += 1) {
    const target = rows[at]
    const source = rows[from[at]! - area.startRow]
    if (source === target) continue
    const row = area.startRow + at
    const cells =
      source && source.first < source.last
        ? movedCells(xml.slice(source.first, source.last), from[at]!, row)
        : ''
    if (!target) {
      if (cells === '') continue
      // The row goes before the next one the file has.
      let below = at + 1
      while (below < rows.length && !rows[below]) below += 1
      const place = rows[below]?.open ?? bodyEnd
      parts.push(xml.slice(cursor, place), `<row r="${row + 1}">${cells}</row>`)
      cursor = place
      continue
    }
    const openTag = openTagFor(xml, target, source)
    const selfClosing = target.openEnd === target.end
    if (selfClosing && cells === '') continue
    parts.push(xml.slice(cursor, target.open), openTag)
    if (selfClosing) parts.push(cells, '</row>')
    else parts.push(xml.slice(target.openEnd, target.first), cells)
    cursor = selfClosing ? target.end : target.last
  }
  parts.push(
    xml.slice(cursor, sheetData.end),
    movedHyperlinks(xml.slice(sheetData.end), area, from),
  )
  return parts.join('')
}

function assertSameRows(area: CellArea, from: readonly number[]): void {
  const count = area.endRow - area.startRow + 1
  const seen = new Uint8Array(Math.max(0, count))
  const valid =
    area.startRow >= 0 &&
    area.endRow < MAX_GRID_ROWS &&
    from.length === count &&
    from.every((row) => {
      const at = row - area.startRow
      if (!Number.isInteger(at) || at < 0 || at >= count || seen[at] === 1) return false
      seen[at] = 1
      return true
    })
  if (!valid) throw new StructuralShiftError('The rows of a sort do not fit its range — aborted.')
}

function cellsWithin(xml: string, span: RowSpan, area: CellArea): { first: number; last: number } {
  let first = -1
  let last = -1
  let left = -1
  let at = span.openEnd
  for (;;) {
    const cell = nextCell(xml, at, span.cellsEnd)
    if (!cell) break
    if (cell.column <= left) {
      throw new StructuralShiftError('The cells of a row are not in order — sort aborted.')
    }
    left = cell.column
    if (cell.column > area.endColumn) {
      if (first === -1) first = last = cell.open
      break
    }
    at = cellEnd(xml, cell.openEnd)
    if (cell.column < area.startColumn) continue
    if (first === -1) first = cell.open
    last = at
  }
  // No cell in the area: new ones go after the last one the row has.
  return first === -1 ? { first: at, last: at } : { first, last }
}

/// The start tag for a row that gets the cells of another one. `spans` names
/// the columns a row has cells in; one that no longer holds has to go.
function openTagFor(xml: string, target: Cells, source: Cells | undefined): string {
  const tag = xml.slice(target.open, target.openEnd)
  const opened = target.openEnd === target.end ? `${tag.slice(0, -2)}>` : tag
  const spans = SPANS.exec(opened)?.[0]
  if (spans === undefined || !source) return opened
  const same = SPANS.exec(xml.slice(source.open, source.openEnd))?.[0] === spans
  return same ? opened : opened.replace(SPANS, '')
}
const SPANS = /\s+spans="[^"]*"/

const CELL_ROW = /(<c\b[^>]*?\sr="[A-Z]{1,3})[0-9]+"/g
const FORMULA = /<f\b([^>]*?)(?:\/>|>([^<]*)<\/f>)/g

function movedCells(cells: string, from: number, to: number): string {
  const renumbered = cells.replace(CELL_ROW, `$1${to + 1}"`)
  if (!cells.includes('<f')) return renumbered
  return renumbered.replace(FORMULA, (full, attributes: string, text: string | undefined) => {
    let kept = attributes
    if (/\st="(?:array|dataTable)"/.test(attributes)) {
      // One that fills a single cell goes along; one over several has no place
      // of its own in another order.
      kept = attributes.replace(/(\sref="[A-Z]{1,3})([0-9]+)"/, (_ref, column: string) => {
        return `${column}${to + 1}"`
      })
      if (kept === attributes || /\st="dataTable"/.test(attributes)) {
        throw new StructuralShiftError(
          'An array formula over several cells is in the sorted range — aborted.',
        )
      }
    }
    if (text === undefined) return `<f${kept}/>`
    const formula = decodeXmlText(text)
    const moved = sortedFormulaRefs(formula, to - from)
    if (moved === formula) return kept === attributes ? full : `<f${kept}>${text}</f>`
    return `<f${kept}>${escapeXmlText(moved)}</f>`
  })
}

/// A link belongs to its cell.
function movedHyperlinks(xml: string, area: CellArea, from: readonly number[]): string {
  if (!xml.includes('<hyperlink ')) return xml
  const now = new Map<number, number>()
  return xml.replace(
    /(<hyperlink\b[^>]*?\sref=")([A-Z]{1,3})([0-9]+)"/g,
    (full, lead: string, letters: string, number: string) => {
      const row = Number(number) - 1
      const column = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)
      if (row < area.startRow || row > area.endRow) return full
      if (column - 1 < area.startColumn || column - 1 > area.endColumn) return full
      if (now.size === 0) from.forEach((source, at) => now.set(source, area.startRow + at))
      return `${lead}${letters}${now.get(row)! + 1}"`
    },
  )
}

function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
