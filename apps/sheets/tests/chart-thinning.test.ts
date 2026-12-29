import { describe, expect, it } from 'vitest'

import {
  drawnChart,
  trendEnds,
  type DrawnSeries,
  type PlotShape,
} from '../src/renderer/chart-thinning'

type Series = Parameters<typeof drawnChart>[0][number]

const ROWS = 100_000

const series = (values: number[], more: Partial<Series> = {}): Series => ({
  name: 'Series',
  categories: values.map((_, at) => `row ${at + 1}`),
  values,
  ...more,
})
const wave = (at: number): number => Math.sin(at / 9_000) * 50 + ((at * 7) % 31)
const column = (rows: number, valueAt: (at: number) => number): number[] =>
  Array.from({ length: rows }, (_, at) => valueAt(at))

const line: PlotShape = { kind: 'line', stacked: false, skipsBlanks: false }
const columns: PlotShape = {
  kind: 'bar',
  across: false,
  stacked: false,
  skipsBlanks: false,
  lines: new Set(),
}
const drawn = (list: Series[], plot: PlotShape): readonly DrawnSeries[] => {
  const chart = drawnChart(list, plot)
  expect(chart.thinned).toBe(true)
  return chart.series
}

describe('a chart with few points', () => {
  it.each([
    ['line', line, 1_000],
    ['columns', columns, 480],
    ['lying bars', { ...columns, across: true }, 270],
    ['radar', { kind: 'radar' }, 360],
    ['pie', { kind: 'pie' }, 2_000],
    ['scatter', { kind: 'scatter', joined: false }, 5_000],
  ] as [string, PlotShape, number][])('draws every point of a %s', (_, plot, most) => {
    const list = [series(column(most, wave))]
    expect(drawnChart(list, plot)).toEqual({ series: list, thinned: false })
    expect(drawnChart(list, plot).series).toBe(list)
    expect(drawnChart([series(column(most + 1, wave))], plot).thinned).toBe(true)
  })
})

describe('a long line', () => {
  it('keeps every peak and every dip where it is', () => {
    const values = column(ROWS, wave)
    values[41_234] = 500
    values[77_777] = -500
    const [first] = drawn([series(values)], line)
    expect(first!.values).toHaveLength(1_000)
    // a stretch is 200 rows, and draws two of them
    expect([412, 413]).toContain(first!.values.indexOf(500))
    expect([776, 777]).toContain(first!.values.indexOf(-500))
    for (let place = 0; place < 1_000; place += 2) {
      const stretch = values.slice(place * 100, place * 100 + 200)
      expect(first!.values.slice(place, place + 2).sort((a, b) => a - b)).toEqual([
        Math.min(...stretch),
        Math.max(...stretch),
      ])
    }
  })

  it('names the axis evenly, from the first row on', () => {
    const [first] = drawn([series(column(ROWS, wave))], line)
    expect(first!.categories.slice(0, 3)).toEqual(['row 1', 'row 101', 'row 201'])
    expect(first!.categories).toHaveLength(1_000)
  })

  it('counts the rows when they have no names', () => {
    const [first] = drawn([series(column(ROWS, wave), { categories: [] })], line)
    expect(first!.categories.slice(0, 3)).toEqual(['1', '101', '201'])
    const [bare, named] = drawn(
      [series(column(ROWS, wave), { categories: [] }), series(column(ROWS, wave))],
      line,
    )
    expect(bare!.categories).toEqual([])
    expect(named!.categories[1]).toBe('row 101')
  })

  it('breaks where nothing but blanks is, and only there', () => {
    const values = column(ROWS, wave)
    const blanks = [
      ...Array.from({ length: 1_000 }, (_, at) => 20_000 + at),
      ...Array.from({ length: 50 }, (_, at) => 60_000 + at),
    ]
    for (const at of blanks) values[at] = 0
    const list = [series(values, { blanks })]
    const [first] = drawn(list, { ...line, skipsBlanks: true })
    expect(first!.blanks).toEqual([200, 201, 202, 203, 204, 205, 206, 207, 208, 209])
    // the zeros that stand for blanks are not values
    const stretch = values.slice(60_050, 60_200)
    expect(first!.values.slice(600, 602).sort((a, b) => a - b)).toEqual([
      Math.min(...stretch),
      Math.max(...stretch),
    ])
    expect(drawn(list, line)[0]!.blanks).toBeUndefined()
  })

  it('ends a short series where it ends', () => {
    const [long, short] = drawn([series(column(ROWS, wave)), series(column(ROWS / 2, wave))], line)
    expect(long!.values).toHaveLength(1_000)
    expect(short!.values).toHaveLength(500)
  })

  it('cuts stacked series at the same rows, where the stack is highest and lowest', () => {
    const one = column(ROWS, (at) => (at === 50_123 ? 900 : at % 13))
    const other = column(ROWS, (at) => (at === 50_123 ? 100 : at % 7))
    const [first, second] = drawn([series(one), series(other)], { ...line, stacked: true })
    const top = first!.values.map((value, at) => value + second!.values[at]!)
    expect(Math.max(...top)).toBe(1_000)
    expect(first!.values.indexOf(900)).toBe(second!.values.indexOf(100))
  })

  it('has less points for each of very many series', () => {
    const list = Array.from({ length: 255 }, (_, at) => series(column(2_000, () => at)))
    const lines = drawn(list, line)
    expect(lines).toHaveLength(255)
    expect(lines[0]!.values.length).toBeGreaterThanOrEqual(200)
    expect(lines.reduce((sum, { values }) => sum + values.length, 0)).toBeLessThanOrEqual(60_000)
  })
})

