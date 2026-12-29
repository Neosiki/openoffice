import { describe, expect, it } from 'vitest'

import { compileFormula } from '../src/renderer/formula-compile'
import { Findings } from '../src/renderer/formula-areas'
import { parseFormula } from '../src/renderer/formula-parse'
import { isError } from '../src/renderer/formula-scalars'
import {
  namesNoTable,
  renamedTable,
  structuredRange,
  tableReader,
  tableShapes,
  withoutTable,
  type TablePlace,
} from '../src/renderer/structured-references'
import { fromExcel, isAlike, rowsOf, workbookOf, type Plain } from './formula-sheet-harness'

const sales: TablePlace = {
  ...{ name: 'Table1', sheetId: 'data', sheet: 'data' },
  ...{ startRow: 3, endRow: 7, startColumn: 1, hasHeader: true, hasTotals: false },
  columns: ['Name', 'Unit Price', "Qty'#[1]", 'E@mail'],
}
const counted: TablePlace = {
  ...{ name: 'Table2', sheetId: 'data', sheet: 'data' },
  ...{ startRow: 13, endRow: 16, startColumn: 1, hasHeader: true, hasTotals: true },
  columns: ['K', 'V'],
}
const tables = new Map([
  ['table1', sales],
  ['table2', counted],
])

