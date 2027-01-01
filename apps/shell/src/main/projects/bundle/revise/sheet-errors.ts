/** What went wrong with the formulas of a changed workbook, for the AI to mend */
import { cellAt, type Grid, type GridCell } from '../files/sheet-grid'
import { cellAddress, type CellPosition } from '../files/sheet-refs'
import { readsCell } from './sheet-formula'
import type { SheetDone, SheetPlan, Wanted } from './sheet-ops'
import type { SheetSteps } from './sheet-steps'
import type { Wrong } from './steps'

const HOW =
  'Look for a missing bracket or a wrong address, use a common function, and say what to show when a value may be missing or zero: =IFERROR(…, "-").'
const BLIND =
  'The app cannot work out the formulas of this workbook, so it puts no new ones in. Change values only.'

/** The first change a cell depends on, for one the AI did not name */
function causeOf({ cells, adds, removes }: SheetSteps, sheet: string, formula: string): number {
  const read = cells.find((step) => readsCell(formula, sheet, step.sheet, step))
  return (removes[0] ?? read ?? cells[0] ?? adds[0])?.change ?? 0
}

interface Broken extends CellPosition {
  sheet: string
  formula: string
  what: string
}

const MOST_TOLD = 10

/** One wrong cell spoils every formula that reads it: the first ones, not all that follow */
function causesOf(broken: readonly Broken[]): Broken[] {
  const some = broken.slice(0, 500)
  const causes = some.filter(
    ({ sheet, formula }) => !some.some((other) => readsCell(formula, sheet, other.sheet, other)),
  )
  return (causes.length > 0 ? causes : some).slice(0, MOST_TOLD)
}

/** Formulas that give an error now, said with the addresses the AI knows */
export function errorsIn(
  after: Grid,
  steps: SheetSteps,
  plan: SheetPlan,
  { broken, brokenBefore, worksOut }: SheetDone,
): Wrong[] {
  const [errors, known] = [new Set(broken), new Set(brokenBefore)]
  const own: Wrong[] = []
  const tell = (change: number, which: string, what: string) => {
    const reason = what === BLIND ? BLIND : `The formula of ${which} ${what}. ${HOW}`
    own.push({ change, reason })
  }
  const others: Broken[] = []
  const stepAt = new Map(
    steps.cells.map((step) => [`${step.sheet}\n${cellAddress(step)}`, step.change]),
  )
  for (const { sheet, rowNow, newRows } of plan.layouts) {
    const { name } = sheet
    const now = after.sheets.find((one) => one.name === name)!
    const wanted = plan.wanted.get(name)!
    const look = (row: number, column: number): { cell?: GridCell; one?: Wanted } => {
      const position = { row, column }
      const [cell, one] = [cellAt(now, position), wanted.get(cellAddress(position))]
      return { ...(cell && { cell }), ...(one && { one }) }
    }
    const problem = ({ cell, one }: ReturnType<typeof look>): string | null => {
      if (one?.formula === undefined || !cell) return null
      if (cell.kind === 'error') return `gives ${cell.text}`
      if (cell.kind !== 'empty' || !one.content) return null
      return worksOut ? 'cannot be worked out by the app' : BLIND
    }
    const columnsOf = new Map([...sheet.rows].map(([row, cells]) => [row, new Set(cells.keys())]))
    for (const step of steps.cells) {
      if (step.sheet !== name) continue
      const columns = columnsOf.get(step.row) ?? new Set()
      columnsOf.set(step.row, columns.add(step.column))
    }
    for (const [row, columns] of columnsOf) {
      const at = rowNow(row)
      if (at === null) continue
      for (const column of columns) {
        const seen = look(at, column)
        const address = cellAddress({ row, column })
        const isBroken =
          errors.has(`${name}!${cellAddress({ row: at, column })}`) &&
          !known.has(`${name}!${address}`)
        const what = problem(seen) ?? (isBroken && seen.one?.formula ? 'gives an error' : null)
        const change = stepAt.get(`${name}\n${address}`)
        const wasSo = seen.one?.was?.kind === 'error' && change === undefined
        if (!what || wasSo) continue
        const formula = seen.one!.was?.formula ?? seen.one!.formula!
        if (change !== undefined) {
          tell(change, `${address} on "${name}"`, what)
        } else {
          others.push({ sheet: name, row, column, formula, what })
        }
      }
    }
    for (const { step, row, cells } of newRows) {
      for (const column of cells.keys()) {
        const what = problem(look(row, column))
        const letters = cellAddress({ row: 1, column }).slice(0, -1)
        const which = `column ${letters} in the new rows after row ${step.after}`
        if (what) tell(step.change, which, what)
      }
    }
  }
  if (own.length > 0) return own
  return causesOf(others).map(({ sheet, row, column, formula, what }) => ({
    change: causeOf(steps, sheet, formula),
    reason: `After these changes the formula =${formula} of ${cellAddress({ row, column })} on "${sheet}" ${what}. Change that formula too, or change something else.`,
  }))
}
