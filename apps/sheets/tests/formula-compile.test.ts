/** The app's own calculation of formulas, next to the results Excel gave for the same cells. */
import { CellValueType, type ICellData } from '@univerjs/core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  cellOf,
  compiled,
  fromExcel,
  isAlike,
  NOT_KNOWN,
  resultOf,
  rowsOf,
  workbookOf,
  type Plain,
} from './formula-sheet-harness'

type FormulaAndResult = readonly [text: string, excel: Plain]

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27) })
})
afterAll(() => {
  vi.useRealTimers()
})

describe('formulas as Excel calculates them', () => {
  it.each(
    fromExcel<{ cells: Record<string, ICellData>; formulas: FormulaAndResult[] }>('excel-formulas'),
  )('over every kind of cell (sheet %#)', ({ cells, formulas }) => {
    const workbook = workbookOf(rowsOf(cells))
    const results = formulas.map(([text, excel], row) => ({
      ...{ text, excel },
      here: resultOf(workbook, text, { row, column: 26, spills: false }),
    }))
    const known = results.filter(({ here }) => here !== NOT_KNOWN)
    expect(known.filter(({ excel, here }) => !isAlike(excel, here))).toEqual([])
    expect(known.length).toBeGreaterThan(formulas.length * 0.7)
  })

  it('works out statistics', () => {
    const [{ columns, texts, values }] = fromExcel<{
      columns: Plain[][]
      texts: string[]
      values: Plain[]
    }>('excel-statistics') as [{ columns: Plain[][]; texts: string[]; values: Plain[] }]
    const workbook = workbookOf(rowsOf(columns[0]!.map((_v, row) => columns.map((c) => c[row]!))))
    const results = texts.map((text, row) => ({
      ...{ text, excel: values[row]! },
      here: resultOf(workbook, text, { row, column: 8 }),
    }))
    const known = results.filter(({ here }) => here !== NOT_KNOWN)
    expect(known.filter(({ excel, here }) => !isAlike(excel, here))).toEqual([])
    expect(known.length).toBeGreaterThan(texts.length * 0.9)
  })

  it('takes the nearest match Excel takes, in cells that are not sorted too', () => {
    const wrong = fromExcel<{ cells: Plain[]; wanted: Plain[]; match: number[]; whole: number[] }>(
      'excel-nearest-matches',
    ).flatMap(({ cells, wanted, match, whole }) => {
      const height = Math.max(cells.length, wanted.length)
      const workbook = workbookOf(
        rowsOf(
          Array.from({ length: height }, (_unused, row) => [
            cells[row] ?? null,
            null,
            wanted[row] ?? null,
          ]),
        ),
      )
      const lastRow = wanted.length - 1
      const formulas = [
        [`=IFERROR(MATCH(C1,A$1:A$${cells.length},1),0)`, match],
        ['=IFERROR(MATCH(C1,A:A,1),0)', whole],
      ] as const
      return formulas.flatMap(([text, excel]) => {
        const evaluate = compiled(workbook, text, { firstRow: 0, lastRow })!
        return excel.flatMap((expected, row) =>
          evaluate(row) === expected
            ? []
            : [{ text, cells, wanted: wanted[row], expected, here: evaluate(row) }],
        )
      })
    })
    expect(wrong).toEqual([])
  })
})

describe('array constants and calculations over ranges', () => {
  interface Asked {
    readonly text: string
    readonly row: number
    /** The result of the formula as files have it, and as it is typed. */
    readonly plain: Plain
    readonly typed: Plain
    readonly spills: boolean
  }
  const [{ cells, formulas }] = fromExcel<{ cells: Plain[][]; formulas: Asked[] }>(
    'excel-array-constants',
  ) as [{ cells: Plain[][]; formulas: Asked[] }]
  const workbook = workbookOf(rowsOf(cells))

  it.each([
    ['a formula of a file', false],
    ['one that was typed', true],
  ])('come to what they do in Excel, in %s', (_name, spills) => {
    const results = formulas.map(({ text, row, plain, typed, spills: fills }) => ({
      ...{ text, excel: spills ? typed : plain, fills: spills && fills },
      here: resultOf(workbook, text, { row, column: spills ? 29 : 10, spills }),
    }))
    const known = results.filter(({ here }) => here !== NOT_KNOWN)
    expect(known.filter(({ excel, here }) => !isAlike(excel, here))).toEqual([])
    // What fills cells of its own is the engine's.
    expect(known.filter(({ fills }) => fills)).toEqual([])
    expect(known.length).toBeGreaterThan(formulas.length * 0.7)
  })
})

