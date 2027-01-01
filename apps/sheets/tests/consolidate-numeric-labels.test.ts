import { expect, it } from 'vitest'
import { buildLabelMatrix } from '../src/renderer/consolidate'
import { resultOf, rowsOf, workbookOf } from './formula-sheet-harness'

type Cell = number | string | null

/** The results for each label of A, over the values of B. */
function results(fn: 'sum' | 'count' | 'average', rows: readonly (readonly [Cell, Cell])[]) {
  const area = { sheetName: 'data', startRow: 0, startColumn: 0, rows: rows.length, columns: 2 }
  const labels = rows.map(([label]) => String(label ?? ''))
  const matrix = buildLabelMatrix(fn, [area], [labels], { row: 0, column: 3 })
  if (typeof matrix === 'string') throw new Error(matrix)
  const book = workbookOf(
    rowsOf(rows.map(([label, value], at) => [label, value, null, matrix[at]?.[0]?.v ?? null])),
  )
  return matrix.map((line) => resultOf(book, line[1]!.f!))
}

// 8:00 is a third of a day: its text has 15 digits, its value has more.
it.each([1 / 3, 0.1 + 0.2, 1e-7, 0.5, 2024, 46000.4375])('finds the number %s', (label) => {
  const rows = [
    [label, 10],
    [label, 20],
  ] as const
  expect(results('sum', rows)).toEqual([30])
  expect(results('average', rows)).toEqual([15])
  expect(results('count', rows)).toEqual([2])
})

it('leaves an error in the row of another label out', () => {
  const rows = [
    ['Q1', 10],
    ['Q2', '#DIV/0!'],
    ['Q1', 20],
  ] as const
  expect(results('sum', rows)[0]).toBe(30)
  expect(results('average', rows)[0]).toBe(15)
})

it('keeps labels of the same number apart in a mean too', () => {
  const rows = [
    ['01', 10],
    ['1', 20],
    ['01', null],
    ['10%', 3],
    ['0.1', 5],
  ] as const
  expect(results('average', rows)).toEqual([10, 20, 3, 5])
})
