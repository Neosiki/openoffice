/**
 * Text as outlines: what a font's letters cannot be drawn as. A warp bends the letters themselves,
 * and a reflection, an inner shadow or a bevel belongs to their shape. The text becomes shape
 * nodes, one for each look, which are filled, outlined and lit like any other shape.
 *
 * How PowerPoint for Windows warps (16.0; read off the paths of its PDFs: all 40 warps, boxes of
 * three proportions, up to seven lines, eight fonts):
 *   - The text is laid out as it would be without the warp, lines broken at the box included.
 *   - What is fitted is the ink, over the whole text area of the shape; the insets do not count.
 *     Across, the ink of all lines together takes the length of the paths. A space counts with
 *     where it starts, a blank line with its line box.
 *   - A warp of several bands gives each its share of the lines, the first ones one more. The
 *     bands have one scale up and down, that of the tallest share, and one across, that of the
 *     share that fills its paths first; what is smaller lies in the middle.
 *   - A point goes to the same share of the length of the upper and of the lower path, and between
 *     these two by its height. A stretch of an outline becomes one cubic through what its thirds
 *     go to; it is parted where a path has a corner.
 *   - Along a path (Follow Path) the letters keep their size and turn, each about its middle. The
 *     path runs 35% up the line box. Where a line is longer than its path, all text shrinks until
 *     it fits. Further lines stand on ellipses a line further out, above the path; under it where
 *     the path runs under the text. On a straight path several lines lie around it.
 *   - A warped text is one shape: its gradient, its shadow and its reflection are those of all of
 *     it. Without a warp every line is one.
 *   - PowerPoint loses the last fiftieth of some curves (a rounding slip: whether depends on the
 *     box's proportions). That is not followed.
 */
import { textWarp, type TextWarp, type WarpSegment } from '@genoffice/pptx-engine/text-warp'
import { graphemes, type FontMetricsProvider, type RunStyle } from './metrics'
import type { GlyphRun, RenderFill, RenderStroke, ShapeRenderNode, TextLine } from './render-tree'

type Point = [number, number]
/** A closed outline: where it starts, and the end points of its stretches with their controls */
interface Contour {
  start: Point
  /** 1 (line) to 3 (cubic) points each, the last one being where the stretch ends */
  parts: Point[][]
}

/** A letter, in px from where it stands: its left edge on the baseline */
interface Letter {
  x: number
  baseline: number
  advance: number
  contours: Contour[]
  /** Its stretch of the underline or the strike */
  bar?: true
}

interface Piece {
  run: GlyphRun
  line: number
  letters: Letter[]
}

interface Bounds {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Area {
  x: number
  y: number
  w: number
  h: number
}

const EMPTY: Bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }

const grow = (b: Bounds, x: number, y: number): Bounds => ({
  x0: Math.min(b.x0, x),
  y0: Math.min(b.y0, y),
  x1: Math.max(b.x1, x),
  y1: Math.max(b.y1, y),
})

// ── Outlines ──────────────────────────────────────────────────────

const contourCache = new Map<string, Contour[]>()

