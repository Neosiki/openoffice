import { listOf, recordOf } from './command'

/**
 * One sheet as the model describes it: read, cleaned, or refused with the reason and the
 * place. What it looks like and where its cells lie is `workbook-layout.ts`.
 */

export const WORKBOOK_LIMITS = {
  sheets: 20,
  columns: 40,
  rows: 2_000,
  cells: 40_000,
  /** Excel's own */
  sheetName: 31,
  cellChars: 32_000,
} as const

export const COLUMN_KINDS = ['text', 'integer', 'amount', 'percent', 'date'] as const
export type ColumnKind = (typeof COLUMN_KINDS)[number]

export interface SheetCell {
  /** A text starting with "=" is a formula; a date is its serial number; a percent is a fraction */
  value: string | number | boolean
  kind: ColumnKind
  /** Decimal places the model wrote */
  decimals?: number
}

export interface SheetColumn {
  title: string
  kind: ColumnKind
  /** In characters */
  width?: number
  /** Fills the column: the same formula in every row that holds something */
  formula?: string
}

export interface WorkbookSheet {
  name: string
  columns: SheetColumn[]
  rows: (SheetCell | null)[][]
  total?: { label: string; columns: string[] }
}

/** For the model: "row 3, "Amount"" is easier to find in what it wrote than C4 */
export function placeOf(sheet: WorkbookSheet, row: number, column: number): string {
  const title = sheet.columns[column]?.title ?? ''
  return row < sheet.rows.length ? `row ${row + 1}, "${title}"` : `the total row, "${title}"`
}

export const isFormula = (value: unknown): boolean =>
  typeof value === 'string' && value.startsWith('=') && value.length > 1

/** The command writes every text that starts so as a formula, also "=" alone and a heading */
const looksComputed = (text: string): boolean => text.startsWith('=')
const NOT_A_TEXT = 'cannot start with "=": only a cell and the "formula" of a column are computed'

function clean(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
        .trim()
    : ''
}

function sheetName(raw: unknown): { name: string; problem?: string } {
  const name = clean(raw)
    .replace(/\s+/g, ' ')
    .replace(/^'+|'+$/g, '')
    .trim()
  if (!name) return { name, problem: 'needs a "name"' }
  const forbidden = [...new Set(name.match(/[[\]:*?/\\]/g) ?? [])]
  if (forbidden.length)
    return { name, problem: `a sheet name cannot hold ${forbidden.join(' ')}; write it without` }
  if (name.length > WORKBOOK_LIMITS.sheetName)
    return {
      name,
      problem: `a sheet name has at most ${WORKBOOK_LIMITS.sheetName} characters, this one has ${name.length}`,
    }
  if (name.toLowerCase() === 'history')
    return { name, problem: 'Excel keeps the sheet name "History" for itself; choose another' }
  return { name }
}

const DAY_MS = 86_400_000

