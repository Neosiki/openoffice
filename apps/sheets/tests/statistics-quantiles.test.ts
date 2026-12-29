import { expect, it } from 'vitest'
import { resultOf, rowsOf, workbookOf } from './formula-sheet-harness'
import { FormulaError } from '../src/renderer/formula-scalars'
import { median, percentile, percentileWithin, quartile } from '../src/renderer/formula-statistics'

it.each([9e307, -9e307, Number.MAX_VALUE])(
  'returns a finite median for equal values of %s',
  (x) => {
    expect(median([x, x])).toBe(x)
  },
)

it('interpolates across opposite finite extremes', () => {
  const values = [-9e307, 9e307]
  expect(percentile(values, 0.5)).toBe(0)
  expect(percentileWithin(values, 0.5)).toBe(0)
  expect(Number(quartile(values, 1)) / 1e307).toBeCloseTo(-4.5, 12)
})

it('preserves exact endpoints, ordinary values and invalid ranks', () => {
  expect(percentile([-9e307, 9e307], 1)).toBe(9e307)
  expect(median([1, 2])).toBe(1.5)
  expect(median([Number.MIN_VALUE, Number.MIN_VALUE])).toBe(Number.MIN_VALUE)
  expect(median([])).toBe(FormulaError.NUM)
  expect(percentileWithin([1, 2], 0)).toBe(FormulaError.NUM)
})

it('evaluates MEDIAN and PERCENTILE.INC over cell ranges', () => {
  const book = workbookOf(rowsOf([[9e307], [9e307], [-9e307]]))
  expect(resultOf(book, '=MEDIAN(A1:A2)')).toBe(9e307)
  expect(resultOf(book, '=PERCENTILE.INC(A2:A3,0.5)')).toBe(0)
})