/** The contours of a glyph outline (1000 units an em, y down). */
function contoursOf(d: string): Contour[] {
  const known = contourCache.get(d)
  if (known) return known
  const out: Contour[] = []
  for (const [, c, args] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (args!.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
    if (c === 'M') out.push({ start: [n[0]!, n[1]!], parts: [] })
    else if (c !== 'Z' && out.length) {
      const points: Point[] = []
      for (let i = 0; i + 1 < n.length; i += 2) points.push([n[i]!, n[i + 1]!])
      out[out.length - 1]!.parts.push(points)
    }
  }
  for (const contour of out) {
    const last = contour.parts[contour.parts.length - 1]?.at(-1) ?? contour.start
    if (last[0] !== contour.start[0] || last[1] !== contour.start[1])
      contour.parts.push([contour.start])
  }
  if (contourCache.size >= 2000) contourCache.delete(contourCache.keys().next().value!)
  contourCache.set(d, out)
  return out
}

const mapContours = (contours: Contour[], to: (p: Point) => Point): Contour[] =>
  contours.map(({ start, parts }) => ({ start: to(start), parts: parts.map((p) => p.map(to)) }))

function bezier(points: Point[], t: number): Point {
  let q = points
  while (q.length > 1)
    q = q
      .slice(1)
      .map((p, i) => [q[i]![0] + (p[0] - q[i]![0]) * t, q[i]![1] + (p[1] - q[i]![1]) * t])
  return q[0]!
}

function boundsOf(contours: Contour[], into: Bounds = EMPTY): Bounds {
  let b = into
  for (const { start, parts } of contours) {
    let from = start
    b = grow(b, ...start)
    for (const part of parts) {
      const end = part[part.length - 1]!
      b = grow(b, ...end)
      if (part.length > 1)
        for (let i = 1; i < 16; i++) b = grow(b, ...bezier([from, ...part], i / 16))
      from = end
    }
  }
  return b
}

const num = (v: number): string => String(Math.round(v * 1000) / 1000)

/** A stretch as short as it can be written: a cubic that runs straight is a line. */
function plain(from: Point, part: Point[]): Point[] {
  const end = part[part.length - 1]!
  const [dx, dy] = [end[0] - from[0], end[1] - from[1]]
  const size = Math.hypot(dx, dy) || 1
  const off = (p: Point) => Math.abs((p[0] - from[0]) * dy - (p[1] - from[1]) * dx) / size
  return part.length > 1 && part.every((p) => off(p) < 0.01) ? [end] : part
}

function pathOf(contours: Contour[], dx: number, dy: number): string {
  const at = ([x, y]: Point) => `${num(x - dx)} ${num(y - dy)}`
  return contours
    .map(({ start, parts }) => {
      let from = start
      const drawn = parts.map((part) => {
        const p = plain(from, part)
        from = part[part.length - 1]!
        return `${'LQC'[p.length - 1]} ${p.map(at).join(' ')}`
      })
      return ['M', at(start), ...drawn, 'Z'].join(' ')
    })
    .join(' ')
}

/** How far the letters of a face made italic lean, and what one made bold gains all round (em/1000) */
const SLANT = 0.34
const BOLDER = 8

/** Twice the area a contour encloses, by its points; which way round it runs is its sign. */
function turn(contours: Contour[]): number {
  let area = 0
  for (const { start, parts } of contours) {
    const points = [start, ...parts.flat()]
    points.forEach(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!
      area += x * ny - nx * y
    })
  }
  return area
}

/** A glyph grown by `by` all round: every point goes out along the middle of its corner. */
function bolder(contours: Contour[], by: number): Contour[] {
  const side = turn(contours) < 0 ? -1 : 1
  return contours.map(({ start, parts }) => {
    const ring = [start, ...parts.flat()].slice(0, -1)
    const n = ring.length
    if (n < 3) return { start, parts }
    const edge = (i: number, step: number): Point | null => {
      const p = ring[i]!
      for (let j = 1; j < n; j++) {
        const q = ring[(((i + step * j) % n) + n) % n]!
        const [dx, dy] = [(q[0] - p[0]) * step, (q[1] - p[1]) * step]
        const size = Math.hypot(dx, dy)
        if (size > 1e-6) return [dx / size, dy / size]
      }
      return null
    }
    const moved = ring.map((p, i): Point => {
      const [a, b] = [edge(i, -1), edge(i, 1)]
      if (!a || !b) return p
      const [nx, ny] = [a[1] + b[1], -(a[0] + b[0])]
      // a sharp corner goes out no further than twice as far
      const k = (side * by * 2) / Math.max(nx * nx + ny * ny, 1)
      return [p[0] + nx * k, p[1] + ny * k]
    })
    let i = 1
    return {
      start: moved[0]!,
      parts: parts.map((part) => part.map(() => moved[i++ % n]!)),
    }
  })
}

