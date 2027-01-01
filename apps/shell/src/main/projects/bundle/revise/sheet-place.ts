/**
 * Where the changes made for one version of a workbook go in the file as it is by now: by their
 * address, and only where the cell and its place read as they did.
 */
import { cellAt, type GridCell, type GridSheet } from '../files/sheet-grid'
import { cellAddress, type CellPosition } from '../files/sheet-refs'
import { placeSteps, rowText } from './place'
import {
  isHeldBy,
  type AddStep,
  type CellStep,
  type Content,
  type RemoveStep,
  type SheetSteps,
} from './sheet-steps'
import {
  areaName,
  coveredBy,
  holdsSomething,
  linesOfWorkbook,
  ownerOf,
  textForAi,
  usedArea,
  type OpenWorkbook,
} from './sheet-view'
import type { LeftChange } from './types'

const inOrder = (cells: Iterable<GridCell>) => [...cells].sort((a, b) => a.column - b.column)

/** What a row of the sheet reads as, for a person */
export function textOfRow({ grid }: OpenWorkbook, sheet: GridSheet, row: number): string {
  const cells = inOrder(sheet.rows.get(row)?.values() ?? [])
  return rowText(cells.map((cell) => textForAi(grid, cell)))
}

export const givenRow = (cells: ReadonlyMap<number, Content>): string =>
  rowText([...cells].sort(([a], [b]) => a - b).map(([, { given }]) => String(given)))

/** Rows of a sheet as a place: from its first to its last column in use */
export function rowsPlace(sheet: GridSheet | undefined, name: string, first: number, last: number) {
  const used = sheet && usedArea(sheet)
  const [from, to] = [used?.from.column ?? 1, used?.to.column ?? 1]
  const cell = areaName({ from: { row: first, column: from }, to: { row: last, column: to } })
  return { area: 'cell' as const, sheet: name, cell }
}

export function leftCell(
  book: OpenWorkbook,
  { sheet: name, row, column, content }: CellStep,
): LeftChange {
  const sheet = book.grid.sheets.find((one) => one.name === name)
  const cell = sheet && cellAt(sheet, { row, column })
  return {
    where: { area: 'cell', sheet: name, cell: cellAddress({ row, column }) },
    now: cell ? textForAi(book.grid, cell) : '',
    wanted: String(content.given),
  }
}

/** With the change that puts it in after all, when the cell is still the one it was meant for */
function takeable(book: OpenWorkbook, step: CellStep, sheet: GridSheet): LeftChange {
  const left = leftCell(book, step)
  const isTaken = ownerOf(book, sheet, step) !== null || coveredBy(sheet, step) !== undefined
  if (left.now === '' || isTaken) return left
  const { given } = step.content
  const take = { sheet: sheet.name, cell: cellAddress(step), value: given === '' ? null : given }
  return { ...left, take }
}

export function leftAdd(
  book: OpenWorkbook,
  { sheet: name, after, count, cells }: AddStep,
): LeftChange {
  const sheet = book.grid.sheets.find((one) => one.name === name)
  return {
    where: rowsPlace(sheet, name, after + 1, after + count),
    now: '',
    wanted: cells.map(givenRow).join('\n'),
  }
}

export function leftRemove(
  book: OpenWorkbook,
  { sheet: name, first, last }: RemoveStep,
): LeftChange {
  const sheet = book.grid.sheets.find((one) => one.name === name)
  const rows = Array.from({ length: last - first + 1 }, (_, n) => first + n)
  const now = sheet ? rows.map((row) => textOfRow(book, sheet, row)).filter(Boolean) : []
  return { where: rowsPlace(sheet, name, first, last), now: now.join('\n'), wanted: '' }
}

/** The same content; what a formula gave is worked out again and does not count */
function readsAs(a: GridCell | undefined, b: GridCell | undefined): boolean {
  if (a?.formula !== undefined || b?.formula !== undefined) return a?.formula === b?.formula
  const [kind, other] = [a?.kind ?? 'empty', b?.kind ?? 'empty']
  return kind === other && (a?.text ?? '') === (b?.text ?? '')
}

function isUntouched(was: GridSheet, now: GridSheet): boolean {
  const refs = ({ merges }: GridSheet) => merges.map(areaName).sort().join()
  const holds = (sheet: GridSheet, other: GridSheet) =>
    [...sheet.rows.values()].every((cells) =>
      [...cells.values()].every(
        (cell) => !holdsSomething(cell) || readsAs(cell, cellAt(other, cell)),
      ),
    )
  return refs(was) === refs(now) && holds(was, now) && holds(now, was)
}

const headings = new WeakMap<GridSheet, Map<number, GridCell>>()