describe('structured references', () => {
  it('are what they are in Excel', () => {
    const [{ cells, formulas }] = fromExcel<{
      cells: Plain[][]
      formulas: { text: string; results: [row: number, excel: Plain][] }[]
    }>('excel-tables') as [
      { cells: Plain[][]; formulas: { text: string; results: [number, Plain][] }[] },
    ]
    const { sheet, view } = workbookOf(rowsOf(cells))
    const wrong = formulas.flatMap(({ text, results }) =>
      results.flatMap(([row, excel]) => {
        const node = parseFormula(text, tableReader(tables, { row, count: 1 }))
        const host = { sheet, firstRow: row, lastRow: row, column: 10 }
        const evaluate = node && compileFormula(node, host, view, new Findings(false))
        const value = evaluate?.(row)
        const here = isError(value ?? null) ? (value as { code: string }).code : value
        return here !== undefined && isAlike(here as Plain, excel)
          ? []
          : [{ text, row, excel, here }]
      }),
    )
    // Spaces around the name make it another: no such column, which is left to the engine.
    expect(wrong.map(({ text }) => text)).toEqual(
      Array.from({ length: 2 }, () => '=SUM(Table1[ Unit Price ])'),
    )
  })

  const range = (inside: string, formula = { row: 4, count: 1 }) =>
    structuredRange(sales, inside, formula)

  it('name one row as far as the formula was filled', () => {
    expect(range('[#This Row],[Unit Price]', { row: 3, count: 5 })).toMatchObject({
      ...{ startRow: 3, endRow: 3, startMoves: true, endMoves: true },
      ...{ startColumn: 2, endColumn: 2 },
    })
    // Filled beyond the table, some rows have a result and others an error.
    expect(range('[#This Row],[Unit Price]', { row: 3, count: 6 })).toBeNull()
    expect(structuredRange(sales, '[#This Row],[Unit Price]', null)).toBeNull()
  })

  it.each(['Nothing', '[#Some],[Name]', '[Name],[Name]', '@Name', '[Name', '[Name]]', "[Name'"])(
    'are not made up: Table1[%s]',
    (inside) => {
      expect(range(inside)).toBeNull()
    },
  )

  it('find columns by names with line breaks, however the file writes those', () => {
    const table = { ...sales, columns: ['Unit_x000a_Price', 'x'] }
    expect(structuredRange(table, 'unit\r\nprice', null)).toMatchObject({ startColumn: 1 })
  })

  it('are told which tables they name, and whether all rows of them', () => {
    const named = new Set<string>()
    const read = tableReader(tables, { row: 4, count: 1 }, named)
    parseFormula('=Table1[[#This Row],[Name]]', read)
    expect([...named]).toEqual(['table1'])
    parseFormula('=SUM(TABLE1[Unit Price])+Table9[x]', read)
    expect([...named]).toEqual(['table1', 'table1[]'])
  })

  it('are lost with their table', () => {
    expect(namesNoTable('=SUM(Table1[Name])+TABLE2[V]', tables)).toBe(false)
    expect(namesNoTable('=SUM(Table1[Name])+Sold[V]', tables)).toBe(true)
    expect(namesNoTable('=IF(A1,"Sold[V]",{1,2})', tables)).toBe(false)
    expect(namesNoTable('=Table1[Name]', undefined)).toBe(true)
  })

  it.each([
    // What Excel makes of them when the table is converted to a range.
    ['=SUM(Table2[V])', '=SUM(data!$C$14:$C$17)'],
    ['=Table2[[#This Row],[V]]*2', '=data!$C15*2'],
    ['=SUM(Table2[[#This Row],[K]:[V]])', '=SUM(data!$B15:$C15)'],
    ['=COUNTA(Table2[#All])', '=COUNTA(data!$B$13:$C$18)'],
    ['=Table2[[#Headers],[V]]', '=data!$C$13'],
    ['=Table2[[#Totals],[V]]', '=data!$C$18'],
    ['=COUNTA(Table2[])', '=COUNTA(data!$B$14:$C$17)'],
    ['=SUM(Table1[Unit Price],TABLE2[V])', '=SUM(Table1[Unit Price],data!$C$14:$C$17)'],
    ['=SUM(Table2)', '=SUM(data!$B$14:$C$17)'],
    ['="Table2[V]"&Table2[[#Headers],[K]]', '="Table2[V]"&data!$B$13'],
    ["='My Table2'!A1+Table2!B1+Table2(1)", "='My Table2'!A1+Table2!B1+Table2(1)"],
    ['=SUM(Table2[Gone])', '=SUM(Table2[Gone])'],
  ])('become references to cells: %s', (formula, cells) => {
    expect(withoutTable(formula, counted, 14)).toBe(cells)
  })

  it('name the sheet in quotes where it needs them, and are errors where there is no cell', () => {
    const table = { ...sales, sheet: '3월 자료' }
    const thisRow = '=Table1[[#This Row],[Name]]'
    expect(withoutTable("=SUM(Table1[Qty'''#'[1']])", table, 4)).toBe("=SUM('3월 자료'!$D$4:$D$8)")
    expect(withoutTable('=Table1[[#Totals],[Name]]', table, 4)).toBe('=#REF!')
    expect(withoutTable(thisRow, table, 40)).toBe('=#VALUE!')
    expect(withoutTable(thisRow, table, null)).toBe(thisRow)
  })

  it('go by the new name of a table', () => {
    const renamed = (formula: string) => renamedTable(formula, 'Table1', 'Sold')
    expect(renamed("=SUM(TABLE1[Qty'#])/table1[[#This Row],[Name]]")).toBe(
      "=SUM(Sold[Qty'#])/Sold[[#This Row],[Name]]",
    )
    expect(renamed(`=ROWS(Table1)&"Table1"&'Table1'!A1&Table11[x]`)).toBe(
      `=ROWS(Sold)&"Table1"&'Table1'!A1&Table11[x]`,
    )
  })

  it('come to something else when the table has other rows or columns, not where it is', () => {
    const before = tableShapes(new Map([['table1', sales]]))
    const down = { ...sales, startRow: 13, endRow: 17 }
    expect(tableShapes(new Map([['table1', down]]))).toEqual(before)
    const longer = tableShapes(new Map([['table1', { ...sales, endRow: 8 }]]))
    expect(longer.get('table1')).toBe(before.get('table1'))
    expect(longer.get('table1[]')).not.toBe(before.get('table1[]'))
  })
})
