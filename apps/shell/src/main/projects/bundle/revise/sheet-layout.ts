/** How the rows of a sheet move when some are put in and others taken out, and what formulas say then */
import type { Grid, GridSheet } from '../files/sheet-grid'
import { grown, moved, type NewRows, type RowMove } from './sheet-formula'
import type { AddStep, Content, RemoveStep } from './sheet-steps'

/** Rows put in at one place, as they are numbered at the end */
export interface NewRow {
  step: AddStep
  row: number
  cells: ReadonlyMap<number, Content>
}

export interface SheetLayout {
  sheet: GridSheet
  /** Where a row of before is now; null when it was taken out */
  rowNow(row: number): number | null
  newRows: NewRow[]
  moves: RowMove[]
}

export function layoutOf(
  sheet: GridSheet,
  adds: readonly AddStep[],
  removes: readonly RemoveStep[],
): SheetLayout {
  const gone = new Set<number>()
  for (const { first, last } of removes) for (let row = first; row <= last; row++) gone.add(row)
  const removed = [...gone].sort((a, b) => a - b)
  const inOrder = [...adds].sort((a, b) => a.after - b.after)
  const goneTo = (row: number) => {
    let [low, high] = [0, removed.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (removed[middle]! <= row) low = middle + 1
      else high = middle
    }
    return low
  }
  const addedBefore = (row: number) =>
    inOrder.reduce((sum, { after, count }) => (after < row ? sum + count : sum), 0)
  const newRows: NewRow[] = []
  let earlier = 0
  for (const step of inOrder) {
    const first = step.after - goneTo(step.after) + earlier + 1
    for (let n = 0; n < step.count; n++) {
      newRows.push({ step, row: first + n, cells: step.cells[n] ?? new Map() })
    }
    earlier += step.count
  }

  // rows that take the place of others go in between those: so every range over them stays one
  const runs: { first: number; last: number }[] = []
  for (const row of removed) {
    const run = runs.at(-1)
    if (run && run.last === row - 1) run.last = row
    else runs.push({ first: row, last: row })
  }
  const places = new Map<number, number>()
  for (const { after, count } of inOrder) {
    const run = runs.find(({ first, last }) => first - 1 <= after && after <= last && first < last)
    const place = run ? run.first : after
    places.set(place, (places.get(place) ?? 0) + count)
  }
  const { name } = sheet
  const puts = [...places].sort(([a], [b]) => b - a)
  const inserts = puts.map(([after, count]): RowMove => ({
    sheet: name,
    kind: 'insert',
    after,
    count,
  }))
  const addedTo = (row: number) =>
    puts.reduce((sum, [after, n]) => (after < row ? sum + n : sum), 0)
  const deletes = runs
    .flatMap(({ first, last }) => {
      const inside = puts.find(([after]) => after >= first && after < last)
      const parts = inside
        ? [
            { first, last: inside[0] },
            { first: inside[0] + 1, last },
          ]
        : [{ first, last }]
      return parts.map((part) => ({
        after: part.first - 1 + addedTo(part.first),
        count: part.last - part.first + 1,
      }))
    })
    .reverse()
    .map((part): RowMove => ({ sheet: name, kind: 'delete', ...part }))
  return {
    sheet,
    rowNow: (row) => (gone.has(row) ? null : row - goneTo(row) + addedBefore(row)),
    newRows,
    moves: [...inserts, ...deletes],
  }
}

/** Formulas after all rows moved */
export class Formulas {
  private readonly events: { move: RowMove; rows?: NewRows; side?: 'end' | 'start' }[] = []

  constructor(grid: Grid, layouts: readonly SheetLayout[]) {
    const all = grid.sheets.flatMap((sheet) =>
      [...sheet.rows].flatMap(([row, cells]) =>
        [...cells.values()].flatMap(({ formula }) =>
          formula?.includes(':') ? [{ formula, own: { sheet: sheet.name, row } }] : [],
        ),
      ),
    )
    for (const { moves, newRows, sheet } of layouts) {
      for (const move of moves) {
        const columns = new Set<number>()
        for (const { step, cells } of newRows) {
          if (move.kind === 'insert' && step.after === move.after) {
            for (const column of cells.keys()) columns.add(column)
          }
        }
        if (columns.size === 0) {
          this.events.push({ move })
          continue
        }
        const rows = { sheet: sheet.name, after: move.after, count: move.count, columns }
        const isEnd = all.some(({ formula, own }) => grown(formula, own, rows, 'end') !== formula)
        this.events.push({ move, rows, side: isEnd ? 'end' : 'start' })
      }
    }
  }

  /** `own.row`: the row of before; the new formula, and whether it took new rows in */
  after(formula: string, own: { sheet: string; row: number }): { formula: string; grew: boolean } {
    let grew = false
    const now = this.events.reduce((text, { move, rows, side }) => {
      const next = moved(text, own.sheet, move)
      const wide = rows && side ? grown(next, own, rows, side) : next
      grew ||= wide !== next
      return wide
    }, formula)
    return { formula: now, grew }
  }
}
