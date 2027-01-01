import { describe, expect, it } from 'vitest'
import { createRangeAggregator, formatRangeAggregate } from '../src/renderer/ai/aggregate'

describe('createRangeAggregator', () => {
  it('computes counts, distinct values, and numeric stats', () => {
    const aggregator = createRangeAggregator()
    for (const value of ['供应商A', '供应商B', '供应商A', 10, 20, 10, null, '']) {
      aggregator.add(value)
    }
    aggregator.addEmpty(2)
    const result = aggregator.finish(10)
    expect(result.cells).toBe(10)
    expect(result.nonEmpty).toBe(6)
    expect(result.distinct).toBe(4) // two CJK supplier strings plus 10 and 20
    expect(result.numericCount).toBe(3)
    expect(result.sum).toBe(40)
    expect(result.min).toBe(10)
    expect(result.max).toBe(20)
    expect(result.average).toBeCloseTo(40 / 3)
  })

  it('ranks top values by frequency', () => {
    const aggregator = createRangeAggregator()
    for (const value of ['a', 'b', 'a', 'c', 'a', 'b']) aggregator.add(value)
    const result = aggregator.finish(2)
    expect(result.topValues).toEqual([
      { value: 'a', count: 3 },
      { value: 'b', count: 2 },
    ])
  })

  it('keeps exact counts after distinct tracking overflows', () => {
    const aggregator = createRangeAggregator()
    for (let index = 0; index < 200_001; index += 1) aggregator.add(`v${index}`)
    const result = aggregator.finish(10)
    expect(result.distinct).toBeNull()
    expect(result.topValues).toEqual([])
    expect(result.nonEmpty).toBe(200_001)
  })

  it('aggregates a million repeated values without per-cell materialization', () => {
    const aggregator = createRangeAggregator()
    aggregator.addRepeated(2.5, 1_000_000)
    const result = aggregator.finish(10)

    expect(result).toMatchObject({
      cells: 1_000_000,
      nonEmpty: 1_000_000,
      distinct: 1,
      numericCount: 1_000_000,
      sum: 2_500_000,
      min: 2.5,
      max: 2.5,
      average: 2.5,
      topValues: [{ value: '2.5', count: 1_000_000 }],
    })
  })

  it('counts repeated null and empty-string values as empty cells', () => {
    const aggregator = createRangeAggregator()
    aggregator.addRepeated(null, 400_000)
    aggregator.addRepeated('', 600_000)
    const result = aggregator.finish(10)

    expect(result.cells).toBe(1_000_000)
    expect(result.nonEmpty).toBe(0)
    expect(result.distinct).toBe(0)
    expect(result.numericCount).toBe(0)
    expect(result.topValues).toEqual([])
  })

  it('distinguishes equal-looking values of different types', () => {
    const aggregator = createRangeAggregator()
    aggregator.add(1)
    aggregator.add('1')
    aggregator.add(true)
    aggregator.add('true')
    aggregator.add(1)
    const result = aggregator.finish(10)
    expect(result.distinct).toBe(4)
    expect(result.topValues).toContainEqual({ value: '1', count: 2 })
    expect(result.topValues).toContainEqual({ value: '1', count: 1 })
  })
})

describe('formatRangeAggregate', () => {
  it('renders a compact report and slices top values', () => {
    const aggregator = createRangeAggregator()
    for (const value of ['a', 'a', 'b', 5]) aggregator.add(value)
    const text = formatRangeAggregate('D2:D5', aggregator.finish(10), 1)
    expect(text).toContain('Statistics for D2:D5')
    expect(text).toContain('non-empty: 4')
    expect(text).toContain('distinct values: 3')
    expect(text).toContain('sum: 5')
    expect(text).toContain('a: 2')
    expect(text).not.toContain('b: 1')
  })
})

describe('formatRangeAggregate with small numbers', () => {
  it('keeps the digits of values below one', () => {
    const aggregator = createRangeAggregator()
    for (const value of [0.00002, 0.00004, 0.1]) aggregator.add(value)
    const text = formatRangeAggregate('A1:A3', aggregator.finish(0), 0)
    expect(text).toContain('sum: 0.10006, average: 0.0333533, min: 0.00002, max: 0.1')
  })

  it('keeps four decimals from one on', () => {
    const aggregator = createRangeAggregator()
    for (const value of [1234.56789, 1]) aggregator.add(value)
    expect(formatRangeAggregate('A1:A2', aggregator.finish(0), 0)).toContain('sum: 1,235.5679')
  })
})
