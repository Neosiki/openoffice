/**
 * What formulas read after cells were moved: cut and pasted, or pushed along by
 * inserted or deleted ones.
 *
 * The rules are Excel's. A reference to cells that all moved goes along, one to
 * cells that were written over is lost, and one that has both kinds follows
 * rules of its own; they were taken from what Excel makes of some 70,000
 * references around, across and in the moved cells, and give the same for each.
 */
import { columnIndex, columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { splitFormulaForRewrite } from '@genoffice/xlsx-gateway/domain/formula-shift'
import {
  FORMULA_REFERENCE_PATTERN,
  qualifierMatches,
} from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import type { CellSpan } from './formula-runs'

export interface CellMove {
  readonly kind: 'cut' | 'insert' | 'delete'
  /** The cut cells, the place of the new ones, or the deleted ones. */
  readonly range: CellSpan
  /** How far the moved cells go. Inserted and deleted ones push along one axis. */
  readonly down: number
  readonly right: number
  /** The names of the sheets; one and the same unless cells were cut. */
  readonly fromSheet: string
  readonly toSheet: string
}

const [LAST_ROW, LAST_COLUMN] = [MAX_GRID_ROWS - 1, MAX_GRID_COLUMNS - 1]

export const shifted = (span: CellSpan, down: number, right: number): CellSpan => ({
  startRow: span.startRow + down,
  endRow: span.endRow + down,
  startColumn: span.startColumn + right,
  endColumn: span.endColumn + right,
})

export const isInside = (a: CellSpan, b: CellSpan): boolean =>
  a.startRow >= b.startRow &&
  a.endRow <= b.endRow &&
  a.startColumn >= b.startColumn &&
  a.endColumn <= b.endColumn

export const crosses = (a: CellSpan, b: CellSpan): boolean =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

export const commonCells = (a: CellSpan, b: CellSpan): CellSpan => ({
  startRow: Math.max(a.startRow, b.startRow),
  endRow: Math.min(a.endRow, b.endRow),
  startColumn: Math.max(a.startColumn, b.startColumn),
  endColumn: Math.min(a.endColumn, b.endColumn),
})

/** Rows for columns and the other way round. */
const flipped = (a: CellSpan): CellSpan => ({
  startRow: a.startColumn,
  endRow: a.endColumn,
  startColumn: a.startRow,
  endColumn: a.endRow,
})

const inOrder = (a: CellSpan): CellSpan => ({
  startRow: Math.min(a.startRow, a.endRow),
  endRow: Math.max(a.startRow, a.endRow),
  startColumn: Math.min(a.startColumn, a.endColumn),
  endColumn: Math.max(a.startColumn, a.endColumn),
})

const hasColumns = (a: CellSpan, b: CellSpan): boolean =>
  b.startColumn <= a.startColumn && b.endColumn >= a.endColumn
const hasRows = (a: CellSpan, b: CellSpan): boolean =>
  b.startRow <= a.startRow && b.endRow >= a.endRow
const hasRow = (a: CellSpan, row: number): boolean => a.startRow <= row && a.endRow >= row
const hasColumn = (a: CellSpan, column: number): boolean =>
  a.startColumn <= column && a.endColumn >= column

/** The cells that move along on the sheet the move is made on. */
export function movingCells({ kind, range, down }: CellMove): CellSpan {
  if (kind === 'cut') return range
  if (kind === 'insert') {
    return down > 0 ? { ...range, endRow: LAST_ROW } : { ...range, endColumn: LAST_COLUMN }
  }
  return down < 0
    ? { ...range, startRow: range.endRow + 1, endRow: LAST_ROW }
    : { ...range, startColumn: range.endColumn + 1, endColumn: LAST_COLUMN }
}

/** The cells whose content is gone: written over, or deleted. */
export function lostCells({ kind, range, down, right }: CellMove): CellSpan | null {
  if (kind === 'insert') return null
  return kind === 'cut' ? shifted(range, down, right) : range
}

/** What is left of a range without the cells of `gone` that take up an edge of it. */
function without(a: CellSpan, gone: CellSpan): CellSpan {
  if (!crosses(a, gone)) return a
  if (hasColumns(a, gone)) {
    if (gone.startRow <= a.startRow) return { ...a, startRow: gone.endRow + 1 }
    if (gone.endRow >= a.endRow) return { ...a, endRow: gone.startRow - 1 }
  }
  if (hasRows(a, gone)) {
    if (gone.startColumn <= a.startColumn) return { ...a, startColumn: gone.endColumn + 1 }
    if (gone.endColumn >= a.endColumn) return { ...a, endColumn: gone.startColumn - 1 }
  }
  return a
}

/** The same, but only where the cells written over go on beyond the edge. */
function writtenInto(a: CellSpan, over: CellSpan): CellSpan {
  const left = { ...a }
  if (hasColumns(a, over)) {
    if (over.startRow < a.startRow && over.endRow >= a.startRow) left.startRow = over.endRow + 1
    if (over.endRow > a.endRow && over.startRow <= a.endRow) left.endRow = over.startRow - 1
  }
  if (hasRows(a, over)) {
    if (over.startColumn < a.startColumn && over.endColumn >= a.startColumn) {
      left.startColumn = over.endColumn + 1
    }
    if (over.endColumn > a.endColumn && over.startColumn <= a.endColumn) {
      left.endColumn = over.startColumn - 1
    }
  }
  return left
}

/** A range the cut cells left straight up or down, with some of its cells among them. */
function cutDown(a: CellSpan, from: CellSpan, down: number): CellSpan {
  const over = shifted(from, down, 0)
  if (!hasColumns(a, from)) return a
  const [top, bottom] = [hasRow(from, a.startRow), hasRow(from, a.endRow)]
  if (!top && !bottom) return writtenInto(a, over)
  const outwards = bottom ? down > 0 : down < 0
  // Cells that pass over all the rest leave the range as it is.
  if (!outwards && !crosses(a, over)) return a
  const flush = bottom ? from.endRow === a.endRow : from.startRow === a.startRow
  const reaches = hasRow(over, bottom ? a.startRow : a.endRow)
  if (outwards || (!flush && !reaches)) {
    return bottom ? { ...a, endRow: a.endRow + down } : { ...a, startRow: a.startRow + down }
  }
  const rest = bottom ? { ...a, endRow: from.startRow - 1 } : { ...a, startRow: from.endRow + 1 }
  const [first, last] = bottom ? [from.startRow, a.endRow] : [a.startRow, from.endRow]
  return {
    ...a,
    startRow: Math.min(rest.startRow, first + down),
    endRow: Math.max(rest.endRow, last + down),
  }
}

type Edge = 'top' | 'bottom' | 'left' | 'right'
const OPPOSITE: Readonly<Record<Edge, Edge>> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

/** The edges of a range that lie in other cells as a whole. */
function edgesIn(a: CellSpan, b: CellSpan): Edge[] {
  const edges: Edge[] = []
  if (hasColumns(a, b)) {
    if (hasRow(b, a.startRow)) edges.push('top')
    if (hasRow(b, a.endRow)) edges.push('bottom')
  }
  if (hasRows(a, b)) {
    if (hasColumn(b, a.startColumn)) edges.push('left')
    if (hasColumn(b, a.endColumn)) edges.push('right')
  }
  return edges
}

/** A range the cut cells left aslant, with some of its cells among them. */
function cutAslant(a: CellSpan, from: CellSpan, down: number, right: number): CellSpan | null {
  const over = shifted(from, down, right)
  if (!crosses(a, over)) return a
  const [taken, covered] = [edgesIn(a, from), edgesIn(a, over)]
  const along = (): CellSpan => shifted(commonCells(a, from), down, right)
  if (isInside(a, over)) return taken.length > 0 ? along() : null
  if (covered.length === 0) return a
  if (taken.length > 0) {
    return taken.some((edge) => covered.includes(OPPOSITE[edge])) ? along() : a
  }
  const goes = (row: number, column: number): boolean =>
    hasRow(from, row) && hasColumn(from, column)
  const corners = [
    [a.startRow, a.startColumn],
    [a.startRow, a.endColumn],
    [a.endRow, a.startColumn],
    [a.endRow, a.endColumn],
  ] as const
  if (
    corners.some(
      ([row, column]) => goes(row, column) && hasRow(over, row) && hasColumn(over, column),
    )
  ) {
    return a
  }
  const [first, beside, below, last] = corners.map(([row, column]) => goes(row, column))
  const columns = covered.includes('top') || covered.includes('bottom')
  const rows = covered.includes('left') || covered.includes('right')
  let { startRow, endRow, startColumn, endColumn } = a
  if (first || (beside && rows)) startRow += down
  if (first || (below && columns)) startColumn += right
  if (last || (below && rows)) endRow += down
  if (last || (beside && columns)) endColumn += right
  if (covered.includes('top')) {
    if (last) startRow = over.startRow
    else if (over.startRow < a.startRow) startRow = over.endRow + 1
  }
  if (covered.includes('bottom')) {
    if (first) endRow = over.endRow
    else if (over.endRow > a.endRow) endRow = over.startRow - 1
  }
  if (covered.includes('left')) {
    if (last) startColumn = over.startColumn
    else if (over.startColumn < a.startColumn) startColumn = over.endColumn + 1
  }
  if (covered.includes('right')) {
    if (first) endColumn = over.endColumn
    else if (over.endColumn > a.endColumn) endColumn = over.startColumn - 1
  }
  return inOrder({ startRow, endRow, startColumn, endColumn })
}

/** Edges that lie in the pushed cells go along with them. */
function pushed(a: CellSpan, moving: CellSpan, down: number, right: number): CellSpan {
  if (isInside(a, moving)) return shifted(a, down, right)
  const next = { ...a }
  if (down !== 0 && hasColumns(a, moving)) {
    if (hasRow(moving, a.startRow)) next.startRow += down
    if (hasRow(moving, a.endRow)) next.endRow += down
  }
  if (right !== 0 && hasRows(a, moving)) {
    if (hasColumn(moving, a.startColumn)) next.startColumn += right
    if (hasColumn(moving, a.endColumn)) next.endColumn += right
  }
  return next
}

/** What a range of cells is after the move on its own sheet; null: nothing. */
export function movedRange(a: CellSpan, move: CellMove): CellSpan | null {
  const { kind, range, down, right } = move
  if (kind === 'insert') return pushed(a, movingCells(move), down, right)
  if (kind === 'delete') {
    if (isInside(a, range)) return null
    return pushed(without(a, range), movingCells(move), down, right)
  }
  if (isInside(a, range)) return shifted(a, down, right)
  const over = shifted(range, down, right)
  if (!crosses(a, range)) return isInside(a, over) ? null : writtenInto(a, over)
  if (right === 0) return cutDown(a, range, down)
  if (down === 0) return flipped(cutDown(flipped(a), flipped(range), right))
  return cutAslant(a, range, down, right)
}

// ------------------------------------------------------------------ the texts

const REFERENCE_PART = /^(\$?)([A-Z]*)(\$?)([0-9]*)$/

/** The cells a reference names. */
interface Reference extends CellSpan {
  readonly text: string
  /** All cells of these columns or rows. */
  readonly whole: 'columns' | 'rows' | null
}

export function referencedCells(text: string): Reference {
  const [first = '', second = first] = text.split(':')
  const [, , startColumn = '', , startRow = ''] = REFERENCE_PART.exec(first) ?? []
  const [, , endColumn = '', , endRow = ''] = REFERENCE_PART.exec(second) ?? []
  if (startRow === '') {
    const [a, b] = [columnIndex(startColumn), columnIndex(endColumn)]
    const columns = { startColumn: Math.min(a, b), endColumn: Math.max(a, b) }
    return { text, whole: 'columns', startRow: 0, endRow: LAST_ROW, ...columns }
  }
  const [a, b] = [Number(startRow) - 1, Number(endRow) - 1]
  const rows = { startRow: Math.min(a, b), endRow: Math.max(a, b) }
  if (startColumn === '') {
    return { text, whole: 'rows', ...rows, startColumn: 0, endColumn: LAST_COLUMN }
  }
  const [c, d] = [columnIndex(startColumn), columnIndex(endColumn)]
  return { text, whole: null, ...rows, startColumn: Math.min(c, d), endColumn: Math.max(c, d) }
}

/** The reference for other cells, with its `$` signs where they were. */
function written(reference: Reference, cells: CellSpan): string {
  const { whole } = reference
  const part = whole === 'rows' ? cells.endColumn < LAST_COLUMN : cells.endRow < LAST_ROW
  if (whole && part) {
    // The cells of whole lines that went to another sheet are named one by one.
    const [first, last] = [
      [cells.startRow, cells.startColumn],
      [cells.endRow, cells.endColumn],
    ].map(([row = 0, column = 0]) =>
      whole === 'rows' ? `$${columnLabel(column)}${row + 1}` : `${columnLabel(column)}$${row + 1}`,
    )
    return `${first}:${last}`
  }
  return reference.text
    .split(':')
    .map((part, at) =>
      part.replace(REFERENCE_PART, (_all, a: string, column: string, b: string, row: string) => {
        const [line, letter] =
          at === 0 ? [cells.startRow, cells.startColumn] : [cells.endRow, cells.endColumn]
        return `${a}${column && columnLabel(letter)}${b}${row && String(line + 1)}`
      }),
    )
    .join(':')
}

const PLAIN_SHEET_NAME = /^[\p{L}_][\p{L}\p{N}_.]*$/u
/// Names that would read as a cell without quotes.
const LIKE_A_CELL = /^(?:[A-Z]{1,3}[0-9]+|R[0-9]*C[0-9]*|TRUE|FALSE)$/i

/** A sheet's name as it stands in formulas. */
export const sheetQualifier = (name: string): string =>
  PLAIN_SHEET_NAME.test(name) && !LIKE_A_CELL.test(name) ? name : `'${name.replaceAll("'", "''")}'`

const covers = (reference: Reference, range: CellSpan): boolean =>
  reference.whole === null ||
  (reference.whole === 'columns'
    ? range.startRow === 0 && range.endRow === LAST_ROW
    : range.startColumn === 0 && range.endColumn === LAST_COLUMN)

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
const sameCells = (a: CellSpan, b: CellSpan): boolean => isInside(a, b) && isInside(b, a)

export interface MovedFormula {
  readonly text: string
  /** It reads other cells than before. */
  readonly changed: boolean
}

/**
 * A formula of a cell on `sheet` after the move. `goes`: the cell is one of
 * those that move.
 */
export function movedFormula(
  text: string,
  move: CellMove,
  sheet: string,
  goes: boolean,
): MovedFormula {
  const { fromSheet, toSheet, range, down, right } = move
  const across = !sameName(fromSheet, toSheet)
  const host = goes ? toSheet : sheet
  let changed = false
  const segments = splitFormulaForRewrite(text).map((segment, index) =>
    index % 2 === 1
      ? segment
      : segment.replace(
          FORMULA_REFERENCE_PATTERN,
          (full, lead: string, qualifier: string | undefined, token: string) => {
            const on = (name: string): boolean =>
              qualifier === undefined ? sameName(sheet, name) : qualifierMatches(qualifier, name)
            const [leaves, arrives] = [on(fromSheet), across && on(toSheet)]
            const reference = referencedCells(token)
            let target: string | undefined
            let cells: CellSpan | null = reference
            const part = across && leaves && goes && crosses(reference, range)
            if (part || (across && leaves && isInside(reference, range))) {
              cells = shifted(commonCells(reference, range), down, right)
              target = toSheet
            } else if (leaves && covers(reference, range)) {
              cells = across ? without(reference, range) : movedRange(reference, move)
            } else if (arrives && covers(reference, range)) {
              const over = shifted(range, down, right)
              cells = isInside(reference, over) ? null : writtenInto(reference, over)
            }
            const all = isInside(reference, movingCells(move)) && leaves
            if (!cells || (!all && !sameCells(cells, reference))) changed = true
            // Where the formula goes, the names of its own sheet's cells need the sheet.
            if (target === undefined && qualifier === undefined && !sameName(host, sheet)) {
              target = sheet
            }
            const own = target !== undefined && qualifier === undefined && sameName(target, host)
            const name = own ? undefined : target === undefined ? qualifier : sheetQualifier(target)
            const prefix = `${lead}${name === undefined ? '' : `${name}!`}`
            if (!cells) return `${prefix}#REF!`
            if (name === qualifier && sameCells(cells, reference)) return full
            const { startRow, endRow, startColumn, endColumn } = cells
            return `${prefix}${written(reference, {
              startRow,
              endRow: Math.min(endRow, LAST_ROW),
              startColumn,
              endColumn: Math.min(endColumn, LAST_COLUMN),
            })}`
          },
        ),
  )
  return { text: segments.join(''), changed }
}
