/**
 * A workbook as its cells: what each holds, its formula and its style, and the areas that belong
 * to something else than the cell (an array, a table, a pivot table, a merged cell).
 */
import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'
import type { OfficeFile } from './ooxml'
import { readBook, type SheetPart } from './sheet'
import type { StoredCell } from './sheet-cells'
import type { ReadDate } from './sheet-dates'
import { GENERAL, readNumberFormats, type NumberFormat } from './sheet-formats'
import { parseCell, type CellPosition } from './sheet-refs'
import { scanXml } from './xml-text'

export interface Area {
  from: CellPosition
  to: CellPosition
}

export interface GridCell extends CellPosition {
  /** What it holds, or what its formula gave when the file was saved */
  kind: 'empty' | 'text' | 'number' | 'boolean' | 'error'
  text: string
  /** Set for a number */
  number?: number
  date?: ReadDate
  /** Without `=`, with the names of functions as a person writes them */
  formula?: string
  style: number
}

export interface GridTable extends Area {
  name: string
  hasTotals: boolean
}

export interface GridSheet extends SheetPart {
  /** The cells the file has, by row and by column; one without a value is there for its look */
  rows: Map<number, Map<number, GridCell>>
  merges: Area[]
  /** Arrays that fill several cells, and what-if tables */
  arrays: Area[]
  tables: GridTable[]
  pivots: Area[]
  /** The rows notes, pictures, charts and shapes stand on */
  objects: { what: 'note' | 'drawing'; first: number; last: number }[]
}

export interface Grid {
  sheets: GridSheet[]
  /** By `GridCell.style` */
  formats: NumberFormat[]
  from1904: boolean
}

export const cellAt = (sheet: GridSheet, { row, column }: CellPosition): GridCell | undefined =>
  sheet.rows.get(row)?.get(column)

export const formatOf = ({ formats }: Grid, style: number | undefined): NumberFormat =>
  formats[style ?? 0] ?? GENERAL

export const isInside = ({ from, to }: Area, { row, column }: CellPosition): boolean =>
  row >= from.row && row <= to.row && column >= from.column && column <= to.column

export function areaOf(ref: string | undefined): Area | null {
  const [first, last = first] = (ref ?? '').split(':')
  const [from, to] = [parseCell(first ?? ''), parseCell(last ?? '')]
  return from && to && { from, to }
}

const areasOf = (refs: Iterable<string | undefined>): Area[] =>
  [...refs].flatMap((ref) => areaOf(ref) ?? [])

/** The marks the file has before the names of newer functions and of the names inside LET */
const plainFormula = (formula: string): string =>
  formula.includes('_xl') ? formula.replace(/_xlfn\.(?:_xlws\.)?|_xlws\.|_xlpm\./g, '') : formula

const KINDS: Readonly<Record<string, GridCell['kind']>> = {
  n: 'number',
  d: 'number',
  b: 'boolean',
  e: 'error',
}

interface Group extends CellPosition {
  text: string
}

function cellOf(stored: StoredCell, groups: Map<string, Group>): GridCell {
  const { row, column, style, type, formula: written } = stored
  // a formula may give an empty text; without any value nobody has worked it out
  const isEmpty = stored.text === '' && !(written && type === 'str')
  const kind = isEmpty ? 'empty' : (KINDS[type] ?? 'text')
  const cell: GridCell = { row, column, kind, text: stored.text, style }
  if (kind === 'boolean') cell.text = /^(?:1|true)$/i.test(stored.text) ? 'TRUE' : 'FALSE'
  if (kind === 'number') {
    const { serial = Number.NaN, date } = stored.number ?? {}
    cell.number = serial
    if (date) cell.date = date
  }
  if (!written) return cell
  const { text, group } = written
  const first = group === undefined ? undefined : groups.get(group)
  if (group !== undefined && text !== '') groups.set(group, { row, column, text })
  const own =
    text === '' && first
      ? offsetFormulaRefs(first.text, row - first.row, column - first.column)
      : text
  cell.formula = plainFormula(own)
  return cell
}