/** Scripts whose letters take their form from their neighbours: a font draws them, not a table */
const SHAPED =
  /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Mongolian}\p{Script=Nko}\p{Emoji_Presentation}]/u

/** The outlines of a run's letters; null when there is one no font at hand has. */
function lettersOf(run: GlyphRun, metrics: FontMetricsProvider): Letter[] | null {
  if (!metrics.textOutline || run.image || run.equation || SHAPED.test(run.text)) return null
  const style: RunStyle = {
    fontFamily: run.fontFamily,
    fontSizePx: run.fontSizePx,
    bold: run.bold,
    italic: run.italic,
    ...(run.standIn ? { standIn: run.standIn } : {}),
  }
  // a letter of a right-to-left run comes before the ones it follows
  const clusters = run.rtl ? graphemes(run.text).reverse() : graphemes(run.text)
  const spacing = (run.letterSpacingPx ?? 0) + (run.justifyExtraPx ?? 0)
  const set = run.setWidthPx ?? run.widthPx - spacing * clusters.length
  const natural = metrics.measure(run.text, style)
  const fit = natural > 0 && set > 0 ? set / natural : 1
  const k = run.fontSizePx / 1000
  const out: Letter[] = []
  let before = ''
  let from = 0
  for (const cluster of clusters) {
    before += cluster
    const to = metrics.measure(before, style) * fit
    const contours: Contour[] = []
    let pen = 0
    for (const char of cluster) {
      const outline = metrics.textOutline(char, style)
      if (!outline) {
        // what has no shape of its own: a space, a joiner, a variation selector
        if (/[\s\p{Cf}\p{Cc}\u{fe00}-\u{fe0f}]/u.test(char)) continue
        return null
      }
      const lean = outline.slant ? SLANT : 0
      const own = contoursOf(outline.d)
      const drawn = outline.thicken ? bolder(own, BOLDER) : own
      contours.push(...mapContours(drawn, ([x, y]) => [(pen + x - y * lean) * k, y * k]))
      // a mark is set on the letter it belongs to
      if (outline.advance) pen += outline.advance
    }
    out.push({
      x: run.x + from + spacing * out.length,
      baseline: run.baselineY,
      advance: to - from + spacing,
      contours,
    })
    from = to
  }
  return out
}

/** The letters of a run with its underline and strike (their places are those of Arial). */
function withBars(run: GlyphRun, letters: Letter[]): Letter[] {
  const bars: Array<[y: number, thick: number]> = []
  const em = run.fontSizePx
  if (run.underline) {
    if (run.underlineStyle === 'dbl') bars.push([0.048, 0.032], [0.158, 0.032])
    else bars.push([0.142, run.underlineStyle?.toLowerCase().includes('heavy') ? 0.13 : 0.073])
  }
  if (run.strike)
    if (run.strikeDouble) bars.push([-0.295, 0.035], [-0.205, 0.035])
    else bars.push([-0.234, 0.05])
  if (!bars.length || !letters.length) return letters
  const first = letters[0]!
  const last = letters[letters.length - 1]!
  const w = last.x + last.advance - first.x
  // round the same way as the letters it crosses, or it would cut them out
  const back = turn(letters.flatMap((l) => l.contours)) < 0
  const contours = bars.map(([y, thick]): Contour => {
    const [t, b] = [(y - thick / 2) * em, (y + thick / 2) * em]
    const [near, far] = back ? [b, t] : [t, b]
    return { start: [0, near], parts: [[[w, near]], [[w, far]], [[0, far]], [[0, near]]] }
  })
  // drawn as one, but it turns with the letters where these stand along a path
  return [
    ...letters,
    ...letters.map((l) => ({
      ...l,
      advance: l.advance,
      bar: true as const,
      contours: mapContours(contours, ([x, y]) => [w > 0 ? (x / w) * l.advance : 0, y]),
    })),
  ]
}

// ── Paths ─────────────────────────────────────────────────────────

