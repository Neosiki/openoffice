import { expect, it } from 'vitest'
import { fillSeriesLine, type FillSeriesOptions } from '../src/renderer/fill-series'

const options: FillSeriesOptions = {
  direction: 'columns',
  type: 'autofill',
  dateUnit: 'day',
  step: 1,
  stop: null,
  trend: false,
}
it('extends a long seed column without a variadic call or input mutation', () => {
  const seeds = Array.from({ length: 200000 }, (_, i) => i * 2)
  const filled = fillSeriesLine(seeds, seeds.length + 2, options)
  expect(filled.slice(-3)).toEqual([399998, 400000, 400002])
  expect(seeds).toHaveLength(200000)
})
it('keeps the seed prefix when the next value crosses the stop', () => {
  expect(fillSeriesLine([8, 5, 2], 5, { ...options, stop: 0 })).toEqual([8, 5, 2])
})
