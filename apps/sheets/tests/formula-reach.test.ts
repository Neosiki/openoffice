import { describe, expect, it } from 'vitest'

import { parseFormula } from '../src/renderer/formula-parse'
import {
  FormulaReaders,
  inOrder,
  reachedFormulas,
  readsOf,
  RowSpans,
  type ChangedCells,
  type PlacedRun,
} from '../src/renderer/formula-reach'

const workbook = {
  sheet: (name: string) => (name === 'Other' ? { id: 'o' } : undefined),
  names: new Map(),
}

const run = (
  column: number,
  row: number,
  count: number,
  text: string,
  sheetId = 's',
): PlacedRun => ({
  sheetId,
  run: { column, row, count, text },
})
const cellsAt = (
  startRow: number,
  startColumn: number,
  more: Partial<ChangedCells> = {},
): ChangedCells => ({
  ...{ sheetId: 's', startRow, endRow: startRow, startColumn, endColumn: startColumn },
  ...more,
})
const readersOf = (runs: readonly PlacedRun[]): FormulaReaders =>
  new FormulaReaders(
    runs.map((placed) => ({
      ...placed,
      reads: readsOf(parseFormula(placed.run.text), placed.sheetId, workbook as never).reads,
    })),
  )
/** The rows each formula is reached in, by the text of its first row. */
const reachedIn = (
  runs: readonly PlacedRun[],
  changed: readonly ChangedCells[],
  goesOn = (_placed: PlacedRun): boolean => true,
): Record<string, readonly (readonly [number, number])[]> =>
  Object.fromEntries(
    [...reachedFormulas(readersOf(runs), changed, [], goesOn).values()].map((entry) => [
      entry.run.text,
      entry.rows.spans,
    ]),
  )

describe('RowSpans', () => {
  it('gives only the rows that were not there', () => {
    const rows = new RowSpans()
    expect(rows.add(5, 9)).toEqual([[5, 9]])
    expect(rows.add(7, 8)).toEqual([])
    expect(rows.add(20, 25)).toEqual([[20, 25]])
    expect(rows.add(1, 30)).toEqual([
      [1, 4],
      [10, 19],
      [26, 30],
    ])
    expect(rows.spans).toEqual([[1, 30]])
    expect(rows.add(31, 31)).toEqual([[31, 31]])
    expect(rows.spans).toEqual([[1, 31]])
    expect(rows.has(31)).toBe(true)
    expect(rows.has(32)).toBe(false)
  })

  it('is the same as rows one by one', () => {
    let last = 5
    const random = (below: number): number =>
      ((last = (last * 1103515245 + 12345) & 0x7fffffff) >> 8) % below
    for (let turn = 0; turn < 200; turn += 1) {
      const rows = new RowSpans()
      const all = new Set<number>()
      for (let step = 0; step < 12; step += 1) {
        const first = random(40)
        const until = first + random(8)
        const missing = Array.from(
          { length: until - first + 1 },
          (_unused, at) => first + at,
        ).filter((row) => !all.has(row))
        const added = rows
          .add(first, until)
          .flatMap(([from, to]) =>
            Array.from({ length: to - from + 1 }, (_unused, at) => from + at),
          )
        expect(added).toEqual(missing)
        for (const row of missing) all.add(row)
      }
      expect(rows.spans.reduce((count, [from, to]) => count + to - from + 1, 0)).toBe(all.size)
    }
  })
})

describe('reachedFormulas', () => {
  it('finds the rows that read a changed cell', () => {
    const runs = [
      run(3, 1, 100, '=A2*2'),
      run(4, 1, 100, '=SUM(A$2:A2)'),
      run(5, 1, 100, '=SUM(A2:A5)'),
      run(6, 1, 100, '=SUM(A$2:A$50)'),
      run(7, 1, 100, '=B2'),
      run(8, 1, 1, '=SUM(A:A)'),
      run(9, 1, 1, '=A41'),
    ]
    expect(reachedIn(runs, [cellsAt(40, 0)])).toEqual({
      '=A2*2': [[40, 40]],
      '=SUM(A$2:A2)': [[40, 100]],
      '=SUM(A2:A5)': [[37, 40]],
      '=SUM(A$2:A$50)': [[1, 100]],
      '=SUM(A:A)': [[1, 1]],
      '=A41': [[1, 1]],
    })
  })

  it('goes on to what reads the results', () => {
    const runs = [
      run(1, 0, 50, '=A1+1'),
      run(2, 0, 50, '=B1*2'),
      run(3, 0, 1, '=SUM(C1:C50)'),
      run(0, 0, 1, '=Other!A1+S9', 'x'),
    ]
    const changed = [cellsAt(7, 0)]
    expect(reachedIn(runs, changed)).toEqual({
      ...{ '=A1+1': [[7, 7]], '=B1*2': [[7, 7]], '=SUM(C1:C50)': [[0, 0]] },
    })
    expect(Object.keys(reachedIn(runs, changed, ({ run: { column } }) => column !== 1))).toEqual([
      '=A1+1',
    ])
    expect(Object.keys(reachedIn(runs, [cellsAt(0, 0, { sheetId: 'o' })]))).toEqual([
      '=Other!A1+S9',
    ])
  })

  it('follows a running balance down to its last row', () => {
    const runs = [run(2, 1, 1000, '=C1+A2')]
    expect(reachedIn(runs, [cellsAt(600, 0)])).toEqual({ '=C1+A2': [[600, 1000]] })
  })
})

describe('inOrder', () => {
  const ordered = (runs: readonly PlacedRun[], changed: readonly ChangedCells[]) =>
    inOrder(reachedFormulas(readersOf(runs), changed, [], () => true)).map(
      ({ formulas, entangled }) => ({
        texts: formulas.map((entry) => entry.run.text).sort(),
        entangled,
      }),
    )

  it('has every formula after those it reads', () => {
    const runs = [
      run(4, 0, 1, '=SUM(D1:D9)'),
      run(3, 0, 9, '=B1+C1'),
      run(2, 0, 9, '=B1*2'),
      run(1, 0, 9, '=A1'),
    ]
    expect(ordered(runs, [cellsAt(3, 0)])).toEqual([
      { texts: ['=A1'], entangled: false },
      { texts: ['=B1*2'], entangled: false },
      { texts: ['=B1+C1'], entangled: false },
      { texts: ['=SUM(D1:D9)'], entangled: false },
    ])
  })

  it('takes those that read one another together', () => {
    const runs = [run(1, 1, 9, '=C1+A2'), run(2, 1, 9, '=B2*2'), run(3, 1, 9, '=D1+C2')]
    expect(ordered(runs, [cellsAt(2, 0)])).toEqual([
      { texts: ['=B2*2', '=C1+A2'], entangled: true },
      { texts: ['=D1+C2'], entangled: true },
    ])
  })
})

describe('readsOf', () => {
  it('follows defined names, and says when it cannot', () => {
    const names = new Map([
      ['rate', parseFormula('=$B$1')!],
      ['twice', parseFormula('=rate*2')!],
    ])
    const known = { ...workbook, names } as never
    expect(readsOf(parseFormula('=A1*rate'), 's', known)).toMatchObject({
      reads: [
        { range: { startRow: 0, startColumn: 0 } },
        { range: { startRow: 0, startColumn: 1 } },
      ],
      unknown: false,
    })
    expect(readsOf(parseFormula('=twice'), 's', known).unknown).toBe(true)
    expect(readsOf(parseFormula('=Gone!A1'), 's', known).unknown).toBe(true)
    expect(readsOf(null, 's', known).unknown).toBe(true)
  })
})
