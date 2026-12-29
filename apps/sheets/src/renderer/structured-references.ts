/**
 * Structured references: Table1[Amount], Table1[[#This Row],[Price]:[Qty]]. A
 * column filled down a table names its cells this way, so for the app's own
 * calculation they are ranges like any others.
 */
import { splitFormulaForRewrite } from '@genoffice/xlsx-gateway/domain/formula-shift'

import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'

import type { FormulaNode, NameReader } from './formula-parse'
import { FormulaError } from './formula-scalars'
import { sheetQualifier } from './moved-cells'

export interface TablePlace {
  readonly name: string
  readonly sheetId: string
  /** The name of the sheet. */
  readonly sheet: string
  /** The rows between the header and the totals. */
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  /** The names of all its columns, in order. */
  readonly columns: readonly string[]
  readonly hasHeader: boolean
  readonly hasTotals: boolean
}

/** By their names, lowercased. */
export type TablePlaces = ReadonlyMap<string, TablePlace>

/** The rows a formula was filled into. */
export interface FormulaRows {
  readonly row: number
  readonly count: number
}

const COLUMN_TEXT = String.raw`((?:[^[\]']|'[\s\S])*)`
/// [Price], [Price]:[Qty] or [#Totals], up to the next of them.
const PART = new RegExp(
  String.raw`^\s*\[${COLUMN_TEXT}\](?:\s*:\s*\[${COLUMN_TEXT}\])?\s*(?:,\s*|$)`,
)
const ROW_KEYWORDS: ReadonlySet<string> = new Set([
  '#all',
  '#data',
  '#headers',
  '#totals',
  '#this row',
])

interface Specifier {
  readonly rows: ReadonlySet<string>
  /** The first and last column as named; null: all of them. */
  readonly columns: readonly [first: string, last: string] | null
}

/** What stands between the brackets behind a table's name; null: not something Excel writes there. */
function specifierOf(inside: string): Specifier | null {
  const rows = new Set<string>()
  let columns: [string, string] | null = null
  let rest = inside.trim()
  // One name or keyword of its own needs no brackets.
  if (rest !== '' && !rest.startsWith('[')) rest = `[${inside}]`
  while (rest !== '') {
    const part = PART.exec(rest)
    if (!part) return null
    const [all, first = '', last] = part
    if (first.startsWith('#') && last === undefined) rows.add(first.toLowerCase())
    else if (columns || first.startsWith('@')) return null
    else columns = [first, last ?? first]
    rest = rest.slice(all.length)
  }
  return [...rows].every((keyword) => ROW_KEYWORDS.has(keyword)) ? { rows, columns } : null
}

/** A column's name as names are compared: letter case and the kind of line break aside. */
const columnKey = (name: string): string =>
  name
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_all, code: string) =>
      String.fromCharCode(parseInt(code, 16)),
    )
    .replace(/\r\n?/g, '\n')
    .toLowerCase()

/// In a formula an apostrophe stands before the characters that mean something there.
const written = (name: string): string => name.replace(/'([\s\S])/g, '$1')

/**
 * The cells of a table that a reference names, for formulas in these rows (null:
 * it is not known which); null: what it names is not known.
 */
export function structuredRange(
  table: TablePlace,
  inside: string,
  formula: FormulaRows | null,
): FormulaNode | null {
  const specifier = specifierOf(inside)
  if (!specifier) return null
  const { rows, columns } = specifier
  const names = table.columns.map(columnKey)
  const [first, last] = columns
    ? columns.map((name) => names.indexOf(columnKey(written(name))))
    : [0, names.length - 1]
  if (first === undefined || last === undefined || first < 0 || last < 0) return null
  const range = {
    kind: 'range' as const,
    sheet: table.sheet,
    startColumn: table.startColumn + Math.min(first, last),
    endColumn: table.startColumn + Math.max(first, last),
  }
  const { startRow, endRow } = table
  if (rows.has('#this row')) {
    if (rows.size > 1 || !formula) return null
    // On another sheet too it is the row of the same number.
    const [top, bottom] = [formula.row, formula.row + formula.count - 1]
    if (bottom < startRow || top > endRow) return { kind: 'value', value: FormulaError.VALUE }
    if (top < startRow || bottom > endRow) return null
    return { ...range, startRow: top, endRow: top, startMoves: true, endMoves: true }
  }
  const has = (keyword: string): boolean => rows.has(keyword) || rows.has('#all')
  const lines = [
    ...(has('#headers') && table.hasHeader ? [startRow - 1] : []),
    ...(has('#data') || rows.size === 0 ? [startRow, endRow] : []),
    ...(has('#totals') && table.hasTotals ? [endRow + 1] : []),
  ]
  if (lines.length === 0) return { kind: 'value', value: FormulaError.REF }
  return {
    ...range,
    ...{ startRow: lines[0]!, endRow: lines.at(-1)!, startMoves: false, endMoves: false },
  }
}

/**
 * Reads the names of tables for `parseFormula`. `named` gets every table that
 * is, and with ALL_ROWS behind it one that is not named for a single row only.
 */
export function tableReader(
  tables: TablePlaces | undefined,
  formula: FormulaRows | null,
  named?: Set<string>,
): NameReader | undefined {
  if (!tables || tables.size === 0) return undefined
  return (name, inside) => {
    const key = name.toLowerCase()
    const table = tables.get(key)
    const node = table ? structuredRange(table, inside ?? '', formula) : null
    if (node) named?.add(key)
    if (node?.kind === 'range' && !node.startMoves) named?.add(key + ALL_ROWS)
    return node
  }
}

const ALL_ROWS = '[]'

/// A sheet's name in quotes is passed over; it may have that of a table in it.
const NAMES = /'(?:[^']|'')*'|[\p{L}_\\][\p{L}\p{N}_.\\?]*/gu

