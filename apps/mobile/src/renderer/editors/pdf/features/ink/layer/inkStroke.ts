// One stroke of the mobile pens and the hand highlighter (spec S4 "dots", S5, S6), without the
// DOM: the samples as they come, the smoothed line the person sees, and what the stroke becomes
// in the save request.
//
// Units: samples are page view units at 100% (CSS pixels divided by the zoom), like the PC ink
// layer. The smoother is tuned in CSS pixels (`unitsPerPx` = 1 / zoom); the shape recognizer's
// reference unit is the PDF point at 100%, which is the view unit. Everything is mapped to PDF
// user space through the page geometry at the end, rotation and /UserUnit included.
//
// Performance (spec S5): the sample arrays only grow by `push` while the pen moves; nothing
// copies every point of the stroke on each pointer move.
import {
  InkSmoother,
  isInkEngineReady,
  recognizeShape,
  simplifyStroke,
  smoothStroke,
  straightLine,
  strokeOutline,
  type RecognizedShape,
  type SmoothingStrength,
} from '@genoffice/ink-engine'
import { viewToPdf, type PageGeom } from '../../../../../../../../pdf/src/renderer/annotations'
import { reportsPressure } from '../../../../../../../../pdf/src/renderer/ink/ink-stroke'
import {
  isVaryingPen,
  type DrawingInput,
  type InkTool,
} from '../../../../../../../../pdf/src/shared/ipc'
import type { Rgb } from '../../draw/drawGeometry'

export type InkDrawing = Extract<DrawingInput, { kind: 'ink' }>

/** How long the pen rests at the end of a stroke before it snaps to a shape or a straight line (spec S19). */
export const INK_HOLD_MS = 500

/** How far (CSS px) the resting pen may still wander: a fingertip or a tablet pen jitters a little. */
export const INK_HOLD_TOLERANCE_PX = 4

/** A rectangle or ellipse turned less than this from the page axes is drawn as a plain box. */
const AXIS_SNAP_DEG = 4

/** Segments of a turned ellipse written as one pen path (spec S13: Ink, ballpoint). */
const TURNED_ELLIPSE_STEPS = 64

/** One pointer sample: view units at 100%, time in ms, pressure 0–1. */
export interface InkSample {
  readonly x: number
  readonly y: number
  readonly t: number
  readonly p: number
}

/** The pen a stroke is written with. */
export interface InkPenStyle {
  readonly tool: InkTool
  readonly color: Rgb
  /** Base width, PDF points. */
  readonly width: number
}

/** Hand speeds (CSS px per ms) a brush answers to, and the way (px) it takes to follow a change. */
const BRUSH_SPEED = 0.7
const BRUSH_EASE_PX = 12

/**
 * What a brush is pressed with by a finger or a pen that reports no pressure: a slow hand presses
 * hard, a quick one lightly. One pressure for each sample of `samples` ([x, y, t, p, …] in units
 * of which one is `scale` CSS px), easing from one speed to the next.
 */
export function pressureFromSpeed(samples: ArrayLike<number>, scale = 1): number[] {
  const out: number[] = []
  let eased = NaN
  for (let i = 0; i + 3 < samples.length; i += 4) {
    if (i > 0) {
      const way =
        Math.hypot(samples[i]! - samples[i - 4]!, samples[i + 1]! - samples[i - 3]!) * scale
      const time = samples[i + 2]! - samples[i - 2]!
      if (time > 0) {
        const pressed = 0.2 + 0.65 * Math.exp(-way / time / BRUSH_SPEED)
        eased = Number.isNaN(eased)
          ? pressed
          : eased + (pressed - eased) * (1 - Math.exp(-way / BRUSH_EASE_PX))
      }
    }
    out.push(eased)
  }
  // what came before the first known speed has that one
  const known = out.find((p) => !Number.isNaN(p)) ?? 0.5
  return out.map((p) => (Number.isNaN(p) ? known : p))
}

