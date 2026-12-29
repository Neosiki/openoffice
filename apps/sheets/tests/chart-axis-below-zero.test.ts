import { describe, expect, it } from 'vitest'

import { valueAxisScale } from '@genoffice/xlsx-gateway/domain/chart-visual'

/// Lowest and highest value of a series, and the axis Excel gave it.
const EXCEL: [low: number, high: number, min: number, max: number, unit: number][] = [
  [-80995, 80995, -100000, 100000, 20000],
  [-95, 95, -150, 150, 50],
  [-100, 0, -120, 0, 20],
  [-500, 0, -600, 0, 100],
  [-500, 300, -600, 400, 100],
  [-3, 1000, -200, 1200, 200],
  [-1000, 3, -1200, 200, 200],
  [-40, 120, -60, 140, 20],
  [-0.4, 0.9, -0.6, 1, 0.2],
  [-250, 40, -300, 100, 50],
  [-20, 5, -25, 10, 5],
  [-6, 47, -10, 50, 10],
  [-72343.88, 202443.32, -100000, 250000, 50000],
  [-1213.88, 595.06, -1400, 800, 200],
]

describe('a value axis below zero', () => {
  it.each(EXCEL)('%d to %d', (low, high, min, max, unit) => {
    const scale = valueAxisScale(high, undefined, low)
    expect(scale.min).toBeCloseTo(min, 9)
    expect(scale.max).toBeCloseTo(max, 9)
    expect(scale.ticks[1]! - scale.ticks[0]!).toBeCloseTo(unit, 9)
    expect(scale.ticks.map((tick) => Math.abs(tick))).toContain(0)
  })

  it('keeps the ends the file sets', () => {
    expect(valueAxisScale(300, { max: 500 }, -500)).toMatchObject({ min: -600, max: 500 })
    expect(valueAxisScale(300, { min: -550 }, -500).min).toBe(-550)
    expect(valueAxisScale(300, { majorUnit: 250 }, -500)).toEqual({
      min: -750,
      max: 500,
      ticks: [-750, -500, -250, 0, 250, 500],
    })
  })
})
