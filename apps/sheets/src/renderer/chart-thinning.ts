/**
 * The points a chart draws.
 *
 * A plot is some five hundred units wide. A chart of half a million rows has a
 * thousand values on each of them, and drawing every one stopped the window,
 * while drawing the first few showed another chart than the file holds. So the
 * axis is cut into stretches of a unit or so, and each stretch keeps its lowest
 * and its highest value: what is left out would have been painted over by them.
 *
 * Only what is drawn gets thinner. The chart keeps all its values.
 */
import { scatterAxisBounds } from '@genoffice/xlsx-gateway/domain/chart-visual'

import type { WorkbookVisualObject } from '../shared/desktop-api'

type ChartSeries = NonNullable<WorkbookVisualObject['chart']>['series'][number]

export type DrawnSeries = ChartSeries & {
  /** The trend line over all the values, at the first and at the last one. */
  readonly trendEnds?: readonly [first: number, last: number] | undefined
  /** A pie names its first slices in the legend, and how many there are. */
  readonly named?: { readonly categories: readonly string[]; readonly count: number } | undefined
}

interface AxisLimits {
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly majorUnit?: number | undefined
}

export type PlotShape =
  | { readonly kind: 'line'; readonly stacked: boolean; readonly skipsBlanks: boolean }
  | {
      readonly kind: 'bar'
      /** Bars that lie down have less room side by side. */
      readonly across: boolean
      readonly stacked: boolean
      readonly skipsBlanks: boolean
      /** The series of a combination that are drawn as lines. */
      readonly lines: ReadonlySet<number>
    }
  | { readonly kind: 'radar' }
  | { readonly kind: 'pie' }
  | {
      readonly kind: 'scatter'
      readonly joined: boolean
      readonly xAxis?: AxisLimits | undefined
      readonly yAxis?: AxisLimits | undefined
    }

export interface DrawnChart {
  readonly series: readonly DrawnSeries[]
  /** Points stand for several values: none of them can be picked on its own. */
  readonly thinned: boolean
}

/// Points along the axis, by what is drawn: a line shows two for each of its
/// 500 units, columns have 480 and lying bars 270 units.
const LINE_POINTS = 1_000
const COLUMNS = 480
const LYING_BARS = 270
const SPOKES = 360
/// The least a chart draws for each series, however many series it has.
const FEWEST_POINTS = 200
const FEWEST_BARS = 48
/// What all series together may come to.
const ALL_POINTS = 60_000
const ALL_BARS = 6_000
/// A thinner slice is not drawn: PieChart leaves out what is below 0.0005.
const SLICES = 2_000
const NAMED_SLICES = 12
/// Beyond this many markers, those that cover each other are drawn once.
const MARKERS = 5_000
/// The plot of a scatter chart in units, and how far apart markers of four
/// units still show.
const PLOT = { width: 520, height: 240, cell: 4 }
/// A joined line keeps the four extremes of each of so many pieces.
const PIECES = 1_000
/// More outer categories than this could not be told apart, let alone read.
const MOST_GROUPS = 100

interface Remembered {
  readonly of: readonly unknown[]
  readonly parts: readonly Partial<DrawnSeries>[] | null
}

/// A chart is rendered again for every click on it. The series' values keep
/// their identity until they change, and with them what was left of them.
const remembered = new WeakMap<readonly number[], Remembered>()

export function drawnChart(list: readonly ChartSeries[], plot: PlotShape): DrawnChart {
  const key = list[0]?.values
  if (!key) return { series: list, thinned: false }
  const of = inputsOf(list, plot)
  let known = remembered.get(key)
  if (!known || known.of.length !== of.length || known.of.some((one, at) => one !== of[at])) {
    known = { of, parts: thin(list, plot) }
    remembered.set(key, known)
  }
  const { parts } = known
  if (!parts) return { series: list, thinned: false }
  return { series: list.map((series, at) => ({ ...series, ...parts[at] })), thinned: true }
}

function inputsOf(list: readonly ChartSeries[], plot: PlotShape): unknown[] {
  const shape = JSON.stringify(plot, (_, value: unknown) =>
    value instanceof Set ? [...value] : value,
  )
  return [
    shape,
    ...list.flatMap((series) => [
      series.values,
      series.categories,
      series.blanks,
      series.categoryGroups,
      series.pointColors,
      series.pointLabels,
      series.trendline,
    ]),
  ]
}