/** The first cell of each column that holds something */
function headingsOf(sheet: GridSheet): Map<number, GridCell> {
  let own = headings.get(sheet)
  if (own) return own
  headings.set(sheet, (own = new Map()))
  for (const cells of sheet.rows.values()) {
    for (const cell of cells.values()) {
      if (!holdsSomething(cell)) continue
      const first = own.get(cell.column)
      if (!first || cell.row < first.row) own.set(cell.column, cell)
    }
  }
  return own
}

/** What a cell is known by: the first other cell of its row, and the heading of its column */
function namesOf(sheet: GridSheet, { row, column }: CellPosition): (GridCell | undefined)[] {
  const inRow = inOrder(sheet.rows.get(row)?.values() ?? []).find(
    (cell) => cell.column !== column && holdsSomething(cell),
  )
  const heading = headingsOf(sheet).get(column)
  return [inRow, heading && heading.row < row ? heading : undefined]
}

const nameIn = (cell: GridCell) => cell.formula ?? cell.text

/** Whether a name stands in another place of the sheet, along the way rows or columns move */
function isElsewhere(name: GridCell, sheet: GridSheet, along: 'row' | 'column'): boolean {
  const here = nameIn(name)
  if (along === 'column') {
    const cells = [...(sheet.rows.get(name.row)?.values() ?? [])]
    return cells.some((cell) => cell.column !== name.column && nameIn(cell) === here)
  }
  for (const [row, cells] of sheet.rows) {
    const cell = cells.get(name.column)
    if (cell && row !== name.row && nameIn(cell) === here) return true
  }
  return false
}

/**
 * Whether an address still means what it did. Somebody may have put rows in above it, and then
 * a cell that reads the same, such as an empty one, belongs to another line.
 */
function isSamePlace(was: GridSheet, now: GridSheet, position: CellPosition): boolean {
  const after = namesOf(now, position)
  return namesOf(was, position).every((name, n) => {
    const other = after[n]
    if (!name || !other) return !name && !other
    if (name.row === other.row && name.column === other.column && nameIn(name) === nameIn(other)) {
      return true
    }
    // a name that was only written anew stays where it is
    const along = n === 0 ? 'row' : 'column'
    return !isElsewhere(name, now, along) && !isElsewhere(other, was, along)
  })
}

export interface PlacedSheets {
  steps: SheetSteps
  left: LeftChange[]
}

export function placeSheetSteps(
  was: OpenWorkbook,
  now: OpenWorkbook,
  { cells, adds, removes, texts }: SheetSteps,
): PlacedSheets {
  const sheetIn = ({ grid }: OpenWorkbook, name: string) =>
    grid.sheets.find((sheet) => sheet.name === name)
  const left: LeftChange[] = []
  /** With rows that come or go every address of the sheet has to be what it was */
  const closed = new Set<string>()
  for (const { sheet: name } of [...adds, ...removes]) {
    const [before, after] = [sheetIn(was, name)!, sheetIn(now, name)]
    if (!after || !isUntouched(before, after)) closed.add(name)
  }

  const placed = cells.filter((step) => {
    const [before, after] = [sheetIn(was, step.sheet)!, sheetIn(now, step.sheet)]
    const [cell, other] = [cellAt(before, step), after && cellAt(after, step)]
    // the person wrote the same
    if (after && !closed.has(step.sheet) && isHeldBy(step.content, other)) return false
    const isHere = after !== undefined && isSamePlace(before, after, step)
    if (isHere && !closed.has(step.sheet) && readsAs(cell, other)) return true
    left.push(isHere ? takeable(now, step, after) : leftCell(now, step))
    return false
  })
  const open = <T extends { sheet: string }>(steps: readonly T[], leave: (step: T) => LeftChange) =>
    steps.filter((step) => {
      if (closed.has(step.sheet)) left.push(leave(step))
      return !closed.has(step.sheet)
    })
  const lines =
    texts.length > 0 ? placeSteps(was.document, now.document, texts) : { steps: [], left: [] }
  // the AI reads the lines of a workbook under other numbers than the document has them
  const numbers = new Map(
    (lines.left.some(({ take }) => take) ? linesOfWorkbook(now) : []).flatMap(({ view, line }) =>
      line === undefined ? [] : [[line + 1, view.at] as const],
    ),
  )
  const renumbered = lines.left.map(({ take, ...rest }): LeftChange => {
    const at = take && 'at' in take ? numbers.get(take.at) : undefined
    return take && 'at' in take && at !== undefined ? { ...rest, take: { ...take, at } } : rest
  })
  return {
    steps: {
      cells: placed,
      adds: open(adds, (step) => leftAdd(now, step)),
      removes: open(removes, (step) => leftRemove(now, step)),
      texts: lines.steps,
    },
    left: [...left, ...renumbered],
  }
}
