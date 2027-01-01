import { expect, it } from 'vitest'
import { planFillSeries, type FillSeriesOptions } from '../src/renderer/fill-series'
const options: FillSeriesOptions = {
  direction: 'columns',
  type: 'linear',
  step: 0,
  stop: 10,
  trend: false,
  dateUnit: 'day',
}
it('does not fill to the bottom with a zero step', () => {
  expect(planFillSeries([[2]], options, 50)).toEqual([])
  expect(planFillSeries([[45292]], { ...options, type: 'date', stop: 45300 }, 50)).toEqual([])
  expect(planFillSeries([[2 ** 53]], { ...options, type: 'autofill', stop: 1e17 }, 50)).toEqual([])
})
it('does not write a growth series stuck at zero', () => {
  expect(planFillSeries([[0]], { ...options, type: 'growth', step: 2 }, 50)).toEqual([])
})
it('stops when a growth series reaches a fixed point after the first step', () => {
  expect(planFillSeries([[2]], { ...options, type: 'growth', stop: 0 }, 50)).toEqual([
    { row: 1, column: 0, values: [[0]] },
  ])
})
it('still repeats a value across a deliberate selection', () => {
  expect(planFillSeries([[2], [null], [null]], options, 50)).toEqual([
    { row: 1, column: 0, values: [[2], [2]] },
  ])
})