/** `xyp` with points put in where it goes farther than `step` at once, on the line between. */
function closer(xyp: readonly number[], step: number): number[] {
  const out = xyp.slice(0, 3)
  for (let i = 3; i + 2 < xyp.length; i += 3) {
    const from = xyp.slice(i - 3, i)
    const to = xyp.slice(i, i + 3)
    const parts = Math.ceil(Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!) / step)
    for (let k = 1; k < parts; k++)
      for (let j = 0; j < 3; j++) out.push(from[j]! + ((to[j]! - from[j]!) * k) / parts)
    out.push(...to)
  }
  return out
}

/**
 * The stroke being written: raw samples in, the smoothed line out. `smoother` is the layer's
 * reusable engine smoother (null when the engine is not loaded yet: the raw samples are kept and
 * smoothed when the stroke ends).
 */
export class InkStrokeSession {
  /** Smoothed samples [x, y, t, p, …] in view units; `finish` may change the last ones. */
  readonly smoothed: number[] = []
  /** Raw samples [x, y, t, p, …] as they came, append-only. */
  readonly raw: number[] = []
  /** Every pressure the input reported (to tell real pressure from a constant). */
  private readonly pressures: number[] = []
  private lastT = -Infinity
  private ended = false

  constructor(
    readonly pointerType: string,
    readonly style: InkPenStyle,
    private readonly smoother: InkSmoother | null,
    first: InkSample,
    /** CSS pixels per view unit (the zoom), for the speed of the hand. */
    private readonly scale = 1,
  ) {
    this.add(first, 'begin')
  }

  /** A later sample (coalesced moves included). */
  extend(sample: InkSample): void {
    this.add(sample, 'extend')
  }

  /** The last sample (the last one again when null): the smoother ends the line right there. */
  finish(sample: InkSample | null): void {
    if (this.ended) return
    this.add(sample ?? this.last(), 'finish')
    this.ended = true
  }

  /** Where the pen is heading (screen only, never saved). */
  predicted(): ArrayLike<number> {
    if (!this.smoother || this.ended) return []
    try {
      return this.smoother.predict()
    } catch {
      return []
    }
  }

  /**
   * The pressures of the line mean something: the input reported real ones (a pen with pressure:
   * the fountain pen follows it), or the brush was given some by the speed of the hand.
   */
  usesPressure(): boolean {
    return this.style.tool === 'brush' || this.reported()
  }

  private reported(): boolean {
    return reportsPressure(this.pointerType, this.pressures)
  }

  /** [x, y, t, p, …] as [x, y, pressure, …]. */
  private pressed(samples: ArrayLike<number>): number[] {
    const bySpeed =
      this.style.tool === 'brush' && !this.reported()
        ? pressureFromSpeed(samples, this.scale)
        : null
    const out: number[] = []
    for (let i = 0; i + 3 < samples.length; i += 4)
      out.push(samples[i]!, samples[i + 1]!, bySpeed ? bySpeed[i >> 2]! : samples[i + 3]!)
    return out
  }

  /** The line as drawn so far: [x, y, pressure, …] view units, the prediction appended when asked. */
  xyp(withPrediction = false): number[] {
    const source = this.smoother && this.smoothed.length > 0 ? this.smoothed : this.raw
    const ahead = withPrediction ? this.predicted() : []
    return this.pressed(ahead.length > 0 ? [...source, ...Array.from(ahead)] : source)
  }

  /** The line as drawn so far: [x, y, …] view units. */
  xy(): number[] {
    const source = this.smoother && this.smoothed.length > 0 ? this.smoothed : this.raw
    const out: number[] = []
    for (let i = 0; i + 1 < source.length; i += 4) out.push(source[i]!, source[i + 1]!)
    return out
  }

  /**
   * The pen's path as it came: [x, y, …] view units. Shapes are recognized from it, since the
   * smoothed line trails a pen that rests (no new samples arrive to catch up with).
   */
  rawXy(): number[] {
    const out: number[] = []
    for (let i = 0; i + 1 < this.raw.length; i += 4) out.push(this.raw[i]!, this.raw[i + 1]!)
    return out
  }

  /** The last raw sample. */
  last(): InkSample {
    const n = this.raw.length
    return { x: this.raw[n - 4]!, y: this.raw[n - 3]!, t: this.raw[n - 2]!, p: this.raw[n - 1]! }
  }

