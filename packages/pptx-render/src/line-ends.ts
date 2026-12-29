/**
 * Lines that end in arrowheads, drawn as PowerPoint for Windows draws them. The rules were read
 * off the outlines in the PDFs it saves: a head stands on the end of the path and points along
 * the last stretch of it as long as the head, and the line stops short under the head.
 */
import type { ArrowEnd } from '@genoffice/pptx-engine'
import { emuToPx } from './coords'
import type { DrawnLine, RenderStroke } from './render-tree'

/** A thinner line has the heads of one this wide: 2 pt */
const MIN_HEADED_WIDTH = 25400

/** Sizes of a head in widths of its line; the open one is measured along the middle of its strokes */
const SIZES = {
  sm: { across: 2, along: 2, notch: 1, openAcross: 2.5, openAlong: 2 },
  med: { across: 3, along: 3, notch: 2, openAcross: 3.5, openAlong: 3 },
  lg: { across: 5, along: 5, notch: 3, openAcross: 5, openAlong: 4.5 },
}

/** A head in px. */
interface Head {
  type: ArrowEnd['type']
  half: number
  length: number
  /** How far from the end of the path the line stops under it */
  stop: number
  /** How far along the path it looks to find the way it points */
  reach: number
}

/** The size of a head on a line `lineWidth` px wide. */
function headOf(end: ArrowEnd, lineWidth: number, scale: number): Head {
  const { type } = end
  const unit = Math.max(lineWidth, emuToPx(MIN_HEADED_WIDTH, scale))
  const across = SIZES[end.w ?? 'med']
  const along = SIZES[end.len ?? 'med']
  if (type === 'arrow') {
    const half = (across.openAcross * unit) / 2
    const length = along.openAlong * unit
    // the outer corner of the two strokes is what touches the end of the path
    const stop = ((lineWidth / 2) * Math.hypot(half, length)) / half
    return { type, half, length, stop, reach: stop }
  }
  const half = (across.across * unit) / 2
  const length = along.along * unit
  if (type === 'triangle') return { type, half, length, stop: length - unit / 2, reach: length }
  if (type === 'stealth')
    return { type, half, length, stop: along.notch * unit, reach: along.notch * unit }
  return { type, half, length, stop: 0, reach: length / 2 }
}

type Point = readonly [x: number, y: number]

/** A stretch of a path: straight, or a cubic curve with its two control points. */
interface Stretch {
  from: Point
  bend?: readonly [Point, Point]
  to: Point
}

interface Trail {
  start: Point
  stretches: Stretch[]
  closed: boolean
}

const mix = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]
const plus = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
const less = (a: Point): Point => [-a[0], -a[1]]
const apart = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1])
const r2 = (v: number): number => Math.round(v * 100) / 100
const at = (p: Point): string => `${r2(p[0])} ${r2(p[1])}`

/** The parts of an absolute M/L/C/Q/Z path (what presets, freeforms and connectors are drawn with). */
function trailsOf(path: string): Trail[] {
  const out: Trail[] = []
  let trail: Trail | undefined
  let pen: Point = [0, 0]
  for (const [, op, rest] of path.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const v = (rest!.match(/-?[\d.]+(?:e[+-]?\d+)?/gi) ?? []).map(Number)
    const p = (i: number): Point => [v[i * 2] ?? 0, v[i * 2 + 1] ?? 0]
    if (op === 'Z') {
      if (trail) {
        trail.closed = true
        pen = trail.start
      }
      trail = undefined
      continue
    }
    if (op === 'M' || !trail) {
      if (op === 'M') pen = p(0)
      trail = { start: pen, stretches: [], closed: false }
      out.push(trail)
      if (op === 'M') continue
    }
    const from = pen
    if (op === 'C') {
      trail.stretches.push({ from, bend: [p(0), p(1)], to: (pen = p(2)) })
    } else if (op === 'Q') {
      pen = p(1)
      trail.stretches.push({ from, bend: [mix(from, p(0), 2 / 3), mix(pen, p(0), 2 / 3)], to: pen })
    } else {
      trail.stretches.push({ from, to: (pen = p(0)) })
    }
  }
  return out
}