function tablesOf(file: OfficeFile, sheet: string): GridTable[] {
  return file.related(sheet, 'table').flatMap((part) => {
    const out: GridTable[] = []
    scanXml(file.xml(part), {
      elements: {
        's:table': {
          open: (tag) => {
            const area = areaOf(tag.attr('ref'))
            const name = tag.attr('displayName') ?? tag.attr('name') ?? ''
            if (area) out.push({ ...area, name, hasTotals: Number(tag.attr('totalsRowCount')) > 0 })
          },
        },
      },
    })
    return out
  })
}

const MERGED = /<(?:[\w.-]+:)?mergeCell\s[^>]*?\bref\s*=\s*["']([^"']+)/g
const LOCATION = /<(?:[\w.-]+:)?location\s[^>]*?\bref\s*=\s*["']([^"']+)/g
const NOTE = /<(?:[\w.-]+:)?comment\s[^>]*?\bref\s*=\s*["']([^"']+)/g
const ANCHOR =
  /<(?:[\w.-]+:)?(?:twoCell|oneCell)Anchor[\s>].*?<\/(?:[\w.-]+:)?(?:twoCell|oneCell)Anchor>/gs
const ANCHOR_ROW = /<(?:[\w.-]+:)?row>\s*(\d+)/g
const refsIn = (xml: string, pattern: RegExp) =>
  areasOf([...xml.matchAll(pattern)].map(([, ref]) => ref))

function objectsOf(file: OfficeFile, sheet: string): GridSheet['objects'] {
  const notes = file.related(sheet, 'comments').flatMap((part) => refsIn(file.xml(part), NOTE))
  const anchors = file
    .related(sheet, 'drawing')
    .flatMap((part) => [...file.xml(part).matchAll(ANCHOR)])
    .map(([anchor]) => [...anchor.matchAll(ANCHOR_ROW)].map(([, row]) => Number(row) + 1))
  return [
    ...notes.map(({ from, to }) => ({ what: 'note' as const, first: from.row, last: to.row })),
    ...anchors.flatMap(([first, last = first]) =>
      first === undefined ? [] : [{ what: 'drawing' as const, first, last: last! }],
    ),
  ]
}

export function readGrid(file: OfficeFile): Grid {
  const arrays = new Map<string, Set<string>>()
  const rows = new Map<string, GridSheet['rows']>()
  const groups = new Map<string, Map<string, Group>>()
  const own = <T>(map: Map<string, T>, sheet: string, make: () => T): T => {
    let found = map.get(sheet)
    if (found === undefined) map.set(sheet, (found = make()))
    return found
  }
  const book = readBook(file, (cell) => {
    const { sheet, row, column, formula } = cell
    const { type, ref } = formula ?? {}
    if (ref !== undefined && (type === 'array' || type === 'dataTable')) {
      own(arrays, sheet, () => new Set<string>()).add(ref)
    }
    const all = own(rows, sheet, () => new Map())
    const inRow = all.get(row) ?? new Map<number, GridCell>()
    all.set(row, inRow)
    inRow.set(
      column,
      cellOf(
        cell,
        own(groups, sheet, () => new Map()),
      ),
    )
  })
  const sheets = book.sheets.map(({ name, part }): GridSheet => ({
    name,
    part,
    rows: rows.get(name) ?? new Map(),
    merges: refsIn(file.xml(part), MERGED),
    arrays: areasOf(arrays.get(name) ?? []).filter(
      ({ from, to }) => from.row !== to.row || from.column !== to.column,
    ),
    tables: tablesOf(file, part),
    objects: objectsOf(file, part),
    pivots: file.related(part, 'pivotTable').flatMap((one) => refsIn(file.xml(one), LOCATION)),
  }))
  return { sheets, formats: readNumberFormats(file, book.main), from1904: book.from1904 }
}
