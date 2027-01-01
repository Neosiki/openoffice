import {
  CellValueType,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type ICellData,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildLabelMatrix, type ConsolidateFn } from '../src/renderer/consolidate'

const sources: [string, number][] = [
  ['A*', 10],
  ['AX', 100],
  ['A?', 20],
  ['AY', 200],
  ['A~', 30],
  ['A~~', 300],
  ['>0', 40],
  ['Other', 400],
  ['=East', 50],
  ['East', 500],
  ['A*', 5],
]
const cases: [string, number, number][] = [
  ['A*', 15, 2],
  ['A?', 20, 1],
  ['A~', 30, 1],
  ['A~~', 300, 1],
  ['>0', 40, 1],
  ['=East', 50, 1],
  ['Other', 400, 1],
]

describe('consolidation treats labels as literal values', () => {
  let univer: Univer
  let api: FUniver
  const outputRows = new Map<string, number>()
  const functions: ConsolidateFn[] = ['sum', 'count', 'average']

  beforeAll(async () => {
    univer = new Univer({ locale: LocaleType.EN_US, locales: {}, logLevel: LogLevel.ERROR })
    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsFormulaPlugin)
    const cellData: Record<number, Record<number, ICellData>> = {}
    sources.forEach(([label, value], row) => {
      cellData[row] = {
        0: { v: label, t: CellValueType.STRING },
        1: { v: value, t: CellValueType.NUMBER },
      }
    })
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: 'wb',
      sheetOrder: ['s1'],
      sheets: { s1: { id: 's1', name: 'Data', rowCount: 30, columnCount: 15, cellData } },
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    api = FUniver.newAPI(univer)
    const sheet = api.getActiveWorkbook()!.getActiveSheet()
    functions.forEach((fn, index) => {
      const column = 3 + index * 3
      const matrix = buildLabelMatrix(
        fn,
        [{ sheetName: 'Data', startRow: 0, startColumn: 0, rows: sources.length, columns: 2 }],
        [sources.map(([label]) => label)],
        { row: 0, column },
      )
      if (typeof matrix === 'string') throw new Error(matrix)
      matrix.forEach((line, row) => {
        const label = line[0]?.v ?? ''
        outputRows.set(label, row)
        sheet.getRange(row, column, 1, 1).setValue({ v: label, t: CellValueType.STRING })
        sheet.getRange(row, column + 1, 1, 1).setFormula(line[1]!.f!)
      })
    })
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }, 30_000)

  afterAll(() => univer?.dispose())

  it.each(cases)('aggregates only the exact %s label', (label, sum, count) => {
    const sheet = api.getActiveWorkbook()!.getActiveSheet()
    const row = outputRows.get(label)!
    expect(
      functions.map((_fn, index) => sheet.getRange(row, 4 + index * 3, 1, 1).getValue()),
    ).toEqual([sum, count, sum / count])
  })
})
