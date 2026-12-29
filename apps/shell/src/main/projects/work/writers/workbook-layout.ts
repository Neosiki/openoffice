import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { formulaResolver, type ResolveFormula } from './workbook-formula'
import {
  isFormula,
  placeOf,
  type ColumnKind,
  type SheetCell,
  type SheetColumn,
  type WorkbookSheet,
} from './workbook-sheet'

/**
 * Where the cells of a new workbook lie and what they look like: the header in row 1, the
 * rows under it, the total row last. The look is the app's; the model describes content only.
 * Its colors belong to the document, so they are plain values and no screen tokens.
 */

const HEADER_FILL = '#EDEDED'
const RULE = '#595959'

export interface PlacedFormula {
  /** As the model wrote it, for an error it can find */
  source: string
  place: string
  reads: readonly string[]
}

export interface WorkbookLayout {
  /** Input of `create --type xlsx --from` */
  tables: { name: string; rows: (string | number | boolean | null)[][] }[]
  /** Input of `sheet apply --ops` */
  looks: Record<string, unknown>[]
  /** By `Sheet!C4` */
  formulas: Map<string, PlacedFormula>
  /** Formulas that cannot be written; nothing is built then */
  problems: string[]
}

/** Decimal places of a kind in one sheet; an amount has the same ones in the whole workbook */
type Decimals = Record<'integer' | 'amount' | 'percent', number>

export function layOutWorkbook(sheets: readonly WorkbookSheet[]): WorkbookLayout {
  const layout: WorkbookLayout = { tables: [], looks: [], formulas: new Map(), problems: [] }
  const cells = sheets.flatMap((sheet) => sheet.rows.flat())
  const amount = mostDecimals(cells, 'amount') ? 2 : 0
  for (const sheet of sheets) {
    const placed = placeCells(sheet, formulaResolver(sheets, sheet), layout)
    layout.tables.push({ name: sheet.name, rows: placed.map((row) => row.map(valueOf)) })
    layout.looks.push(...looksOf(sheet, placed, amount))
  }
  return layout
}

const valueOf = (cell: SheetCell | null) => cell?.value ?? null

function mostDecimals(cells: readonly (SheetCell | null)[], kind: ColumnKind): number {
  return cells.reduce(
    (most, cell) => (cell?.kind === kind ? Math.max(most, cell.decimals ?? 0) : most),
    0,
  )
}

/** Every row of the sheet with its formulas in A1 addresses, the header first */
function placeCells(
  sheet: WorkbookSheet,
  resolve: ResolveFormula,
  { formulas, problems }: WorkbookLayout,
): (SheetCell | null)[][] {
  const place = (r: number, c: number, source: string, kind: ColumnKind) => {
    const where = `"${sheet.name}", ${placeOf(sheet, r, c)}`
    // the header is row 1 and `r` counts from 0
    const resolved = resolve(source, r + 2)
    if ('problem' in resolved) {
      problems.push(`${where}: ${resolved.problem}`)
      return null
    }
    if (resolved.sameRow.includes(c)) {
      problems.push(`${where}: the formula reads its own cell`)
      return null
    }
    formulas.set(`${sheet.name}!${columnLabel(c)}${r + 2}`, {
      source,
      place: where,
      reads: resolved.reads,
    })
    return { cell: { value: resolved.formula, kind } satisfies SheetCell, from: resolved.sameRow }
  }

  const body = sheet.rows.map((row, r) => {
    const out = row.map((cell, c) =>
      cell && isFormula(cell.value)
        ? (place(r, c, String(cell.value), cell.kind)?.cell ?? null)
        : cell,
    )
    // an empty row, left for the person to fill in or as a gap, computes nothing
    if (row.every((cell) => cell === null)) return out
    for (const [c, column] of sheet.columns.entries()) {
      if (!column.formula) continue
      const made = place(r, c, column.formula, column.kind)
      // a value nobody knew yet leaves what is computed from it open too
      const open = made?.from.map((f) => row[f]).find((cell) => cell && isOpen(cell))
      out[c] = open ? { ...open, kind: column.kind } : (made?.cell ?? null)
      if (open) formulas.delete(`${sheet.name}!${columnLabel(c)}${r + 2}`)
    }
    return out
  })

  const header = sheet.columns.map(({ title }): SheetCell => ({ value: title, kind: 'text' }))
  const { total } = sheet
  if (!total || body.length === 0) return [header, ...body]
  const r = body.length
  const totals = sheet.columns.map((column, c): SheetCell | null => {
    if (c === 0) return { value: total.label, kind: 'text' }
    if (!total.columns.includes(column.title)) return null
    // a ratio of totals, not a total of ratios
    const own = column.kind === 'percent' && column.formula
    const made = place(r, c, own || `=SUM([${sheet.name}!${column.title}])`, column.kind)
    const missing = made?.from.find((f) => !total.columns.includes(sheet.columns[f]!.title))
    if (missing !== undefined)
      problems.push(
        `"${sheet.name}", total: "${column.title}" is computed from "${sheet.columns[missing]!.title}", so add that column to "total" too`,
      )
    return made?.cell ?? null
  })
  return [header, ...body, totals]
}

/** ○○○ and the like where a number or a date belongs */
const isOpen = (cell: SheetCell): boolean =>
  cell.kind !== 'text' && typeof cell.value === 'string' && !isFormula(cell.value)

// ── The look ──