function thin(list: readonly ChartSeries[], plot: PlotShape): Partial<DrawnSeries>[] | null {
  if (plot.kind === 'pie') return mergeSlices(list)
  if (plot.kind === 'scatter') return coverMarkers(list, plot)
  const count = list.reduce((most, series) => Math.max(most, series.values.length), 0)
  if (count <= pointLimit(list.length, plot)) return null
  return thinAlongAxis(list, plot, count)
}

function pointLimit(series: number, plot: Exclude<PlotShape, { kind: 'pie' | 'scatter' }>): number {
  if (plot.kind === 'radar') return SPOKES
  if (plot.kind === 'line') {
    return Math.max(FEWEST_POINTS, Math.min(LINE_POINTS, Math.floor(ALL_POINTS / series)))
  }
  const room = plot.across ? LYING_BARS : COLUMNS
  // Bars side by side share the room, down to half a unit for each.
  const bars = plot.stacked ? ALL_BARS / series : (2 * room) / series
  return Math.max(FEWEST_BARS, Math.min(room, Math.floor(bars)))
}

/// The axis in even stretches of points; every stretch has at least one.
class Stretches {
  constructor(
    readonly points: number,
    readonly count: number,
  ) {}

  start(stretch: number): number {
    return Math.floor((stretch * this.points) / this.count)
  }

  of(point: number): number {
    return Math.ceil(((point + 1) * this.count) / this.points) - 1
  }
}

type Reach = 'both' | 'highest' | 'from-zero'

interface Picked {
  /** Which point is drawn, place by place. */
  readonly points: readonly number[]
  /** Places whose stretch is all blank. */
  readonly blank: readonly number[]
}

/// `places` points of each stretch, in the order they come. NaN is a blank.
function pick(
  valueAt: (point: number) => number,
  length: number,
  stretches: Stretches,
  places: 1 | 2,
  reach: Reach,
): Picked {
  const points: number[] = []
  const blank: number[] = []
  for (let stretch = 0; stretch < stretches.count; stretch += 1) {
    const start = stretches.start(stretch)
    if (start >= length) break
    const end = Math.min(length, stretches.start(stretch + 1))
    let low = -1
    let high = -1
    let lowest = Infinity
    let highest = -Infinity
    for (let point = start; point < end; point += 1) {
      const value = valueAt(point)
      if (value < lowest) {
        low = point
        lowest = value
      }
      if (value > highest) {
        high = point
        highest = value
      }
    }
    if (high < 0) {
      for (let place = 0; place < places; place += 1) {
        blank.push(points.length)
        points.push(start)
      }
    } else if (places === 1) {
      points.push(high)
    } else if (reach === 'highest' || (reach === 'from-zero' && lowest >= 0)) {
      points.push(high, high)
    } else {
      points.push(Math.min(low, high), Math.max(low, high))
    }
  }
  return { points, blank }
}

