import { expect, it } from 'vitest'
import { trendEnds } from '../src/renderer/chart-thinning'

it('retains a horizontal trend even when the sum overflows', () => {
  expect(trendEnds([9e307, 9e307])).toEqual([9e307, 9e307])
})

it('keeps finite endpoints even when the rise overflows', () => {
  expect(trendEnds([-9e307, 0, 9e307])).toEqual([-9e307, 9e307])
  expect(trendEnds([1e308, -1e308])).toEqual([1e308, -1e308])
})

it('retains existing empty, single and ordinary line behavior', () => {
  expect(trendEnds([])).toEqual([0, 0])
  expect(trendEnds([4])).toEqual([4, 4])
  expect(trendEnds([1, 2, 3])).toEqual([1, 3])
})