describe('many columns', () => {
  it('draws the highest of each stretch', () => {
    const values = column(ROWS, (at) => (at === 70_001 ? 1_000 : at % 97))
    const [first] = drawn([series(values)], columns)
    expect(first!.values).toHaveLength(480)
    expect(Math.max(...first!.values)).toBe(1_000)
    expect(first!.values.filter((value) => value === 96)).toHaveLength(479)
  })

  it('draws both ways when a value is below zero', () => {
    const values = column(ROWS, (at) => (at % 100) - 20)
    const [first] = drawn([series(values)], columns)
    expect(first!.values).toHaveLength(480)
    expect(new Set(first!.values)).toEqual(new Set([79, -20]))
  })

  it('goes without the gaps of a combination: its columns stand twice, its lines swing', () => {
    const [bars, joined] = drawn(
      [series(column(ROWS, (at) => at % 50)), series(column(ROWS, (at) => at % 50))],
      { ...columns, lines: new Set([1]) },
    )
    expect(new Set(bars!.values)).toEqual(new Set([49]))
    expect(new Set(joined!.values)).toEqual(new Set([0, 49]))
  })

  it('takes the color and the label of a point along', () => {
    const values = column(1_000, (at) => (at === 500 ? 99 : at % 7))
    const [first] = drawn(
      [
        series(values, {
          pointColors: [
            { index: 500, color: '#ff0000' },
            { index: 501, color: '#00ff00' },
          ],
          pointLabels: [{ index: 500, showVal: true }],
        }),
      ],
      columns,
    )
    const place = first!.values.indexOf(99)
    expect(first!.pointColors).toEqual([{ index: place, color: '#ff0000' }])
    expect(first!.pointLabels).toEqual([{ index: place, showVal: true }])
  })

  it('keeps outer categories in place, unless there are too many to read', () => {
    const groups = [
      { label: 'first half', start: 0, end: 50_000 },
      { label: 'second half', start: 50_000, end: ROWS },
    ]
    const values = column(ROWS, wave).map(Math.abs)
    expect(drawn([series(values, { categoryGroups: groups })], columns)[0]!.categoryGroups).toEqual(
      [
        { label: 'first half', start: 0, end: 240 },
        { label: 'second half', start: 240, end: 480 },
      ],
    )
    const many = Array.from({ length: 1_000 }, (_, at) => ({
      label: `${at}`,
      start: at * 100,
      end: at * 100 + 100,
    }))
    const crowded = series(column(ROWS, wave).map(Math.abs), { categoryGroups: many })
    expect(drawn([crowded], columns)[0]!.categoryGroups).toBeUndefined()
  })
})

describe('a trend line', () => {
  it('retains a finite linear trend when reducing a large horizontal series', () => {
    const [first] = drawn([series(Array<number>(1001).fill(9e307), { trendline: 'linear' })], line)
    expect(first!.trendEnds).toEqual([9e307, 9e307])
  })

  it('is that of all the values', () => {
    const values = column(ROWS, (at) => at * 0.5 + 3)
    expect(trendEnds(values)[0]).toBeCloseTo(3, 6)
    expect(trendEnds(values)[1]).toBeCloseTo((ROWS - 1) * 0.5 + 3, 6)
    const skewed = values.map((value, at) => (at % 1_000 === 0 ? value + 9_000 : value))
    const [first] = drawn([series(skewed, { trendline: 'linear' })], line)
    expect(first!.trendEnds).toEqual(trendEnds(skewed))
    expect(first!.trendEnds).not.toEqual(trendEnds(first!.values))
  })
})