/** A formula whose result has a fraction more often than not */
const FRACTIONAL = /\/|\b(?:AVERAGE|AVERAGEIFS?|MEDIAN|STDEV|VAR)/i
const WHOLE = /\b(?:ROUND|ROUNDUP|ROUNDDOWN|INT|TRUNC|QUOTIENT)\s*\(/i

function numberFormat(cell: SheetCell, decimals: Decimals): string | null {
  const { kind, value } = cell
  if (kind === 'text' || typeof value === 'boolean') return null
  if (typeof value === 'string' && !isFormula(value)) return null
  if (kind === 'date') return 'yyyy-mm-dd'
  let places = decimals[kind]
  if (typeof value === 'string' && !WHOLE.test(value)) {
    if (kind === 'percent' || (kind === 'integer' && FRACTIONAL.test(value)))
      places = Math.max(places, 1)
  }
  const fraction = places ? `.${'0'.repeat(places)}` : ''
  return kind === 'percent' ? `0${fraction}%` : `#,##0${fraction}`
}

function looksOf(
  sheet: WorkbookSheet,
  placed: readonly (SheetCell | null)[][],
  amount: number,
): Record<string, unknown>[] {
  const looks: Record<string, unknown>[] = []
  const format = (range: string, value: Record<string, unknown>) =>
    looks.push({ op: 'format_range', sheet: sheet.name, range, format: value })
  const lastColumn = columnLabel(sheet.columns.length - 1)
  const body = placed.slice(1)

  if (body.length) format(`A2:${lastColumn}${placed.length}`, { verticalAlign: 'center' })
  let width = 0
  for (const [c, column] of sheet.columns.entries()) {
    const label = columnLabel(c)
    const cells = body.map((row) => row[c] ?? null)
    const decimals: Decimals = {
      amount,
      integer: mostDecimals(cells, 'integer'),
      percent: mostDecimals(cells, 'percent'),
    }
    const formats = cells.map((cell) => cell && numberFormat(cell, decimals))
    for (const { value, from, to } of runsOf(formats))
      if (value) format(`${label}${from + 2}:${label}${to + 2}`, { numberFormat: value })
    // said outright, so that a ○○○ stands where its number will
    if (body.length && column.kind !== 'text')
      format(`${label}2:${label}${placed.length}`, {
        horizontalAlign: column.kind === 'date' ? 'center' : 'right',
      })
    const px = columnWidth(column, cells, decimals)
    width += px
    looks.push({ op: 'set_col_width', sheet: sheet.name, column: label, widthPx: px })
    if (cells.some((cell) => cell?.kind === 'text' && textWidth(String(cell.value)) + PAD > px))
      format(`${label}2:${label}${placed.length}`, { wrapText: true })
  }

  format(`A1:${lastColumn}1`, {
    bold: true,
    fillColor: HEADER_FILL,
    horizontalAlign: 'center',
    verticalAlign: 'center',
    wrapText: true,
  })
  if (sheet.total && body.length)
    format(`A${placed.length}:${lastColumn}${placed.length}`, {
      bold: true,
      border: { type: 'top', color: RULE },
    })
  looks.push(
    { op: 'set_freeze', sheet: sheet.name, rows: 1, columns: 0 },
    {
      op: 'set_page_setup',
      sheet: sheet.name,
      paperSize: 9,
      orientation: width > PORTRAIT_PX ? 'landscape' : 'portrait',
      fitToWidth: 1,
      // as many pages down as the rows need
      fitToHeight: 0,
      margins: 'normal',
      // the grid of the screen, so that a printed table keeps its rows apart
      printGridlines: true,
      printTitles: '$1:$1',
    },
  )
  return looks
}

/** Neighbors with the same value as one range, 0-based */
function runsOf<T>(values: readonly T[]): { value: T; from: number; to: number }[] {
  const runs: { value: T; from: number; to: number }[] = []
  for (const [i, value] of values.entries()) {
    const last = runs.at(-1)
    if (last && last.value === value) last.to = i
    else runs.push({ value, from: i, to: i })
  }
  return runs
}

// ── Widths ──

/** A digit and a wide character of 11 pt text, in px */
const NARROW = 7.5
const WIDE = 15
const PAD = 20
const MIN_PX = 64
const MAX_PX = 380
/** A longer heading wraps, so that it does not make a narrow column wide */
const HEADING_PX = 140
/** What still reads well when it is shrunk to the width of an upright A4 page */
const PORTRAIT_PX = 780

/** Room for a result nobody has computed yet */
const RESULT_PX: Record<ColumnKind, number> = {
  text: 120,
  integer: 90,
  amount: 125,
  percent: 75,
  date: 100,
}

function textWidth(text: string): number {
  let widest = 0
  for (const line of text.split('\n')) {
    let width = 0
    for (const char of line) width += char.codePointAt(0)! >= 0x1100 ? WIDE : NARROW
    widest = Math.max(widest, width)
  }
  return widest
}

function columnWidth(
  column: SheetColumn,
  cells: readonly (SheetCell | null)[],
  decimals: Decimals,
): number {
  let widest = column.width ? column.width * NARROW + PAD : 0
  const fit = (px: number) => (widest = Math.max(widest, px))
  fit(Math.min(textWidth(column.title) * 1.1 + PAD, HEADING_PX))
  for (const cell of cells) {
    if (!cell) continue
    if (isFormula(cell.value)) fit(RESULT_PX[cell.kind])
    else if (typeof cell.value === 'number' && cell.kind === 'date') fit(RESULT_PX.date)
    else if (typeof cell.value === 'number' && cell.kind !== 'text' && cell.kind !== 'date')
      // a total of the column has a digit or two more
      fit(
        textWidth(
          cell.value.toLocaleString('en-US', { minimumFractionDigits: decimals[cell.kind] }),
        ) +
          PAD +
          2 * NARROW,
      )
    else fit(textWidth(String(cell.value)) + PAD)
  }
  return Math.round(Math.min(Math.max(widest, MIN_PX), MAX_PX))
}
