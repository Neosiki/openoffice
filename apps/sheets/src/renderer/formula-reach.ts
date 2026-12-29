/**
 * Which formulas a change reaches, directly or through others, and in what
 * order to calculate them. It works on stretches of filled-down formulas
 * (formula-runs.ts): whether a range moves with the rows tells which rows of a
 * stretch read a changed cell without looking at them one by one.
 */
import { splitFormulaForRewrite } from '@genoffice/xlsx-gateway/domain/formula-shift'
import { FORMULA_REFERENCE_PATTERN } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'

import type { WorkbookView } from './formula-areas'
import { cellKey } from './formula-closure'
import { nodesOf, parseFormula, type FormulaNode, type RangeNode } from './formula-parse'
import type { CellSpan, FormulaRun } from './formula-runs'

export interface ChangedCells extends CellSpan {
  readonly sheetId: string
}

export interface PlacedRun {
  readonly sheetId: string
  readonly run: FormulaRun
}

export interface ReadRange {
  readonly sheetId: string
  /** As the first row of the stretch reads it. */
  readonly range: RangeNode
}

/** The ranges a formula names, itself or by a defined name; `unknown`: it names something else too. */
export function readsOf(
  node: FormulaNode | null,
  sheetId: string,
  workbook: Pick<WorkbookView, 'sheet' | 'names'>,
): { readonly reads: ReadRange[]; readonly unknown: boolean } {
  const reads: ReadRange[] = []
  let unknown = node === null
  const collect = (root: FormulaNode): void => {
    for (const inner of nodesOf(root)) {
      if (inner.kind === 'range') {
        const target = inner.sheet === null ? sheetId : workbook.sheet(inner.sheet)?.id
        if (target === undefined) unknown = true
        else reads.push({ sheetId: target, range: inner })
      } else if (inner.kind === 'name') {
        const body = workbook.names.get(inner.name)
        if (body && ![...nodesOf(body)].some(({ kind }) => kind === 'name')) collect(body)
        else unknown = true
      }
    }
  }
  if (node) collect(node)
  return { reads, unknown }
}

/** The ranges that stand in the text of a formula this app cannot read as a whole. */
export function readsInText(
  text: string,
  sheetId: string,
  workbook: Pick<WorkbookView, 'sheet'>,
): ReadRange[] {
  const reads: ReadRange[] = []
  const segments = splitFormulaForRewrite(text)
  for (let at = 0; at < segments.length; at += 2) {
    for (const match of segments[at]!.matchAll(FORMULA_REFERENCE_PATTERN)) {
      const [, , qualifier, token = ''] = match
      const name = qualifier?.startsWith("'")
        ? qualifier.slice(1, -1).replaceAll("''", "'")
        : qualifier
      const target = name === undefined ? sheetId : workbook.sheet(name)?.id
      const range = parseFormula(token)
      if (target !== undefined && range?.kind === 'range') reads.push({ sheetId: target, range })
    }
  }
  return reads
}

type Rows = readonly [first: number, last: number]

/** Rows as spans in ascending order that do not touch. */
export class RowSpans {
  spans: Rows[] = []

  /** Adds rows; gives those that were not there. */
  add(first: number, last: number): Rows[] {
    let at = this.spans.length
    // Changes mostly come downwards, so the place is found from the end.
    while (at > 0 && this.spans[at - 1]![0] > first) at -= 1
    if (at > 0 && this.spans[at - 1]![1] >= first - 1) at -= 1
    const added: Rows[] = []
    let [start, next] = [first, first]
    let end = last
    let to = at
    for (; to < this.spans.length && this.spans[to]![0] <= last + 1; to += 1) {
      const [spanFirst, spanLast] = this.spans[to]!
      if (spanFirst > next) added.push([next, Math.min(spanFirst - 1, last)])
      next = Math.max(next, spanLast + 1)
      start = Math.min(start, spanFirst)
      end = Math.max(end, spanLast)
    }
    if (next <= last) added.push([next, last])
    if (added.length > 0) this.spans.splice(at, to - at, [start, end])
    return added
  }

  has(row: number): boolean {
    return this.spans.some(([first, last]) => row >= first && row <= last)
  }
}

interface Reader extends PlacedRun {
  readonly range: RangeNode
}