  /** The finished stroke's points [x, y, pressure, …] (smoothed now when the engine came late). */
  finalXyp(strength: SmoothingStrength, scale: number): number[] {
    if (this.smoother || this.raw.length <= 8 || !isInkEngineReady()) return this.xyp()
    const line = smoothStroke(this.raw, strength, 1 / Math.max(scale, 0.01))
    return line.length >= 4 ? this.pressed(line) : this.xyp()
  }

  private add(sample: InkSample, step: 'begin' | 'extend' | 'finish'): void {
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) return
    // the smoother wants time to move forward; a webview may stamp several samples alike
    const t = Number.isFinite(sample.t) ? Math.max(sample.t, this.lastT) : this.lastT + 1
    this.lastT = t
    const p = Number.isFinite(sample.p) ? sample.p : 0.5
    this.raw.push(sample.x, sample.y, t, p)
    this.pressures.push(p)
    if (!this.smoother) return
    try {
      let fresh: Float64Array
      if (step === 'finish') {
        const end = this.smoother.finish(sample.x, sample.y, t, p)
        this.smoothed.length -= end.replaced * 4
        fresh = end.samples
      } else fresh = this.smoother[step](sample.x, sample.y, t, p)
      for (let i = 0; i < fresh.length; i++) this.smoothed.push(fresh[i]!)
    } catch {
      // a sample the smoother refuses: the raw one is kept
    }
  }
}

/** A view-space point list [x, y, …] mapped to PDF user space. */
function toPdfPath(geom: PageGeom, xy: ArrayLike<number>): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const [x, y] = viewToPdf(geom, xy[i]!, xy[i + 1]!)
    out.push(x, y)
  }
  return out
}

export interface WrittenInkRequest {
  readonly style: InkPenStyle
  /** The stroke's points [x, y, pressure, …], view units. */
  readonly xyp: readonly number[]
  readonly geom: PageGeom
  /** The pressures count (`InkStrokeSession.usesPressure`; the fountain pen and the brush). */
  readonly usePressure: boolean
  /** Write one straight line from the stroke's start to its end (the hand highlighter). */
  readonly straight?: boolean
}

/**
 * The save request's new-format ink for one finished stroke (spec S13): the centre line, and for
 * the fountain pen and the brush the width at each point and the filled outline. A tap keeps its one point
 * (spec S4 "dots"); the save writes it as a dot. Null only when there is no point at all.
 */
export function writtenInk(r: WrittenInkRequest): InkDrawing | null {
  let xyp: number[] = []
  for (let i = 0; i + 2 < r.xyp.length; i += 3) {
    const [x, y, p] = [r.xyp[i]!, r.xyp[i + 1]!, r.xyp[i + 2]!]
    if (Number.isFinite(x) && Number.isFinite(y)) xyp.push(x, y, Number.isFinite(p) ? p : 0.5)
  }
  if (xyp.length < 3 || !(r.style.width > 0)) return null
  const { tool, color, width } = r.style
  const unit = r.geom.userUnit ?? 1
  const pen = { width: width * unit, tool, usePressure: r.usePressure }
  if (r.straight && xyp.length >= 6) {
    const xy: number[] = []
    for (let i = 0; i < xyp.length; i += 3) xy.push(xyp[i]!, xyp[i + 1]!)
    const line = straightLine(xy)
    if (line) xyp = [line[0], line[1], 0.5, line[2], line[3], 0.5]
  } else {
    // a brush runs thin over its last few widths: a quick flick has too few points to show it
    if (tool === 'brush') xyp = closer(xyp, pen.width)
    if (xyp.length > 6) xyp = simplifyStroke(xyp, pen)
  }
  const xy: number[] = []
  for (let i = 0; i < xyp.length; i += 3) xy.push(xyp[i]!, xyp[i + 1]!)
  const drawing: InkDrawing = {
    kind: 'ink',
    pageIndex: 0,
    color: [color[0], color[1], color[2]],
    width,
    paths: [toPdfPath(r.geom, xy)],
    tool,
  }
  if (isVaryingPen(tool)) {
    // the outline is built where the stroke was drawn and mapped point by point (rotation kept)
    const { polygon, widths } = strokeOutline(xyp, pen)
    drawing.widths = [Array.from(widths, (w) => w / unit)]
    drawing.outlines = [toPdfPath(r.geom, polygon)]
  }
  return drawing
}