describe('SUBTOTAL and AGGREGATE', () => {
  const [{ keys, columns, texts, values }] = fromExcel<{
    keys: Plain[]
    columns: Plain[][]
    texts: string[]
    values: Record<string, Plain[]>
  }>('excel-hidden-rows') as [
    { keys: Plain[]; columns: Plain[][]; texts: string[]; values: Record<string, Plain[]> },
  ]
  const isListed = (row: number): boolean => row > 0 && row < keys.length
  const isLeftOut = (row: number): boolean => isListed(row) && keys[row] !== 'x'

  it.each<[state: string, hidden: (row: number) => 0 | 1 | 2]>([
    ['plain', () => 0],
    ['hidden', (row) => (row === 2 || row === 6 ? 2 : 0)],
    ['filtered', (row) => (isLeftOut(row) ? 1 : 0)],
    ['both', (row) => (isLeftOut(row) || row === 6 ? 1 : 0)],
  ])('pass over what they do in Excel (rows: %s)', (state, hidden) => {
    const inner = new Map<string, string>()
    const rows = rowsOf(
      keys.map((key, row) => [
        key,
        ...columns.map((values, at) => {
          const value = values[row]!
          // A text of no length put into a cell leaves it empty.
          if (value === '') return null
          if (typeof value !== 'string' || !value.startsWith('=')) return value
          inner.set(`${row}:${at + 1}`, value)
          return null
        }),
      ]),
    )
    const workbook = workbookOf(rows, {
      hidden: () => hidden,
      isSubtotal: () => (row, column) =>
        /SUBTOTAL|AGGREGATE/.test(inner.get(`${row}:${column}`) ?? ''),
    })
    for (const [at, text] of [...inner].sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10))) {
      const [row, column] = at.split(':').map(Number) as [number, number]
      const cell = cellOf(resultOf(workbook, text, { row, column }))
      if (cell) (rows[row] ??= {})[column] = cell
    }
    const results = texts.map((text, at) => ({
      ...{ text, excel: values[state]![at]! },
      here: resultOf(workbook, text, { row: 30 + at, column: 8 }),
    }))
    const known = results.filter(({ here }) => here !== NOT_KNOWN)
    expect(known.filter(({ excel, here }) => !isAlike(excel, here))).toEqual([])
    expect(known.length).toBeGreaterThan(texts.length * 0.95)
  })
})

describe('COUNTIF', () => {
  const count = (cells: Plain[], criterion: Plain, sign = ''): Plain =>
    resultOf(
      workbookOf(rowsOf(cells.map((cell, row) => [cell, null, row === 0 ? criterion : null]))),
      `=COUNTIF(A$1:A$${cells.length},${sign ? `"${sign}"&` : ''}C1)`,
    )

  // How often Excel counts, and how often with "<>".
  it.each<[cells: Plain[], criterion: Plain, equal: number, other: number]>([
    [['1234567890123456', '1234567890123457', '1234567890123466'], '1234567890123456', 2, 3],
    [[1234567890123450, 1234567890123456], '1234567890123456', 1, 1],
    [['010-1234-5678', '01012345678', 1012345678, '010-1234-5678 '], '010-1234-5678', 1, 3],
    [['3월', '3월 ', '3', 3, '03월'], '3월', 1, 4],
    [['84970E', '84970e', 84970, '84970'], '84970E', 2, 2],
    [['9:30', '09:30', '9:30:00', 34200 / 86400, '9:30 '], '9:30', 5, 4],
    [['1E5', '1e5', 100000, '100000'], '1E5', 4, 3],
    [[' 5', '5 ', 5, '5', '5.0'], '5', 5, 4],
    [['\u00a05', '5\u00a0', 5], 5, 1, 2],
    [['2021-03-05', '2021/3/5', 44260, '2021-3-5 '], '2021-03-05', 4, 3],
    [['Straße', 'STRASSE', 'Strase', 'a\u200e', 'e'], 'strasse', 2, 3],
  ])('finds in %j what Excel finds for %j', (cells, criterion, equal, other) => {
    for (const rest of [0, 30]) {
      const all = [...cells, ...Array.from({ length: rest }, () => 'zz')]
      expect([rest, count(all, criterion)]).toEqual([rest, equal])
      expect([rest, count(all, criterion, '<>')]).toEqual([rest, other + rest])
    }
  })

  it('says it is not known where the settings of the computer decide', () => {
    const rest = Array.from({ length: 30 }, () => 'zz')
    expect(count(['1-2', '1/2', 'x', ...rest], '1-2')).toBe(NOT_KNOWN)
    expect(count(['1-2', 'x', ...rest], '1-2')).toBe(1)
    expect(count(['1-2', 'x', ...rest], 5)).toBe(0)
  })

  it('counts how many there are of each', () => {
    const codes = ['A-01', 'A-02', 'a-01', 'B', 'B', 'B', '010-1234-5678', '84970E', '3월', 7, 7]
    const cells = Array.from({ length: 220 }, (_unused, row) => [codes[row % codes.length]!])
    const workbook = workbookOf(rowsOf(cells))
    // A-01 and a-01 are one, and so are the three of B and the two of 7.
    expect(resultOf(workbook, '=SUMPRODUCT(1/COUNTIF(A1:A220,A1:A220))')).toBeCloseTo(7, 9)
  })
})

