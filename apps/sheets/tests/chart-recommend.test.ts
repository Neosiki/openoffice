import { describe, expect, it } from 'vitest'

import { recommendCharts } from '@genoffice/xlsx-gateway/domain/chart-recommend'

describe('recommendCharts', () => {
  it('puts line first for a time series', () => {
    const result = recommendCharts([
      ['Month', 'Sales'],
      ['Jan', 10],
      ['Feb', 12],
      ['Mar', 9],
      ['Apr', 15],
    ])
    expect(result?.items[0]).toEqual({ kind: 'line', reason: 'time' })
  })

  it('recommends pie for a few positive categories', () => {
    const result = recommendCharts([
      ['Region', 'Share'],
      ['North', 40],
      ['South', 25],
      ['East', 20],
      ['West', 15],
    ])
    expect(result?.items.map((item) => item.kind)).toContain('pie')
  })

  it('skips pie when values go negative', () => {
    const result = recommendCharts([
      ['Item', 'Delta'],
      ['A', 5],
      ['B', -3],
      ['C', 2],
    ])
    expect(result?.items.map((item) => item.kind)).not.toContain('pie')
  })

  it('puts line first for a Year/Value table with numeric years', () => {
    const result = recommendCharts([
      ['Year', 'Sales'],
      [2019, 10],
      [2020, 12],
      [2021, 9],
      [2022, 15],
      [2023, 18],
    ])
    expect(result?.items[0]).toEqual({ kind: 'line', reason: 'time' })
    expect(result?.parsed.hasCategoryColumn).toBe(true)
    expect(result?.parsed.categories).toEqual(['2019', '2020', '2021', '2022', '2023'])
  })

  it('does not take codes with a number for dates', () => {
    const first = (labels: string[]) =>
      recommendCharts([['Name', 'Sales'], ...labels.map((label, at) => [label, at + 5])])?.items[0]
    for (const labels of [
      ['A-1', 'A-2', 'A-3'],
      ['Team-1', 'Team-2', 'Team-3'],
    ])
      expect(first(labels)?.reason, labels[0]).not.toBe('time')
    for (const labels of [
      ['2026-01-05', '2026-01-06', '2026-01-07'],
      ['Jan-24', 'Feb-24', 'Mar-24'],
      ['Aug-24', 'Sept-24', 'Oct-24'],
      ['FY-2024', 'FY-2025', 'FY-2026'],
      ['Mon 3/2/2026', 'Tue 3/3/2026', 'Wed 3/4/2026'],
    ])
      expect(first(labels), labels[0]).toEqual({ kind: 'line', reason: 'time' })
  })

  it('puts scatter first for two bare numeric columns', () => {
    const rows: (string | number)[][] = [['X', 'Y']]
    for (let index = 0; index < 10; index++) rows.push([index * 2, index * index])
    const result = recommendCharts(rows)
    expect(result?.items[0]).toEqual({ kind: 'scatter', reason: 'correlation' })
  })

  it('prefers bar over column for long category labels', () => {
    const result = recommendCharts([
      ['Department', 'Headcount'],
      ['Customer Success and Support', 12],
      ['Engineering Infrastructure Team', 30],
      ['Product Design and Research Org', 9],
      ['International Sales Operations', 14],
      ['Legal and Regulatory Compliance', 4],
      ['Enterprise Marketing Division', 7],
      ['Talent Acquisition Partners', 5],
      ['Financial Planning and Analysis', 6],
      ['Corporate Development Office', 3],
    ])
    const kinds = result?.items.map((item) => item.kind) ?? []
    expect(kinds.indexOf('bar')).toBeGreaterThanOrEqual(0)
    expect(kinds.indexOf('bar')).toBeLessThan(kinds.indexOf('column'))
  })

  it('recommends combo when the two series scales differ wildly', () => {
    const result = recommendCharts([
      ['Month', 'Revenue', 'Margin %'],
      ['Jan', 120000, 12],
      ['Feb', 135000, 14],
      ['Mar', 110000, 9],
      ['Apr', 150000, 16],
    ])
    expect(result?.items.map((item) => item.kind)).toContain('combo')
  })

  it('caps recommendations at five and always offers a fallback', () => {
    const result = recommendCharts([
      ['Cat', 'V'],
      ['a', 1],
      ['b', 2],
    ])
    expect(result).not.toBeNull()
    expect(result!.items.length).toBeGreaterThan(0)
    expect(result!.items.length).toBeLessThanOrEqual(5)
    expect(result!.items.map((item) => item.kind)).toContain('column')
  })

  it('returns null for text-only selections', () => {
    expect(
      recommendCharts([
        ['a', 'b'],
        ['c', 'd'],
      ]),
    ).toBeNull()
  })
})