/// Ranges of up to this many cells in a formula of its own are found by cell.
const FEW_CELLS = 64
const MANY_COLUMNS = 64

interface SheetReaders {
  readonly byCell: Map<number, Reader[]>
  readonly byColumn: Map<number, Reader[]>
  /** Of so many columns that they are looked at every time. */
  readonly wide: Reader[]
}

const listIn = <K>(map: Map<K, Reader[]>, key: K): Reader[] => {
  let list = map.get(key)
  if (!list) map.set(key, (list = []))
  return list
}

/** The rows of a stretch whose range has a cell in these rows; null: none. */
function rowsReading({ run, range }: Reader, startRow: number, endRow: number): Rows | null {
  const last = run.row + run.count - 1
  if (range.startRow === null || range.endRow === null) return [run.row, last]
  const { startMoves, endMoves } = range
  if (!startMoves && !endMoves) {
    return range.startRow <= endRow && range.endRow >= startRow ? [run.row, last] : null
  }
  // One end pinned below the other would turn over on the way down.
  if (startMoves && !endMoves && range.startRow + run.count - 1 > range.endRow)
    return [run.row, last]
  const from = endMoves
    ? startRow - range.endRow + run.row
    : range.endRow >= startRow
      ? run.row
      : Infinity
  const to = startMoves
    ? endRow - range.startRow + run.row
    : range.startRow <= endRow
      ? last
      : -Infinity
  const rows: Rows = [Math.max(from, run.row), Math.min(to, last)]
  return rows[0] <= rows[1] ? rows : null
}

export class FormulaReaders {
  private readonly sheets = new Map<string, SheetReaders>()

  constructor(formulas: Iterable<PlacedRun & { readonly reads: readonly ReadRange[] }>) {
    for (const { sheetId, run, reads } of formulas) {
      for (const read of reads) this.add(read.sheetId, { sheetId, run, range: read.range })
    }
  }

  private add(target: string, reader: Reader): void {
    let sheet = this.sheets.get(target)
    if (!sheet) {
      this.sheets.set(target, (sheet = { byCell: new Map(), byColumn: new Map(), wide: [] }))
    }
    const { startRow, endRow, startColumn, endColumn } = reader.range
    const columns =
      startColumn === null || endColumn === null ? Infinity : endColumn - startColumn + 1
    const rows = startRow === null || endRow === null ? Infinity : endRow - startRow + 1
    if (reader.run.count === 1 && rows * columns <= FEW_CELLS) {
      for (let row = startRow!; row <= endRow!; row += 1) {
        for (let column = startColumn!; column <= endColumn!; column += 1) {
          listIn(sheet.byCell, cellKey(row, column)).push(reader)
        }
      }
    } else if (columns <= MANY_COLUMNS) {
      for (let column = startColumn!; column <= endColumn!; column += 1) {
        listIn(sheet.byColumn, column).push(reader)
      }
    } else sheet.wide.push(reader)
  }

  /** The stretches that read some of these cells, with the rows that do. */
  *of(changed: ChangedCells): Generator<readonly [Reader, Rows]> {
    const sheet = this.sheets.get(changed.sheetId)
    if (!sheet) return
    const { startRow, endRow, startColumn, endColumn } = changed
    const cells = (endRow - startRow + 1) * (endColumn - startColumn + 1)
    if (cells <= sheet.byCell.size) {
      for (let row = startRow; row <= endRow; row += 1) {
        for (let column = startColumn; column <= endColumn; column += 1) {
          for (const reader of sheet.byCell.get(cellKey(row, column)) ?? []) {
            yield [reader, [reader.run.row, reader.run.row]]
          }
        }
      }
    } else {
      for (const readers of sheet.byCell.values()) {
        for (const reader of readers) {
          const rows = this.overlap(reader, changed)
          if (rows) yield [reader, rows]
        }
      }
    }
    const columns =
      endColumn - startColumn + 1 <= sheet.byColumn.size
        ? Array.from({ length: endColumn - startColumn + 1 }, (_unused, at) => startColumn + at)
        : [...sheet.byColumn.keys()].filter((at) => at >= startColumn && at <= endColumn)
    for (const readers of [...columns.map((at) => sheet.byColumn.get(at) ?? []), sheet.wide]) {
      for (const reader of readers) {
        const rows = this.overlap(reader, changed)
        if (rows) yield [reader, rows]
      }
    }
  }

