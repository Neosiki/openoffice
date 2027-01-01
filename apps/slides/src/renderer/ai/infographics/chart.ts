/**
 * Bar, line and donut infographics become native PowerPoint charts without
 * gridlines (every value is written on the chart, and a line would cross it): the body
 * of an `apply_ops` `addChart` op, its style fields (data labels, axis
 * titles, slice colors, text color, label number format), and a
 * separate caption text box right under the chart with the source line and,
 * for a donut, the computed shares.
 */
import {
  isPercentUnit,
  sharesOfTotal,
  type InfographicRow,
} from '@genoffice/pipelines/infographics'
import { roundLike } from './format'
import type { KindContext } from './kinds'
import {
  accent,
  emuRect,
  LINE_FACTOR,
  MIN_TEXT_PT,
  NoRoom,
  paras,
  parasHeight,
  textShape,
  type EmuRect,
  type Kit,
  type Para,
  type Shape,
} from './model'
import { wrapSlideText } from './text'

export type ChartInfographicKind = 'bar' | 'line' | 'donut'

/** The body of an `apply_ops` `addChart` op, without `op` and `target`. */
export interface InfographicChartBody {
  kind: 'bar' | 'line' | 'doughnut'
  title: string
  categories: string[]
  /** One series; a null value of a line is a missing time and stays a gap. */
  series: Array<{ name: string; values: Array<number | null> }>
  offset: EmuRect
  colorScheme?: string[]
  holeSizePct?: number
  barDir?: 'col' | 'bar'
}

/** The style fields of the inserted chart, written by the same `addChart` op. */
export interface InfographicChartStyle {
  legendPos: 'b' | 'r' | 'none'
  dataLabels: boolean
  valAxisTitle?: string
  catAxisTitle?: string
  /** Donut slice colors, series 0 by point index. */
  pointColors?: Record<number, Record<number, string>>
  /** Chart text color (title, axes, legend, labels): the deck text that reads on the slide. */
  textColor?: string
  /** Data-label number format with thousands separators and the values' own decimals. */
  dataLabelFormat?: string
}

export interface ChartPlan {
  chart: Omit<InfographicChartBody, 'offset'>
  style: InfographicChartStyle
  caption: Para[]
  /** Smallest chart height in px that keeps every category readable. */
  minChartH: number
}

const MIN_CHART_PT = 108
const GAP_PT = 10

function withPeriod(text: string, period: string): string {
  return period ? `${text} (${period})` : text
}

function captionParas(ctx: KindContext, lines: string[], sources: readonly string[]): Para[] {
  const { kit, words } = ctx
  const all = [...lines]
  if (sources.length) all.push(`${words.source}: ${sources.join('; ')}`)
  return all.flatMap((text) => paras(kit, text, { size: kit.tier.note, color: kit.dark }))
}

function labelsFitColumns(kit: Kit, labels: readonly string[], slotPx: number): boolean {
  return labels.every((label) => {
    const { lines, fits } = wrapSlideText(label, slotPx / kit.pt, (part) =>
      kit.measure(part, MIN_TEXT_PT, kit.bodyFont, false),
    )
    return fits && lines.length <= 2
  })
}

/**
 * Format code for data labels: thousands separators, and as many decimals as
 * the most precise value has (at most three), so "18200" reads "18,200".
 */
export function dataLabelFormatFor(values: readonly (number | null)[]): string {
  let decimals = 0
  for (const v of values) {
    if (v == null || !Number.isFinite(v)) continue
    const text = String(Math.abs(v))
    const dot = text.indexOf('.')
    if (dot >= 0 && !text.includes('e')) decimals = Math.max(decimals, text.length - dot - 1)
  }
  decimals = Math.min(decimals, 3)
  return decimals ? `#,##0.${'0'.repeat(decimals)}` : '#,##0'
}

/** The chart, its style and its caption for these rows in a column `w` px wide. */
export function planChart(
  ctx: KindContext,
  rows: readonly InfographicRow[],
  sources: readonly string[],
  w: number,
): ChartPlan {
  const plan = planChartBody(ctx, rows, sources, w)
  plan.style.textColor = ctx.kit.dark
  plan.style.dataLabelFormat = dataLabelFormatFor(rows.map((row) => row.value))
  return plan
}

