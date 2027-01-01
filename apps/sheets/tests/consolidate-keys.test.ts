import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
import { buildLabelMatrix } from '../src/renderer/consolidate'
function results(labels: string[], values: (number | string | null)[]) {
  const area = { sheetName: 'data', startRow: 0, startColumn: 0, rows: labels.length, columns: 2 }
  const matrix = buildLabelMatrix('sum', [area], [labels], { row: 0, column: 3 })
  if (typeof matrix === 'string') throw Error(matrix)
  const book = workbookOf(
    rowsOf(labels.map((name, i) => [name, values[i]!, null, matrix[i]?.[0]?.v ?? null])),
  )
  return matrix.map((r) => resultOf(book, r[1]!.f!))
}
it('keeps numeric text keys distinct', () => {
  expect(results(['01', '1'], [10, 20])).toEqual([10, 20])
})
it('keeps separate rows for padded account codes', () => {
  expect(results(['0007', '7', '0007'], [4, 6, 8])).toEqual([12, 6])
})
it('still sums repeated labels', () => {
  expect(results(['Office', 'Office'], [10, 20])).toEqual([30])
})