/** A path by its length: where a share of it is, which way it runs there, where it has corners */
interface Track {
  length: number
  at(s: number): { x: number; y: number; dx: number; dy: number }
  corners: number[]
}

function track(path: WarpSegment[]): Track {
  const STEPS = 96
  const points: Point[] = []
  const lengths: number[] = []
  const corners: number[] = []
  let total = 0
  for (const [i, seg] of path.entries()) {
    const at = (t: number): Point => {
      if ('points' in seg) return bezier(seg.points, t)
      const a = seg.from + (seg.to - seg.from) * t
      return [seg.cx + seg.rx * Math.cos(a), seg.cy + seg.ry * Math.sin(a)]
    }
    // a straight line needs no more than its ends
    const steps = 'points' in seg && seg.points.length === 2 ? 1 : STEPS
    if (i) corners.push(total)
    for (let j = i ? 1 : 0; j <= steps; j++) {
      const p = at(j / steps)
      const q = points[points.length - 1]
      if (q) total += Math.hypot(p[0] - q[0], p[1] - q[1])
      points.push(p)
      lengths.push(total)
    }
  }
  return {
    length: total,
    corners: total > 0 ? corners.map((c) => c / total) : [],
    at(s) {
      const want = s * total
      let lo = 0
      let hi = points.length - 1
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (lengths[mid]! <= want) lo = mid
        else hi = mid
      }
      const [a, b] = [points[lo]!, points[hi] ?? points[lo]!]
      const span = lengths[hi]! - lengths[lo]!
      const t = span > 0 ? (want - lengths[lo]!) / span : 0
      const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return {
        x: a[0] + (b[0] - a[0]) * t,
        y: a[1] + (b[1] - a[1]) * t,
        dx: (b[0] - a[0]) / size,
        dy: (b[1] - a[1]) / size,
      }
    },
  }
}

/** The ellipse a line of text stands on that is `out` px further from the middle than another. */
const further = (path: WarpSegment[], out: number): WarpSegment[] =>
  path.map((seg) => ('cx' in seg ? { ...seg, rx: seg.rx + out, ry: seg.ry + out } : seg))

/** How many of `lines` each of `bands` holds. */
const shares = (lines: number, bands: number): number[] =>
  Array.from({ length: bands }, (_, i) => Math.floor(lines / bands) + (i < lines % bands ? 1 : 0))

/** A stretch bent by `to`: the cubic through what its ends and its thirds go to. */
function bend(from: Point, part: Point[], to: (p: Point) => Point, cuts: number[]): Point[][] {
  const curve = [from, ...part]
  const out: Point[][] = []
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1]!, cuts[i]!]
    const [p0, p1, p2, p3] = [0, 1, 2, 3].map((n) => to(bezier(curve, a + ((b - a) * n) / 3)))
    const c1 = (n: 0 | 1) => (-5 * p0![n] + 18 * p1![n] - 9 * p2![n] + 2 * p3![n]) / 6
    const c2 = (n: 0 | 1) => (2 * p0![n] - 9 * p1![n] + 18 * p2![n] - 5 * p3![n]) / 6
    out.push([[c1(0), c1(1)], [c2(0), c2(1)], p3!])
  }
  return out
}

/** Where a stretch is parted: at the corners of the paths, and where it takes much of them. */
function cutsOf(from: Point, part: Point[], u: (x: number) => number, corners: number[]): number[] {
  const end = part[part.length - 1]!
  const [a, b] = [u(from[0]), u(end[0])]
  const cuts = [0, 1]
  if (part.length === 1 && Math.abs(b - a) > 1e-6) {
    for (const c of corners) {
      const t = (c - a) / (b - a)
      if (t > 1e-4 && t < 1 - 1e-4) cuts.push(t)
    }
    const more = Math.ceil(Math.abs(b - a) / 0.1)
    for (let i = 1; i < more; i++) cuts.push(i / more)
  }
  return cuts.sort((x, y) => x - y)
}

