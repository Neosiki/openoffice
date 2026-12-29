// The values a chart gets for the PDF: the cells as they are now, without touching the document.
import { describe, expect, it, vi } from 'vitest'

const readChartGrid = vi.fn()
vi.mock('../src/renderer/editors/sheets/grid/pcGridModules', () => ({
  pcUniverSync: { readChartGrid: (...args: unknown[]) => readChartGrid(...args) as unknown },
}))

const { withCellValues } = await import('../src/renderer/editors/sheets/pdf/chartValues')

type Cell = { v?: unknown; f?: string }

/** One sheet `자료` with the given cells, and a journal that names the edited ones. */
function setUp(cells: Cell[][], edited: [number, number][] = [], extra: object = {}) {
  const box = (text: string) => {
    const [from, to = from] = text.split(':') as [string, string?]
    const at = (address: string) => ({
      column: address.charCodeAt(0) - 65,
      row: Number(address.slice(1)) - 1,
    })
    const [one, two] = [at(from), at(to as string)]
    return cells.slice(one.row, two.row + 1).map((row) => row.slice(one.column, two.column + 1))
  }
  readChartGrid.mockImplementation((_state, _runtime, _sheetId, range: string) =>
    Promise.resolve({
      values: box(range).map((row) => row.map((cell) => cell.v)),
      pendingFormula: box(range)
        .flat()
        .some((cell) => cell.f !== undefined && cell.v === undefined),
    }),
  )
  const journal = {
    cells: new Map(
      edited.length === 0
        ? []
        : [
            [
              'data',
              new Map(
                edited.map(([row, column]) => [
                  `${row}:${column}`,
                  { row, column, hasValue: true, value: null },
                ]),
              ),
            ],
          ],
    ),
    bulkConstantFills: new Map(),
    structuralOps: new Map(),
    chartEdits: new Map(),
    ...extra,
  }
  const sheet = {
    getSheetName: () => '자료',
    getSheetId: () => 'data',
    getRange: (range: string) => ({ getCellDatas: () => box(range) }),
  }
  const runtime = { univerAPI: { getActiveWorkbook: () => ({ getSheets: () => [sheet] }) } }
  return { runtime: runtime as never, state: { editJournal: journal } as never, journal }
}

const visual = (series: object) =>
  ({
    id: 'c',
    sheetId: 'data',
    kind: 'chart',
    chart: {
      chartTypes: ['barChart'],
      title: '',
      series: [
        {
          name: '매출',
          categories: ['가', '나'],
          values: [1, 2],
          valuesRef: "'자료'!$B$1:$B$2",
          categoriesRef: "'자료'!$A$1:$A$2",
          ...series,
        },
      ],
    },
  }) as never
const cells = (one: Cell, two: Cell): Cell[][] => [
  [{ v: '봄' }, one],
  [{ v: '여름' }, two],
]
const seriesOf = async (setup: ReturnType<typeof setUp>, series: object = {}) => {
  const given = visual(series)
  const before = structuredClone(given)
  const made = (await withCellValues(setup.runtime, setup.state, given)) as unknown as {
    chart: { series: { name: string; values: number[]; categories: string[]; blanks?: number[] }[] }
  }
  // The document's own chart and its journal stay as they were.
  expect(given).toEqual(before)
  expect(setup.journal.chartEdits.size).toBe(0)
  return made.chart.series[0]!
}

describe('the values of a chart in the PDF', () => {
  it('keeps the file values of a workbook nobody edited', async () => {
    const setup = setUp(cells({ v: 10 }, { v: 20 }))
    expect(await seriesOf(setup)).toMatchObject({ values: [1, 2], categories: ['가', '나'] })
  })

  it('takes edited cells, and formulas an edit can have changed', async () => {
    const typed = setUp(cells({ v: 10 }, { v: null }), [[0, 1]])
    // The categories were not touched.
    expect(await seriesOf(typed)).toMatchObject({
      values: [10, 0],
      blanks: [1],
      categories: ['가', '나'],
    })
    const formula = setUp(cells({ v: 10, f: '=D9' }, { v: 20 }), [[8, 3]])
    expect((await seriesOf(formula)).values).toEqual([10, 20])
    const plain = setUp(cells({ v: 10 }, { v: 20 }), [[8, 3]])
    expect((await seriesOf(plain)).values).toEqual([1, 2])
    const label = setUp(cells({ v: 1 }, { v: 2 }), [[0, 0]])
    expect((await seriesOf(label)).categories).toEqual(['봄', '여름'])
  })

  it('does not draw a formula without a result as 0', async () => {
    const setup = setUp(cells({ f: '=D9' }, { v: 20 }), [[0, 1]])
    expect((await seriesOf(setup)).values).toEqual([1, 2])
  })

  it('reads what the file keeps no copy of', async () => {
    const setup = setUp(cells({ v: 10 }, { v: 20 }))
    expect(
      await seriesOf(setup, {
        values: [],
        categories: [],
        name: 'Series1',
        nameRef: "'자료'!$A$2",
      }),
    ).toMatchObject({ values: [10, 20], categories: ['봄', '여름'], name: '여름' })
  })

  it('keeps the file values when the cells cannot be read', async () => {
    const setup = setUp(cells({ v: 10 }, { v: 20 }), [[0, 1]])
    expect((await seriesOf(setup, { valuesRef: "'없는 시트'!$B$1:$B$2" })).values).toEqual([1, 2])
    readChartGrid.mockRejectedValue(new Error('too many cells'))
    expect((await seriesOf(setup)).values).toEqual([1, 2])
  })
})