describe('a pie of thousands', () => {
  it('joins slices too thin to be seen and leaves the rest where they are', () => {
    const values = column(ROWS, (at) => (at === 60_000 ? ROWS : 1))
    const [pie] = drawn([series(values)], { kind: 'pie' })
    const sum = (list: readonly number[]): number => list.reduce((all, value) => all + value, 0)
    expect(sum(pie!.values)).toBe(sum(values))
    expect(pie!.values.length).toBeLessThanOrEqual(2_000)
    const big = pie!.values.findIndex((value) => value >= ROWS)
    expect(sum(pie!.values.slice(0, big))).toBeGreaterThan(59_800)
    expect(sum(pie!.values.slice(0, big))).toBeLessThanOrEqual(60_000)
  })

  it('names its first rows in the legend, and says how many there are', () => {
    const [pie] = drawn([series(column(ROWS, () => 1))], { kind: 'pie' })
    expect(pie!.named!.count).toBe(ROWS)
    expect(pie!.named!.categories.slice(0, 2)).toEqual(['row 1', 'row 2'])
  })
})

describe('a cloud of markers', () => {
  const cloud = (rows: number, more: Partial<Series> = {}): Series =>
    series(
      column(rows, (at) => (at * 7_919) % 1_009),
      { categories: column(rows, (at) => (at * 104_729) % 2_003).map(String), ...more },
    )

  it('covers the same ground with far fewer', () => {
    const all = cloud(ROWS)
    const [first] = drawn([all], { kind: 'scatter', joined: false })
    expect(first!.values.length).toBeLessThan(9_000)
    const unit = (value: number, max: number, size: number): number => (value / max) * size
    const spots = new Set(
      first!.values.map(
        (y, at) =>
          `${Math.round(unit(Number(first!.categories[at]), 2_200, 130))}:${Math.round(unit(y, 1_200, 60))}`,
      ),
    )
    for (let at = 0; at < ROWS; at += 37) {
      const column = Math.round(unit(Number(all.categories[at]), 2_200, 130))
      const row = Math.round(unit(all.values[at]!, 1_200, 60))
      const near = [-1, 0, 1].some((right) =>
        [-1, 0, 1].some((up) => spots.has(`${column + right}:${row + up}`)),
      )
      expect(near).toBe(true)
    }
  })

  it('keeps the outermost ones: they set the scale', () => {
    const all = cloud(ROWS)
    all.values[55_555] = 1_234.5
    const [first] = drawn([all], { kind: 'scatter', joined: false })
    expect(Math.max(...first!.values)).toBe(1_234.5)
    expect(Math.min(...first!.values)).toBe(Math.min(...all.values))
    const across = first!.categories.map(Number)
    expect(Math.max(...across)).toBe(2_002)
    expect(Math.min(...across)).toBe(0)
  })

  it('looks as close as the axis does', () => {
    // all of it lies in a corner that the axis is set to show
    const wide = { kind: 'scatter', joined: false } as const
    const close = { ...wide, xAxis: { min: 0, max: 50 }, yAxis: { min: 0, max: 50 } }
    const inCorner = ([first]: readonly DrawnSeries[]): number =>
      first!.values.filter((y, at) => y <= 50 && Number(first!.categories[at]) <= 50).length
    expect(inCorner(drawn([cloud(ROWS)], close))).toBeGreaterThan(
      inCorner(drawn([cloud(ROWS)], wide)) * 4,
    )
  })

  it('leaves blanks out, and counts rows that are no numbers', () => {
    const all = series(
      column(10_000, (at) => at % 100),
      { blanks: [0, 1, 2] },
    )
    const [first] = drawn([all], { kind: 'scatter', joined: false })
    expect(first!.blanks).toBeUndefined()
    expect(Number(first!.categories[0])).toBe(3)
  })

  it('keeps the swings of a joined line', () => {
    const values = column(ROWS, (at) => (at === 30_303 ? 999 : wave(at)))
    const joined = series(values, { categories: values.map((_, at) => String(at)) })
    const [first] = drawn([joined], { kind: 'scatter', joined: true })
    const place = first!.values.indexOf(999)
    expect(first!.categories[place]).toBe('30303')
    const across = first!.categories.map(Number)
    expect(across).toEqual([...across].sort((a, b) => a - b))
    for (let start = 0; start < ROWS; start += 100) {
      const piece = values.slice(start, start + 100)
      const kept = first!.values.filter(
        (_, at) => across[at]! >= start && across[at]! < start + 100,
      )
      expect(Math.max(...kept)).toBe(Math.max(...piece))
      expect(Math.min(...kept)).toBe(Math.min(...piece))
    }
  })
})

describe('drawing the same chart again', () => {
  it('does not look at the values again', () => {
    const values = column(ROWS, wave)
    const one = series(values)
    const before = drawn([one], line)[0]!
    const again = drawn([{ ...one, name: 'Renamed', color: '#123456' }], line)[0]!
    expect(again.values).toBe(before.values)
    expect(again).toMatchObject({ name: 'Renamed', color: '#123456' })
    const changed = drawn([{ ...one, categories: values.map(String) }], line)[0]!
    expect(changed.categories[0]).toBe(String(values[0]))
    expect(drawn([one], columns)[0]!.values).toHaveLength(480)
  })
})