  private overlap(reader: Reader, changed: ChangedCells): Rows | null {
    const { startColumn, endColumn } = reader.range
    if ((startColumn ?? 0) > changed.endColumn || (endColumn ?? Infinity) < changed.startColumn) {
      return null
    }
    return rowsReading(reader, changed.startRow, changed.endRow)
  }
}

export interface Reached extends PlacedRun {
  readonly rows: RowSpans
  /** The reached stretches that read results of this one. */
  readonly readers: Set<FormulaRun>
}

/**
 * Follows changes through the formulas. `dirty` are formulas (and the rows of
 * them) to calculate whatever else changed; `goesOn` tells whether a formula's result is worked out
 * along with the others, so that what reads it is reached too.
 */
export function reachedFormulas(
  readers: FormulaReaders,
  changed: readonly ChangedCells[],
  dirty: Iterable<readonly [placed: PlacedRun, first: number, last: number]>,
  goesOn: (placed: PlacedRun) => boolean,
): Map<FormulaRun, Reached> {
  const reached = new Map<FormulaRun, Reached>()
  const pending: { cells: ChangedCells; from: Reached | null }[] = changed.map((cells) => ({
    cells,
    from: null,
  }))
  const reach = ({ sheetId, run }: PlacedRun, first: number, last: number): Reached => {
    let entry = reached.get(run)
    if (!entry) {
      entry = { sheetId, run, rows: new RowSpans(), readers: new Set() }
      reached.set(run, entry)
    }
    const added = entry.rows.add(first, last)
    if (added.length > 0 && goesOn(entry)) {
      for (const [startRow, endRow] of added) {
        const cells = { sheetId, startRow, endRow, startColumn: run.column, endColumn: run.column }
        pending.push({ cells, from: entry })
      }
    }
    return entry
  }
  for (const [placed, first, last] of dirty) reach(placed, first, last)
  for (let next = pending.pop(); next; next = pending.pop()) {
    for (const [reader, [first, last]] of readers.of(next.cells)) {
      const entry = reach(reader, first, last)
      next.from?.readers.add(entry.run)
    }
  }
  return reached
}

export interface Step {
  readonly formulas: readonly Reached[]
  /** They read one another, so they go row by row. */
  readonly entangled: boolean
}

/** The reached formulas, each after those it reads. (Tarjan's strongly connected components.) */
export function inOrder(reached: ReadonlyMap<FormulaRun, Reached>): Step[] {
  const steps: Step[] = []
  const numbers = new Map<FormulaRun, number>()
  const lowest = new Map<FormulaRun, number>()
  const open: FormulaRun[] = []
  const isOpen = new Set<FormulaRun>()
  for (const root of reached.keys()) {
    if (numbers.has(root)) continue
    const path: { run: FormulaRun; readers: Iterator<FormulaRun> }[] = []
    const enter = (run: FormulaRun): void => {
      numbers.set(run, numbers.size)
      lowest.set(run, numbers.get(run)!)
      open.push(run)
      isOpen.add(run)
      path.push({ run, readers: reached.get(run)!.readers.values() })
    }
    enter(root)
    while (path.length > 0) {
      const { run, readers } = path.at(-1)!
      const { value: reader, done } = readers.next()
      if (!done) {
        if (!numbers.has(reader)) enter(reader)
        else if (isOpen.has(reader)) {
          lowest.set(run, Math.min(lowest.get(run)!, numbers.get(reader)!))
        }
        continue
      }
      path.pop()
      const above = path.at(-1)?.run
      if (above) lowest.set(above, Math.min(lowest.get(above)!, lowest.get(run)!))
      if (lowest.get(run) !== numbers.get(run)) continue
      const formulas: Reached[] = []
      for (let member: FormulaRun | undefined; member !== run;) {
        member = open.pop()!
        isOpen.delete(member)
        formulas.push(reached.get(member)!)
      }
      const entangled = formulas.length > 1 || formulas[0]!.readers.has(run)
      steps.push({ formulas, entangled })
    }
  }
  return steps.reverse()
}