function thinAlongAxis(
  list: readonly ChartSeries[],
  plot: Exclude<PlotShape, { kind: 'pie' | 'scatter' }>,
  count: number,
): Partial<DrawnSeries>[] {
  const bars = plot.kind === 'bar' ? plot : null
  const stacked = plot.kind !== 'radar' && plot.stacked
  const skipsBlanks = plot.kind !== 'radar' && plot.skipsBlanks
  const isBar = (at: number): boolean => bars !== null && !bars.lines.has(at)
  // Columns alone that all rise from zero need one place: the highest hides
  // the others. A line, or a column below zero, needs the lowest as well.
  const places =
    bars &&
    bars.lines.size === 0 &&
    (stacked || list.every(({ values }) => values.every((value) => value >= 0)))
      ? 1
      : 2
  const stretches = new Stretches(count, Math.floor(pointLimit(list.length, plot) / places))

  // Stacked series stand on each other: they have to be cut at the same point,
  // and what shows is the height of the stack.
  const inStack = list.filter((_, at) => stacked && (!bars || isBar(at)))
  const stackHeight = (point: number): number =>
    inStack.reduce((sum, { values }) => sum + Math.max(0, values[point] ?? 0), 0)
  const stackLength = inStack.reduce((most, { values }) => Math.max(most, values.length), 0)
  const cut =
    inStack.length > 0
      ? pick(stackHeight, stackLength, stretches, places, bars ? 'highest' : 'both')
      : null

  const labels = labelPoints(stretches, places)
  const named = list.some(({ categories }) => categories.length > 0)
  return list.map((series, at) => {
    const { values, categories } = series
    const blanks = skipsBlanks && !isBar(at) ? new Set(series.blanks) : null
    const { points, blank } =
      cut && inStack.includes(series)
        ? cut
        : pick(
            blanks?.size
              ? (point) => (blanks.has(point) ? NaN : (values[point] ?? 0))
              : (point) => values[point] ?? 0,
            values.length,
            stretches,
            places,
            isBar(at) ? 'from-zero' : 'both',
          )
    return {
      values: points.map((point) => values[point] ?? 0),
      // Without names the axis counts the points: by their own number, not by
      // the place they are drawn at.
      categories: named
        ? categories.length === 0
          ? []
          : labels.map((point) => categories[point] ?? '')
        : labels.map((point) => String(point + 1)),
      blanks: blank.length > 0 ? [...blank] : undefined,
      categoryGroups: groupsAlong(series.categoryGroups, stretches, places),
      pointColors: atPlaces(series.pointColors, points),
      pointLabels: atPlaces(series.pointLabels, points),
      ...(series.trendline === 'linear' && !stacked ? { trendEnds: trendEnds(values) } : {}),
    }
  })
}

function labelPoints(stretches: Stretches, places: 1 | 2): number[] {
  const points: number[] = []
  for (let stretch = 0; stretch < stretches.count; stretch += 1) {
    const start = stretches.start(stretch)
    points.push(start)
    if (places === 2) points.push((start + stretches.start(stretch + 1)) >> 1)
  }
  return points
}

/// What is set for single points moves to the places they are drawn at.
function atPlaces<T extends { readonly index: number }>(
  entries: readonly T[] | undefined,
  points: readonly number[],
): T[] | undefined {
  if (!entries?.length) return undefined
  const byPoint = new Map(entries.map((entry) => [entry.index, entry]))
  const moved = points.flatMap((point, place) => {
    const entry = byPoint.get(point)
    return entry ? [{ ...entry, index: place }] : []
  })
  return moved.length > 0 ? moved : undefined
}

function groupsAlong(
  groups: ChartSeries['categoryGroups'],
  stretches: Stretches,
  places: 1 | 2,
): ChartSeries['categoryGroups'] {
  if (!groups || groups.length > MOST_GROUPS) return undefined
  return groups.flatMap((group) => {
    const start = stretches.of(group.start) * places
    const end = group.end >= stretches.points ? stretches.count : stretches.of(group.end)
    return end * places > start ? [{ ...group, start, end: end * places }] : []
  })
}

/** The least-squares line over (point, value), at both ends. */
export function trendEnds(values: readonly number[]): readonly [number, number] {
  const ends = fitTrend(values, 1)
  if (Number.isFinite(ends[0]) && Number.isFinite(ends[1])) return ends
  // Retry in scaled units if the sum or covariance overflowed.
  let scale = 0
  for (const value of values) scale = Math.max(scale, Math.abs(value))
  if (!Number.isFinite(scale) || scale === 0) return ends
  const [first, last] = fitTrend(values, scale)
  return [first * scale, last * scale]
}

function fitTrend(values: readonly number[], scale: number): readonly [number, number] {
  const count = values.length
  const middle = (count - 1) / 2
  let sum = 0
  for (const value of values) sum += value / scale
  const mean = count === 0 ? 0 : sum / count
  let rise = 0
  let run = 0
  for (let point = 0; point < count; point += 1) {
    rise += (point - middle) * ((values[point] ?? 0) / scale - mean)
    run += (point - middle) ** 2
  }
  const slope = run === 0 ? 0 : rise / run
  return [mean - slope * middle, mean + slope * middle]
}

