/** The formulas of a sheet that Univer has, but for the array formulas: few in a large workbook (live-formulas.ts). */
import { FormulaDataModel } from '@univerjs/engine-formula'

import type { UniverRuntime } from './univer-state'

export function* engineFormulas(
  runtime: UniverRuntime,
  sheetId: string,
): Generator<readonly [row: number, column: number, text: string]> {
  const workbook = runtime.univerAPI.getActiveWorkbook()?.getWorkbook()
  const unitId = workbook?.getUnitId()
  const cells = workbook?.getSheetBySheetId(sheetId)?.getCellMatrix()
  if (unitId === undefined || !cells) return
  const model = runtime.univer.__getInjector().get(FormulaDataModel)
  const arrays = model.getArrayFormulaRange()[unitId]?.[sheetId]
  const held = model.getFormulaData()[unitId]?.[sheetId]
  for (const [rowKey, columns] of Object.entries(held ?? {})) {
    const row = Number(rowKey)
    for (const columnKey of Object.keys(columns ?? {})) {
      const column = Number(columnKey)
      const cell = cells.getValue(row, column)
      if ((!cell?.f && !cell?.si) || arrays?.[row]?.[column]) continue
      const text = cell.f || model.getFormulaStringByCell(row, column, sheetId, unitId)
      if (text) yield [row, column, text]
    }
  }
}
