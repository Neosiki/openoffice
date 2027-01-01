/**
 * The layout of each infographic kind placed as text boxes and shapes. Every
 * coordinate and every shown number is computed here from the verified rows;
 * shares and achievement rates come from the shared math. Every item carries
 * its own visible text, so no item is told apart by color alone.
 */
import {
  progressToTarget,
  splitCompareText,
  type InfographicPhrases,
  type InfographicRequest,
  type InfographicRow,
} from '@genoffice/pipelines/infographics'
import { roundLike, type ValueFormatter } from './format'
import {
  accent,
  centeredIn,
  NoRoom,
  paras,
  parasHeight,
  pickLayout,
  ruleColor,
  sharedTextOn,
  textOn,
  textShape,
  tint,
  type Block,
  type Kit,
  type Para,
  type Shape,
} from './model'
import type { GroupInfographicKind } from './names'
import { mix } from './color'

export interface KindContext {
  kit: Kit
  request: InfographicRequest
  fmt: ValueFormatter
  words: InfographicPhrases
}

/** Lays a kind out in the column at (x, y) `w` wide, preferring a form no taller than `maxH`. */
export type KindLayout = (ctx: KindContext, x: number, y: number, w: number, maxH: number) => Block

// Fixed distances in pt, converted with the kit so every page size gets the same physical spacing.
const GAP_PT = 10
const SMALL_PT = 6
const PAD_PT = 8
const ARROW_PT = 16
const LANE_PT = 26
const DOT_PT = 14
/** Narrowest column a card or a text column may have. */
const MIN_COLUMN_PT = 72

function units(kit: Kit) {
  const p = kit.pt
  return {
    gap: GAP_PT * p,
    small: SMALL_PT * p,
    pad: PAD_PT * p,
    arrow: ARROW_PT * p,
    lane: LANE_PT * p,
    dot: DOT_PT * p,
    minColumn: MIN_COLUMN_PT * p,
  }
}

function requireWidth(kit: Kit, width: number): void {
  if (width < MIN_COLUMN_PT * kit.pt)
    throw new NoRoom(`a column would be ${Math.round(width)}px wide`)
}

function withPeriod(text: string, period: string): string {
  if (!period) return text
  return text ? `${text} (${period})` : period
}

function valueText(ctx: KindContext, row: InfographicRow): string {
  return row.value === null ? '' : ctx.fmt.value(row.value, row.unit)
}

function line(x: number, y: number, w: number, h: number, color: string, widthPt: number): Shape {
  return { kind: 'line', x, y, w, h, stroke: { color, widthPt } }
}

