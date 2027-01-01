import { expect, it } from 'vitest'
import { workbookOf, rowsOf, resultOf } from './formula-sheet-harness'
import { buildLabelMatrix } from '../src/renderer/consolidate'
function results(labels: string[], values: (number | string | null)[]) {
  const area = { sheetName: 'data', startRow: 0, startColumn: 0, rows: labels.length, columns: 2 }
  const matrix = buildLabelMatrix('average', [area], [labels], { row: 0, column: 3 })
  if (typeof matrix === 'string') throw Error(matrix)
  const book = workbookOf(
    rowsOf(labels.map((name, i) => [name, values[i]!, null, matrix[i]?.[0]?.v ?? null])),
  )
  return matrix.map((r) => resultOf(book, r[1]!.f!))
}
it.each(['Tea', 'A*'])('only counts matching numbers in the mean of %s', (label) => {
  expect(results([label, label], [10, null])).toEqual([10])
  expect(results([label, label, label], [10, 'text', 0])).toEqual([5])
  expect(results([label, label], [10, 20])).toEqual([15])
})
