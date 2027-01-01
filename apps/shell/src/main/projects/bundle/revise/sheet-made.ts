/** What the person is shown of the changes in cells and rows, with what stood there and stands now */
import { cellAt, type Grid, type GridCell, type GridSheet } from '../files/sheet-grid'
import { cellAddress, type CellPosition } from '../files/sheet-refs'
import { inOneLine, paragraphHash } from '../paragraph'
import { rowText } from './place'
import type { SheetPlan } from './sheet-ops'
import { rowsPlace } from './sheet-place'
import type { SheetSteps } from './sheet-steps'
import { shownText } from './sheet-view'
import type { MadeChange } from './types'

const shownRow = (grid: Grid, cells: Iterable<GridCell>): string =>
  rowText(
    [...cells].sort((a, b) => a.column - b.column).map((cell) => inOneLine(shownText(grid, cell))),
  )

/** As the text of the cell is known elsewhere: a number as it is stored */
const textOf = ({ date, text }: GridCell): string => date?.text ?? text

type Placed = CellPosition & { made: MadeChange }

function changedCell(
  { was, before }: { was: GridCell | undefined; before: Grid },
  { now, after }: { now: GridCell | undefined; after: Grid },
  sheet: string,
  position: CellPosition,
): Placed {
  const where = { area: 'cell' as const, sheet, cell: cellAddress(position) }
  let [old, text] = [was ? shownText(before, was) : '', now ? shownText(after, now) : '']
  // another formula with the same result is still a change
  if (old === text && now?.formula !== undefined) {
    old = was?.formula === undefined ? old : `=${was.formula}`
    text = `=${now.formula}`
  }
  const mark = { now: text, before: '', after: '', sheet, cell: where.cell }
  const made = {
    where,
    before: '',
    was: inOneLine(old),
    now: inOneLine(text),
    after: '',
    ...(text !== '' && { mark }),
  }
  return { ...position, made }
}

export function madeInSheets(
  before: Grid,
  after: Grid,
  steps: SheetSteps,
  { layouts, grew }: SheetPlan,
): { made: MadeChange[]; moved: { from: string; to: string }[] } {
  const moved = new Map<string, { from: string; to: string }>()

  const inSheet = (sheet: GridSheet, n: number): MadeChange[] => {
    const { name } = sheet
    const { rowNow, newRows } = layouts[n]!
    const now = after.sheets[n]!
    const out: Placed[] = []
    const own = <T extends { sheet: string }>(all: readonly T[]) =>
      all.filter((one) => one.sheet === name)
    const changed = [
      ...own(steps.cells).map(({ row, column }) => ({
        row: rowNow(row)!,
        column,
        was: cellAt(sheet, { row, column }),
      })),
      ...own(grew).map(({ at, row }) => ({ row, column: at.column, was: at })),
    ]
    for (const { row, column, was } of changed) {
      const cell = cellAt(now, { row, column })
      out.push(changedCell({ was, before }, { now: cell, after }, name, { row, column }))
      if (!was || !cell || was.formula !== undefined || cell.formula !== undefined) continue
      const move = { from: paragraphHash(textOf(was)), to: paragraphHash(textOf(cell)) }
      moved.set(`${move.from} ${move.to}`, move)
    }
    for (const { row } of newRows) {
      const cells = [...(now.rows.get(row)?.values() ?? [])]
      const text = shownRow(after, cells)
      const [first] = cells
        .sort((a, b) => a.column - b.column)
        .filter((cell) => /\S/.test(shownText(after, cell)))
      const mark = first && {
        now: shownText(after, first),
        before: '',
        after: '',
        sheet: name,
        cell: cellAddress(first),
      }
      const where = rowsPlace(now, name, row, row)
      out.push({
        row,
        column: 0,
        made: { where, before: '', was: '', now: text, after: '', ...(mark && { mark }) },
      })
    }
    for (const { first, last } of own(steps.removes)) {
      const gone = Array.from({ length: last - first + 1 }, (_, k) => first + k)
        .map((row) => ({ row, text: shownRow(before, sheet.rows.get(row)?.values() ?? []) }))
        .filter(({ text }, k) => text !== '' || (k === 0 && first === last))
      let above = first - 1
      while (above > 0 && rowNow(above) === null) above--
      for (const { row, text } of gone) {
        const where = rowsPlace(sheet, name, row, row)
        const made = { where, before: '', was: text, now: '', after: '' }
        out.push({ row: above > 0 ? rowNow(above)! + 0.5 : 0, column: row, made })
      }
    }
    return out.sort((a, b) => a.row - b.row || a.column - b.column).map(({ made }) => made)
  }

  return { made: before.sheets.flatMap(inSheet), moved: [...moved.values()] }
}