// ── shape snap (spec S5) ─────────────────────────────────────────────────────

/** The turn of `deg` from the nearest page axis, 0–45 degrees. */
const offAxis = (deg: number): number => {
  const m = ((deg % 90) + 90) % 90
  return Math.min(m, 90 - m)
}

const nearAxis = (deg: number): boolean => offAxis(deg) < AXIS_SNAP_DEG

/** Whether the shape is turned by about 90 degrees (its width runs along the page's height). */
const quarterTurned = (deg: number): boolean => {
  const m = ((deg % 180) + 180) % 180
  return Math.abs(m - 90) < 45
}

function box(geom: PageGeom, cx: number, cy: number, hw: number, hh: number) {
  const [ax, ay] = viewToPdf(geom, cx - hw, cy - hh)
  const [bx, by] = viewToPdf(geom, cx + hw, cy + hh)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)] as [
    number,
    number,
    number,
    number,
  ]
}

/**
 * The clean drawing a recognized shape becomes (spec S13 "shapes"): a line or an arrow, a box
 * (Square) or a turned box (Polygon), an ellipse (Circle) or a turned ellipse (one ballpoint Ink
 * path), a triangle (Polygon). Shape coordinates are view units.
 */
export function shapeDrawing(
  shape: RecognizedShape,
  geom: PageGeom,
  style: Pick<InkPenStyle, 'color' | 'width'>,
): DrawingInput {
  const base = { pageIndex: 0, color: [...style.color] as Rgb, width: style.width }
  const pdf = (p: readonly [number, number]) => viewToPdf(geom, p[0], p[1])
  switch (shape.kind) {
    case 'line':
    case 'arrow':
      // the PC layer builds lines and arrows with the measure tool's empty label
      return {
        ...base,
        kind: shape.kind,
        from: pdf(shape.from),
        to: pdf(shape.to),
        label: '',
      } as DrawingInput
    case 'rectangle': {
      if (!nearAxis(shape.angleDeg)) {
        return { ...base, kind: 'polygon', vertices: shape.corners.map(pdf) }
      }
      const [w, h] = quarterTurned(shape.angleDeg)
        ? [shape.height, shape.width]
        : [shape.width, shape.height]
      return {
        ...base,
        kind: 'rect',
        rect: box(geom, shape.center[0], shape.center[1], w / 2, h / 2),
      }
    }
    case 'ellipse': {
      if (shape.rx === shape.ry || nearAxis(shape.angleDeg)) {
        const [rx, ry] =
          shape.rx !== shape.ry && quarterTurned(shape.angleDeg)
            ? [shape.ry, shape.rx]
            : [shape.rx, shape.ry]
        return {
          ...base,
          kind: 'ellipse',
          rect: box(geom, shape.center[0], shape.center[1], rx, ry),
        }
      }
      const a = (shape.angleDeg * Math.PI) / 180
      const path: number[] = []
      for (let i = 0; i <= TURNED_ELLIPSE_STEPS; i++) {
        const s = (i / TURNED_ELLIPSE_STEPS) * Math.PI * 2
        const ex = shape.rx * Math.cos(s)
        const ey = shape.ry * Math.sin(s)
        const [x, y] = viewToPdf(
          geom,
          shape.center[0] + ex * Math.cos(a) - ey * Math.sin(a),
          shape.center[1] + ex * Math.sin(a) + ey * Math.cos(a),
        )
        path.push(x, y)
      }
      return { ...base, kind: 'ink', paths: [path], tool: 'ballpoint' }
    }
    case 'triangle':
      return { ...base, kind: 'polygon', vertices: shape.corners.map(pdf) }
  }
}

/** The shape a pen stroke held still at its end becomes, or null to keep the stroke (spec S5). */
export function snapStroke(
  xy: readonly number[],
  geom: PageGeom,
  style: Pick<InkPenStyle, 'color' | 'width'>,
): DrawingInput | null {
  if (xy.length < 6 || !isInkEngineReady()) return null
  const shape = recognizeShape(xy, { includeLine: true, unitScale: 1 })
  return shape ? shapeDrawing(shape, geom, style) : null
}