describe('a formula filled down', () => {
  const lines = Array.from({ length: 60 }, (_unused, row): Plain[] => [
    row % 7 === 3 ? null : row * 1.5,
    `k${row % 5}`,
    row % 11 === 4 ? 'x' : row,
  ])
  const workbook = workbookOf(rowsOf(lines))
  const lastRow = lines.length - 1

  it.each([
    '=SUM(A$1:A1)',
    '=SUM(A1:A5)',
    '=SUM(A1:A$60)',
    '=A1*2+C1',
    '=SUMIF(B:B,B1,A:A)',
    '=SUMIFS(A$1:A$60,B$1:B$60,B1,C$1:C$60,">10")',
    '=COUNTIF(B$1:B1,B1)',
    '=VLOOKUP(B1,B$1:C$60,2,FALSE)',
    '=INDEX(C:C,MATCH(A1,A:A,0))',
    '=IF(MOD(ROW(),2)=0,AVERAGE(A$1:A1),MAX(C1:C10))',
    '=RANK(C1,C$1:C$60)',
    '=B1&"-"&TEXT(A1,"0.00")',
  ])('%s has the result in each row that it has there alone', (text) => {
    const evaluate = compiled(workbook, text, { firstRow: 0, lastRow })!
    for (let row = 0; row <= lastRow; row += 1) {
      const filled = text.replace(
        /(\$?)([A-Z]+)(\$?)(\d+)/g,
        (_all, a: string, column: string, pinned: string, line: string) =>
          `${a}${column}${pinned}${pinned ? line : Number(line) + row}`,
      )
      const alone = resultOf(workbook, filled, { row })
      const value = evaluate(row)
      expect([row, value !== null && typeof value === 'object' ? value.code : value]).toEqual([
        row,
        alone,
      ])
    }
  })
})

describe('the lookups', () => {
  it('tell texts apart as far as those of Excel do', () => {
    const lines: Plain[][] = [
      ['ＡＢ', 1],
      ['Straße', 2],
      ['ab', 3],
      ['STRASSE', 4],
      ['x*', 5],
    ]
    const workbook = workbookOf(rowsOf(lines))
    expect(resultOf(workbook, '=XLOOKUP("AB",A1:A5,B1:B5)')).toBe(1)
    expect(resultOf(workbook, '=VLOOKUP("AB",A1:B5,2,FALSE)')).toBe(3)
    expect(resultOf(workbook, '=XLOOKUP("strasse",A1:A5,B1:B5)')).toBe(2)
    expect(resultOf(workbook, '=MATCH("strasse",A1:A5,0)')).toBe(4)
    expect(resultOf(workbook, '=MATCH("x~*",A1:A5,0)')).toBe(5)
    expect(resultOf(workbook, '=XLOOKUP("x*",A1:A5,B1:B5)')).toBe(5)
    expect(resultOf(workbook, '=A2=A4')).toBe(true)
    expect(resultOf(workbook, '=A1=A3')).toBe(false)
  })
})

describe('XLOOKUP', () => {
  it('finds the first empty cell for an empty one', () => {
    const lines: Plain[][] = [
      ['a', 1],
      ['', 2],
      [null, 3],
      [null, 4],
    ]
    const workbook = workbookOf(rowsOf(lines))
    expect(resultOf(workbook, '=XLOOKUP(D9,A1:A4,B1:B4,"none")')).toBe(3)
    expect(resultOf(workbook, '=XLOOKUP("",A1:A4,B1:B4,"none")')).toBe(2)
    expect(resultOf(workbook, '=XLOOKUP("b",A1:A4,B1:B4,"none")')).toBe('none')
  })
})

describe('what is left to the engine', () => {
  it.each([
    '=LET(a,1,a)',
    '=SORT(A1:A3)',
    '=RAND()',
    '=Table1[Sales]',
    '={1,2}',
    '=A1#',
    '=NOPE(1)',
  ])('%s', (text) => {
    expect(resultOf(workbookOf(rowsOf([[1]])), text)).toBe(NOT_KNOWN)
  })

  it('is a formula that names a sheet there is not', () => {
    const workbook = workbookOf(rowsOf({ A1: { v: 2, t: CellValueType.NUMBER } }))
    expect(resultOf(workbook, '=data!A1+1')).toBe(3)
    expect(resultOf(workbook, '=other!A1+1')).toBe(NOT_KNOWN)
  })
})