function warpBetween(pieces: Piece[], lines: TextLine[], warp: TextWarp, area: Area): void {
  const bands = Array.from({ length: Math.floor(warp.paths.length / 2) }, (_, i) => ({
    top: track(warp.paths[2 * i]!),
    bottom: track(warp.paths[2 * i + 1]!),
    long: 0,
  }))
  for (const band of bands) band.long = (band.top.length + band.bottom.length) / 2
  const placed = (l: Letter): Contour[] =>
    mapContours(l.contours, ([x, y]) => [x + l.x, y + l.baseline])
  let across = EMPTY
  const byLine = lines.map(() => EMPTY)
  for (const piece of pieces)
    for (const letter of piece.letters) {
      const ink = letter.contours.length
        ? boundsOf(placed(letter))
        : grow(EMPTY, letter.x, letter.baseline)
      across = grow(grow(across, ink.x0, 0), ink.x1, 0)
      byLine[piece.line] = grow(grow(byLine[piece.line]!, ink.x0, ink.y0), ink.x1, ink.y1)
    }
  let next = 0
  const bandOf: number[] = []
  const spans = shares(lines.length, bands.length).map((count, band) => {
    let [y0, y1] = [Infinity, -Infinity]
    let [x0, x1] = [Infinity, -Infinity]
    for (let i = 0; i < count; i++, next++) {
      const [line, ink] = [lines[next]!, byLine[next]!]
      bandOf[next] = band
      x0 = Math.min(x0, ink.x0)
      x1 = Math.max(x1, ink.x1)
      y0 = Math.min(y0, ink.y0 < Infinity ? ink.y0 : line.top)
      y1 = Math.max(y1, ink.y1 > -Infinity ? ink.y1 : line.top + line.height)
    }
    const wide = x1 > x0 ? x1 - x0 : 0
    return { mid: (y0 + y1) / 2, high: count ? y1 - y0 : 0, wide }
  })
  // one scale across as well, that of the band its lines fill first
  const scale = Math.min(...spans.map((s, i) => (s.wide ? bands[i]!.long / s.wide : Infinity)))
  if (!(scale > 0) || !Number.isFinite(scale)) return
  const middle = (across.x0 + across.x1) / 2
  const high = Math.max(...spans.map((s) => s.high))
  if (!(high > 0)) return
  for (const piece of pieces) {
    const { top, bottom, long } = bands[bandOf[piece.line]!]!
    const { mid } = spans[bandOf[piece.line]!]!
    const u = (x: number) => 0.5 + ((x - middle) * scale) / long
    const corners = [...top.corners, ...bottom.corners]
    const to = ([x, y]: Point): Point => {
      const [a, b] = [top.at(u(x)), bottom.at(u(x))]
      const v = 0.5 + (y - mid) / high
      return [area.x + a.x + (b.x - a.x) * v, area.y + a.y + (b.y - a.y) * v]
    }
    piece.letters = piece.letters.map((letter) => ({
      ...letter,
      x: 0,
      baseline: 0,
      contours: placed(letter).map(({ start, parts }) => {
        let from = start
        return {
          start: to(start),
          parts: parts.flatMap((part) => {
            const bent = bend(from, part, to, cutsOf(from, part, u, corners))
            from = part[part.length - 1]!
            return bent
          }),
        }
      }),
    }))
  }
}

/** How far up its line box text stands on a path */
const ON_PATH = 0.35