/// Slices too thin to show are joined with the next ones until they do, so
/// that the ones behind them stay where they are.
function mergeSlices(list: readonly ChartSeries[]): Partial<DrawnSeries>[] | null {
  const pie = list[0]
  if (!pie || pie.values.length <= SLICES) return null
  let total = 0
  for (const value of pie.values) total += Math.max(0, value)
  const least = total / SLICES
  const values: number[] = []
  const categories: string[] = []
  let gathered = 0
  let first = 0
  pie.values.forEach((value, point) => {
    gathered += Math.max(0, value)
    if (gathered < least || gathered === 0) return
    values.push(gathered)
    categories.push(pie.categories[first] ?? '')
    gathered = 0
    first = point + 1
  })
  if (gathered > 0) {
    values.push(gathered)
    categories.push(pie.categories[first] ?? '')
  }
  const named = {
    categories: pie.categories.slice(0, NAMED_SLICES),
    count: pie.categories.length,
  }
  const slices = { values, categories, pointColors: undefined, pointExplosions: undefined, named }
  return list.map((_, at) => (at === 0 ? slices : {}))
}

/// The points with the lowest and the highest value; blanks are NaN across.
function outermost(across: ArrayLike<number>, along: ArrayLike<number>): number[] {
  let low = -1
  let high = -1
  for (let point = 0; point < across.length; point += 1) {
    if (Number.isNaN(across[point]!)) continue
    if (low < 0 || along[point]! < along[low]!) low = point
    if (high < 0 || along[point]! > along[high]!) high = point
  }
  return low < 0 ? [] : [low, high]
}

/// Markers are eight units wide. Of those in the same four units one is drawn.
function coverMarkers(
  list: readonly ChartSeries[],
  plot: Extract<PlotShape, { kind: 'scatter' }>,
): Partial<DrawnSeries>[] | null {
  if (list.reduce((sum, { values }) => sum + values.length, 0) <= MARKERS) return null
  const clouds = list.map(({ values, categories, blanks }) => {
    const blank = new Set(blanks)
    const across = new Float64Array(values.length)
    for (let point = 0; point < values.length; point += 1) {
      const x = Number.parseFloat(categories[point] ?? '')
      across[point] = blank.has(point) ? NaN : Number.isFinite(x) ? x : point
    }
    return { across, values }
  })
  // The outermost markers set the scale of the axes: each cloud keeps its own.
  const edges = clouds.map(({ across, values }) => [
    outermost(across, across),
    outermost(across, values),
  ])
  const reachOf = (along: 0 | 1): number[] =>
    clouds.flatMap(({ across, values }, at) =>
      edges[at]![along]!.map((point) => (along === 0 ? across[point]! : (values[point] ?? 0))),
    )
  const axisX = scatterAxisBounds(reachOf(0), plot.xAxis)
  const axisY = scatterAxisBounds(reachOf(1), plot.yAxis)
  const columns = PLOT.width / PLOT.cell
  const rows = PLOT.height / PLOT.cell
  const cellAt = (value: number, axis: { min: number; max: number }, cells: number): number => {
    const share = (value - axis.min) / (axis.max - axis.min)
    return Math.round(Math.max(0, Math.min(1, share)) * cells)
  }

  return clouds.map(({ across, values }, at) => {
    const covered = new Set<number>()
    const kept = new Set<number>(edges[at]!.flat())
    across.forEach((x, point) => {
      if (Number.isNaN(x)) return
      const cell =
        cellAt(values[point] ?? 0, axisY, rows) * (columns + 1) + cellAt(x, axisX, columns)
      if (covered.has(cell)) return
      covered.add(cell)
      kept.add(point)
    })
    if (plot.joined) {
      const pieces = new Stretches(values.length, Math.min(PIECES, values.length))
      for (const along of [
        (point: number) => across[point]!,
        (point: number) => values[point] ?? 0,
      ]) {
        const at = (point: number): number => (Number.isNaN(across[point]!) ? NaN : along(point))
        const { points, blank } = pick(at, values.length, pieces, 2, 'both')
        const empty = new Set(blank)
        points.forEach((point, place) => {
          if (!empty.has(place)) kept.add(point)
        })
      }
    }
    const points = [...kept].sort((one, other) => one - other)
    return {
      values: points.map((point) => values[point] ?? 0),
      categories: points.map((point) => String(across[point])),
      blanks: undefined,
      pointColors: undefined,
      pointLabels: undefined,
    }
  })
}