/** Rows of cards: each grid row as tall as its tallest card. */
function cardRows(cards: Array<{ h: number }>, columns: number): number[] {
  const heights: number[] = []
  cards.forEach((card, i) => {
    const row = Math.floor(i / columns)
    heights[row] = Math.max(heights[row] ?? 0, card.h)
  })
  return heights
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function rounded(w: number, h: number, kit: Kit): Record<string, number> {
  // corner radius of about 6pt, as a fraction of the shorter side
  const ss = Math.max(1, Math.min(w, h))
  return { adj: Math.min(50000, Math.round(((6 * kit.pt) / ss) * 100000)) }
}

// ---------------------------------------------------------------- kpi

function kpiGrid(ctx: KindContext, x: number, y: number, w: number, columns: number): Block {
  const { kit } = ctx
  const u = units(kit)
  const cardW = (w - (columns - 1) * u.gap) / columns
  requireWidth(kit, cardW)
  const inner = cardW - 2 * u.pad
  const cards = ctx.request.rows.map((row, i) => {
    const color = accent(kit, i)
    const fill = tint(color)
    const ink = textOn(kit, fill)
    const list: Para[] = [
      ...paras(kit, valueText(ctx, row), {
        size: kit.tier.big,
        bold: true,
        color: textOn(kit, fill, color),
      }),
      ...paras(kit, row.label, { size: kit.tier.label, bold: true, color: ink }),
      ...paras(kit, row.period, { size: kit.tier.body, color: ink }),
      ...paras(kit, row.text, { size: kit.tier.body, color: ink }),
    ]
    return { color, fill, list, h: parasHeight(kit, list, inner) + 2 * u.pad }
  })
  const rowHeights = cardRows(cards, columns)
  const shapes = cards.map((card, i) => {
    const row = Math.floor(i / columns)
    const top = y + sum(rowHeights.slice(0, row)) + row * u.gap
    const h = rowHeights[row]!
    return {
      ...textShape(kit, x + (i % columns) * (cardW + u.gap), top, cardW, card.list, {
        kind: 'roundRect',
        fill: card.fill,
        stroke: { color: card.color, widthPt: 1.5 },
        inset: u.pad,
      }),
      h,
      adjustments: rounded(cardW, h, kit),
    }
  })
  return { height: sum(rowHeights) + (rowHeights.length - 1) * u.gap, shapes }
}

const kpi: KindLayout = (ctx, x, y, w, maxH) => {
  const n = ctx.request.rows.length
  const options: Array<() => Block> = []
  for (let columns = Math.min(n, 4); columns >= 1; columns--)
    options.push(() => kpiGrid(ctx, x, y, w, columns))
  return pickLayout(options, maxH)
}

// ---------------------------------------------------------------- steps and cycle

function flowGrid(
  ctx: KindContext,
  x: number,
  y: number,
  w: number,
  columns: number,
  cycle: boolean,
): Block {
  const { kit, request } = ctx
  const u = units(kit)
  const rows = request.rows
  const across = columns > 1
  const cardW = across ? (w - (columns - 1) * u.lane) / columns : w
  requireWidth(kit, cardW)
  const cards = rows.map((row, i) => {
    const color = accent(kit, i)
    const fill = tint(color)
    const ink = textOn(kit, fill)
    const list: Para[] = [
      ...paras(
        kit,
        row.label,
        { size: kit.tier.label, bold: true, color: ink },
        { text: `${i + 1}. `, color: textOn(kit, fill, color), bold: true },
      ),
      ...paras(kit, row.text, { size: kit.tier.body, color: ink }),
    ]
    return { color, fill, list, h: parasHeight(kit, list, cardW - 2 * u.pad) + 2 * u.pad }
  })
  const rowHeights = cardRows(cards, columns)
  const rowGap = across ? u.gap : u.lane
  const shapes: Shape[] = []
  cards.forEach((card, i) => {
    const row = Math.floor(i / columns)
    const column = i % columns
    const top = y + sum(rowHeights.slice(0, row)) + row * rowGap
    const h = rowHeights[row]!
    const left = x + column * (cardW + (across ? u.lane : 0))
    shapes.push({
      ...textShape(kit, left, top, cardW, card.list, {
        kind: 'roundRect',
        fill: card.fill,
        stroke: { color: card.color, widthPt: 1.5 },
        inset: u.pad,
      }),
      h,
      adjustments: rounded(cardW, h, kit),
    })
    const last = i === rows.length - 1
    if (last) return
    if (across && column < columns - 1)
      shapes.push({
        kind: 'rightArrow',
        x: left + cardW + (u.lane - u.arrow) / 2,
        y: top + h / 2 - u.arrow / 2,
        w: u.arrow,
        h: u.arrow,
        fill: card.color,
      })
    else if (!across)
      shapes.push({
        kind: 'downArrow',
        x: left + cardW / 2 - u.arrow / 2,
        y: top + h + (u.lane - u.arrow) / 2,
        w: u.arrow,
        h: u.arrow,
        fill: card.color,
      })
  })
  let height = sum(rowHeights) + (rowHeights.length - 1) * rowGap
  if (cycle) {
    // The return to the first stage: a full-width arrow pointing back and its words.
    const arrowTop = y + height + u.gap
    shapes.push({
      kind: 'leftArrow',
      x,
      y: arrowTop,
      w,
      h: u.arrow,
      fill: accent(kit, 0),
    })
    const note = textShape(
      kit,
      x,
      arrowTop + u.arrow + u.small,
      w,
      paras(kit, `${ctx.words.cycleBack} (${rows.length} → 1)`, {
        size: kit.tier.note,
        color: kit.dark,
        align: 'center',
      }),
    )
    shapes.push(note)
    height = note.y + note.h - y
  }
  return { height, shapes }
}

function flow(cycle: boolean): KindLayout {
  return (ctx, x, y, w, maxH) => {
    const n = ctx.request.rows.length
    const options: Array<() => Block> = []
    for (let columns = Math.min(n, 5); columns >= 1; columns--)
      options.push(() => flowGrid(ctx, x, y, w, columns, cycle))
    return pickLayout(options, maxH)
  }
}

// ---------------------------------------------------------------- compare

const compare: KindLayout = (ctx, x, y, w) => {
  const { kit, request } = ctx
  const u = units(kit)
  const rows = request.rows
  const criterionW = w * 0.24
  const columnW = (w - criterionW - 2 * u.gap) / 2
  requireWidth(kit, criterionW)
  requireWidth(kit, columnW)
  const xs = [x + criterionW + u.gap, x + criterionW + 2 * u.gap + columnW]
  const shapes: Shape[] = []

  const fills = [accent(kit, 0), accent(kit, 1)]
  const shared = sharedTextOn(kit, fills)
  const heads = fills.map((fill, i) => {
    return textShape(
      kit,
      xs[i]!,
      y,
      columnW,
      paras(kit, rows[i]!.label, {
        size: kit.tier.label,
        bold: true,
        color: shared ?? textOn(kit, fill),
      }),
      { kind: 'roundRect', fill, inset: u.pad, anchor: 'ctr' },
    )
  })
  const headH = Math.max(...heads.map((head) => head.h))
  heads.forEach((head) =>
    shapes.push({ ...head, h: headH, adjustments: rounded(columnW, headH, kit) }),
  )

  let top = y + headH + u.small
  for (let pair = 0; pair + 1 < rows.length; pair += 2) {
    shapes.push(line(x, top, w, 0, ruleColor(kit), 0.75))
    const rowTop = top + u.small
    const criterion = splitCompareText(rows[pair]!.text)?.criterion ?? ''
    const cells: Shape[] = [
      textShape(
        kit,
        x,
        rowTop,
        criterionW,
        paras(kit, criterion, { size: kit.tier.body, bold: true, color: kit.dark }),
      ),
    ]
    ;[pair, pair + 1].forEach((index, side) => {
      const row = rows[index]!
      const split = splitCompareText(row.text)
      const description = split ? split.description : row.text
      cells.push(
        textShape(kit, xs[side]!, rowTop, columnW, [
          ...paras(kit, valueText(ctx, row), {
            size: kit.tier.value,
            bold: true,
            color: textOn(kit, kit.background, accent(kit, side)),
          }),
          ...paras(kit, withPeriod(description, row.period), {
            size: kit.tier.body,
            color: kit.dark,
          }),
        ]),
      )
    })
    shapes.push(...cells)
    top = rowTop + Math.max(...cells.map((cell) => cell.h)) + u.small
  }
  return { height: top - y, shapes }
}

// ---------------------------------------------------------------- timeline

function timelineAcross(ctx: KindContext, x: number, y: number, w: number): Block {
  const { kit, request } = ctx
  const u = units(kit)
  const rows = request.rows
  const columnW = w / rows.length
  const textW = columnW - u.gap
  requireWidth(kit, textW)
  const center = (i: number) => x + (i + 0.5) * columnW
  const periods = rows.map((row, i) =>
    textShape(
      kit,
      center(i) - textW / 2,
      y,
      textW,
      paras(kit, row.period, {
        size: kit.tier.label,
        bold: true,
        color: kit.dark,
        align: 'center',
      }),
    ),
  )
  const periodH = Math.max(...periods.map((shape) => shape.h))
  const axisY = y + periodH + u.small + u.dot / 2
  const contentTop = axisY + u.dot / 2 + u.small
  const contents = rows.map((row, i) =>
    textShape(kit, center(i) - textW / 2, contentTop, textW, [
      ...paras(kit, row.label, {
        size: kit.tier.label,
        bold: true,
        color: kit.dark,
        align: 'center',
      }),
      ...paras(kit, row.text, { size: kit.tier.body, color: kit.dark, align: 'center' }),
    ]),
  )
  const shapes: Shape[] = [
    line(center(0), axisY, center(rows.length - 1) - center(0), 0, accent(kit, 0), 2),
    ...rows.map((_, i) => ({
      kind: 'ellipse',
      x: center(i) - u.dot / 2,
      y: axisY - u.dot / 2,
      w: u.dot,
      h: u.dot,
      fill: accent(kit, i),
    })),
    ...periods.map((shape) => ({ ...shape, y: y + periodH - shape.h })),
    ...contents,
  ]
  return { height: contentTop + Math.max(...contents.map((shape) => shape.h)) - y, shapes }
}

function timelineDown(ctx: KindContext, x: number, y: number, w: number): Block {
  const { kit, request } = ctx
  const u = units(kit)
  const periodW = w * 0.24
  const axisX = x + periodW + u.gap + u.dot / 2
  const contentX = axisX + u.dot / 2 + u.gap
  const contentW = x + w - contentX
  requireWidth(kit, periodW)
  requireWidth(kit, contentW)
  const shapes: Shape[] = []
  const dots: Shape[] = []
  let top = y
  request.rows.forEach((row, i) => {
    const period = textShape(
      kit,
      x,
      top,
      periodW,
      paras(kit, row.period, { size: kit.tier.label, bold: true, color: kit.dark, align: 'end' }),
    )
    const content = textShape(kit, contentX, top, contentW, [
      ...paras(kit, row.label, { size: kit.tier.label, bold: true, color: kit.dark }),
      ...paras(kit, row.text, { size: kit.tier.body, color: kit.dark }),
    ])
    const firstLine = kit.tier.label * 1.3 * kit.pt
    dots.push({
      kind: 'ellipse',
      x: axisX - u.dot / 2,
      y: top + firstLine / 2 - u.dot / 2,
      w: u.dot,
      h: u.dot,
      fill: accent(kit, i),
    })
    shapes.push(period, content)
    top += Math.max(period.h, content.h, u.dot) + u.gap
  })
  const first = dots[0]!.y + u.dot / 2
  const last = dots[dots.length - 1]!.y + u.dot / 2
  return {
    height: top - u.gap - y,
    shapes: [line(axisX, first, 0, last - first, accent(kit, 0), 2), ...dots, ...shapes],
  }
}

const timeline: KindLayout = (ctx, x, y, w, maxH) => {
  const across = ctx.request.rows.length <= 6
  return pickLayout(
    [...(across ? [() => timelineAcross(ctx, x, y, w)] : []), () => timelineDown(ctx, x, y, w)],
    maxH,
  )
}

// ---------------------------------------------------------------- pyramid

const pyramid: KindLayout = (ctx, x, y, w) => {
  const { kit, request } = ctx
  const u = units(kit)
  const rows = request.rows
  const n = rows.length
  const columnW = w * 0.4
  const labelX = x + columnW + 2 * u.gap
  const labelW = x + w - labelX
  requireWidth(kit, labelW)
  const labels = rows.map((row) =>
    textShape(kit, labelX, 0, labelW, [
      ...paras(kit, row.label, { size: kit.tier.label, bold: true, color: kit.dark }),
      ...paras(kit, row.text, { size: kit.tier.body, color: kit.dark }),
    ]),
  )
  const bandH = Math.max(36 * kit.pt, ...labels.map((label) => label.h + u.small))
  // A pyramid about as wide as it is tall, next to its labels, rather than a flat wedge.
  const pyramidW = Math.min(columnW, n * bandH * 1.4)
  const apex = x + columnW - pyramidW / 2
  const shapes: Shape[] = []
  const base = accent(kit, 0)
  rows.forEach((_, i) => {
    const top = y + i * bandH
    const bottomW = (pyramidW * (i + 1)) / n
    const topW = (pyramidW * i) / n
    const fill = mix(base, '#FFFFFF', n > 1 ? (0.6 * i) / (n - 1) : 0)
    const band: Shape = {
      kind: i === 0 ? 'triangle' : 'trapezoid',
      x: apex - bottomW / 2,
      y: top,
      w: bottomW,
      h: bandH,
      fill,
      stroke: { color: kit.background, widthPt: 1.5 },
    }
    if (i > 0) {
      // trapezoid: the top corners sit `ss * adj / 100000` in from each side
      const ss = Math.min(bottomW, bandH)
      band.adjustments = { adj: Math.round(((bottomW - topW) / 2 / ss) * 100000) }
    }
    shapes.push(band, centeredIn({ ...labels[i]!, y: 0 }, top, bandH))
  })
  const note = textShape(
    kit,
    x,
    y + n * bandH + u.small,
    w,
    paras(kit, ctx.words.pyramidNote, { size: kit.tier.note, color: kit.dark }),
  )
  shapes.push(note)
  return { height: note.y + note.h - y, shapes }
}

// ---------------------------------------------------------------- radial

const radial: KindLayout = (ctx, x, y, w) => {
  const { kit, request } = ctx
  const u = units(kit)
  const [center, ...items] = request.rows
  const hubW = w * 0.28
  const lane = 30 * kit.pt
  const sideW = (w - hubW - 2 * lane) / 2
  requireWidth(kit, sideW)
  requireWidth(kit, hubW - 2 * u.pad)
  const hubFill = accent(kit, 0)
  const hubInk = textOn(kit, hubFill)
  const hub = textShape(
    kit,
    x + sideW + lane,
    0,
    hubW,
    [
      ...paras(kit, center!.label, {
        size: kit.tier.label,
        bold: true,
        color: hubInk,
        align: 'center',
      }),
      ...paras(kit, center!.text, { size: kit.tier.body, color: hubInk, align: 'center' }),
    ],
    { kind: 'roundRect', fill: hubFill, inset: u.pad, anchor: 'ctr' },
  )
  const cards = items.map((row, i) => {
    const color = accent(kit, i + 1)
    const fill = tint(color)
    const ink = textOn(kit, fill)
    return textShape(
      kit,
      0,
      0,
      sideW,
      [
        ...paras(kit, row.label, { size: kit.tier.label, bold: true, color: ink }),
        ...paras(kit, row.text, { size: kit.tier.body, color: ink }),
      ],
      { kind: 'roundRect', fill, stroke: { color, widthPt: 1 }, inset: u.pad },
    )
  })
  const leftCount = Math.ceil(cards.length / 2)
  const sides = [cards.slice(0, leftCount), cards.slice(leftCount)]
  const stackH = sides.map((side) => sum(side.map((card) => card.h)) + (side.length - 1) * u.gap)
  const total = Math.max(hub.h, ...stackH)
  const hubShape: Shape = {
    ...hub,
    y: y + (total - hub.h) / 2,
    adjustments: rounded(hubW, hub.h, kit),
  }
  const hubMid = y + total / 2
  const lines: Shape[] = []
  const placed: Shape[] = []
  sides.forEach((side, s) => {
    if (side.length === 0) return
    const left = s === 0 ? x : x + sideW + lane + hubW + lane
    const inner = s === 0 ? left + sideW : left
    const hubEdge = s === 0 ? hubShape.x : hubShape.x + hubW
    const bus = s === 0 ? inner + lane / 2 : hubEdge + lane / 2
    let top = y + (total - stackH[s]!) / 2
    const mids: number[] = []
    for (const card of side) {
      placed.push({ ...card, x: left, y: top, adjustments: rounded(sideW, card.h, kit) })
      mids.push(top + card.h / 2)
      top += card.h + u.gap
    }
    const color = accent(kit, 0)
    if (side.length === 1) {
      const from = Math.min(inner, hubEdge)
      lines.push(line(from, hubMid, Math.abs(hubEdge - inner), 0, color, 1.25))
      return
    }
    lines.push(line(bus, mids[0]!, 0, mids[mids.length - 1]! - mids[0]!, color, 1.25))
    for (const mid of mids)
      lines.push(line(Math.min(inner, bus), mid, Math.abs(bus - inner), 0, color, 1.25))
    lines.push(line(Math.min(bus, hubEdge), hubMid, Math.abs(hubEdge - bus), 0, color, 1.25))
  })
  return { height: total, shapes: [...lines, hubShape, ...placed] }
}

// ---------------------------------------------------------------- matrix

const matrix: KindLayout = (ctx, x, y, w) => {
  const { kit, request } = ctx
  const u = units(kit)
  const rows = request.rows
  const [horizontal, vertical] = [rows[0]!, rows[1]!]
  const axisW = w * 0.18
  const arrowLane = 18 * kit.pt
  const arrowW = 10 * kit.pt
  const gridX = x + axisW + arrowLane
  const cellW = (x + w - gridX) / 2
  requireWidth(kit, axisW - u.small)
  requireWidth(kit, cellW)
  const axisText = (text: string, align: 'start' | 'end', width: number, left: number) =>
    textShape(
      kit,
      left,
      0,
      width,
      paras(kit, text, { size: kit.tier.body, bold: true, color: kit.dark, align }),
    )
  const top = axisText(vertical.text, 'end', axisW - u.small, x)
  const bottom = axisText(vertical.label, 'end', axisW - u.small, x)
  const cells = rows.slice(2, 6).map((row, k) => {
    const fill = tint(accent(kit, k), 0.8)
    const ink = textOn(kit, fill)
    return textShape(
      kit,
      0,
      0,
      cellW,
      [
        ...paras(kit, row.label, { size: kit.tier.label, bold: true, color: ink }),
        ...paras(kit, row.text, { size: kit.tier.body, color: ink }),
      ],
      { kind: 'rect', fill, stroke: { color: kit.background, widthPt: 2 }, inset: u.pad },
    )
  })
  const cellH = Math.max(...cells.map((cell) => cell.h), (top.h + bottom.h + u.small) / 2)
  const gridH = 2 * cellH
  const shapes: Shape[] = cells.map((cell, k) => ({
    ...cell,
    x: gridX + (k % 2) * cellW,
    y: y + Math.floor(k / 2) * cellH,
    h: cellH,
  }))
  shapes.push({
    kind: 'upArrow',
    x: x + axisW + (arrowLane - arrowW) / 2,
    y,
    w: arrowW,
    h: gridH,
    fill: kit.dark,
  })
  shapes.push({ ...top, y }, { ...bottom, y: y + gridH - bottom.h })
  const arrowY = y + gridH + u.small
  shapes.push({ kind: 'rightArrow', x: gridX, y: arrowY, w: 2 * cellW, h: arrowW, fill: kit.dark })
  const labelY = arrowY + arrowW + u.small
  const left = textShape(
    kit,
    gridX,
    labelY,
    cellW - u.small,
    paras(kit, horizontal.label, { size: kit.tier.body, bold: true, color: kit.dark }),
  )
  const right = textShape(
    kit,
    gridX + cellW + u.small,
    labelY,
    cellW - u.small,
    paras(kit, horizontal.text, { size: kit.tier.body, bold: true, color: kit.dark, align: 'end' }),
  )
  shapes.push(left, right)
  return { height: labelY + Math.max(left.h, right.h) - y, shapes }
}

// ---------------------------------------------------------------- target

const target: KindLayout = (ctx, x, y, w) => {
  const { kit, request, fmt, words } = ctx
  const u = units(kit)
  const [goal, actual] = [request.rows[0]!, request.rows[1]!]
  const progress = progressToTarget(goal.value!, actual.value!)
  if (!progress)
    throw new Error('A target infographic needs a positive target and a non-negative actual.')
  const unit = goal.unit
  const pair = [goal.value!, actual.value!]
  const excess = roundLike(progress.excess, pair)
  const shortfall = roundLike(progress.shortfall, pair)
  const main = accent(kit, 0)
  const over = kit.palette.length > 1 ? accent(kit, 1) : mix(main, kit.dark, 0.45)
  const rate = textShape(
    kit,
    x,
    y,
    w,
    paras(kit, `${words.achieved}: ${fmt.percent(progress)}`, {
      size: kit.tier.big,
      bold: true,
      color: textOn(kit, kit.background, main),
    }),
  )
  const overhang = 6 * kit.pt
  const barTop = rate.y + rate.h + u.gap + overhang
  const barH = 26 * kit.pt
  const max = Math.max(progress.target, progress.actual)
  const xOf = (value: number) => x + (value / max) * w
  const targetX = xOf(progress.target)
  const reached = xOf(Math.min(progress.actual, progress.target))
  const shapes: Shape[] = [
    rate,
    {
      kind: 'rect',
      x,
      y: barTop,
      w: targetX - x,
      h: barH,
      fill: tint(main),
      stroke: { color: ruleColor(kit), widthPt: 0.75 },
    },
  ]
  if (reached - x >= 0.5)
    shapes.push({ kind: 'rect', x, y: barTop, w: reached - x, h: barH, fill: main })
  if (progress.exceeded)
    shapes.push({
      kind: 'rect',
      x: targetX,
      y: barTop,
      w: xOf(progress.actual) - targetX,
      h: barH,
      fill: over,
    })
  shapes.push(line(targetX, barTop - overhang, 0, barH + 2 * overhang, kit.dark, 2.5))

  const gapText = progress.exceeded
    ? `${words.above}: +${fmt.value(excess, unit)}`
    : shortfall > 0
      ? `${words.below}: ${fmt.value(shortfall, unit)}`
      : ''
  const legend: Array<{ swatch: (top: number, size: number) => Shape; text: string }> = [
    {
      swatch: (top, size) => line(x + size / 2, top, 0, size, kit.dark, 2.5),
      text: `${goal.label}: ${withPeriod(fmt.value(goal.value!, unit), goal.period)}`,
    },
    {
      swatch: (top, size) => ({ kind: 'rect', x, y: top, w: size, h: size, fill: main }),
      text: `${actual.label}: ${withPeriod(fmt.value(actual.value!, unit), actual.period)}`,
    },
  ]
  if (gapText)
    legend.push({
      swatch: (top, size) =>
        progress.exceeded
          ? { kind: 'rect', x, y: top, w: size, h: size, fill: over }
          : {
              kind: 'rect',
              x,
              y: top,
              w: size,
              h: size,
              fill: tint(main),
              stroke: { color: ruleColor(kit), widthPt: 0.75 },
            },
      text: gapText,
    })
  const swatch = 14 * kit.pt
  let top = barTop + barH + overhang + u.gap
  for (const entry of legend) {
    const text = textShape(
      kit,
      x + swatch + u.small,
      top,
      w - swatch - u.small,
      paras(kit, entry.text, { size: kit.tier.body, color: kit.dark }),
    )
    const firstLine = kit.tier.body * 1.3 * kit.pt
    shapes.push(entry.swatch(top + (firstLine - swatch) / 2, swatch), text)
    top += Math.max(text.h, swatch) + u.small
  }
  return { height: top - u.small - y, shapes }
}

export const KIND_LAYOUTS: Record<GroupInfographicKind, KindLayout> = {
  kpi,
  steps: flow(false),
  compare,
  timeline,
  pyramid,
  cycle: flow(true),
  radial,
  matrix,
  target,
}