function setAlong(pieces: Piece[], lines: TextLine[], warp: TextWarp, area: Area): void {
  let next = 0
  const counts = shares(lines.length, warp.paths.length)
  const sets = warp.paths.map((path, i) => ({
    path,
    arc: path[0] && 'cx' in path[0] ? path[0] : undefined,
    length: track(path).length,
    rows: Array.from({ length: counts[i]! }, () => {
      const line = lines[next]!
      const row = pieces.filter((p) => p.line === next)
      next++
      const letters = row.flatMap((p) => p.letters)
      const x0 = Math.min(...letters.map((l) => l.x))
      const x1 = Math.max(...letters.map((l) => l.x + l.advance))
      return { line, row, x0, w: letters.length ? x1 - x0 : 0 }
    }),
  }))
  let k = 1
  for (const { rows, length } of sets)
    for (const { w } of rows) if (w > 0 && length > 0) k = Math.min(k, length / w)
  for (const { path, arc, length, rows } of sets) {
    if (!(length > 0) || !rows.length) continue
    // under the text the path runs against the clock
    const under = !!arc && arc.to < arc.from
    const anchor = baselineOf(rows[under ? 0 : rows.length - 1]!.line)
    const [first, last] = [rows[0]!.line, rows[rows.length - 1]!.line]
    const middle = (first.top + last.top + last.height) / 2
    for (const { line, row, x0, w } of rows) {
      const out = Math.abs(baselineOf(line) - anchor) * k
      const rail = track(arc ? further(path, out) : path)
      const spare = rail.length - w * k
      const start = line.align === 'right' ? spare : line.align === 'center' ? spare / 2 : 0
      // the height that comes to lie on the path
      const stand =
        !arc && rows.length > 1 ? middle : line.top + line.height - line.height * ON_PATH
      for (const piece of row)
        piece.letters = piece.letters.map((letter) => {
          const half = letter.x + letter.advance / 2
          const on = rail.at((start + (half - x0) * k) / rail.length)
          const put = ([x, y]: Point): Point => {
            const px = (x + letter.x - half) * k
            const py = (y + letter.baseline - stand) * k
            return [
              area.x + on.x + px * on.dx - py * on.dy,
              area.y + on.y + px * on.dy + py * on.dx,
            ]
          }
          return { ...letter, x: 0, baseline: 0, contours: mapContours(letter.contours, put) }
        })
    }
  }
}

const baselineOf = (line: TextLine): number =>
  line.runs.find((r) => !r.baselineShiftPx)?.baselineY ?? line.top + line.height

// ── Nodes ─────────────────────────────────────────────────────────

const fillOf = (run: GlyphRun): RenderFill =>
  run.gradient
    ? {
        kind: 'gradient',
        stops: run.gradient.stops,
        angleDeg: run.gradient.angleDeg,
        ...(run.gradient.scaled ? { scaled: true } : {}),
      }
    : { kind: 'solid', color: run.color }

const boundsOfArea = ({ x, y, w, h }: Area): Bounds => ({ x0: x, y0: y, x1: x + w, y1: y + h })

/** What the lines take up, from the first letter to the last of the widest. */
function blockOf(lines: TextLine[]): Bounds {
  const runs = lines.flatMap((l) => l.runs)
  const last = lines[lines.length - 1]!
  return {
    x0: Math.min(...runs.map((r) => r.x)),
    y0: lines[0]!.top,
    x1: Math.max(...runs.map((r) => r.x + r.widthPx)),
    y1: last.top + last.height,
  }
}

/** Text of this size (pt) is reflected as far below its baseline as the file says; measured on 36
 *  and 72 pt. A warped text keeps the distance whatever its size. */
const REFLECTED_AS_STATED = 17.3

/** A gradient over the line of the run as one over `box` that looks the same. */
function refitted(fill: RenderFill, run: GlyphRun, box: Area): RenderFill {
  const over = run.gradient?.box
  if (fill.kind !== 'gradient' || !over) return fill
  const angle = (fill.angleDeg * Math.PI) / 180
  const [cx, cy] = [Math.cos(angle), Math.sin(angle)]
  // a scaled angle leans with the box it runs over
  const [gx, gy] = fill.scaled ? [cx * over.h, cy * over.w] : [cx, cy]
  const size = Math.hypot(gx, gy) || 1
  const [dx, dy] = [gx / size, gy / size]
  const span = (a: Area) => Math.abs(dx) * a.w + Math.abs(dy) * a.h
  const middle = (a: Area) => dx * (a.x + a.w / 2) + dy * (a.y + a.h / 2)
  if (!(span(box) > 0)) return fill
  const from = { ...over, x: run.x + over.x, y: run.baselineY + over.y }
  const stops = fill.stops.map(({ pos, color }) => ({
    pos: (middle(from) + (pos - 0.5) * span(from) - middle(box)) / span(box) + 0.5,
    color,
  }))
  return {
    kind: 'gradient',
    stops: within(stops),
    angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
  }
}