/**
 * A formula with something else in place of its names and what is in the
 * brackets behind them (null: there are none); null: that stays as it is.
 */
function replaceNames(
  formula: string,
  replace: (name: string, inside: string | null) => string | null,
): string {
  // The odd ones are texts, and brackets with all that is in them.
  const segments = splitFormulaForRewrite(formula)
  let result = ''
  for (let at = 0; at < segments.length; at += 2) {
    const [segment = '', enclosed = ''] = segments.slice(at, at + 2)
    let taken = false
    result += segment.replace(NAMES, (name, start: number) => {
      const [before, after] = [segment[start - 1], segment[start + name.length]]
      if (name.startsWith("'") || before === '!' || after === '!' || after === '(') return name
      const isLast = after === undefined && enclosed.startsWith('[')
      const instead = replace(name, isLast ? enclosed.slice(1, -1) : null)
      if (instead === null) return name
      taken = isLast
      return instead
    })
    if (!taken) result += enclosed
  }
  return result
}

/** Whether a formula names a table there is not, as after it was given another name. */
export function namesNoTable(formula: string, tables: TablePlaces | undefined): boolean {
  let isLost = false
  replaceNames(formula, (name, inside) => {
    if (inside !== null && !tables?.has(name.toLowerCase())) isLost = true
    return null
  })
  return isLost
}

/** A formula after the table `from` was named `to`. */
export function renamedTable(formula: string, from: string, to: string): string {
  const key = from.toLowerCase()
  return replaceNames(formula, (name, inside) =>
    name.toLowerCase() === key ? `${to}${inside === null ? '' : `[${inside}]`}` : null,
  )
}

/** A formula in a row of the sheet (null: none) with references to cells for those to the table. */
export function withoutTable(formula: string, table: TablePlace, row: number | null): string {
  const key = table.name.toLowerCase()
  return replaceNames(formula, (name, inside) => {
    if (name.toLowerCase() !== key) return null
    const node = structuredRange(table, inside ?? '', row === null ? null : { row, count: 1 })
    if (node?.kind === 'value') return (node.value as FormulaError).code
    if (node?.kind !== 'range') return null
    const { startRow, endRow, startColumn, endColumn, startMoves } = node
    const cell = (column: number, line: number): string =>
      `$${columnLabel(column)}${startMoves ? '' : '$'}${line + 1}`
    const [first, last] = [cell(startColumn!, startRow!), cell(endColumn!, endRow!)]
    return `${sheetQualifier(table.sheet)}!${first === last ? first : `${first}:${last}`}`
  })
}

/**
 * What a table has to do with the formulas that name it, by the names
 * `tableReader` gives; a formula is worth calculating again when that changes.
 * Where the table is does not matter: its cells moved along with it.
 */
export function tableShapes(tables: TablePlaces): Map<string, string> {
  const shapes = new Map<string, string>()
  for (const [key, { columns, startRow, endRow, hasHeader, hasTotals }] of tables) {
    shapes.set(key, columns.join('\0'))
    shapes.set(key + ALL_ROWS, `${endRow - startRow} ${hasHeader} ${hasTotals}`)
  }
  return shapes
}