/** The first `t` of a stretch (0..1), by de Casteljau where it is curved. */
function upTo(s: Stretch, t: number): Stretch {
  if (t >= 1) return s
  if (!s.bend) return { from: s.from, to: mix(s.from, s.to, t) }
  const [b1, b2] = s.bend
  const a = mix(s.from, b1, t)
  const m = mix(b1, b2, t)
  const ab = mix(a, m, t)
  return { from: s.from, bend: [a, ab], to: mix(ab, mix(m, mix(b2, s.to, t), t), t) }
}

const reversed = (s: Stretch): Stretch => ({
  from: s.to,
  ...(s.bend ? { bend: [s.bend[1], s.bend[0]] as const } : {}),
  to: s.from,
})

/** Where on a trail: in which of its stretches, and how far into it (0..1). */
interface Place {
  index: number
  t: number
  point: Point
}

/** The place where a trail, followed from its start, is first `distance` away from it. */
function firstAway(stretches: readonly Stretch[], distance: number): Place | null {
  const start = stretches[0]!.from
  for (const [index, s] of stretches.entries()) {
    const steps = s.bend ? 32 : 1
    for (let k = 1; k <= steps; k++) {
      if (apart(upTo(s, k / steps).to, start) < distance) continue
      let near = (k - 1) / steps
      let far = k / steps
      for (let i = 0; i < 30; i++) {
        const t = (near + far) / 2
        if (apart(upTo(s, t).to, start) < distance) near = t
        else far = t
      }
      return { index, t: far, point: upTo(s, far).to }
    }
  }
  return null
}

/** Half an ellipse as two curves, from `side` of its centre through `out` to the other side. */
function halfRound(centre: Point, side: Point, out: Point): string {
  const k = 0.5523
  const on = (a: number, b: number): string =>
    at([centre[0] + side[0] * a + out[0] * b, centre[1] + side[1] * a + out[1] * b])
  return `C ${on(1, k)} ${on(k, 1)} ${on(0, 1)} C ${on(-k, 1)} ${on(-1, k)} ${on(-1, 0)}`
}

/**
 * The outline of a head that stands on `tip`, with the line coming from the direction `back`.
 * All of them turn the same way round, so that two that overlap leave no hole.
 */
function headPath(head: Head, tip: Point, back: Point, lineWidth: number): string {
  const by = (along: number, across: number): Point => [
    back[0] * along - back[1] * across,
    back[1] * along + back[0] * across,
  ]
  const on = (along: number, across: number): Point => plus(tip, by(along, across))
  const polygon = (...points: Point[]): string => `M ${points.map(at).join(' L ')} Z`
  const { half, length: l, stop } = head
  switch (head.type) {
    case 'triangle':
      return polygon(on(l, half), on(0, 0), on(l, -half))
    case 'stealth':
      return polygon(on(stop, 0), on(l, half), on(0, 0), on(l, -half))
    case 'diamond':
      return polygon(on(0, -half), on(l / 2, 0), on(0, half), on(-l / 2, 0))
    case 'oval': {
      const side = by(0, -half)
      const out = by(l / 2, 0)
      return `M ${at(plus(tip, side))} ${halfRound(tip, side, out)} ${halfRound(tip, less(side), less(out))} Z`
    }
    case 'arrow': {
      // two strokes as wide as the line, round where they end and pointed where they meet
      const slope = Math.hypot(l, half) / (lineWidth / 2)
      const [c, s] = [l / slope, half / slope]
      const near = { centre: on(stop + l, -half), side: by(-s, -c), out: by(c, -s) }
      const far = { centre: on(stop + l, half), side: by(s, -c), out: by(c, s) }
      return (
        `M ${at(tip)} L ${at(plus(near.centre, near.side))} ${halfRound(near.centre, near.side, near.out)} ` +
        `L ${at(on(2 * stop, 0))} L ${at(plus(far.centre, far.side))} ${halfRound(far.centre, far.side, far.out)} Z`
      )
    }
    case 'none':
      return ''
  }
}

interface Headed {
  path: string
  /** Where the line leaves the head; null when the trail does not get out from under it */
  cut: Place | null
}