function planChartBody(
  ctx: KindContext,
  rows: readonly InfographicRow[],
  sources: readonly string[],
  w: number,
): ChartPlan {
  const { kit, request, fmt, words } = ctx
  const kind = request.kind as ChartInfographicKind
  const title = request.sample ? `${request.title} (${words.sample})` : request.title
  const lineH = MIN_TEXT_PT * LINE_FACTOR * kit.pt
  const base = MIN_CHART_PT * kit.pt
  const first = rows[0]!
  const unit = rows.find((row) => row.value !== null)?.unit ?? ''

  if (kind === 'line') {
    const name = first.label || request.title
    return {
      chart: {
        kind: 'line',
        title,
        categories: rows.map((row) => row.period),
        series: [{ name: unit ? `${name} (${unit})` : name, values: rows.map((row) => row.value) }],
        colorScheme: [accent(kit, 0)],
      },
      style: {
        legendPos: first.label ? 'b' : 'none',
        dataLabels: true,
        ...(unit ? { valAxisTitle: unit } : {}),
      },
      caption: captionParas(ctx, [], sources),
      minChartH: base,
    }
  }

  const values = rows.map((row) => row.value!)
  const labels = rows.map((row) => row.label)
  const period = first.period

  if (kind === 'bar') {
    const columns = labelsFitColumns(kit, labels, (w * 0.85) / rows.length)
    const name = [period, unit ? `(${unit})` : ''].filter(Boolean).join(' ') || request.title
    return {
      chart: {
        kind: 'bar',
        title,
        categories: labels,
        series: [{ name, values }],
        colorScheme: [accent(kit, 0)],
        barDir: columns ? 'col' : 'bar',
      },
      style: {
        legendPos: 'none',
        dataLabels: true,
        ...(unit ? { valAxisTitle: unit } : {}),
        ...(period ? { catAxisTitle: period } : {}),
      },
      caption: captionParas(ctx, [], sources),
      minChartH: columns ? base : Math.max(base, (rows.length * lineH * 1.25) / 0.8),
    }
  }

  // donut
  const shares = sharesOfTotal(values)
  if (!shares) throw new Error('A donut needs non-negative parts with a positive total.')
  const percentUnit = isPercentUnit(unit)
  const parts = rows
    .map((row, i) => {
      const amount = fmt.value(row.value!, row.unit)
      return `${row.label}: ${percentUnit ? amount : `${amount} (${fmt.percent(shares.parts[i]!)})`}`
    })
    .join(' · ')
  const lines = [withPeriod(parts, period)]
  if (!percentUnit)
    lines.push(
      `${words.total}: ${fmt.value(roundLike(shares.total, values), unit)}`,
      words.shareNote,
    )
  const pointColors: Record<number, string> = {}
  rows.forEach((_, i) => {
    pointColors[i] = accent(kit, i)
  })
  return {
    chart: {
      kind: 'doughnut',
      title,
      categories: labels,
      series: [{ name: period || request.title, values }],
      holeSizePct: 55,
    },
    style: { legendPos: 'r', dataLabels: true, pointColors: { 0: pointColors } },
    caption: captionParas(ctx, lines, sources),
    minChartH: Math.max(base, (rows.length * lineH * 1.15) / 0.85),
  }
}

export interface PlacedChart {
  chart: InfographicChartBody
  style: InfographicChartStyle
  caption: Shape | null
  height: number
}

/** Places a chart plan in the box: chart on top, caption directly under it. */
export function layoutChart(
  kit: Kit,
  plan: ChartPlan,
  box: { x: number; y: number; w: number; h: number },
  emuPerPx: number,
): PlacedChart {
  const gap = GAP_PT * kit.pt
  const captionH = plan.caption.length ? parasHeight(kit, plan.caption, box.w) : 0
  const chartH = Math.max(plan.minChartH, box.h - (captionH ? captionH + gap : 0))
  const caption = plan.caption.length
    ? textShape(kit, box.x, box.y + chartH + gap, box.w, plan.caption)
    : null
  if (caption && caption.h <= 0) throw new NoRoom('the caption has no height')
  return {
    chart: { ...plan.chart, offset: emuRect(box.x, box.y, box.w, chartH, emuPerPx) },
    style: plan.style,
    caption,
    height: chartH + (caption ? gap + caption.h : 0),
  }
}
