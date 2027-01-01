/**
 * A workbook as an AI reads it to change it: sheet by sheet the cells that hold something, with
 * what they show and their formula, and then the other texts of the sheet.
 */
import { OfficeFile } from '../files/ooxml'
import { isScaled, shownNumber } from '../files/sheet-formats'
import {
  formatOf,
  isInside,
  readGrid,
  type Area,
  type Grid,
  type GridCell,
  type GridSheet,
} from '../files/sheet-grid'
import { cellAddress, type CellPosition } from '../files/sheet-refs'
import type { ManualReason } from '../files/types'
import { findLines } from './find-lines'
import type { DocumentView, ViewLine, ViewPart } from './types'
import type { Line, OpenDocument } from './view'

/** A larger one is given in parts: its lines are copied from thread to thread */
const LINES_AT_ONCE = 20_000

export interface WorkbookLine {
  view: ViewLine
  /** One of the two: a cell, or a line of the document that is none */
  cell?: { sheet: GridSheet; at: GridCell }
  line?: number
}

export interface OpenWorkbook {
  document: OpenDocument
  grid: Grid
  /** Cells the app only shows, by sheet and address: the headings of a table */
  headings: ReadonlySet<string>
}

export const isWorkbook = (ext: string): boolean => ext === 'xlsx'

const nameOf = (sheet: string, cell: string) => `${sheet}\n${cell}`
const isCellUnit = ({ where: { area, cell }, text }: Line): boolean =>
  area === 'cell' || (area === 'formula' && cell !== undefined && text.startsWith('='))

export function openWorkbook(document: OpenDocument): OpenWorkbook {
  const headings = document.lines.flatMap(({ where, view }) =>
    where.area === 'cell' && view.fixed ? [nameOf(where.sheet!, where.cell!)] : [],
  )
  return { document, grid: readGrid(new OfficeFile(document.bytes)), headings: new Set(headings) }
}

/** What a person reads in the cell */
export function shownText(grid: Grid, { kind, number, text, style }: GridCell): string {
  if (kind !== 'number' || !Number.isFinite(number)) return text
  return shownNumber(number!, formatOf(grid, style), grid.from1904)
}

/** The same, but a date with its year and a number in thousands as it is stored */
export function textForAi(grid: Grid, cell: GridCell): string {
  if (cell.date) return cell.date.text
  if (cell.kind === 'number' && isScaled(formatOf(grid, cell.style))) return cell.text
  return shownText(grid, cell)
}

/** What fills a cell in place of the cell itself */
export function ownerOf(
  { headings }: OpenWorkbook,
  { name, arrays, pivots }: GridSheet,
  position: CellPosition,
): 'array' | 'pivot' | 'heading' | null {
  const covers = (areas: readonly Area[]) => areas.some((area) => isInside(area, position))
  if (covers(arrays)) return 'array'
  if (covers(pivots)) return 'pivot'
  return headings.has(nameOf(name, cellAddress(position))) ? 'heading' : null
}

const FIXED: Readonly<Record<'array' | 'pivot' | 'heading', ManualReason>> = {
  array: 'formula',
  pivot: 'field',
  heading: 'field',
}

export const holdsSomething = ({ kind, formula }: GridCell): boolean =>
  kind !== 'empty' || formula !== undefined

export function linesOfWorkbook(book: OpenWorkbook): WorkbookLine[] {
  const { document, grid } = book
  const out: WorkbookLine[] = []
  const sheets = [...grid.sheets]
  const addCells = (sheet: GridSheet) => {
    for (const cells of sheet.rows.values()) {
      for (const at of cells.values()) {
        if (!holdsSomething(at)) continue
        const owner = ownerOf(book, sheet, at)
        const view: ViewLine = {
          at: out.length + 1,
          where: { area: 'cell', sheet: sheet.name, cell: cellAddress(at) },
          text: textForAi(grid, at),
          ...(owner && { fixed: FIXED[owner] }),
          ...(at.formula !== undefined && { formula: `=${at.formula}` }),
        }
        out.push({ view, cell: { sheet, at } })
      }
    }
  }
  document.lines.forEach((line, n) => {
    if (isCellUnit(line)) return
    out.push({ view: { ...line.view, at: out.length + 1 }, line: n })
    // the name of a sheet comes before all that is on it
    if (line.where.area === 'sheet-name') addCells(sheets.shift()!)
  })
  return out
}

/** From the first cell that holds something to the last one */
export function usedArea({ rows }: GridSheet): Area | null {
  let area: Area | null = null
  for (const cells of rows.values()) {
    for (const cell of cells.values()) {
      if (!holdsSomething(cell)) continue
      const { row, column } = cell
      area ??= { from: { row, column }, to: { row, column } }
      area.from = { row: Math.min(area.from.row, row), column: Math.min(area.from.column, column) }
      area.to = { row: Math.max(area.to.row, row), column: Math.max(area.to.column, column) }
    }
  }
  return area
}

export const areaName = ({ from, to }: Area): string => `${cellAddress(from)}:${cellAddress(to)}`

export function viewOfWorkbook(
  document: OpenDocument,
  { from = 1, find }: ViewPart = {},
): DocumentView {
  const book = openWorkbook(document)
  const lines = linesOfWorkbook(book)
  const firsts = lines.filter(({ view }) => view.where.area === 'sheet-name')
  const views = lines.slice(from - 1).map(({ view }) => view)
  const found = find === undefined ? null : findLines(views, find)
  const own = found?.lines ?? views
  const next = own[LINES_AT_ONCE]?.at
  const isPart = next !== undefined || own.length < lines.length
  return {
    hash: document.text.hash,
    lines: own.slice(0, LINES_AT_ONCE),
    sheets: book.grid.sheets.map((sheet, n) => {
      const used = usedArea(sheet)
      return { name: sheet.name, used: used ? areaName(used) : '', at: firsts[n]!.view.at }
    }),
    ...(isPart && { count: lines.length }),
    ...(next !== undefined && { next }),
    ...(found && { hits: found.hits }),
  }
}

/** The merged cell that covers this one without beginning in it */
export const coveredBy = ({ merges }: GridSheet, { row, column }: CellPosition): Area | undefined =>
  merges.find(
    (area) =>
      isInside(area, { row, column }) && !(area.from.row === row && area.from.column === column),
  )
