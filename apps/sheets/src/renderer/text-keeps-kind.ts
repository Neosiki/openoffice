/**
 * Changing how a cell looks leaves a text a text, and so does telling it that
 * it has no formula, which Univer does when rows or columns move.
 *
 * Univer works out the kind of a cell anew with every write, also with one that
 * only gives a format, and takes a text like "0301" for a number then: making a
 * phone number bold took its zero away on the screen, and the next sort wrote
 * that number into the file. Told the kind of the cell, it stays with it.
 */
import { CellValueType, ICommandService, type ICellData, type Nullable } from '@univerjs/core'

import { SET_RANGE_VALUES_MUTATION } from './app-constants'
import { cellsInGrid } from './shared-formula-journal'
import type { UniverRuntime } from './univer-state'

/** Whether a write gives a cell a look and no content; its kind alone is none. */
export function isLookOnly(cell: Nullable<ICellData>): boolean {
  if (!cell) return false
  for (const key in cell) {
    if (key === 's' || key === 'custom' || key === 't') continue
    if (cell[key as keyof ICellData] !== undefined) return false
  }
  return true
}

const leavesContent = ({ f, si, ...others }: ICellData): boolean => !f && !si && isLookOnly(others)

export function installTextKeepsKind(runtime: UniverRuntime): { dispose(): void } {
  const commands = runtime.univer.__getInjector().get(ICommandService)
  return commands.beforeCommandExecuted(({ id, params }) => {
    if (id !== SET_RANGE_VALUES_MUTATION) return
    const { subUnitId, cellValue } = params as {
      subUnitId: string
      cellValue?: Record<string, Record<string, Nullable<ICellData>>>
    }
    const cellAt = cellsInGrid(runtime, subUnitId)
    for (const row in cellValue) {
      const cells = cellValue[row]
      for (const column in cells) {
        const cell = cells[column]
        if (!cell || cell.t || !leavesContent(cell)) continue
        const now = cellAt(Number(row), Number(column))
        // Not on the cell given: a command uses one and the same for all of them.
        if (now?.t === CellValueType.STRING && typeof now.v === 'string') {
          cells[column] = { ...cell, t: now.t }
        }
      }
    }
  })
}