/** Puts a head on the start of a trail. */
function headOn(stretches: readonly Stretch[], head: Head, lineWidth: number): Headed {
  const tip = stretches[0]!.from
  const out = firstAway(stretches, head.reach)
  const towards = out?.point ?? stretches.at(-1)!.to
  const distance = apart(towards, tip) || 1
  const back: Point = [(towards[0] - tip[0]) / distance, (towards[1] - tip[1]) / distance]
  const stop: Point = [tip[0] + back[0] * head.stop, tip[1] + back[1] * head.stop]
  return { path: headPath(head, tip, back, lineWidth), cut: out && { ...out, point: stop } }
}

const drawn = (start: Point, stretches: readonly Stretch[]): string =>
  `M ${at(start)}` +
  stretches
    .map((s) => (s.bend ? ` C ${s.bend.map(at).join(' ')} ${at(s.to)}` : ` L ${at(s.to)}`))
    .join('')

const goesSomewhere = ({ stretches }: Trail): boolean =>
  stretches.some((s) => s.bend || apart(s.from, s.to) > 0)

/** Whether a path takes heads. One that is closed anywhere takes none, not even on its open parts. */
const isLoose = (path: string): boolean => !path.includes('Z') && trailsOf(path).some(goesSomewhere)

/** Whether any of the paths of a shape takes heads: a smiley does, for its mouth. */
export function hasLooseEnds(paths: readonly string[]): boolean {
  return paths.some(isLoose)
}

/** The paths of a shape with the heads of its stroke: the first loose one has the start, the last the end. */
export function drawLines(
  paths: readonly string[],
  stroke: HeadedStroke,
  scale: number,
): DrawnLine {
  const loose = paths.filter(isLoose)
  const drawn = paths.map((path) => {
    const { headEnd, tailEnd } = stroke
    return drawLine(
      path,
      {
        widthPx: stroke.widthPx,
        ...(path === loose[0] ? { headEnd } : {}),
        ...(path === loose.at(-1) ? { tailEnd } : {}),
      },
      scale,
    )
  })
  const heads = drawn.flatMap((line) => line.heads ?? []).join(' ')
  return { path: drawn.map((line) => line.path).join(' '), ...(heads ? { heads } : {}) }
}

type HeadedStroke = Pick<RenderStroke, 'widthPx' | 'headEnd' | 'tailEnd'>

/** A path with the heads of its stroke on both ends of every part of it. */
export function drawLine(path: string, stroke: HeadedStroke, scale: number): DrawnLine {
  const { widthPx } = stroke
  const headEnd = stroke.headEnd && headOf(stroke.headEnd, widthPx, scale)
  const tailEnd = stroke.tailEnd && headOf(stroke.tailEnd, widthPx, scale)
  if ((!headEnd && !tailEnd) || !isLoose(path)) return { path }
  const lines: string[] = []
  const heads: string[] = []
  for (const trail of trailsOf(path)) {
    const { start, stretches } = trail
    if (!goesSomewhere(trail)) {
      lines.push(drawn(start, stretches))
      continue
    }
    const last = stretches.length - 1
    let from: Place | null = { index: 0, t: 0, point: start }
    let to: Place | null = { index: last, t: 1, point: stretches[last]!.to }
    if (headEnd) {
      const head = headOn(stretches, headEnd, widthPx)
      heads.push(head.path)
      from = head.cut
    }
    if (tailEnd) {
      const tail = headOn([...stretches].reverse().map(reversed), tailEnd, widthPx)
      heads.push(tail.path)
      to = tail.cut && { index: last - tail.cut.index, t: 1 - tail.cut.t, point: tail.cut.point }
    }
    if (!from || !to || from.index + from.t >= to.index + to.t) continue
    const kept = stretches.slice(from.index, to.index + 1)
    kept[kept.length - 1] = { ...upTo(kept.at(-1)!, to.t), to: to.point }
    const skipped = kept.length === 1 ? from.t / to.t : from.t
    kept[0] = reversed(upTo(reversed(kept[0]!), 1 - skipped))
    lines.push(drawn(from.point, kept))
  }
  return { path: lines.join(' '), ...(heads.length ? { heads: heads.join(' ') } : {}) }
}