/** Stops with those past an end of the ramp brought to it, in the colour the ramp has there. */
function within(stops: Array<{ pos: number; color: string }>): typeof stops {
  const sorted = [...stops].sort((a, b) => a.pos - b.pos)
  const at = (pos: number): string => {
    const i = sorted.findIndex((s) => s.pos >= pos)
    if (i <= 0) return (i < 0 ? sorted[sorted.length - 1]! : sorted[0]!).color
    const [a, b] = [sorted[i - 1]!, sorted[i]!]
    const t = (pos - a.pos) / (b.pos - a.pos || 1)
    const part = (hex: string, n: number) => parseInt(hex.padEnd(9, 'F').slice(n, n + 2), 16)
    const mixed = [1, 3, 5, 7].map((n) =>
      Math.round(part(a.color, n) + (part(b.color, n) - part(a.color, n)) * t)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase(),
    )
    return `#${mixed.slice(0, 3).join('')}${mixed[3] === 'FF' ? '' : mixed[3]}`
  }
  const inside = sorted.filter((s) => s.pos > 0 && s.pos < 1)
  return [{ pos: 0, color: at(0) }, ...inside, { pos: 1, color: at(1) }]
}

function strokeOf(run: GlyphRun): RenderStroke | undefined {
  if (!run.outline) return undefined
  const { color, widthPx } = run.outline
  return { color, widthPx, widthPt: widthPx * 0.75, join: 'round' }
}

export interface TextArtInput {
  lines: TextLine[]
  /** The text area of the shape, without the insets, in the px of the lines */
  area: Area
  warp?: { prst: string; adj?: Record<string, number> }
  /** px to a point */
  ptPx: number
  /** The text is turned in space: about the middle of the shape that takes it along, or of its
   *  own lines. That is the box of every shape then, not the ink */
  turned?: 'shape' | 'text' | undefined
  metrics: FontMetricsProvider
}

/**
 * The text as shapes, boxes in the px of the lines; null when it cannot be had as outlines (a
 * script that needs shaping, a picture, a letter no font has).
 */
