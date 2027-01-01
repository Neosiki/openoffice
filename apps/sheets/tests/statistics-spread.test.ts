import { expect, it } from 'vitest'
import { resultOf, rowsOf, workbookOf } from './formula-sheet-harness'
import { FormulaError } from '../src/renderer/formula-scalars'
import { deviation, variance } from '../src/renderer/formula-statistics'

it.each([0.1, 9e307, 0])('has zero spread for equal values of %s', (x) => {
  expect(variance([x, x, x], 0)).toBe(0)
  expect(deviation([x, x, x], 1)).toBe(0)
})

it.each([1e200, 1e-200, 9e307])('keeps the standard deviation of opposite values at %s', (x) => {
  expect(deviation(new Float64Array([-x, x]), 0)).toBe(x)
  expect(Number(deviation([-x, x], 1)) / x).toBeCloseTo(Math.SQRT2, 13)
})

it('keeps a small spread on top of a large offset', () => {
  expect(variance([1e15, 1e15 + 0.125], 0)).toBe(0.00390625)
})

it('gives ordinary numbers the exact answer they had', () => {
  expect(variance([69, 33, 45], 0)).toBe(224)
  expect(variance([19, 27, 39, 9], 0)).toBe(120.75)
  expect(variance([96, 18, 51, 39, 26, 74, 8, 56, 58, 80], 0)).toBe(717.44)
})

it('retains sample, population and insufficient-data rules', () => {
  expect(variance([1, 3], 1)).toBe(2)
  expect(variance([1, 3], 0)).toBe(1)
  expect(deviation([], 0)).toBe(FormulaError.DIV)
  expect(deviation([1], 1)).toBe(FormulaError.DIV)
})

it('evaluates STDEV.P over actual cell references', () => {
  const book = workbookOf(rowsOf([[1e200], [-1e200]]))
  expect(resultOf(book, '=STDEV.P(A1:A2)')).toBe(1e200)
})
