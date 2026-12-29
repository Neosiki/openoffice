/**
 * The formulas of a loaded sheet that Univer does not hold: the grid has only
 * their results, and this has the text. A column of filled-down formulas is one
 * stretch with the text of its first row, so a sheet of half a million formulas
 * costs a few entries, and what moves the cells about (inserted rows, a sort)
 * changes those few and not every cell.
 */
import { columnIndex, columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import {
  offsetFormulaRefs,
  sortedFormulaRefs,
  splitFormulaForRewrite,
} from '@genoffice/xlsx-gateway/domain/formula-shift'
import {
  FORMULA_REFERENCE_PATTERN,
  qualifierMatches,
  type RowColumnOp,
} from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '@genoffice/xlsx-gateway/shared/grid-bounds'

import { lostCells, movedFormula, movingCells, sheetQualifier, type CellMove } from './moved-cells'

export interface FormulaRun {
  readonly column: number
  readonly row: number
  readonly count: number
  /** The formula of the first row; the others are it, filled down. */
  readonly text: string
  /** The result in the file is missing, or is one for other cells. */
  readonly stale?: true
  /** An array formula, and the cells its result fills from this one on. */
  readonly spilled?: { readonly rows: number; readonly columns: number }
}

export interface CellSpan {
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

/** The cells of a stretch. */
export const spanOf = (run: FormulaRun): CellSpan => ({
  startRow: run.row,
  endRow: run.row + run.count - 1,
  startColumn: run.column,
  endColumn: run.column,
})

export function runTextAt(run: FormulaRun, row: number): string {
  return offsetFormulaRefs(run.text, row - run.row, 0)
}

const endOf = (run: FormulaRun): number => run.row + run.count

/** The rows `[first, last]` of a stretch as a stretch of their own. */
export function partOfRun(run: FormulaRun, first: number, last: number): FormulaRun {
  if (first === run.row && last === endOf(run) - 1) return run
  return { ...run, row: first, count: last - first + 1, text: runTextAt(run, first) }
}

/**
 * A stretch filled into the rows `[first, last]`. Those where it would name a
 * cell off the sheet are on their own: nothing can be filled down from #REF!.
 */
function filledInto(run: FormulaRun, first: number, last: number): FormulaRun[] {
  const at = (row: number, count: number): FormulaRun => ({
    ...run,
    ...{ row, count, text: runTextAt(run, row) },
  })
  const isOff = (row: number): boolean =>
    runTextAt(run, row).includes('#REF!') && !run.text.includes('#REF!')
  let [top, bottom] = [first, last]
  while (top <= bottom && isOff(top)) top += 1
  while (bottom > top && isOff(bottom)) bottom -= 1
  const alone = (from: number, to: number): FormulaRun[] =>
    Array.from({ length: Math.max(0, to - from) }, (_unused, index) => at(from + index, 1))
  return [
    ...alone(first, top),
    ...(top <= bottom ? [at(top, bottom - top + 1)] : []),
    ...alone(Math.max(top, bottom + 1), last + 1),
  ]
}

/** It reads other rows of a named sheet from row to row: a sort does not leave it filled down. */
const namesSheets = ({ text }: FormulaRun): boolean =>
  text.includes('!') && sortedFormulaRefs(text, 1) !== offsetFormulaRefs(text, 1, 0)

const goesOn = (last: FormulaRun, next: FormulaRun): boolean =>
  endOf(last) === next.row &&
  last.stale === next.stale &&
  !last.spilled &&
  !next.spilled &&
  runTextAt(last, next.row) === next.text

/** Stretches in the order of their rows, joined where one goes on as the next. */
function joined(runs: readonly FormulaRun[]): FormulaRun[] {
  const result: FormulaRun[] = []
  for (const run of runs) {
    const last = result.at(-1)
    if (last && goesOn(last, run)) {
      result[result.length - 1] = { ...last, count: last.count + run.count }
    } else result.push(run)
  }
  return result
}

export class FormulaRuns {
  /** Per column, by first row. The lists are replaced, never changed. */
  private columns = new Map<number, readonly FormulaRun[]>()

  get size(): number {
    let cells = 0
    for (const runs of this.columns.values()) for (const run of runs) cells += run.count
    return cells
  }

  /** What there is now, for `restore`. */
  snapshot(): ReadonlyMap<number, readonly FormulaRun[]> {
    return new Map(this.columns)
  }

  restore(snapshot: ReadonlyMap<number, readonly FormulaRun[]>): void {
    this.columns = new Map(snapshot)
  }

  runAt(row: number, column: number): FormulaRun | undefined {
    const runs = this.columns.get(column)
    if (!runs) return undefined
    const run = runs[firstEndingAfter(runs, row)]
    return run && run.row <= row ? run : undefined
  }

  textAt(row: number, column: number): string | undefined {
    const run = this.runAt(row, column)
    return run && runTextAt(run, row)
  }

  *runs(): IterableIterator<FormulaRun> {
    for (const runs of this.columns.values()) yield* runs
  }

  /** The stretches with cells in the range, and their first and last row in it. */
  *overlapping(
    range: CellSpan,
  ): IterableIterator<readonly [run: FormulaRun, first: number, last: number]> {
    const { startRow, endRow, startColumn, endColumn } = range
    const columns =
      startColumn === endColumn
        ? [startColumn]
        : [...this.columns.keys()].filter((at) => at >= startColumn && at <= endColumn)
    for (const column of columns) {
      const runs = this.columns.get(column) ?? []
      for (let at = firstEndingAfter(runs, startRow); at < runs.length; at += 1) {
        const run = runs[at]!
        if (run.row > endRow) break
        yield [run, Math.max(run.row, startRow), Math.min(endOf(run) - 1, endRow)]
      }
    }
  }

  /** The stretches in the range, cut to it. */
  *within(range: CellSpan): IterableIterator<FormulaRun> {
    for (const [run, first, last] of this.overlapping(range)) yield partOfRun(run, first, last)
  }

  /** Adds a stretch below every one the column has. */
  append(run: FormulaRun): void {
    const runs = (this.columns.get(run.column) ?? []) as FormulaRun[]
    const last = runs.at(-1)
    // A fill that crosses two blocks of the load goes on as one stretch.
    const grown = last ? joined([last, run]) : [run]
    if (last) runs.pop()
    runs.push(...grown)
    this.columns.set(run.column, runs)
  }

  /** Takes the formulas of these rows away; whether there were any. */
  cut(column: number, first: number, last: number): boolean {
    const runs = this.columns.get(column)
    if (!runs) return false
    const start = firstEndingAfter(runs, first)
    let end = start
    while (end < runs.length && runs[end]!.row <= last) end += 1
    if (end === start) return false
    const [above, below] = [runs[start]!, runs[end - 1]!]
    const kept = [
      ...(above.row < first ? [partOfRun(above, above.row, first - 1)] : []),
      ...(endOf(below) - 1 > last ? [partOfRun(below, last + 1, endOf(below) - 1)] : []),
    ]
    this.setColumn(column, [...runs.slice(0, start), ...kept, ...runs.slice(end)])
    return true
  }

  /** Puts stretches of one column in place of what the cells had. */
  put(column: number, added: readonly FormulaRun[]): void {
    for (const run of added) this.cut(column, run.row, endOf(run) - 1)
    const runs = [...(this.columns.get(column) ?? []), ...added]
    this.setColumn(column, joined(runs.sort((a, b) => a.row - b.row)))
  }

  private setColumn(column: number, runs: readonly FormulaRun[]): void {
    if (runs.length > 0) this.columns.set(column, runs)
    else this.columns.delete(column)
  }

  /**
   * Follows a sort: `from` names, for each row of the range, the row its cells
   * came from. A formula goes along as when it is copied, so rows of the same
   * stretch go on as one, whichever of its rows they were. A reference with a
   * sheet name stays as it is (sortedFormulaRefs): such rows are each their own.
   */
  reorder(range: CellSpan, from: readonly number[]): void {
    for (const column of [...this.columns.keys()]) {
      if (column < range.startColumn || column > range.endColumn) continue
      const whole = this.runAt(range.startRow, column)
      if (whole && endOf(whole) > range.endRow && !namesSheets(whole)) continue
      const moved: FormulaRun[] = []
      let run: FormulaRun | undefined
      let isAlone = false
      let first = range.startRow
      const close = (end: number): void => {
        if (run) moved.push(...filledInto(run, first, end - 1))
      }
      for (let row = range.startRow; row <= range.endRow; row += 1) {
        const source = from[row - range.startRow] ?? row
        const isInside = run && source >= run.row && source < endOf(run)
        if (isInside && !run!.spilled && !isAlone) continue
        close(row)
        run = this.runAt(source, column)
        first = row
        isAlone = run !== undefined && namesSheets(run)
        if (run && isAlone) {
          const text = sortedFormulaRefs(runTextAt(run, source), row - source)
          run = { ...run, row, count: 1, text }
        }
      }
      close(range.endRow + 1)
      this.cut(column, range.startRow, range.endRow)
      this.put(column, joined(moved))
    }
  }

  /**
   * Follows inserted, deleted or moved lines of the sheet `name`; `own`: these
   * are that sheet's formulas. Gives the stretches that read more or fewer cells
   * than before.
   */
  shift(op: RowColumnOp, name: string, own: boolean): FormulaRun[] {
    const lines = linesOf(op)
    const applies = (qualifier: string | undefined): boolean =>
      qualifier === undefined ? own : qualifierMatches(qualifier, name)
    const resized: FormulaRun[] = []
    const next = new Map<number, FormulaRun[]>()
    for (const [column, runs] of this.columns) {
      const at = own && lines.axis === 'column' ? lines.move(column, column)?.[0] : column
      if (at === undefined) continue
      const shifted: FormulaRun[] = []
      for (const run of runs) {
        const pieces = lines.axis === 'row' ? piecesOf(run, lines, applies, own) : [run]
        for (const piece of pieces) {
          const row =
            own && lines.axis === 'row' ? lines.move(piece.row, piece.row)?.[0] : piece.row
          if (row === undefined) continue
          const { text, changed } = shiftedText(piece.text, lines, applies)
          const moved = { ...piece, column: at, row, text }
          shifted.push(moved)
          if (changed) resized.push(moved)
        }
      }
      if (shifted.length > 0) next.set(at, joined(shifted.sort((a, b) => a.row - b.row)))
    }
    this.columns = next
    return resized
  }

  /** A formula, as it reads now, that these deleted lines would leave without a cell it names. */
  losing(op: RowColumnOp, name: string, own: boolean): string | undefined {
    const lines = linesOf(op)
    const applies = (qualifier: string | undefined): boolean =>
      qualifier === undefined ? own : qualifierMatches(qualifier, name)
    const isGone = (axis: 'row' | 'column', line: number): boolean =>
      own && lines.axis === axis && !lines.move(line, line)
    for (const run of this.runs()) {
      if (isGone('column', run.column)) continue
      const pieces = lines.axis === 'row' ? piecesOf(run, lines, applies, own) : [run]
      for (const piece of pieces) {
        if (isGone('row', piece.row)) continue
        if (shiftedText(piece.text, lines, applies).lost) return piece.text
      }
    }
    return undefined
  }

  /**
   * Follows cells that were moved (moved-cells.ts). These are the formulas of
   * the sheet `name`; the ones that go to another sheet are taken out of them.
   */
  moveCells(move: CellMove, name: string): MovedFormulas {
    const left: FormulaRun[] = []
    const rewritten: FormulaRun[] = []
    const changed: FormulaRun[] = []
    const across = move.fromSheet !== move.toSheet
    const next = new Map<number, FormulaRun[]>()
    for (const runs of this.columns.values()) {
      for (const run of runs) {
        for (const piece of movedPieces(run, move, name)) {
          const moved = piece.run
          if (piece.changed) changed.push(moved)
          if (piece.goes && across) {
            left.push(moved)
            continue
          }
          if (piece.rewritten && !piece.goes) rewritten.push(moved)
          const column = next.get(moved.column)
          if (column) column.push(moved)
          else next.set(moved.column, [moved])
        }
      }
    }
    this.columns = new Map(
      [...next].map(([column, runs]) => [column, joined(runs.sort((a, b) => a.row - b.row))]),
    )
    return { left, rewritten, changed }
  }

  /** Puts another text in place of every one that `rewrite` changes; gives the stretches it did. */
  rewrite(rewrite: (text: string, row: number) => string): FormulaRun[] {
    const rewritten: FormulaRun[] = []
    for (const [column, runs] of this.columns) {
      const before = rewritten.length
      const next = runs.map((run) => {
        const text = rewrite(run.text, run.row)
        if (text === run.text) return run
        const other = { ...run, text }
        rewritten.push(other)
        return other
      })
      if (rewritten.length > before) this.columns.set(column, next)
    }
    return rewritten
  }
}

/** What a move of cells does to formulas; all of them at the places they have after it. */
export interface MovedFormulas {
  /** They went to another sheet. */
  readonly left: readonly FormulaRun[]
  /** They stayed where they were and have another text. */
  readonly rewritten: readonly FormulaRun[]
  /** They read other cells than before. */
  readonly changed: readonly FormulaRun[]
}

interface MovedPiece {
  readonly run: FormulaRun
  readonly goes: boolean
  readonly changed: boolean
  readonly rewritten: boolean
}

/** The rows at which a stretch may begin to read otherwise after a move. */
function moveCuts(run: FormulaRun, move: CellMove, name: string): Set<number> {
  const bounds = [movingCells(move), lostCells(move), move.range].flatMap((cells) =>
    cells ? [cells.startRow, cells.endRow + 1] : [],
  )
  const own = name === move.fromSheet || name === move.toSheet
  const cuts = new Set<number>(own ? bounds : [])
  for (const { qualifier, token } of referencesIn(run.text)) {
    const isOn = (sheet: string): boolean =>
      qualifier === undefined ? name === sheet : qualifierMatches(qualifier, sheet)
    const reference =
      isOn(move.fromSheet) || isOn(move.toSheet) ? referenceLines(token, 'row') : null
    if (!reference) continue
    const lines = [
      ...(reference.startMoves ? [reference.start] : []),
      ...(reference.endMoves ? [reference.end] : []),
    ]
    // Whether edges fall together matters too, so the rows beside them count.
    for (const line of lines) {
      for (const bound of bounds) {
        for (const beside of [-1, 0, 1]) cuts.add(bound + beside - line + run.row)
      }
    }
  }
  return cuts
}

/** A stretch after a move, in parts that still read as one formula filled down. */
function* movedPieces(run: FormulaRun, move: CellMove, name: string): Generator<MovedPiece> {
  const [moving, lost] = [movingCells(move), lostCells(move)]
  const holds = (cells: CellSpan, row: number): boolean =>
    run.column >= cells.startColumn &&
    run.column <= cells.endColumn &&
    row >= cells.startRow &&
    row <= cells.endRow
  const goesAt = (row: number): boolean => name === move.fromSheet && holds(moving, row)
  const isLost = (row: number): boolean =>
    name === move.toSheet && lost !== null && holds(lost, row)
  const readAt = (row: number) => movedFormula(runTextAt(run, row), move, name, goesAt(row))
  const pieceOf = (first: number, last: number, read = readAt(first)): MovedPiece => {
    const { text, changed } = read
    const part = partOfRun(run, first, last)
    const goes = goesAt(first)
    const rewritten = text !== part.text
    if (!goes && !rewritten) return { run: part, goes, changed, rewritten }
    const [down, right] = goes ? [move.down, move.right] : [0, 0]
    const moved = { ...part, column: part.column + right, row: part.row + down, text }
    return { run: moved, goes, changed, rewritten }
  }
  const cuts = run.count > 1 ? [...moveCuts(run, move, name)] : []
  const starts = [run.row, ...cuts.filter((row) => row > run.row && row < endOf(run))].sort(
    (a, b) => a - b,
  )
  for (const [at, first] of starts.entries()) {
    const last = (starts[at + 1] ?? endOf(run)) - 1
    if (!goesAt(first) && isLost(first)) continue
    const read = readAt(first)
    const even = [first + 1, last].every(
      (row) => row > last || offsetFormulaRefs(read.text, row - first, 0) === readAt(row).text,
    )
    if (even) yield pieceOf(first, last, read)
    else for (let row = first; row <= last; row += 1) yield pieceOf(row, row)
  }
}

/** The position of the first stretch that ends below `row`. */
function firstEndingAfter(runs: readonly FormulaRun[], row: number): number {
  let low = 0
  let high = runs.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (endOf(runs[middle]!) <= row) low = middle + 1
    else high = middle
  }
  return low
}

/** Where cells of the sheet are after lines were inserted, deleted or moved. */
export function movedSpan(op: RowColumnOp, span: CellSpan): CellSpan[] {
  const { axis, cuts, move } = linesOf(op)
  const [first, last] =
    axis === 'row' ? [span.startRow, span.endRow] : [span.startColumn, span.endColumn]
  const starts = [first, ...cuts.filter((line) => line > first && line <= last)]
  return starts.flatMap((start, at) => {
    const lines = move(start, (starts[at + 1] ?? last + 1) - 1)
    if (!lines) return []
    const [from, to] = lines
    return axis === 'row'
      ? [{ ...span, startRow: from, endRow: to }]
      : [{ ...span, startColumn: from, endColumn: to }]
  })
}

/** How rows or columns go to other places. */
interface MovedLines {
  readonly axis: 'row' | 'column'
  /** Lines that begin a stretch moved unlike the one before. */
  readonly cuts: readonly number[]
  /** Where lines are now; undefined: none of them is left. */
  move(start: number, end: number): readonly [number, number] | undefined
}

function linesOf(op: RowColumnOp): MovedLines {
  const axis = op.kind.endsWith('cols') ? 'column' : 'row'
  const last = (axis === 'row' ? MAX_GRID_ROWS : MAX_GRID_COLUMNS) - 1
  const { index, count } = op
  if (op.kind === 'move-rows') {
    const [first, second, end] =
      op.before > index ? [index, index + count, op.before] : [op.before, index, index + count]
    return {
      axis,
      cuts: [first, second, end],
      move(from, to) {
        if (from >= first && to < second) return [from + end - second, to + end - second]
        if (from >= second && to < end) return [from - second + first, to - second + first]
        return [from, to]
      },
    }
  }
  if (op.kind === 'insert-rows' || op.kind === 'insert-cols') {
    return {
      axis,
      cuts: [index],
      move(from, to) {
        const start = from >= index ? from + count : from
        const end = to >= index ? to + count : to
        return start > last ? undefined : [start, Math.min(end, last)]
      },
    }
  }
  const after = index + count
  return {
    axis,
    cuts: [index, after],
    move(from, to) {
      const start = from >= after ? from - count : Math.min(from, index)
      const end = to >= after ? to - count : Math.min(to, index - 1)
      return end < start ? undefined : [start, end]
    },
  }
}

const REFERENCE_PART = /^(\$?)([A-Z]*)(\$?)([0-9]*)$/

interface ReferenceLines {
  readonly start: number
  readonly end: number
  /** Whether they move along when the formula is filled down. */
  readonly startMoves: boolean
  readonly endMoves: boolean
}

/** The lines a reference names along the axis; null: all of them. */
function referenceLines(token: string, axis: 'row' | 'column'): ReferenceLines | null {
  const ends = token.split(':').map((part) => {
    const [, pinnedColumn, column, pinnedRow, row] = REFERENCE_PART.exec(part) ?? []
    // A whole row has its $ where a column would have it.
    const pinned = axis === 'row' ? (column === '' ? pinnedColumn : pinnedRow) : pinnedColumn
    const line = axis === 'row' ? row : column
    if (!line) return null
    return { line: axis === 'row' ? Number(line) - 1 : columnIndex(line), moves: pinned !== '$' }
  })
  const [first, second = first] = ends
  if (!first || !second) return null
  return { start: first.line, end: second.line, startMoves: first.moves, endMoves: second.moves }
}

function* referencesIn(text: string): Generator<{ qualifier: string | undefined; token: string }> {
  const segments = splitFormulaForRewrite(text)
  for (let at = 0; at < segments.length; at += 2) {
    for (const match of segments[at]!.matchAll(FORMULA_REFERENCE_PATTERN)) {
      yield { qualifier: match[2], token: match[3]! }
    }
  }
}

function* piecesOf(
  run: FormulaRun,
  lines: MovedLines,
  applies: (qualifier: string | undefined) => boolean,
  own: boolean,
): Generator<FormulaRun> {
  if (run.count === 1) {
    yield run
    return
  }
  const cuts = new Set<number>(own ? lines.cuts : [])
  const moving: ReferenceLines[] = []
  for (const { qualifier, token } of referencesIn(run.text)) {
    const reference = applies(qualifier) ? referenceLines(token, 'row') : null
    if (!reference || (!reference.startMoves && !reference.endMoves)) continue
    moving.push(reference)
    for (const cut of lines.cuts) {
      if (reference.startMoves) cuts.add(cut - reference.start + run.row)
      if (reference.endMoves) cuts.add(cut - reference.end + run.row)
    }
  }
  const starts = [run.row, ...[...cuts].filter((row) => row > run.row && row < endOf(run))].sort(
    (a, b) => a - b,
  )
  for (const [at, first] of starts.entries()) {
    const last = (starts[at + 1] ?? endOf(run)) - 1
    // A range that lost some of its lines begins or ends at the same line for
    // every row here, so these rows no longer read as one filled down.
    const uneven = moving.some(({ start, end, startMoves, endMoves }) => {
      const reach = (row: number): number => {
        const down = row - run.row
        const moved = lines.move(start + (startMoves ? down : 0), end + (endMoves ? down : 0))
        return moved ? moved[1] - moved[0] : -1
      }
      return last > first && reach(first) !== reach(first + 1)
    })
    if (!uneven) yield partOfRun(run, first, last)
    else for (let row = first; row <= last; row += 1) yield partOfRun(run, row, row)
  }
}

function shiftedText(
  text: string,
  lines: MovedLines,
  applies: (qualifier: string | undefined) => boolean,
): { text: string; changed: boolean; lost: boolean } {
  let changed = false
  let lost = false
  const shifted = splitFormulaForRewrite(text).map((segment, index) =>
    index % 2 === 1
      ? segment
      : segment.replace(
          FORMULA_REFERENCE_PATTERN,
          (full, lead: string, qualifier: string | undefined, token: string) => {
            const reference = applies(qualifier) ? referenceLines(token, lines.axis) : null
            if (!reference) return full
            const { start, end } = reference
            const moved = lines.move(Math.min(start, end), Math.max(start, end))
            if (!moved || moved[1] - moved[0] !== Math.abs(end - start)) changed = true
            const prefix = `${lead}${qualifier === undefined ? '' : `${qualifier}!`}`
            if (!moved) {
              lost = true
              return `${prefix}#REF!`
            }
            const ends = start <= end ? moved : [moved[1], moved[0]]
            const parts = token.split(':').map((part, at) =>
              part.replace(
                REFERENCE_PART,
                (_all, a: string, column: string, b: string, row: string) => {
                  const line = ends[at]!
                  return lines.axis === 'row'
                    ? `${a}${column}${b}${line + 1}`
                    : `${a}${columnLabel(line)}${b}${row}`
                },
              ),
            )
            return `${prefix}${parts.join(':')}`
          },
        ),
  )
  return { text: shifted.join(''), changed, lost }
}

/** A formula after the sheet `from` was named `to`, or was removed (null). */
export function renamedSheet(text: string, from: string, to: string | null): string {
  if (!text.includes('!')) return text
  const name = to === null ? null : sheetQualifier(to)
  return splitFormulaForRewrite(text)
    .map((segment, index) =>
      index % 2 === 1
        ? segment
        : segment.replace(
            FORMULA_REFERENCE_PATTERN,
            (full, lead: string, qualifier: string | undefined, token: string) =>
              qualifier === undefined || !qualifierMatches(qualifier, from)
                ? full
                : name === null
                  ? `${lead}#REF!`
                  : `${lead}${name}!${token}`,
          ),
    )
    .join('')
}