/** Excel's serial number of a day, or null when there is no such day */
export function dateSerial(text: string): number | null {
  const match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(text)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  // the serials of 1900 are off by one in Excel itself
  if (year < 1901 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return Math.round((time - Date.UTC(1899, 11, 30)) / DAY_MS)
}

const GROUPED_NUMBER = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/

function decimalsOf(text: string): number {
  return Math.min(/\.(\d+)$/.exec(text)?.[1]?.length ?? 0, 2)
}

type CellRead = SheetCell | null | { problem: string }

function readCell(raw: unknown, columnKind: ColumnKind): CellRead {
  let kind = columnKind
  let value = raw
  if (raw && typeof raw === 'object') {
    const own = raw as { value?: unknown; kind?: unknown }
    if (Array.isArray(raw) || !('value' in own))
      return { problem: 'a cell is a text, a number, null, or {"value", "kind"}' }
    value = own.value
    if (own.kind !== undefined) {
      if (!isKind(own.kind)) return { problem: `kind is one of ${COLUMN_KINDS.join(', ')}` }
      kind = own.kind
    }
  }
  if (typeof value === 'boolean') return { value, kind }
  if (typeof value === 'number') return numberCell(value, kind)
  const text = clean(value)
  if (!text) return null
  if (text.length > WORKBOOK_LIMITS.cellChars)
    return { problem: `at most ${WORKBOOK_LIMITS.cellChars} characters fit in a cell` }
  if (isFormula(text)) {
    if (kind === 'text' && typeof raw === 'string')
      return {
        problem:
          'a formula in a text column needs the kind of its result: {"value": "=...", "kind": "amount"}',
      }
    return { value: text, kind }
  }
  if (looksComputed(text)) return { problem: `a text ${NOT_A_TEXT}` }
  // a blank to fill in, such as ○○○, stays a text in any column
  if (kind === 'text' || !/\d/.test(text)) return { value: text, kind }
  if (kind === 'date') {
    const serial = dateSerial(text)
    return serial === null
      ? { problem: `"${text}" is not a day written as YYYY-MM-DD` }
      : { value: serial, kind }
  }
  if (kind === 'percent') {
    const number = text.replace(/\s*%$/, '')
    if (number === text || !GROUPED_NUMBER.test(number))
      return { problem: `write a percent as a text such as "25%", not "${text}"` }
    return { value: fraction(number), kind, decimals: decimalsOf(number) }
  }
  if (!GROUPED_NUMBER.test(text))
    return {
      problem: `"${text}" is not a number. Write the number alone, or give the cell its own kind: {"value": "${text}", "kind": "${text.endsWith('%') ? 'percent' : 'text'}"}`,
    }
  return { value: Number(text.replaceAll(',', '')), kind, decimals: decimalsOf(text) }
}

function numberCell(value: number, kind: ColumnKind): CellRead {
  if (!Number.isFinite(value)) return { problem: 'not a number' }
  if (kind === 'date') return { problem: 'write a date as a text: "YYYY-MM-DD"' }
  // 0.5 may mean a half or half a percent: the text form has one reading
  if (kind === 'percent' && value !== 0)
    return { problem: `write a percent as a text such as "25%", not ${value}` }
  return { value, kind, decimals: decimalsOf(String(value)) }
}

/** 12.5 → 0.125 without the noise of a floating-point division */
function fraction(percent: string): number {
  return Number(`${percent.replaceAll(',', '')}e-2`)
}

const isKind = (value: unknown): value is ColumnKind =>
  (COLUMN_KINDS as readonly unknown[]).includes(value)

/** `problems` name the place; a sheet with a problem is not kept */
export function readSheet(raw: unknown): { sheet: WorkbookSheet; problems: string[] } {
  const given = recordOf(raw)
  const { name, problem } = sheetName(given.name)
  const problems: string[] = problem ? [problem] : []
  const sheet: WorkbookSheet = { name, columns: [], rows: [] }

  const columns = listOf(given.columns)
  if (columns.length > WORKBOOK_LIMITS.columns)
    problems.push(`at most ${WORKBOOK_LIMITS.columns} columns, this sheet has ${columns.length}`)
  for (const [i, column] of columns.slice(0, WORKBOOK_LIMITS.columns).entries()) {
    const { title: rawTitle, kind, width, formula: rawFormula } = recordOf(column)
    const title = clean(rawTitle).replace(/\s+/g, ' ')
    if (!title) problems.push(`column ${i + 1} needs a "title"`)
    else if (looksComputed(title)) problems.push(`column ${i + 1}: a title ${NOT_A_TEXT}`)
    else if (sheet.columns.some((c) => c.title === title))
      problems.push(`two columns are called "${title}"; give each its own title`)
    if (!isKind(kind)) problems.push(`column "${title}": kind is one of ${COLUMN_KINDS.join(', ')}`)
    const formula = clean(rawFormula)
    if (formula && !isFormula(formula))
      problems.push(`column "${title}": a formula starts with "="`)
    sheet.columns.push({
      title,
      kind: isKind(kind) ? kind : 'text',
      ...(typeof width === 'number' && width > 0 ? { width } : {}),
      ...(isFormula(formula) ? { formula } : {}),
    })
  }

  const rows = listOf(given.rows)
  if (rows.length > WORKBOOK_LIMITS.rows)
    problems.push(`at most ${WORKBOOK_LIMITS.rows} rows, this sheet has ${rows.length}`)
  for (const [r, row] of rows.slice(0, WORKBOOK_LIMITS.rows).entries()) {
    if (row !== null && !Array.isArray(row)) {
      problems.push(`row ${r + 1} is not a list of cells in the order of the columns`)
      continue
    }
    const cells = (row ?? []) as unknown[]
    if (cells.length > sheet.columns.length) {
      problems.push(`row ${r + 1} has ${cells.length} cells for ${sheet.columns.length} columns`)
      continue
    }
    sheet.rows.push(
      sheet.columns.map((column, c) => {
        if (column.formula) return null
        const cell = readCell(cells[c], column.kind)
        if (!cell || !('problem' in cell)) return cell
        problems.push(`row ${r + 1}, "${column.title}": ${cell.problem}`)
        return null
      }),
    )
  }

  if (given.total !== undefined && given.total !== null && given.total !== false) {
    const total = recordOf(given.total)
    const label = clean(total.label)
    const titles = listOf(total.columns).map((title) => clean(title).replace(/\s+/g, ' '))
    const unknown = titles.filter((title) => !sheet.columns.some((c) => c.title === title))
    if (!label || titles.length === 0)
      problems.push(
        'total is {"label", "columns"}: the word for the total row and the titles to add up',
      )
    else if (looksComputed(label)) problems.push(`the label of the total ${NOT_A_TEXT}`)
    else if (unknown.length)
      problems.push(`total names no column of this sheet: ${unknown.join(', ')}`)
    else if (titles.includes(sheet.columns[0]?.title ?? ''))
      problems.push('total cannot add up the first column: the label goes there')
    else sheet.total = { label, columns: titles }
  }
  return { sheet, problems }
}