export function textArt({
  lines,
  area,
  warp,
  turned,
  ptPx,
  metrics,
}: TextArtInput): ShapeRenderNode[] | null {
  const pieces: Piece[] = []
  for (const [line, { runs }] of lines.entries())
    for (const run of runs) {
      if (!run.text && !run.image) continue
      const letters = lettersOf(run, metrics)
      if (!letters) return null
      pieces.push({ run, line, letters: withBars(run, letters) })
    }
  if (!pieces.length) return null
  if (warp) {
    const curves = textWarp(warp.prst, area.w, area.h, warp.adj)
    if (!curves) return null
    if (curves.along) setAlong(pieces, lines, curves, area)
    else warpBetween(pieces, lines, curves, area)
  } else
    for (const piece of pieces)
      piece.letters = piece.letters.map((l) => ({
        ...l,
        contours: mapContours(l.contours, ([x, y]) => [x + l.x, y + l.baseline]),
      }))
  // A warped text is one shape; without a warp every line is one
  const units = new Map<number, Map<string, { run: GlyphRun; contours: Contour[] }>>()
  for (const { run, line, letters } of pieces) {
    const unit = warp ? 0 : line
    let looks = units.get(unit)
    if (!looks) units.set(unit, (looks = new Map()))
    const { color, gradient, outline, shadow, innerShadow, glow, reflection } = run
    const g = gradient && { ...gradient, box: undefined }
    const key = JSON.stringify([color, g, outline, shadow, innerShadow, glow, reflection])
    let look = looks.get(key)
    if (!look) looks.set(key, (look = { run, contours: [] }))
    for (const letter of letters) look.contours.push(...letter.contours)
  }
  const space = turned && (turned === 'text' && !warp ? blockOf(lines) : boundsOfArea(area))
  const nodes: ShapeRenderNode[] = []
  for (const [unit, looks] of units) {
    let box = EMPTY
    for (const { contours } of looks.values()) box = boundsOf(contours, box)
    if (!(box.x1 > box.x0) || !(box.y1 > box.y0)) continue
    if (space) box = space
    let n = 0
    for (const { run, contours } of looks.values()) {
      if (!contours.length) continue
      const stroke = strokeOf(run)
      const line = warp || turned ? undefined : lines[unit]!
      // the gap under a line goes by the size of its letters: it is as stated at 18 pt or so
      const size = Math.max(...(line?.runs ?? []).map((r) => r.fontSizePx)) / ptPx
      const reflection = run.reflection && {
        ...run.reflection,
        distPx: run.reflection.distPx * (line ? size / REFLECTED_AS_STATED : 1),
      }
      const ink = { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 }
      const base = line && {
        x: line.runs[0]!.x - box.x0,
        y: line.top - box.y0,
        w: Math.max(...line.runs.map((r) => r.x + r.widthPx)) - line.runs[0]!.x,
        h: line.height,
        stand: baselineOf(line) - box.y0,
      }
      const shadow = run.innerShadow ?? run.shadow
      nodes.push({
        id: `text_${unit}_${n++}`,
        type: 'shape',
        sourceId: '',
        box: {
          x: box.x0,
          y: box.y0,
          w: box.x1 - box.x0,
          h: box.y1 - box.y0,
          centerX: (box.x0 + box.x1) / 2,
          centerY: (box.y0 + box.y1) / 2,
          rotationDeg: 0,
          flipH: false,
          flipV: false,
        },
        fill: warp ? fillOf(run) : refitted(fillOf(run), run, ink),
        ...(base && base.h > 0 ? { base } : {}),
        pathData: pathOf(contours, box.x0, box.y0),
        fillRule: 'nonzero',
        ...(stroke ? { stroke } : {}),
        ...(shadow ? { shadow } : {}),
        ...(run.glow ? { glow: run.glow } : {}),
        ...(reflection ? { reflection } : {}),
      })
    }
  }
  return nodes.length ? nodes : null
}

/** A warp as a small drawing: the strip it makes of a line of text, or the path letters stand on. */
export function warpSketch(name: string, w: number, h: number): string {
  const warp = textWarp(name, w, h)
  if (!warp) return ''
  const STEPS = 24
  const at = (x: number, y: number) => `${num(x)} ${num(y)}`
  const run = (t: Track, back = false) =>
    Array.from({ length: STEPS + 1 }, (_, i) => t.at((back ? STEPS - i : i) / STEPS)).map((p) =>
      at(p.x, p.y),
    )
  const tracks = warp.paths.map(track)
  if (warp.along)
    return tracks
      .map((t) => {
        const ticks = Array.from({ length: 9 }, (_, i) => {
          const { x, y, dx, dy } = t.at((i + 0.5) / 9)
          return `M ${at(x, y)} L ${at(x + dy * 4, y - dx * 4)}`
        })
        return [`M ${run(t).join(' L ')}`, ...ticks].join(' ')
      })
      .join(' ')
  return tracks
    .flatMap((top, i) => {
      const bottom = tracks[i + 1]
      if (i % 2 || !bottom) return []
      const bars = [1, 2, 3, 4].map((n) => {
        const [a, b] = [top.at(n / 5), bottom.at(n / 5)]
        return `M ${at(a.x, a.y)} L ${at(b.x, b.y)}`
      })
      return [`M ${[...run(top), ...run(bottom, true)].join(' L ')} Z`, ...bars]
    })
    .join(' ')
}
