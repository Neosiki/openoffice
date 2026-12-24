import { describe, expect, it } from 'vitest'
import { fillSeriesLine, type FillSeriesOptions } from '../src/renderer/fill-series'
const options: FillSeriesOptions = {
  direction: 'columns',
  type: 'linear',
  dateUnit: 'day',
  trend: true,
  step: 1,
  stop: null,
}
describe('linear trend with finite large-valued seeds', () => {
  it.each([9e307, -9e307])('retains a constant finite trend at %s', (value) => {
    expect(fillSeriesLine([value, value, value], 4, options)).toEqual([value, value, value, value])
  })
  it('fits a finite slope even when the seed sum overflows', () => {
    const result = fillSeriesLine([8e307, 8.1e307, 8.2e307], 4, options)
    expect(result).toHaveLength(4)
    result.forEach((value, index) => expect(value / 1e307).toBeCloseTo(8 + index * 0.1, 10))
  })
})
