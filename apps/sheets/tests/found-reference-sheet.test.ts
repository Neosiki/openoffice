/** A cell that a function finds in a table is one of the table's sheet, whatever sheet asks. */
import { LocaleType, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import '@univerjs/engine-formula/facade'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { afterEach, expect, it, vi } from 'vitest'

import { installFoundReferenceSheet } from '../src/renderer/found-reference-sheet'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let univer: Univer
afterEach(() => univer.dispose())

const FORMULAS = {
  '=INDEX(Goods[Price],2)': 30,
  '=OFFSET(Goods[Price],2,0,1,1)': 40,
  '=XLOOKUP(3,Goods[ID],Goods[Price])': 30,
  '=INDEX(Goods[#Headers],1,2)': 'Price',
  '=INDEX(Data!B2:B4,2)': 30,
  '=INDEX(B2:B4,2)': 'here',
}

it('INDEX, OFFSET and XLOOKUP into a table of another sheet', async () => {
  installFoundReferenceSheet()
  const locales = { [LocaleType.EN_US]: {} }
  univer = new Univer({ logLevel: LogLevel.ERROR, locale: LocaleType.EN_US, locales })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.registerPlugin(UniverSheetsTablePlugin)
  const api = FUniver.newAPI(univer)
  const goods = [
    ['ID', 'Price'],
    [2, 20],
    [3, 30],
    [4, 40],
  ]
  const cellData = goods.map((row) => row.map((v) => ({ v })))
  const size = { rowCount: 20, columnCount: 10 }
  const book = api.createWorkbook({
    id: 'book',
    sheetOrder: ['data', 'report'],
    sheets: {
      data: { id: 'data', name: 'Data', ...size, cellData: { ...cellData } },
      report: { id: 'report', name: 'Report', ...size, cellData: { 2: { 1: { v: 'here' } } } },
    },
  } as never)
  const table = { startRow: 0, endRow: 3, startColumn: 0, endColumn: 1 }
  const sheets = ['data', 'report'].map((id) => book.getSheetBySheetId(id)!)
  await (
    sheets[0] as unknown as { addTable(name: string, range: object, id: string): Promise<unknown> }
  ).addTable('Goods', table, 'goods')
  const report = sheets[1]!
  Object.keys(FORMULAS).forEach((f, row) => report.getRange(row, 5).setValue({ f }))
  const results = () => Object.keys(FORMULAS).map((_f, row) => report.getRange(row, 5).getValue())
  await vi.waitFor(() => expect(results()).toEqual(Object.values(FORMULAS)), 20_000)
}, 60_000)
