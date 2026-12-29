/**
 * Univer finds the formulas of a workbook by walking every cell of every
 * sheet: after each write to a cell, and several times per calculation. In a
 * sheet of four million cells that is half a second for one typed value. This
 * remembers where formulas can be, so that only those cells are looked at.
 *
 * A remembered place may have lost its formula since; it is checked when it is
 * read. What must not happen is a formula in a place not remembered, so every
 * mutation that brings a cell somewhere is followed, and one that moves cells
 * in a way not worked out here has the sheet walked once more.
 */
import {
  ICommandService,
  IUniverInstanceService,
  ObjectMatrix,
  UniverInstanceType,
  type ICellData,
  type ICommandInfo,
  type IRange,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { FormulaDataModel, initSheetFormulaData } from '@univerjs/engine-formula'

import type { UniverRuntime } from './univer-state'

type Matrix = ReturnType<Worksheet['getCellMatrix']>
/** Columns that may hold a formula, by row. */
type Places = Map<number, Set<number>>
type CellRows = Record<number, Record<number, Nullable<ICellData>> | undefined>

const mayBeFormula = (cell: Nullable<ICellData>): boolean => Boolean(cell && (cell.f || cell.si))

function addPlaces(places: Places, rows: CellRows): void {
  for (const rowKey in rows) {
    const cells = rows[rowKey]
    for (const columnKey in cells) {
      if (!mayBeFormula(cells[Number(columnKey)])) continue
      const row = Number(rowKey)
      let columns = places.get(row)
      if (!columns) places.set(row, (columns = new Set()))
      columns.add(Number(columnKey))
    }
  }
}

/** Where a line goes when `count` lines from `start` on are inserted or removed; null: gone. */
function shifted(line: number, start: number, count: number): number | null {
  if (line < start) return line
  if (count < 0 && line < start - count) return null
  return line + count
}

function shiftPlaces(places: Places, axis: 'row' | 'column', start: number, count: number): Places {
  const moved: Places = new Map()
  for (const [row, columns] of places) {
    if (axis === 'row') {
      const to = shifted(row, start, count)
      if (to !== null) moved.set(to, columns)
      continue
    }
    const kept = [...columns].flatMap((column) => shifted(column, start, count) ?? [])
    if (kept.length > 0) moved.set(row, new Set(kept))
  }
  return moved
}

const SHIFTS: Record<string, { axis: 'row' | 'column'; sign: 1 | -1 }> = {
  'sheet.mutation.insert-row': { axis: 'row', sign: 1 },
  'sheet.mutation.remove-rows': { axis: 'row', sign: -1 },
  'sheet.mutation.insert-col': { axis: 'column', sign: 1 },
  'sheet.mutation.remove-col': { axis: 'column', sign: -1 },
}
/** These carry cells about within a sheet, formulas with them. */
const REARRANGES = new Set([
  'sheet.mutation.move-rows',
  'sheet.mutation.move-columns',
  'sheet.mutation.reorder-range',
])

export class FormulaCellIndex {
  private readonly places = new WeakMap<Matrix, Places>()

  /** The sheet's cells that hold a formula, laid out as the sheet lays them out. */
  formulaCells(matrix: Matrix): ObjectMatrix<Nullable<ICellData>> {
    let places = this.places.get(matrix)
    if (!places) {
      places = new Map()
      addPlaces(places, matrix.getMatrix() as CellRows)
      this.places.set(matrix, places)
    }
    const found: Record<number, Record<number, Nullable<ICellData>>> = {}
    for (const [row, columns] of places) {
      for (const column of columns) {
        const cell = matrix.getValue(row, column)
        if (mayBeFormula(cell)) (found[row] ??= {})[column] = cell
        else columns.delete(column)
      }
      if (columns.size === 0) places.delete(row)
    }
    return new ObjectMatrix(found)
  }

  /** Takes note of a mutation about to run; `matrixOf` names a sheet's cells. */
  follow(command: Readonly<ICommandInfo>, matrixOf: (sheetId: string) => Matrix | undefined): void {
    const params = command.params as {
      subUnitId?: string
      cellValue?: CellRows
      range?: IRange
      from?: { subUnitId?: string }
      to?: { subUnitId?: string; value?: CellRows }
    }
    const at = (sheetId: string | undefined) => {
      const matrix = sheetId === undefined ? undefined : matrixOf(sheetId)
      const places = matrix && this.places.get(matrix)
      return matrix && places ? { matrix, places } : null
    }
    if (command.id === 'sheet.mutation.set-range-values') {
      const known = at(params.subUnitId)
      if (known && params.cellValue) addPlaces(known.places, params.cellValue)
    } else if (command.id === 'sheet.mutation.move-range') {
      const known = at(params.to?.subUnitId ?? params.subUnitId)
      if (known && params.to?.value) addPlaces(known.places, params.to.value)
    } else if (command.id in SHIFTS) {
      const { axis, sign } = SHIFTS[command.id]!
      const known = at(params.subUnitId)
      if (!known || !params.range || known.places.size === 0) return
      const { startRow, endRow, startColumn, endColumn } = params.range
      const start = axis === 'row' ? startRow : startColumn
      const count = (axis === 'row' ? endRow - startRow : endColumn - startColumn) + 1
      this.places.set(known.matrix, shiftPlaces(known.places, axis, start, sign * count))
    } else if (REARRANGES.has(command.id)) {
      const known = at(params.subUnitId)
      if (known && known.places.size > 0) this.places.delete(known.matrix)
    }
  }
}

export function installFormulaCellIndex(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const model = injector.get(FormulaDataModel) as unknown as {
    getFormulaData: FormulaDataModel['getFormulaData']
    getSheetFormulaData: FormulaDataModel['getSheetFormulaData']
    _getSheetFormulaIdMap(
      unitId: string,
      sheetId: string,
    ): Record<string, { f: string; r: number; c: number }>
  }
  const index = new FormulaCellIndex()
  const sheetOf = (unitId: string, sheetId: string): Nullable<Worksheet> =>
    instances.getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)?.getSheetBySheetId(sheetId)
  const following = injector.get(ICommandService).beforeCommandExecuted((command) => {
    if (!command.id.startsWith('sheet.mutation.')) return
    const { unitId } = (command.params ?? {}) as { unitId?: string }
    if (!unitId) return
    index.follow(command, (sheetId) => sheetOf(unitId, sheetId)?.getCellMatrix())
  })
  const { getFormulaData, getSheetFormulaData, _getSheetFormulaIdMap } = model
  model.getFormulaData = () => {
    const data: ReturnType<FormulaDataModel['getFormulaData']> = {}
    for (const workbook of instances.getAllUnitsForType<Workbook>(
      UniverInstanceType.UNIVER_SHEET,
    )) {
      const unitId = workbook.getUnitId()
      data[unitId] = {}
      for (const sheet of workbook.getSheets()) {
        const cells = index.formulaCells(sheet.getCellMatrix())
        initSheetFormulaData(data, unitId, sheet.getSheetId(), cells)
      }
    }
    return data
  }
  model.getSheetFormulaData = (unitId, sheetId) => {
    const sheet = sheetOf(unitId, sheetId)
    if (!sheet) return {}
    const data: ReturnType<FormulaDataModel['getFormulaData']> = { [unitId]: {} }
    initSheetFormulaData(data, unitId, sheetId, index.formulaCells(sheet.getCellMatrix()))
    return data[unitId]![sheetId]!
  }
  model._getSheetFormulaIdMap = (unitId, sheetId) => {
    const shared: Record<string, { f: string; r: number; c: number }> = {}
    const sheet = sheetOf(unitId, sheetId)
    if (!sheet) return shared
    index.formulaCells(sheet.getCellMatrix()).forValue((r, c, cell) => {
      if (cell?.f?.startsWith('=') && cell.si) shared[cell.si] = { f: cell.f, r, c }
    })
    return shared
  }
  return {
    dispose() {
      following.dispose()
      Object.assign(model, { getFormulaData, getSheetFormulaData, _getSheetFormulaIdMap })
    },
  }
}
