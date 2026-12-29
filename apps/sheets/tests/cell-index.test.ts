/**
 * Univer is told where the formulas are instead of walking every cell for them.
 * After any change of the sheet it must be told the same formulas as a walk
 * over the whole sheet finds: one left out is one that is not calculated.
 */
import {
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type ICellData,
  type Workbook,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import {
  FormulaDataModel,
  initSheetFormulaData,
  UniverFormulaEnginePlugin,
} from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { beforeEach, describe, expect, it } from 'vitest'

import { installFormulaCellIndex } from '../src/renderer/formula-cell-index'
import type { UniverRuntime } from '../src/renderer/univer-state'

const UNIT = 'wb'
const SHEET = 's1'

let opened: ReturnType<typeof open>

function open() {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  const cellData: Record<number, Record<number, ICellData>> = {}
  for (let row = 0; row < 8; row += 1) {
    cellData[row] = { 0: { v: row }, 2: { f: `=A${row + 1}*2` } }
  }
  cellData[1]![3] = { f: '=SUM(A1:A8)', si: 'shared' }
  cellData[2]![3] = { si: 'shared' }
  const workbook = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: UNIT,
    name: 'wb',
    styles: {},
    sheetOrder: [SHEET],
    sheets: { [SHEET]: { id: SHEET, name: 'S1', rowCount: 30, columnCount: 10, cellData } },
  }) as unknown as Workbook
  const installed = installFormulaCellIndex({ univer } as unknown as UniverRuntime)
  const model = univer.__getInjector().get(FormulaDataModel)
  const api = FUniver.newAPI(univer)
  const sheet = api.getActiveWorkbook()!.getActiveSheet()
  const matrix = workbook.getSheetBySheetId(SHEET)!.getCellMatrix()
  const told = () => model.getSheetFormulaData(UNIT, SHEET)
  const walked = () => {
    const data = { [UNIT]: {} }
    initSheetFormulaData(data, UNIT, SHEET, matrix)
    return (data as ReturnType<FormulaDataModel['getFormulaData']>)[UNIT]![SHEET]
  }
  return { sheet, matrix, model, installed, told, walked }
}

const count = (data: unknown): number =>
  Object.values(data ?? {}).reduce((sum: number, row) => sum + Object.keys(row as object).length, 0)

describe('the remembered places of formulas', () => {
  beforeEach(() => {
    opened = open()
    // remembered from here on
    opened.told()
  })

  const same = () => {
    const { told, walked } = opened
    expect(told()).toEqual(walked())
  }

  it('are all of them to begin with', () => {
    same()
    expect(count(opened.told())).toBe(10)
  })

  it('take in a formula typed somewhere new and let go of one typed over', () => {
    opened.sheet.getRange(20, 7).setValue({ f: '=C1' })
    opened.sheet.getRange(0, 2).setValue({ v: 5, f: null })
    same()
    expect(opened.told()?.[20]?.[7]).toBeDefined()
    expect(opened.told()?.[0]?.[2]).toBeUndefined()
  })

  it.each([
    ['rows are inserted', () => opened.sheet.insertRows(1, 3)],
    ['rows are deleted', () => opened.sheet.deleteRows(1, 2)],
    ['columns are inserted', () => opened.sheet.insertColumns(1, 2)],
    ['columns are deleted', () => opened.sheet.deleteColumns(2, 1)],
    ['rows are moved', () => opened.sheet.moveRows(opened.sheet.getRange('1:2'), 7)],
    ['columns are moved', () => opened.sheet.moveColumns(opened.sheet.getRange('C:C'), 6)],
  ])('follow them when %s', async (_name, change) => {
    await change()
    same()
    expect(count(opened.told())).toBeGreaterThan(0)
  })

  it('answer for the whole workbook and for the shared formulas', () => {
    opened.sheet.insertRows(0, 1)
    const { model, walked } = opened
    expect(model.getFormulaData()[UNIT]?.[SHEET]).toEqual(walked())
    const ids = (
      model as unknown as { _getSheetFormulaIdMap(u: string, s: string): object }
    )._getSheetFormulaIdMap(UNIT, SHEET)
    expect(ids).toEqual({ shared: { f: expect.stringMatching(/^=SUM/), r: 2, c: 3 } })
  })

  it('are no longer used once taken out again', () => {
    opened.installed.dispose()
    // a write behind the back of any mutation
    opened.matrix.setValue(15, 5, { f: '=1' })
    expect(opened.told()?.[15]?.[5]).toBeDefined()
  })
})
