/**
 * Thin Konva adapter — converts pptx-render's RenderTree (pure data) into primitives Konva can draw.
 *
 * All fidelity logic lives in pptx-render (coordinates/metrics/line breaking); this layer only
 * does mechanical "data → Konva attributes" mapping with no layout decisions. Rendering
 * correctness is therefore guaranteed by pptx-render unit tests, and this layer is thin enough
 * to need almost no testing.
 */
import type Konva from 'konva'
import type {
  DrawnLine,
  RenderGlow,
  RenderNode,
  RenderFill,
  RenderStroke,
  RenderShadow,
  RenderTextLayout,
  ShapeRenderNode,
  PictureRenderNode,
  GlyphRun,
} from '@genoffice/pptx-render'
import { glowSpread, graphemes, patternGrid, shadowSigma } from '@genoffice/pptx-render'
import { classifyCjkScript } from '../shared/cjk-script'
import { parseSvgPath } from './edit-points'

/**
 * Konva container props for a placed box: rotation and flip pivot on the box CENTER
 * (OOXML semantics — a:xfrm off is the unrotated top-left, rot/flip apply about the center).
 * The node's reported position is the box center; model x/y = position − w/2, h/2.
 */
export function boxPivotProps(box: {
  x: number
  y: number
  w: number
  h: number
  rotationDeg: number
  flipH?: boolean
  flipV?: boolean
}) {
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    offsetX: box.w / 2,
    offsetY: box.h / 2,
    rotation: box.rotationDeg,
    scaleX: box.flipH ? -1 : 1,
    scaleY: box.flipV ? -1 : 1,
  }
}

/** Konva fill attributes (for Rect/Path/Text). */
export interface KonvaFillProps {
  fill?: string
  fillLinearGradientStartPoint?: { x: number; y: number }
  fillLinearGradientEndPoint?: { x: number; y: number }
  fillLinearGradientColorStops?: Array<number | string>
  fillRadialGradientStartPoint?: { x: number; y: number }
  fillRadialGradientEndPoint?: { x: number; y: number }
  fillRadialGradientStartRadius?: number
  fillRadialGradientEndRadius?: number
  fillRadialGradientColorStops?: Array<number | string>
  fillPatternImage?: HTMLImageElement
  fillPatternRepeat?: string
  fillPatternScaleX?: number
  fillPatternScaleY?: number
  fillPatternX?: number
  fillPatternY?: number
  /** Translucent picture fill (alphaModFix) */
  opacity?: number
}

/**
 * Shift fill coordinates for Konva shapes whose local origin is the CENTER (Ellipse):
 * fillToKonva computes gradient points / pattern anchors in box-local top-left space,
 * so centered shapes would otherwise show the pattern wrapping around the middle and
 * only the first half of a gradient.
 */
export function centerFillProps(props: KonvaFillProps, w: number, h: number): KonvaFillProps {
  const shift = (p: { x: number; y: number }) => ({ x: p.x - w / 2, y: p.y - h / 2 })
  return {
    ...props,
    ...(props.fillLinearGradientStartPoint
      ? { fillLinearGradientStartPoint: shift(props.fillLinearGradientStartPoint) }
      : {}),
    ...(props.fillLinearGradientEndPoint
      ? { fillLinearGradientEndPoint: shift(props.fillLinearGradientEndPoint) }
      : {}),
    ...(props.fillRadialGradientStartPoint
      ? { fillRadialGradientStartPoint: shift(props.fillRadialGradientStartPoint) }
      : {}),
    ...(props.fillRadialGradientEndPoint
      ? { fillRadialGradientEndPoint: shift(props.fillRadialGradientEndPoint) }
      : {}),
    // Shift existing pattern anchors (e.g. stretch fillRect insets) rather than replacing them
    ...(props.fillPatternImage
      ? {
          fillPatternX: (props.fillPatternX ?? 0) - w / 2,
          fillPatternY: (props.fillPatternY ?? 0) - h / 2,
        }
      : {}),
  }
}

/** Collect the image dataUrl referenced by a fill (for preloading upstream). */
export function fillImageUrl(fill: RenderFill): string | undefined {
  return fill.kind === 'image' ? fill.dataUrl : undefined
}

// ── Gradient ramps ───────────────────────────────────────────────────────────
// How PowerPoint for Windows mixes the colors between two stops (measured in its slide show and on
// exported pictures). A ramp of two colors, from one end to the other or there and back, mixes them as
// light, gamma 2.2, along a bell curve. Any other goes straight in sRGB, and the alpha always does:
// that is what a canvas gradient does between two stops by itself.
const RAMP_STEPS = 16
const GAMMA = 2.2
/** How much of the second color there is at each step: the normal distribution from -2 to 2 sigma. */
const BELL = (() => {
  const density = (step: number) => Math.exp(-(((4 * step) / RAMP_STEPS - 2) ** 2) / 2)
  const sums = [0]
  for (let i = 1; i <= RAMP_STEPS; i++)
    sums.push(sums[i - 1]! + density(i - 1) + 4 * density(i - 0.5) + density(i))
  return sums.map((sum) => sum / sums[RAMP_STEPS]!)
})()

function parseStopColor(c: string): [number, number, number, number] | null {
  const n = normalizeColor(c)
  const hex = /^#([0-9A-Fa-f]{6})$/.exec(n)
  if (hex) {
    const h = hex[1]!
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
      1,
    ]
  }
  const rgba = /^rgba\((\d+),(\d+),(\d+),([0-9.]+)\)$/.exec(n)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])]
  return null
}

/** Whether the ramp has two colors and uses all of its length for them. */
function hasTwoColors(stops: Array<{ pos: number; color: string }>): boolean {
  const [first, last] = [stops[0], stops[stops.length - 1]]
  if (!first || !last || first.pos > 1e-4 || last.pos < 1 - 1e-4) return false
  if (stops.length !== 3) return stops.length === 2
  const [a, b] = [parseStopColor(first.color), parseStopColor(last.color)]
  return !!a && !!b && [0, 1, 2].every((k) => a[k] === b[k])
}

/** Konva colorStops of a ramp: its stops, and steps between them where the colors do not go straight. */
export function linearRampStops(
  stops: Array<{ pos: number; color: string }>,
): Array<number | string> {
  const sorted = [...stops].sort((a, b) => a.pos - b.pos)
  const bell = hasTwoColors(sorted)
  return sorted.flatMap((stop, i) => {
    const out: Array<number | string> = [stop.pos, normalizeColor(stop.color)]
    const next = sorted[i + 1]
    const from = parseStopColor(stop.color)
    const to = next && parseStopColor(next.color)
    if (!bell || !next || !from || !to || next.color === stop.color) return out
    for (let step = 1; step < RAMP_STEPS; step++) {
      const [t, share] = [step / RAMP_STEPS, BELL[step]!]
      const mixed = [0, 1, 2].map((k) => {
        const light = (1 - share) * from[k]! ** GAMMA + share * to[k]! ** GAMMA
        return Math.round(light ** (1 / GAMMA))
      })
      const alpha = from[3] + (to[3] - from[3]) * t
      out.push(
        stop.pos + (next.pos - stop.pos) * t,
        alpha >= 1 ? `rgb(${mixed.join()})` : `rgba(${mixed.join()},${alpha.toFixed(3)})`,
      )
    }
    return out
  })
}

/**
 * Unit direction of an a:lin gradient. scaled="1" declares the angle in a square
 * fill box that stretches with the shape, so the rendered direction is the angle
 * unsquashed by the aspect ratio: tanθ' = tanθ × (w/h). Measured on prod_048's
 * 45°-scaled full-width band: the ramp midline runs top-left → bottom-right through
 * the near-vertical direction (h·cosθ, w·sinθ), pixel-matching PowerPoint's export;
 * the untransformed 45° (and the diagonal direction (w·cosθ, h·sinθ)) both miss it.
 */
export function linearGradientDirection(
  angleDeg: number,
  scaled: boolean | undefined,
  w: number,
  h: number,
): [number, number] {
  const rad = (angleDeg * Math.PI) / 180
  if (!scaled) return [Math.cos(rad), Math.sin(rad)]
  const vx = h * Math.cos(rad)
  const vy = w * Math.sin(rad)
  const n = Math.hypot(vx, vy) || 1
  return [vx / n, vy / n]
}

/** Cached shape-sized pattern canvases for rect/shape path gradients. */
const pathGradCache = new Map<string, HTMLCanvasElement>()

/**
 * rect/shape path gradient, rendered per pixel through a 256-entry ramp LUT (band/ring
 * painting shows AA seams; the metric below is C1-discontinuous on the diagonals,
 * which per-pixel sampling reproduces exactly like PowerPoint).
 * t = max(|dx|/ex, |dy|/ey) with per-side extents to the fillToRect focus (seams run through the
 * focus diagonals; iso-lines converge on the focus point). With an `outline` (SVG path data, px) it is
 * how far that has to shrink about the focus to reach the point.
 */
export function pathGradientCanvas(
  stops: Array<{ pos: number; color: string }>,
  w: number,
  h: number,
  cx01: number,
  cy01: number,
  outline?: string,
): HTMLCanvasElement | null {
  const cw = Math.max(1, Math.ceil(w))
  const ch = Math.max(1, Math.ceil(h))
  const key = `${outline ?? 'rect'}:${cw}x${ch}:${cx01}:${cy01}:${stops.map((s) => `${s.pos},${s.color}`).join(';')}`
  const hit = pathGradCache.get(key)
  if (hit) return hit

  // 1x256 strip of the ramp, painted by a canvas gradient
  const strip = document.createElement('canvas')
  strip.width = 256
  strip.height = 1
  const sctx = strip.getContext('2d', { willReadFrequently: true })
  const cv = document.createElement('canvas')
  cv.width = cw
  cv.height = ch
  const ctx = cv.getContext('2d')
  if (!sctx || !ctx) return null
  const lg = sctx.createLinearGradient(0, 0, 256, 0)
  const ramp = linearRampStops(stops)
  for (let i = 0; i < ramp.length; i += 2)
    lg.addColorStop(Math.max(0, Math.min(1, ramp[i] as number)), ramp[i + 1] as string)
  sctx.fillStyle = lg
  sctx.fillRect(0, 0, 256, 1)
  const px = sctx.getImageData(0, 0, 256, 1).data

  const cx = cx01 * cw
  const cy = cy01 * ch
  if (outline) {
    // the outline over itself, ever smaller, in the gray that says how small
    const path = new Path2D(outline)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cw, ch)
    for (let gray = 255; gray >= 0; gray--) {
      const k = (gray + 1) / 256
      ctx.setTransform(k, 0, 0, k, cx * (1 - k), cy * (1 - k))
      ctx.fillStyle = `rgb(${gray},${gray},${gray})`
      ctx.fill(path)
    }
    ctx.resetTransform()
  }
  const img = outline ? ctx.getImageData(0, 0, cw, ch) : ctx.createImageData(cw, ch)
  const d = img.data
  const at = (x: number, y: number): number => {
    const ex = x + 0.5 < cx ? cx : cw - cx
    const ey = y + 0.5 < cy ? cy : ch - cy
    const tx = ex > 0 ? Math.abs(x + 0.5 - cx) / ex : 1
    const ty = ey > 0 ? Math.abs(y + 0.5 - cy) / ey : 1
    return Math.min(255, Math.round(Math.max(tx, ty) * 255))
  }
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const o = (y * cw + x) * 4
      const j = (outline ? d[o]! : at(x, y)) * 4
      d[o] = px[j]!
      d[o + 1] = px[j + 1]!
      d[o + 2] = px[j + 2]!
      d[o + 3] = px[j + 3]!
    }
  }
  ctx.putImageData(img, 0, 0)
  if (pathGradCache.size > 64) pathGradCache.delete(pathGradCache.keys().next().value!)
  pathGradCache.set(key, cv)
  return cv
}

/**
 * circle path gradient: the 100% ring goes through the corners of the tile rect (shape bounds grown by
 * negative tileRect insets), and the ramp runs to it from the fillToRect focus (shape fractions) in
 * whatever direction, so every corner has the pos-1 color wherever the focus is (measured on PowerPoint
 * for Windows). Google Slides' corner radials (fillToRect r=b=100% + tileRect l=t=-100%) have the
 * focus in the middle of the tile.
 */
export function radialCircleGeometry(
  w: number,
  h: number,
  center?: { x: number; y: number },
  tileRect?: { l: number; t: number; r: number; b: number },
): { fx: number; fy: number; cx: number; cy: number; r: number } {
  const x0 = Math.min(0, (tileRect?.l ?? 0) * w)
  const y0 = Math.min(0, (tileRect?.t ?? 0) * h)
  const x1 = Math.max(w, w - (tileRect?.r ?? 0) * w)
  const y1 = Math.max(h, h - (tileRect?.b ?? 0) * h)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const r = Math.hypot(x1 - x0, y1 - y0) / 2
  const dx = (center?.x ?? 0.5) * w - cx
  const dy = (center?.y ?? 0.5) * h - cy
  // a corner is on the ring itself, where a canvas and an SVG gradient go different ways
  const inside = Math.min(1, (0.999 * r) / (Math.hypot(dx, dy) || 1))
  return { fx: cx + dx * inside, fy: cy + dy * inside, cx, cy, r }
}

export const isPattern = (fill: RenderFill | undefined): boolean => fill?.kind === 'pattern'

export function fillToKonva(
  fill: RenderFill,
  w: number,
  h: number,
  images?: Map<string, HTMLImageElement>,
  // What a path="shape" gradient follows (gradient-outline.ts): the box when left out
  outline?: string | null,
  /** How large the canvas draws the box: under 1 in thumbnails and small previews */
  shown = 1,
): KonvaFillProps {
  switch (fill.kind) {
    case 'solid':
      return { fill: normalizeColor(fill.color) }
    case 'pattern': {
      const { image, perPx } = patternSheet(fill, w, h, shown)
      return {
        fillPatternImage: image as unknown as HTMLImageElement,
        fillPatternRepeat: 'no-repeat',
        fillPatternScaleX: 1 / perPx,
        fillPatternScaleY: 1 / perPx,
      }
    }
    case 'gradient': {
      if (fill.radial) {
        // rect / shape: concentric bands toward the focus point
        if (fill.path === 'rect' || (fill.path === 'shape' && outline !== null)) {
          const cv = pathGradientCanvas(
            fill.stops,
            w,
            h,
            fill.center?.x ?? 0.5,
            fill.center?.y ?? 0.5,
            (fill.path === 'shape' && outline) || undefined,
          )
          if (cv)
            return {
              fillPatternImage: cv as unknown as HTMLImageElement,
              fillPatternRepeat: 'no-repeat',
            }
        }
        const { fx, fy, cx, cy, r } = radialCircleGeometry(w, h, fill.center, fill.tileRect)
        return {
          fillRadialGradientStartPoint: { x: fx, y: fy },
          fillRadialGradientEndPoint: { x: cx, y: cy },
          fillRadialGradientStartRadius: 0,
          fillRadialGradientEndRadius: r,
          fillRadialGradientColorStops: linearRampStops(fill.stops),
        }
      }
      const [dx, dy] = linearGradientDirection(fill.angleDeg, fill.scaled, w, h)
      // Gradient vector length = the box's projection onto the gradient direction,
      // so the ramp spans exactly the shape (PowerPoint semantics for a:lin)
      const cx = w / 2
      const cy = h / 2
      const len = Math.abs(dx) * w + Math.abs(dy) * h
      return {
        fillLinearGradientStartPoint: { x: cx - (dx * len) / 2, y: cy - (dy * len) / 2 },
        fillLinearGradientEndPoint: { x: cx + (dx * len) / 2, y: cy + (dy * len) / 2 },
        fillLinearGradientColorStops: linearRampStops(fill.stops),
      }
    }
    case 'image': {
      const img = fill.dataUrl ? images?.get(fill.dataUrl) : undefined
      if (img) {
        // Konva accepts any CanvasImageSource at runtime; its typings only admit HTMLImageElement
        const src = processedImage(img, fill.dataUrl ?? '', fill) as HTMLImageElement
        // recolored variants must not share cache slots with the raw image
        const srcKey = processedImageKey(fill.dataUrl ?? '', fill)
        if (fill.mode === 'tile') {
          // PowerPoint tiles at the image's 144dpi natural size x sx/sy, anchored per algn
          // plus tx/ty offsets. Pre-composited into a shape-sized canvas: Konva pattern
          // transforms (scale/offset with repeat) hit the same Skia pixelRatio bug as
          // no-repeat tiles (#612), so only the pre-padded canvas + no-repeat combo is safe.
          const t = fill.tile
          if (t) {
            // 1:1 shape-sized canvas with no pattern transform at all — any pattern
            // scale/offset (even ~1.0) trips the Skia pixelRatio bug (#612)
            const tileCv = anchoredTileCanvas(src, srcKey, w, h, t)
            return {
              fillPatternImage: tileCv as HTMLImageElement,
              fillPatternRepeat: 'no-repeat',
              ...(fill.alpha != null ? { opacity: fill.alpha } : {}),
            }
          }
          return {
            fillPatternImage: src,
            ...(fill.alpha != null ? { opacity: fill.alpha } : {}),
          }
        }
        // Degenerate stretch textures (≤2×2 px): PowerPoint rasterizes these as one flat
        // color (verified against its PDF export), while bilinear stretching would smear
        // a gradient across the shape.
        if (isDegenerateImage(img)) {
          return {
            fill: averageColor(src, srcKey),
            ...(fill.alpha != null ? { opacity: fill.alpha } : {}),
          }
        }
        // stretch fillRect: the image maps into an inset subrect of the shape. Composited into
        // a transparent-padded tile covering the whole shape instead of fillPatternX/no-repeat:
        // Konva's pattern transform at pixelRatio > 1 makes Skia paint the outside of a
        // no-repeat tile opaque black instead of leaving it transparent.
        const fr = fill.fillRect
        const tile = fr ? insetFillTile(src, srcKey, fr) : src
        return {
          fillPatternImage: tile as HTMLImageElement,
          fillPatternRepeat: 'no-repeat',
          fillPatternScaleX: w / (tile.width || w),
          fillPatternScaleY: h / (tile.height || h),
          // alphaModFix: fades the whole node — picture fills with a visible stroke are rare
          ...(fill.alpha != null ? { opacity: fill.alpha } : {}),
        }
      }
      return {}
    }
    case 'none':
    default:
      return {}
  }
}

export function strokeToKonva(
  stroke: RenderStroke | undefined,
  // Shape-local box for gradient strokes (the gradient vector spans the shape, like fills)
  size?: { w: number; h: number },
): {
  stroke?: string
  strokeWidth?: number
  dash?: number[]
  lineCap?: 'butt' | 'round' | 'square'
  lineJoin?: 'round' | 'bevel' | 'miter'
  strokeLinearGradientStartPoint?: { x: number; y: number }
  strokeLinearGradientEndPoint?: { x: number; y: number }
  strokeLinearGradientColorStops?: Array<number | string>
} {
  if (!stroke) return {}
  const grad = stroke.gradient
  let gradProps = {}
  if (grad && size) {
    // from edge to edge of the line, which stands out half its width on every side
    const w = size.w + stroke.widthPx
    const h = size.h + stroke.widthPx
    const [dx, dy] = linearGradientDirection(grad.angleDeg, grad.scaled, w, h)
    const cx = size.w / 2
    const cy = size.h / 2
    const len = Math.abs(dx) * w + Math.abs(dy) * h
    gradProps = {
      strokeLinearGradientStartPoint: { x: cx - (dx * len) / 2, y: cy - (dy * len) / 2 },
      strokeLinearGradientEndPoint: { x: cx + (dx * len) / 2, y: cy + (dy * len) / 2 },
      strokeLinearGradientColorStops: linearRampStops(grad.stops),
    }
  }
  return {
    stroke: normalizeColor(stroke.color),
    strokeWidth: stroke.widthPx,
    ...(stroke.dash ? { dash: stroke.dash } : {}),
    ...(stroke.cap ? { lineCap: stroke.cap } : {}),
    lineJoin: stroke.join ?? 'round',
    ...gradProps,
  }
}

type KonvaStrokeProps = ReturnType<typeof strokeToKonva>

/**
 * A line and its arrowheads as one shape. The heads lie over the end of the line: in a colour one
 * can see through that must not show, so they are drawn solid and let through together.
 */
export function headedLineProps(line: DrawnLine, stroke: KonvaStrokeProps) {
  const { path, heads } = line
  if (!heads) return { ...stroke, data: path, fillEnabled: false }
  const stops = stroke.strokeLinearGradientColorStops
  const { color, opacity } = splitAlpha(stroke.stroke ?? '#000000')
  return {
    ...stroke,
    data: `${path} ${heads}`,
    sceneFunc: (ctx: Konva.Context, shape: Konva.Shape) => {
      tracePath(ctx, path)
      ctx.strokeShape(shape)
      tracePath(ctx, heads)
      ctx.fillShape(shape)
    },
    ...(stops
      ? {
          fillPriority: 'linear-gradient' as const,
          fillLinearGradientStartPoint: stroke.strokeLinearGradientStartPoint,
          fillLinearGradientEndPoint: stroke.strokeLinearGradientEndPoint,
          fillLinearGradientColorStops: stops,
        }
      : { stroke: color, fill: color, ...(opacity != null ? { opacity } : {}) }),
  }
}

/** Follows an absolute M/L/C/Q/Z path on a canvas. */
function tracePath(ctx: Konva.Context, path: string): void {
  ctx.beginPath()
  for (const { op, pts } of parseSvgPath(path) ?? []) {
    if (op === 'M') ctx.moveTo(pts[0]!, pts[1]!)
    else if (op === 'L') ctx.lineTo(pts[0]!, pts[1]!)
    else if (op === 'Q') ctx.quadraticCurveTo(pts[0]!, pts[1]!, pts[2]!, pts[3]!)
    else if (op === 'C') ctx.bezierCurveTo(pts[0]!, pts[1]!, pts[2]!, pts[3]!, pts[4]!, pts[5]!)
    else ctx.closePath()
  }
}

/** Inner/perspective shadows can't be expressed as canvas shadow props — they draw as an offscreen overlay instead. */
export function isOverlayShadow(s: RenderShadow | undefined): boolean {
  return !!s && (!!s.inner || s.scaleX != null || s.scaleY != null || !!s.skewXDeg || !!s.skewYDeg)
}

/**
 * What casts a shape's overlay shadow: {} = the filled silhouette, outlinePx = only the
 * outline (unfilled shape), null = nothing. PowerPoint shadows what the shape paints.
 */
export function overlayShadowCaster(
  shape: Pick<ShapeRenderNode, 'fill' | 'stroke' | 'shadow'>,
): { outlinePx?: number } | null {
  if (shape.shadow?.inner || shape.fill.kind !== 'none') return {}
  return shape.stroke && shape.stroke.widthPx > 0 ? { outlinePx: shape.stroke.widthPx } : null
}

/** The path an overlay shadow traces: every stroked path for an outline, else the filled one */
export function overlayShadowPath(
  shape: Pick<ShapeRenderNode, 'pathData' | 'fillPathData' | 'strokePathData'>,
  outline: boolean,
): string | undefined {
  const stroked = [shape.pathData, shape.strokePathData].filter(Boolean).join(' ')
  return outline && stroked ? stroked : (shape.fillPathData ?? shape.pathData)
}

/** What a shape casts its overlay shadow or its glow from, in the shape's box */
export function shadowGeom(shape: ShapeRenderNode, outline: boolean): ShadowGeom {
  const { w, h } = shape.box
  const path = overlayShadowPath(shape, outline)
  if (path) return { kind: 'path', data: path, ...(shape.fillRule ? { rule: shape.fillRule } : {}) }
  if (shape.polygonPoints) return { kind: 'polygon', points: shape.polygonPoints }
  const kind = presetToShapeKind(shape.presetGeometry)
  if (kind === 'ellipse') return { kind: 'ellipse', w, h }
  const plain = kind === 'roundRect' ? Math.min(w, h) * 0.167 : 0
  return { kind: 'rect', w, h, cornerRadius: shape.cornerRadiusPx ?? plain }
}

/** Outer shadow → Konva shadow attributes; without a shadow, glow is approximated with a zero-offset shadow.
 * Overlay shadows (inner/perspective) are excluded here — see shapeShadowOverlay. */
export function shadowToKonva(
  rawShadow: RenderShadow | undefined,
  glow?: RenderGlow,
): {
  shadowColor?: string
  shadowBlur?: number
  shadowOffsetX?: number
  shadowOffsetY?: number
  shadowEnabled?: boolean
} {
  const shadow = isOverlayShadow(rawShadow) ? undefined : rawShadow
  if (!shadow && glow) {
    return {
      shadowColor: normalizeColor(glow.color),
      shadowBlur: glow.blurPx,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      shadowEnabled: true,
    }
  }
  if (!shadow) return {}
  return {
    shadowColor: normalizeColor(shadow.color),
    // a canvas shadow's gaussian is half its blur
    shadowBlur: shadowSigma(shadow.blurPx) * 2,
    shadowOffsetX: shadow.offsetX,
    shadowOffsetY: shadow.offsetY,
    shadowEnabled: true,
  }
}

// ── Overlay shadows (inner / perspective) ───────────────────────────────
// Canvas shadow props can only cast a blurred copy outward; inner shadows and the
// skewed/scaled perspective silhouettes are rendered into an offscreen canvas that
// NodeBody stacks as a Konva.Image around the geometry.

/** Shape geometry in local box px, expressible as a Path2D. */
export type ShadowGeom =
  | { kind: 'rect'; w: number; h: number; cornerRadius?: number }
  | { kind: 'ellipse'; w: number; h: number }
  | { kind: 'polygon'; points: number[] }
  | { kind: 'path'; data: string; rule?: 'nonzero' }

const ruleOf = (g: ShadowGeom): CanvasFillRule => (g.kind === 'path' && g.rule) || 'evenodd'

function geomPath2D(g: ShadowGeom): Path2D {
  const p = new Path2D()
  if (g.kind === 'rect') {
    if (g.cornerRadius) p.roundRect(0, 0, g.w, g.h, g.cornerRadius)
    else p.rect(0, 0, g.w, g.h)
  } else if (g.kind === 'ellipse') {
    p.ellipse(g.w / 2, g.h / 2, g.w / 2, g.h / 2, 0, 0, Math.PI * 2)
  } else if (g.kind === 'polygon') {
    for (let i = 0; i + 1 < g.points.length; i += 2) {
      if (i === 0) p.moveTo(g.points[0]!, g.points[1]!)
      else p.lineTo(g.points[i]!, g.points[i + 1]!)
    }
    p.closePath()
  } else {
    return new Path2D(g.data)
  }
  return p
}

export interface ShadowOverlay {
  canvas: HTMLCanvasElement
  /** Placement relative to the shape box's top-left (local px) */
  x: number
  y: number
  /** Local px covered by the canvas (draw size for the Konva.Image) */
  w: number
  h: number
  /** True = paint under the geometry (perspective silhouette); false = over it (inner shadow) */
  under: boolean
}

const shadowOverlayCache = new Map<string, ShadowOverlay | null>()

/** algn anchor → local point of the shape box the perspective transform pivots on ('b' is the OOXML default). */
export function algnPoint(algn: string | undefined, w: number, h: number): [number, number] {
  const a = algn ?? 'b'
  // 'ctr' is the middle; its letters are not sides
  if (a === 'ctr') return [w / 2, h / 2]
  const x = a.includes('l') ? 0 : a.includes('r') ? w : w / 2
  const y = a.includes('t') ? 0 : a.includes('b') ? h : h / 2
  return [x, y]
}

/**
 * Build the overlay canvas for an inner or perspective shadow.
 * Inner: clip to the geometry and fill its INVERSE (evenodd) offset by the shadow
 * distance — only the cast shadow lands inside the clip, giving a true inset shadow.
 * Perspective: the geometry silhouette filled with the shadow color, run through the
 * outerShdw sx/sy/kx/ky transform around the algn anchor and gaussian-blurred.
 * Returns null when the shadow needs no overlay or no 2D context exists (jsdom).
 */
export function shapeShadowOverlay(
  shadow: RenderShadow | undefined,
  geom: ShadowGeom,
  boxW: number,
  boxH: number,
  outlinePx?: number,
  /** what the silhouette stands on and turns about, when that is not the box */
  base?: ShapeRenderNode['base'],
): ShadowOverlay | null {
  if (!shadow || !isOverlayShadow(shadow) || boxW < 1 || boxH < 1) return null
  const key = JSON.stringify([
    shadow,
    geom,
    Math.round(boxW * 4),
    Math.round(boxH * 4),
    outlinePx,
    base,
  ])
  const hit = shadowOverlayCache.get(key)
  if (hit !== undefined) return hit
  if (shadowOverlayCache.size > 200) shadowOverlayCache.clear()
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2)
  const build = (): ShadowOverlay | null => {
    const path = geomPath2D(geom)
    if (shadow.inner) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.ceil(boxW * dpr))
      canvas.height = Math.max(1, Math.ceil(boxH * dpr))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.scale(dpr, dpr)
      ctx.clip(path, ruleOf(geom))
      // canvas shadow params live in device space (transforms don't apply to them)
      ctx.shadowColor = normalizeColor(shadow.color)
      ctx.shadowBlur = shadowSigma(shadow.blurPx) * 2 * dpr
      // it lies along the edge its direction points at: what throws it moves the other way
      ctx.shadowOffsetX = -shadow.offsetX * dpr
      ctx.shadowOffsetY = -shadow.offsetY * dpr
      const pad = shadow.blurPx + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY) + 4
      const inv = new Path2D()
      inv.rect(-pad, -pad, boxW + 2 * pad, boxH + 2 * pad)
      inv.addPath(path)
      ctx.fillStyle = '#000'
      ctx.fill(inv, 'evenodd')
      return { canvas, x: 0, y: 0, w: boxW, h: boxH, under: false }
    }
    // Perspective silhouette: generous padding for skew/flip/blur/offset overhang
    const pad =
      shadow.blurPx + Math.abs(shadow.offsetX) + Math.abs(shadow.offsetY) + Math.max(boxW, boxH)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil((boxW + 2 * pad) * dpr))
    canvas.height = Math.max(1, Math.ceil((boxH + 2 * pad) * dpr))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.scale(dpr, dpr)
    // (a filter's lengths are in canvas pixels whatever the transform)
    if (shadow.blurPx) ctx.filter = `blur(${shadowSigma(shadow.blurPx) * dpr}px)`
    const [bx, by] = algnPoint(shadow.algn, base?.w ?? boxW, base?.h ?? boxH)
    const [ax, ay] = [bx + (base?.x ?? 0), by + (base?.y ?? 0)]
    ctx.translate(pad + shadow.offsetX + ax, pad + shadow.offsetY + ay)
    ctx.transform(
      shadow.scaleX ?? 1,
      Math.tan(((shadow.skewYDeg ?? 0) * Math.PI) / 180),
      Math.tan(((shadow.skewXDeg ?? 0) * Math.PI) / 180),
      shadow.scaleY ?? 1,
      0,
      0,
    )
    ctx.translate(-ax, -ay)
    if (outlinePx) {
      ctx.strokeStyle = normalizeColor(shadow.color)
      ctx.lineWidth = outlinePx
      ctx.stroke(path)
    } else {
      ctx.fillStyle = normalizeColor(shadow.color)
      ctx.fill(path, ruleOf(geom))
    }
    return { canvas, x: -pad, y: -pad, w: boxW + 2 * pad, h: boxH + 2 * pad, under: true }
  }
  const built = build()
  shadowOverlayCache.set(key, built)
  return built
}

// Oldest first. A glow's canvas can run to megabytes and a resize asks for one per size on
// the way, so what is kept is counted in bytes.
const glowOverlayCache = new Map<string, ShadowOverlay>()
const GLOW_CACHE_BYTES = 48 * 1024 * 1024
let glowCacheBytes = 0
const overlayBytes = (ov: ShadowOverlay) => ov.canvas.width * ov.canvas.height * 4

/**
 * A shape's glow as a canvas laid under it: the geometry filled and stroked wider by the
 * glow's growth, blurred, in the glow's colour. Null where no 2D context exists (jsdom).
 */
export function shapeGlowOverlay(
  glow: RenderGlow,
  geom: ShadowGeom,
  boxW: number,
  boxH: number,
  opts: { strokePx: number; filled: boolean },
): ShadowOverlay | null {
  if (!(glow.blurPx > 0)) return null
  const ratio = globalThis.devicePixelRatio || 1
  const key = JSON.stringify([glow, geom, Math.round(boxW * 4), Math.round(boxH * 4), opts, ratio])
  const hit = glowOverlayCache.get(key)
  if (hit !== undefined) {
    glowOverlayCache.delete(key)
    glowOverlayCache.set(key, hit)
    return hit
  }
  const build = (): ShadowOverlay | null => {
    if (typeof document === 'undefined') return null
    const { growPx, sigmaPx } = glowSpread(glow.blurPx)
    const pad = Math.ceil(glow.blurPx * 1.2 + opts.strokePx / 2 + 4)
    const w = Math.max(boxW, 0) + 2 * pad
    const h = Math.max(boxH, 0) + 2 * pad
    // soft all over: device resolution adds nothing, and a long thin line stays a small canvas
    const dpr = Math.min(ratio, 2, 4096 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(w * dpr))
    canvas.height = Math.max(1, Math.ceil(h * dpr))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const path = geomPath2D(geom)
    ctx.save()
    ctx.scale(dpr, dpr)
    ctx.translate(pad, pad)
    ctx.filter = `blur(${sigmaPx * dpr}px)`
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.lineWidth = opts.strokePx + 2 * growPx
    ctx.fillStyle = '#000'
    ctx.strokeStyle = '#000'
    // one opaque silhouette: the fill and the stroke overlap, and the colour comes after
    if (opts.filled) ctx.fill(path, ruleOf(geom))
    ctx.stroke(path)
    ctx.restore()
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = normalizeColor(glow.color)
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return { canvas, x: -pad, y: -pad, w, h, under: true }
  }
  const built = build()
  if (!built) return null
  glowOverlayCache.set(key, built)
  glowCacheBytes += overlayBytes(built)
  for (const [old, ov] of glowOverlayCache) {
    if (glowCacheBytes <= GLOW_CACHE_BYTES || old === key) break
    glowOverlayCache.delete(old)
    glowCacheBytes -= overlayBytes(ov)
  }
  return built
}

const insetTileCache = new Map<string, HTMLCanvasElement>()

/** Image composited into a transparent-padded tile per <a:stretch><a:fillRect> insets (negative insets crop). */
export function insetFillTile(
  src: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  fr: { l: number; t: number; r: number; b: number },
): HTMLCanvasElement | HTMLImageElement {
  const key = `${cacheKey}|${fr.l}|${fr.t}|${fr.r}|${fr.b}`
  let c = insetTileCache.get(key)
  if (!c) {
    const rw = Math.max(1 - fr.l - fr.r, 0.01)
    const rh = Math.max(1 - fr.t - fr.b, 0.01)
    const iw = src.width || 1
    const ih = src.height || 1
    const scaleCap = Math.min(1, 2048 / (iw / rw), 2048 / (ih / rh))
    c = document.createElement('canvas')
    c.width = Math.max(1, Math.round((iw / rw) * scaleCap))
    c.height = Math.max(1, Math.round((ih / rh) * scaleCap))
    const ctx = c.getContext('2d')
    if (!ctx) return src
    ctx.drawImage(src, fr.l * c.width, fr.t * c.height, rw * c.width, rh * c.height)
    if (insetTileCache.size > 100) insetTileCache.clear()
    insetTileCache.set(key, c)
  }
  return c
}

const patternCellCache = new Map<string, HTMLCanvasElement>()
const patternSheetCache = new Map<string, PatternSheet>()
let keptPixels = 0

/** One pattern cell (8×8 dots), every dot a square of `dot` pixels. */
function patternCell(preset: string, fg: string, bg: string, dot: number): HTMLCanvasElement {
  const key = `${preset}|${fg}|${bg}|${dot}`
  let c = patternCellCache.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = 8 * dot
    c.height = 8 * dot
    const ctx = c.getContext('2d')!
    const under = normalizeColor(bg)
    const over = normalizeColor(fg)
    patternGrid(preset).forEach((row, v) =>
      row.forEach((cover, u) => {
        // the two colors share a dot, each with its own transparency
        for (const [color, share] of [
          [under, 1 - cover],
          [over, cover],
        ] as const) {
          if (!share) continue
          ctx.globalAlpha = share
          ctx.globalCompositeOperation = 'lighter'
          ctx.fillStyle = color
          ctx.fillRect(u * dot, v * dot, dot, dot)
        }
      }),
    )
    if (patternCellCache.size > 200) patternCellCache.clear()
    patternCellCache.set(key, c)
  }
  return c
}

/** A pattern over a box: a picture `perPx` times as fine as the box, which it covers. */
export interface PatternSheet {
  image: HTMLCanvasElement
  perPx: number
}

/** Beyond this many pixels a sheet gets coarser. */
const SHEET_PIXELS = 4096 * 4096
/** Beyond this many pixels in all, the sheets kept are given back. */
const KEPT_PIXELS = 3 * SHEET_PIXELS

function drawPattern(
  fill: Extract<RenderFill, { kind: 'pattern' }>,
  w: number,
  h: number,
  dot: number,
): PatternSheet {
  const dotPx = fill.cellPx / 8
  const perPx = dot / dotPx
  const image = document.createElement('canvas')
  image.width = Math.max(1, Math.ceil(w * perPx))
  image.height = Math.max(1, Math.ceil(h * perPx))
  const ctx = image.getContext('2d')!
  const [a, b, c, d, e, f] = fill.toPage ?? [1, 0, 0, 1, 0, 0]
  // the page as the sheet sees it: the way there, inverted. The start of the grid goes to a
  // whole pixel, or every dot would straddle two
  const det = a * d - b * c
  ctx.setTransform(
    d / det,
    -b / det,
    -c / det,
    a / det,
    Math.round(((c * f - d * e) / det) * perPx),
    Math.round(((b * e - a * f) / det) * perPx),
  )
  ctx.fillStyle = ctx.createPattern(patternCell(fill.preset, fill.fg, fill.bg, dot), 'repeat')!
  const xs = [0, a * w, c * h, a * w + c * h].map((x) => (x + e) * perPx)
  const ys = [0, b * w, d * h, b * w + d * h].map((y) => (y + f) * perPx)
  const x0 = Math.min(...xs) - 8
  const y0 = Math.min(...ys) - 8
  ctx.fillRect(x0, y0, Math.max(...xs) + 8 - x0, Math.max(...ys) + 8 - y0)
  return { image, perPx }
}

/**
 * The pattern as it shows in a box, its dots where the page has them (pattern-anchor.ts). Drawn
 * into a sheet of its own, with no-repeat, for the same Skia pixelRatio reason as
 * anchoredTileCanvas; two pixels to a dot, so that it stays sharp when zoomed in. `shown` is how
 * large the canvas draws the box: where the dots get smaller than a pixel they run together here,
 * and not into stripes when the canvas picks some of them.
 */
export function patternSheet(
  fill: Extract<RenderFill, { kind: 'pattern' }>,
  w: number,
  h: number,
  shown = 1,
): PatternSheet {
  const key = [fill.preset, fill.fg, fill.bg, fill.cellPx, w, h, fill.toPage, shown].join('|')
  const had = patternSheetCache.get(key)
  if (had) return had
  const dotPx = fill.cellPx / 8
  const small = dotPx * shown < 1
  const dot = small ? 1 : Math.max(2, Math.ceil(2 * dotPx))
  const pixels = (each: number) => (w * h * each * each) / (dotPx * dotPx)
  let sheet = drawPattern(fill, w, h, pixels(dot) > SHEET_PIXELS ? 1 : dot)
  if (small) {
    const perPx = Math.min(2 * shown, sheet.perPx)
    const image = document.createElement('canvas')
    image.width = Math.max(1, Math.ceil(w * perPx))
    image.height = Math.max(1, Math.ceil(h * perPx))
    const ctx = image.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.scale(perPx / sheet.perPx, perPx / sheet.perPx)
    ctx.drawImage(sheet.image, 0, 0)
    sheet = { image, perPx }
  }
  const area = sheet.image.width * sheet.image.height
  keptPixels += area
  if (keptPixels > KEPT_PIXELS) {
    patternSheetCache.clear()
    keptPixels = area
  }
  patternSheetCache.set(key, sheet)
  return sheet
}

const anchoredTileCache = new Map<string, HTMLCanvasElement>()

/**
 * Compose an a:tile grid into a canvas covering the shape: tiles at the image's 144dpi
 * natural size x sx/sy (the caller bakes the dpi into t.scaleX/Y), anchored per algn
 * (tl..br) with tx/ty offsets inside t.frame (default: the shape box), repeating over the shape.
 */
export function anchoredTileCanvas(
  src: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  w: number,
  h: number,
  t: {
    scaleX: number
    scaleY: number
    txPx: number
    tyPx: number
    algn: string
    frame?: { x: number; y: number; w: number; h: number }
  },
): HTMLCanvasElement | HTMLImageElement {
  // A not-yet-decoded image has 0x0 dimensions: skip (and never cache) so the
  // image-load redraw composes the real tile grid
  if (!src.width || !src.height) return src
  // The caller draws the canvas 1:1 with no pattern transform (Skia pixelRatio bug),
  // so it must cover the shape exactly; bail out on extreme sizes instead of capping
  if (w * h > 4096 * 4096) return src
  const frame = t.frame ?? { x: 0, y: 0, w, h }
  const key = `${cacheKey}|tile|${src.width}x${src.height}|${Math.ceil(w)}x${Math.ceil(h)}|${t.scaleX.toFixed(4)}|${t.scaleY.toFixed(4)}|${Math.round(t.txPx)}|${Math.round(t.tyPx)}|${t.algn}|${Math.round(frame.x)},${Math.round(frame.y)},${Math.round(frame.w)}x${Math.round(frame.h)}`
  let c = anchoredTileCache.get(key)
  if (!c) {
    const tw = Math.max(src.width * t.scaleX, 1)
    const th = Math.max(src.height * t.scaleY, 1)
    const xFrac: Record<string, number> = {
      tl: 0,
      l: 0,
      bl: 0,
      t: 0.5,
      ctr: 0.5,
      b: 0.5,
      tr: 1,
      r: 1,
      br: 1,
    }
    const yFrac: Record<string, number> = {
      tl: 0,
      t: 0,
      tr: 0,
      l: 0.5,
      ctr: 0.5,
      r: 0.5,
      bl: 1,
      b: 1,
      br: 1,
    }
    const ax = frame.x + (xFrac[t.algn] ?? 0) * (frame.w - tw) + t.txPx
    const ay = frame.y + (yFrac[t.algn] ?? 0) * (frame.h - th) + t.tyPx
    c = document.createElement('canvas')
    c.width = Math.max(1, Math.ceil(w))
    c.height = Math.max(1, Math.ceil(h))
    const ctx = c.getContext('2d')
    if (!ctx) return src
    const x0 = ax - Math.ceil(ax / tw) * tw
    const y0 = ay - Math.ceil(ay / th) * th
    for (let y = y0; y < h; y += th) {
      for (let x = x0; x < w; x += tw) {
        ctx.drawImage(src, x, y, tw, th)
      }
    }
    if (anchoredTileCache.size > 100) anchoredTileCache.clear()
    anchoredTileCache.set(key, c)
  }
  return c
}

/** Both dimensions ≤2px: PowerPoint rasterizes such stretched images as one flat color. */
export function isDegenerateImage(img: { width: number; height: number }): boolean {
  return img.width > 0 && img.height > 0 && img.width <= 2 && img.height <= 2
}

const flatImageCache = new Map<string, HTMLCanvasElement>()

/** 1×1 canvas of the image's mean color (degenerate pictures stretch to a flat surface). */
export function flatColorImage(
  img: HTMLImageElement,
  cacheKey: string,
): HTMLCanvasElement | HTMLImageElement {
  let c = flatImageCache.get(cacheKey)
  if (!c) {
    c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    const ctx = c.getContext('2d')
    if (!ctx) return img
    ctx.fillStyle = averageColor(img, cacheKey)
    ctx.fillRect(0, 0, 1, 1)
    if (flatImageCache.size > 100) flatImageCache.clear()
    flatImageCache.set(cacheKey, c)
  }
  return c
}

const avgColorCache = new Map<string, string>()

/** Mean RGB of an image (degenerate-texture flat fill). */
export function averageColor(img: HTMLImageElement | HTMLCanvasElement, cacheKey: string): string {
  let c = avgColorCache.get(cacheKey)
  if (!c) {
    c = '#ffffff'
    try {
      const cv = document.createElement('canvas')
      cv.width = img.width
      cv.height = img.height
      const ctx = cv.getContext('2d')
      if (!ctx) throw new Error('no 2d context')
      ctx.drawImage(img, 0, 0)
      const px = ctx.getImageData(0, 0, cv.width, cv.height).data
      let r = 0
      let g = 0
      let b = 0
      const n = px.length / 4
      for (let i = 0; i < px.length; i += 4) {
        r += px[i]!
        g += px[i + 1]!
        b += px[i + 2]!
      }
      const h = (v: number) =>
        Math.round(v / n)
          .toString(16)
          .padStart(2, '0')
      c = `#${h(r)}${h(g)}${h(b)}`
    } catch {
      // tainted canvas → keep white
    }
    avgColorCache.set(cacheKey, c)
  }
  return c
}

const duotoneCache = new Map<string, HTMLCanvasElement>()
const biLevelCache = new Map<string, HTMLCanvasElement>()
const lumCache = new Map<string, HTMLCanvasElement>()

type ClrChange = { from: string; to: string }
type Lum = { bright: number; contrast: number }

/** Blip pixel effects a picture or image fill may carry (all optional). */
export type BlipEffects = {
  clrChange?: ClrChange
  biLevel?: number
  duotone?: [string, string]
  lum?: Lum
}

export function hasBlipEffects(fx: BlipEffects): boolean {
  return !!(fx.clrChange || fx.biLevel != null || fx.duotone || fx.lum)
}

export function processedImageKey(dataUrl: string, fx: BlipEffects): string {
  let key = dataUrl
  if (fx.clrChange) key += `|cc:${fx.clrChange.from}>${fx.clrChange.to}`
  if (fx.biLevel != null) key += `|bl:${fx.biLevel}`
  if (fx.duotone) key += `|${fx.duotone[0]}|${fx.duotone[1]}`
  if (fx.lum) key += `|lum:${fx.lum.bright},${fx.lum.contrast}`
  return key
}

/** Apply blip pixel effects in PowerPoint's order: clrChange, biLevel, duotone, then lum. */
export function processedImage(
  img: HTMLImageElement,
  dataUrl: string,
  fx: BlipEffects,
): CanvasImageSource {
  const { clrChange, biLevel, duotone, lum } = fx
  let src: HTMLImageElement | HTMLCanvasElement = img
  if (clrChange) src = clrChangeImage(src, `${dataUrl}|cc`, clrChange.from, clrChange.to)
  if (biLevel != null) src = biLevelImage(src, processedImageKey(dataUrl, { clrChange }), biLevel)
  if (duotone)
    src = duotoneImage(
      src,
      processedImageKey(dataUrl, { clrChange, biLevel }),
      duotone[0],
      duotone[1],
    )
  if (lum) src = lumImage(src, processedImageKey(dataUrl, { clrChange, biLevel, duotone }), lum)
  return src
}

/** How light PowerPoint takes a color to be when it recolors a picture (BT.709, 0..255) */
const lightness = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** biLevel pixel mapping: luminance >= thresh (0-1) -> white, else black; alpha kept. */
export function biLevelPixels(px: Uint8ClampedArray, thresh: number): void {
  const cut = thresh * 255
  for (let i = 0; i < px.length; i += 4) {
    const lum = lightness(px[i]!, px[i + 1]!, px[i + 2]!)
    const v = lum >= cut ? 255 : 0
    px[i] = v
    px[i + 1] = v
    px[i + 2] = v
  }
}

/** <a:biLevel>: black-and-white threshold recolor. */
export function biLevelImage(
  img: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  thresh: number,
): HTMLCanvasElement {
  const key = `${cacheKey}|bl:${thresh}`
  let c = biLevelCache.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = img.width || 1
    c.height = img.height || 1
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    try {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      biLevelPixels(data.data, thresh)
      ctx.putImageData(data, 0, 0)
    } catch {
      /* tainted canvas: keep the original pixels */
    }
    if (biLevelCache.size > 100) biLevelCache.clear()
    biLevelCache.set(key, c)
  }
  return c
}

/**
 * <a:lum> of a channel (0..1): the contrast is a slope about mid gray, and half the
 * brightness is added before it, half after it. Measured on ramps PowerPoint drew with
 * twelve pairs of values.
 */
export function lumChannel(v: number, lum: Lum): number {
  const slope = lum.contrast >= 0 ? 1 / (1 - Math.min(lum.contrast, 0.999)) : 1 + lum.contrast
  const half = lum.bright / 2
  return Math.max(0, Math.min(1, (v + half - 0.5) * slope + 0.5 + half))
}

/** <a:lum>: brightness and contrast. */
export function lumImage(
  img: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  lum: Lum,
): HTMLCanvasElement {
  const key = `${cacheKey}|lum:${lum.bright},${lum.contrast}`
  let c = lumCache.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = img.width || 1
    c.height = img.height || 1
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const lut = Uint8ClampedArray.from({ length: 256 }, (_, i) =>
      Math.round(lumChannel(i / 255, lum) * 255),
    )
    try {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      const px = data.data
      for (let i = 0; i < px.length; i += 4) {
        px[i] = lut[px[i]!]!
        px[i + 1] = lut[px[i + 1]!]!
        px[i + 2] = lut[px[i + 2]!]!
      }
      ctx.putImageData(data, 0, 0)
    } catch {
      /* tainted canvas: keep the original pixels */
    }
    if (lumCache.size > 100) lumCache.clear()
    lumCache.set(key, c)
  }
  return c
}

const clrChangeCache = new Map<string, HTMLCanvasElement>()

/** clrChange (<a:clrChange>): pixels matching `from` are replaced with `to` (#RRGGBBAA alpha honored). */
export function clrChangeImage(
  img: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  from: string,
  to: string,
): HTMLCanvasElement {
  const key = `${cacheKey}|${from}>${to}`
  let c = clrChangeCache.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = img.width || 1
    c.height = img.height || 1
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const hex = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16) || 0
    const f = from.replace('#', '')
    const t = to.replace('#', '')
    const [fr, fg, fb] = [hex(f, 0), hex(f, 2), hex(f, 4)]
    const [tr, tg, tb] = [hex(t, 0), hex(t, 2), hex(t, 4)]
    const ta = t.length >= 8 ? hex(t, 6) : 255
    // small per-channel tolerance absorbs rasterizer rounding (metafile conversions)
    const TOL = 4
    try {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      const px = data.data
      for (let i = 0; i < px.length; i += 4) {
        if (
          Math.abs(px[i]! - fr) <= TOL &&
          Math.abs(px[i + 1]! - fg) <= TOL &&
          Math.abs(px[i + 2]! - fb) <= TOL
        ) {
          px[i] = tr
          px[i + 1] = tg
          px[i + 2] = tb
          px[i + 3] = Math.round((px[i + 3]! * ta) / 255)
        }
      }
      ctx.putImageData(data, 0, 0)
    } catch {
      /* tainted canvas: keep the original pixels */
    }
    if (clrChangeCache.size > 100) clrChangeCache.clear()
    clrChangeCache.set(key, c)
  }
  return c
}

/** Duotone (<a:duotone>): image luminance interpolates [dark, light]; alpha preserved. */
export function duotoneImage(
  img: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
  dark: string,
  light: string,
): HTMLCanvasElement {
  const key = `${cacheKey}|${dark}|${light}`
  let c = duotoneCache.get(key)
  if (!c) {
    c = document.createElement('canvas')
    c.width = img.width || 1
    c.height = img.height || 1
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const hex = (s: string) => {
      const h = s.replace('#', '')
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0)
    }
    const d = hex(dark)
    const l = hex(light)
    try {
      const data = ctx.getImageData(0, 0, c.width, c.height)
      const px = data.data
      for (let i = 0; i < px.length; i += 4) {
        const lum = lightness(px[i]!, px[i + 1]!, px[i + 2]!) / 255
        px[i] = Math.round(d[0]! + (l[0]! - d[0]!) * lum)
        px[i + 1] = Math.round(d[1]! + (l[1]! - d[1]!) * lum)
        px[i + 2] = Math.round(d[2]! + (l[2]! - d[2]!) * lum)
      }
      ctx.putImageData(data, 0, 0)
    } catch {
      /* tainted canvas: keep the original pixels */
    }
    if (duotoneCache.size > 100) duotoneCache.clear()
    duotoneCache.set(key, c)
  }
  return c
}

type PictureClip = NonNullable<PictureRenderNode['clip']>
type PathCtx = Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'>

/** Trace a picture-style clip; freeform paths come back as a Path2D instead. */
export function tracePictureClip(
  ctx: PathCtx,
  clip: PictureClip,
  w: number,
  h: number,
): Path2D | undefined {
  if (clip.pathData) return new Path2D(clip.pathData)
  if (clip.polygonPoints) {
    const pts = clip.polygonPoints
    ctx.moveTo(pts[0]!, pts[1]!)
    for (let i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(pts[i]!, pts[i + 1]!)
    ctx.closePath()
    return
  }
  const r = Math.min(clip.cornerRadiusPx ?? 0, w / 2, h / 2)
  ctx.moveTo(r, 0)
  ctx.arcTo(w, 0, w, h, r)
  ctx.arcTo(w, h, 0, h, r)
  ctx.arcTo(0, h, 0, 0, r)
  ctx.arcTo(0, 0, w, 0, r)
  ctx.closePath()
  return
}

const alphaCache = new Map<string, boolean>()

/** Whether the image has any non-opaque pixel (sampled on a 64px downscale; tainted reads as opaque). */
export function imageHasAlpha(
  img: HTMLImageElement | HTMLCanvasElement,
  cacheKey: string,
): boolean {
  let v = alphaCache.get(cacheKey)
  if (v === undefined) {
    v = false
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.min(img.width, 64))
    c.height = Math.max(1, Math.min(img.height, 64))
    const ctx = c.getContext('2d')
    if (ctx) {
      ctx.drawImage(img, 0, 0, c.width, c.height)
      try {
        const px = ctx.getImageData(0, 0, c.width, c.height).data
        for (let i = 3; i < px.length; i += 4) {
          if (px[i]! < 250) {
            v = true
            break
          }
        }
      } catch {
        /* tainted canvas */
      }
    }
    if (alphaCache.size > 200) alphaCache.clear()
    alphaCache.set(cacheKey, v)
  }
  return v
}

/**
 * Picture srcRect crop ratios → Konva Image crop (source-image pixel coordinates).
 * Negative srcRect values are insets: the source rect extends past the image, so the
 * image occupies only a sub-rect of the frame and the rest stays empty (PowerPoint
 * leaves those bands blank; common in Google Slides exports).
 */
export function cropToKonva(
  pic: PictureRenderNode,
  img: HTMLImageElement | undefined,
): {
  crop?: { x: number; y: number; width: number; height: number }
  x?: number
  y?: number
  width?: number
  height?: number
} {
  const sr = pic.srcRect
  if (!sr || !img || !img.width || !img.height) return {}
  const x0 = Math.max(sr.l, 0)
  const y0 = Math.max(sr.t, 0)
  const x1 = 1 - Math.max(sr.r, 0)
  const y1 = 1 - Math.max(sr.b, 0)
  const crop = {
    x: x0 * img.width,
    y: y0 * img.height,
    width: Math.max(img.width * (x1 - x0), 1),
    height: Math.max(img.height * (y1 - y0), 1),
  }
  if (sr.l >= 0 && sr.t >= 0 && sr.r >= 0 && sr.b >= 0) return { crop }
  // The frame maps source span [l, 1-r]×[t, 1-b] onto the full box; place the
  // visible sub-rect of the image at its share of that span.
  const spanX = 1 - sr.l - sr.r
  const spanY = 1 - sr.t - sr.b
  if (spanX <= 0 || spanY <= 0) return { crop }
  const boxW = pic.box.w
  const boxH = pic.box.h
  return {
    crop,
    x: (boxW * (x0 - sr.l)) / spanX,
    y: (boxH * (y0 - sr.t)) / spanY,
    width: Math.max((boxW * (x1 - x0)) / spanX, 1),
    height: Math.max((boxH * (y1 - y0)) / spanY, 1),
  }
}

/** Preset geometry name → Konva shape type (Phase 3 supports the common ones, the rest approximated as rectangles). */
export type ShapeKind = 'rect' | 'roundRect' | 'ellipse'

export function presetToShapeKind(preset: string | undefined): ShapeKind {
  switch (preset) {
    case 'ellipse':
    case 'circle':
      return 'ellipse'
    case 'roundRect':
      return 'roundRect'
    default:
      return 'rect'
  }
}

/** Absolute positioning of one glyph run as Konva Text (relative to the text box top-left). */
export interface GlyphDraw {
  text: string
  /** Index of the layout line the run is on */
  line?: number
  x: number
  /** Konva Text y = top, derived from the baseline: baselineY - ascent ≈ fontSize*0.8 */
  y: number
  fontSize: number
  fontFamily: string
  fill: string
  fontStyle: string // 'bold' | 'italic' | 'bold italic' | 'normal'
  textDecoration: string // 'underline' / 'line-through' space-joined combination, '' = none
  /** Letter spacing (px/char, may be negative) — layout width already includes it; drawing must feed it to Konva too */
  letterSpacing?: number
  /** The layout measured the run without kerning; the text node's `unkerned` attribute draws it so */
  unkerned?: boolean
  /** Text outline (WordArt): stroke first then fill, so the stroke does not eat into glyph interiors */
  stroke?: string
  strokeWidth?: number
  fillAfterStrokeEnabled?: boolean
  /** RTL run: feeds Konva Text's direction so neutral punctuation lands on the correct side */
  direction?: 'rtl'
  /** Rotated glyph (eaVert latin words / vert blocks: 90; vert270 blocks: -90; x/y is the rotation anchor) */
  rotation?: number
  /** Text highlight (<a:rPr><a:highlight>): background rect drawn behind the run, covering the line box */
  highlight?: { x: number; y: number; w: number; h: number; color: string }
  shadowColor?: string
  shadowBlur?: number
  shadowOffsetX?: number
  shadowOffsetY?: number
  shadowEnabled?: boolean
  /** WordArt gradient text fill (mapped to Konva's linear-gradient fill) */
  fillPriority?: 'linear-gradient'
  fillLinearGradientStartPoint?: { x: number; y: number }
  fillLinearGradientEndPoint?: { x: number; y: number }
  fillLinearGradientColorStops?: Array<number | string>
  /** Run reflection: the renderer draws a faded mirrored copy below the text */
  reflection?: boolean
  /** WordArt warp transforms (per-character; position is the char center when offsets are set) */
  scaleX?: number
  scaleY?: number
  offsetX?: number
  offsetY?: number
  skewX?: number
  /** Picture bullet: image data URL drawn in an x/y/imageW/imageH box instead of text */
  image?: string
  imageW?: number
  imageH?: number
}

// Same-script fallback chains for Japanese/Korean/Traditional Chinese (win/mac family names back each other up); shared by FONT_STACK and the unknown-font fallback
// Hangul outside a Korean face falls to Malgun Gothic (PowerPoint's script default; the main
// process registers the private face when such text is measured), never the system default
const HANGUL_TAIL = "'Malgun Gothic', "
const JA_SANS =
  "'Yu Gothic', 'Hiragino Sans', Meiryo, 'Noto Sans JP', " + HANGUL_TAIL + 'sans-serif'
const JA_SERIF =
  "'Yu Mincho', 'Hiragino Mincho ProN', 'MS Mincho', 'Noto Serif JP', " + HANGUL_TAIL + 'serif'
const KO_SANS = "'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif"
const KO_SERIF = "Batang, AppleMyungjo, 'Noto Serif KR', serif"
const TC_SANS =
  "'Microsoft JhengHei', 'PingFang TC', 'Heiti TC', 'Noto Sans TC', " + HANGUL_TAIL + 'sans-serif'
const TC_SERIF = "PMingLiU, 'Songti TC', 'Noto Serif TC', " + HANGUL_TAIL + 'serif'
const SERIF_HINT_RE =
  /mincho|明朝|batang|바탕|myeongjo|명조|gungsuh|궁서|mingliu|細明|標楷|宋|song/i

/**
 * Display font stack: font names in the file may not be installed locally (Microsoft YaHei
 * on mac / PingFang on win), so append cross-platform equivalents as CSS-level fallbacks.
 * Metrics are handled by the main process FontMetricsProvider's alias table.
 */
const FONT_STACK: Record<string, string> = {
  'microsoft yahei':
    "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', " + HANGUL_TAIL + 'sans-serif',
  微软雅黑: "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', " + HANGUL_TAIL + 'sans-serif',
  'pingfang sc': "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', " + HANGUL_TAIL + 'sans-serif',
  苹方: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', " + HANGUL_TAIL + 'sans-serif',
  宋体: "SimSun, 'Songti SC', serif",
  simsun: "SimSun, 'Songti SC', serif",
  黑体: "SimHei, 'Heiti SC', sans-serif",
  simhei: "SimHei, 'Heiti SC', sans-serif",
  楷体: "KaiTi, 'Kaiti SC', serif",
  仿宋: "FangSong, 'Songti SC', serif",
  等线: "DengXian, 'Microsoft YaHei', 'PingFang SC', sans-serif",
  dengxian: "DengXian, 'Microsoft YaHei', 'PingFang SC', sans-serif",
  // Western: consistent with the main-process metrics alias chain (calibri→Carlito→Arial etc.),
  // otherwise metrics use Arial while drawing falls back to the system default font, misaligning word spacing/line breaks.
  calibri: 'Calibri, Carlito, Arial, sans-serif',
  'calibri light': "'Calibri Light', Carlito, Arial, sans-serif",
  helvetica: 'Helvetica, Arial, sans-serif',
  'helvetica neue': "'Helvetica Neue', Helvetica, Arial, sans-serif",
  cambria: 'Cambria, Georgia, serif',
  // Japanese (win family names <-> mac Hiragino back each other up; Japanese fonts first, then Chinese fallback, so kanji don't render with Chinese glyph shapes)
  'yu gothic': JA_SANS,
  游ゴシック: "'游ゴシック', " + JA_SANS,
  meiryo: 'Meiryo, ' + JA_SANS,
  メイリオ: "'メイリオ', Meiryo, " + JA_SANS,
  'ms gothic': "'MS Gothic', 'MS PGothic', " + JA_SANS,
  'ms pgothic': "'MS PGothic', 'MS Gothic', " + JA_SANS,
  'ms ui gothic': "'MS UI Gothic', 'MS PGothic', " + JA_SANS,
  'ms ゴシック': "'ＭＳ ゴシック', 'MS Gothic', " + JA_SANS,
  'ms pゴシック': "'ＭＳ Ｐゴシック', 'MS PGothic', " + JA_SANS,
  'hiragino sans': "'Hiragino Sans', " + JA_SANS,
  'hiragino kaku gothic pron': "'Hiragino Kaku Gothic ProN', " + JA_SANS,
  ヒラギノ角ゴシック: "'Hiragino Sans', " + JA_SANS,
  'noto sans jp': "'Noto Sans JP', " + JA_SANS,
  'yu mincho': JA_SERIF,
  游明朝: "'游明朝', " + JA_SERIF,
  'ms mincho': "'MS Mincho', 'MS PMincho', " + JA_SERIF,
  'ms pmincho': "'MS PMincho', 'MS Mincho', " + JA_SERIF,
  'ms 明朝': "'ＭＳ 明朝', 'MS Mincho', " + JA_SERIF,
  'ms p明朝': "'ＭＳ Ｐ明朝', 'MS PMincho', " + JA_SERIF,
  'hiragino mincho pron': "'Hiragino Mincho ProN', " + JA_SERIF,
  ヒラギノ明朝: "'Hiragino Mincho ProN', " + JA_SERIF,
  'noto serif jp': "'Noto Serif JP', " + JA_SERIF,
  // Korean
  'malgun gothic': KO_SANS,
  '맑은 고딕': "'맑은 고딕', " + KO_SANS,
  'apple sd gothic neo': "'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif",
  gulim: 'Gulim, Dotum, ' + KO_SANS,
  굴림: "'굴림', Gulim, Dotum, " + KO_SANS,
  dotum: 'Dotum, Gulim, ' + KO_SANS,
  돋움: "'돋움', Dotum, Gulim, " + KO_SANS,
  'noto sans kr': "'Noto Sans KR', " + KO_SANS,
  batang: KO_SERIF,
  바탕: "'바탕', " + KO_SERIF,
  gungsuh: 'Gungsuh, ' + KO_SERIF,
  궁서: "'궁서', Gungsuh, " + KO_SERIF,
  // Traditional Chinese
  'microsoft jhenghei': TC_SANS,
  微軟正黑體: "'微軟正黑體', " + TC_SANS,
  'pingfang tc': "'PingFang TC', 'Microsoft JhengHei', 'Heiti TC', 'Noto Sans TC', sans-serif",
  'pingfang hk': "'PingFang HK', 'PingFang TC', 'Microsoft JhengHei', 'Noto Sans TC', sans-serif",
  pmingliu: TC_SERIF,
  新細明體: "'新細明體', " + TC_SERIF,
  mingliu: "MingLiU, 'PMingLiU', 'Songti TC', serif",
  細明體: "'細明體', MingLiU, 'Songti TC', serif",
  'dfkai-sb': "'DFKai-SB', BiauKai, 'Kaiti TC', serif",
  標楷體: "'標楷體', 'DFKai-SB', BiauKai, 'Kaiti TC', serif",
}

// These families resolve to Lucida Grande on macOS, which has no bold face; PowerPoint
// for Mac renders their b="1" runs at regular weight, while Chromium would fake-bold them
const NO_SYNTHETIC_BOLD = new Set(['lucida sans unicode', 'lucida sans', 'lucida grande'])

/** The fonts to draw text of a family in. `standIn` = the one that has the characters the family
 *  has no glyph for: it comes right after it. */
export function displayFontFamily(name: string, standIn?: string): string {
  const stack = familyStack(name)
  if (!standIn) return stack
  const first = `${stack},`.indexOf(',')
  return `${stack.slice(0, first)}, '${standIn}'${stack.slice(first)}`
}

function familyStack(name: string): string {
  const stack = FONT_STACK[name.normalize('NFKC').toLowerCase()]
  if (stack) return stack
  // Unknown fonts first get script detection by family name and same-script fallback, so Japanese/Korean/Traditional glyphs don't render as Simplified Chinese shapes
  const script = classifyCjkScript(name)
  if (script === 'ja') return `'${name}', ${SERIF_HINT_RE.test(name) ? JA_SERIF : JA_SANS}`
  if (script === 'ko') return `'${name}', ${SERIF_HINT_RE.test(name) ? KO_SERIF : KO_SANS}`
  if (script === 'tc') return `'${name}', ${SERIF_HINT_RE.test(name) ? TC_SERIF : TC_SANS}`
  return `'${name}', 'PingFang SC', 'Microsoft YaHei', 'Yu Gothic', 'Malgun Gothic', sans-serif`
}

declare global {
  interface Window {
    /** The drawing font stack, for main's ground-truth measureText (shaped-metrics.ts): glyphs a
     *  face lacks must measure in the same fallback font they draw in, or word gaps drift. */
    __genofficeDisplayFontFamily?: (name: string) => string
  }
}
if (typeof window !== 'undefined') window.__genofficeDisplayFontFamily = displayFontFamily

/**
 * Baseline anchoring for painted text, measured per family/style at a fixed size
 * (font metrics scale linearly). Konva paints with canvas2d textBaseline='middle'
 * anchored 0.5em below the node top; the middle→alphabetic distance is a per-font
 * quantity Chromium derives from the drawing font's metrics — measuring the same ink
 * from both baselines yields it exactly.
 *
 * Whether to paint the alphabetic baseline exactly on the engine's baselineY splits
 * by font resolution (both branches pixel-matched against PowerPoint on prod run3):
 * - The requested family resolves to a real face (system font or a registered private
 *   FontFace): exact anchoring matches PowerPoint — the fixed 0.8em legacy rule sat
 *   several px low on JP faces (prod_020/024/072 Meiryo UI improved 3-5pp with exact).
 * - The family falls back to a script default (localized names, missing fonts):
 *   PowerPoint's own substitute rendering sits where the legacy 0.8em rule painted,
 *   and exact anchoring via the fallback font's metrics lands ~2px high
 *   (prod_050 bisected: the engine line model was calibrated through the 0.8em rule
 *   for fallback-drawn text).
 */
const MEASURE_PX = 100
let baselineCtx: CanvasRenderingContext2D | null | undefined
const baselineAnchor = new Map<string, { ratio: number; resolved: boolean }>()
// Private/embedded FontFaces register after the first React render, and a Konva batchDraw
// repaints existing nodes without recomputing their glyph y props — anchors measured
// against the fallback font would stick. Bump an epoch on 'loadingdone' so glyph-building
// components re-render (recomputing anchors against the now-loaded faces).
let fontsEpoch = 0
const fontsEpochSubs = new Set<() => void>()
if (typeof document !== 'undefined')
  document.fonts?.addEventListener?.('loadingdone', () => {
    baselineAnchor.clear()
    fontsEpoch++
    for (const cb of fontsEpochSubs) cb()
  })

export function subscribeFontsEpoch(cb: () => void): () => void {
  fontsEpochSubs.add(cb)
  return () => fontsEpochSubs.delete(cb)
}
export function getFontsEpoch(): number {
  return fontsEpoch
}

const RESOLVE_PROBE = 'Ilmg19日本語'

function measureBaselineAnchor(
  familyList: string,
  bold?: boolean,
  italic?: boolean,
): { ratio: number; resolved: boolean } {
  const key = `${familyList}|${bold ? 'b' : ''}${italic ? 'i' : ''}`
  const hit = baselineAnchor.get(key)
  if (hit) return hit
  if (baselineCtx === undefined)
    baselineCtx =
      typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  if (!baselineCtx) return { ratio: 0.8, resolved: false } // no canvas (unit tests): legacy rule
  const ctx = baselineCtx
  const style = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}`
  // Does the primary family resolve? Its advance must differ from a bare generic under
  // at least one generic fallback (a real face can't metric-match both serif and monospace)
  const primary = /^'([^']+)'/.exec(familyList)?.[1] ?? familyList.split(',')[0]!.trim()
  const w = (font: string) => {
    ctx.font = `${style}${MEASURE_PX}px ${font}`
    return ctx.measureText(RESOLVE_PROBE).width
  }
  const resolved =
    w(`'${primary}', monospace`) !== w('monospace') || w(`'${primary}', serif`) !== w('serif')
  // Same ink measured from both baselines: the ascent difference IS the exact distance
  // from the 'middle' anchor down to the alphabetic baseline for the drawing font
  ctx.font = `${style}${MEASURE_PX}px ${familyList}`
  ctx.textBaseline = 'alphabetic'
  const a1 = ctx.measureText('Hg').actualBoundingBoxAscent
  ctx.textBaseline = 'middle'
  const a2 = ctx.measureText('Hg').actualBoundingBoxAscent
  const ratio = a1 > 0 || a2 > 0 ? 0.5 + (a1 - a2) / MEASURE_PX : 0.8
  const anchor = { ratio, resolved }
  baselineAnchor.set(key, anchor)
  return anchor
}

/** baselineY − node top for painted text (see measureBaselineAnchor for the split). */
export function konvaBaselineAscent(
  familyList: string,
  sizePx: number,
  bold?: boolean,
  italic?: boolean,
): number {
  const a = measureBaselineAnchor(familyList, bold, italic)
  return (a.resolved ? a.ratio : 0.8) * sizePx
}

/** Painted-baseline − engine-baselineY delta (the edit overlay cancels it to match pixels). */
export function konvaBaselineDrop(
  familyList: string,
  sizePx: number,
  bold?: boolean,
  italic?: boolean,
): number {
  const a = measureBaselineAnchor(familyList, bold, italic)
  return a.resolved ? 0 : (a.ratio - 0.8) * sizePx
}

/** Whether a run is drawn bold. */
const drawnBold = (run: GlyphRun): boolean =>
  run.bold && !NO_SYNTHETIC_BOLD.has(run.fontFamily.normalize('NFKC').toLowerCase())

let fitCtx: CanvasRenderingContext2D | null | undefined

/**
 * What to add after each letter of a run so that it fills the width it was set in (px). A face that
 * has to be made bold is stepped by the browser as it is, or a fiftieth of an em wider, and by
 * PowerPoint mostly narrower: ten letters of a title would be off by the gap between two words.
 */
export function letterFit(run: GlyphRun): number {
  if (run.setWidthPx === undefined || !run.text.trim()) return 0
  if (fitCtx === undefined)
    fitCtx =
      typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  if (!fitCtx) return 0
  if ('fontKerning' in fitCtx) fitCtx.fontKerning = 'none'
  const style = `${run.italic ? 'italic ' : ''}${drawnBold(run) ? 'bold ' : ''}`
  fitCtx.font = `${style}${run.fontSizePx}px ${displayFontFamily(run.fontFamily, run.standIn)}`
  const drawn = fitCtx.measureText(run.text).width
  return drawn > 0 ? (run.setWidthPx - drawn) / graphemes(run.text).length : 0
}

export function glyphToDraw(run: GlyphRun): GlyphDraw {
  const styleParts: string[] = []
  const effectiveBold = drawnBold(run)
  if (effectiveBold) styleParts.push('bold')
  if (run.italic) styleParts.push('italic')
  const family = displayFontFamily(run.fontFamily, run.standIn)
  const spacing = (run.letterSpacingPx ?? 0) + (run.justifyExtraPx ?? 0) + letterFit(run)
  const ascent = konvaBaselineAscent(family, run.fontSizePx, effectiveBold, run.italic)
  // A turned run hangs beside its baseline: the layout put the node 0.8em from it, sideways
  const hang = 0.8 * run.fontSizePx
  const turned = run.rotate90 ? 1 : run.rotate270 ? -1 : 0
  return {
    text: run.text,
    x: run.x + turned * (ascent - hang),
    y: run.baselineY - (turned ? hang : ascent),
    fontSize: run.fontSizePx,
    fontFamily: family,
    fill: normalizeColor(run.color),
    fontStyle: styleParts.join(' ') || 'normal',
    textDecoration: [run.underline ? 'underline' : '', run.strike ? 'line-through' : '']
      .filter(Boolean)
      .join(' '),
    ...(spacing ? { letterSpacing: spacing } : {}),
    // measured without kerning, so drawn without it (canvas-kerning.ts)
    ...(run.kerningOff && !run.rtl ? { unkerned: true } : {}),
    ...(run.outline
      ? {
          stroke: normalizeColor(run.outline.color),
          strokeWidth: Math.max(run.outline.widthPx, 0.5),
          fillAfterStrokeEnabled: true,
        }
      : {}),
    ...(run.rtl ? { direction: 'rtl' as const } : {}),
    ...(run.rotate90 ? { rotation: 90 } : run.rotate270 ? { rotation: -90 } : {}),
    ...(run.shadow
      ? {
          shadowColor: normalizeColor(run.shadow.color),
          shadowBlur: run.shadow.blurPx,
          shadowOffsetX: run.shadow.offsetX,
          shadowOffsetY: run.shadow.offsetY,
          shadowEnabled: true,
        }
      : run.glow
        ? {
            shadowColor: normalizeColor(run.glow.color),
            shadowBlur: run.glow.blurPx,
            shadowOffsetX: 0,
            shadowOffsetY: 0,
            shadowEnabled: true,
          }
        : {}),
    ...(run.gradient
      ? (() => {
          // Gradient in Text-node-local coords (origin = glyph top-left): over the line the run is
          // on, or over its own width and em box where the layout gives none
          const up = turned ? hang : ascent
          const { angleDeg, scaled, box } = run.gradient
          const { x, y, w, h } = box ?? { x: 0, y: -up, w: run.widthPx, h: run.fontSizePx }
          const [gx, gy] = linearGradientDirection(angleDeg, scaled, w, h)
          const cx = x + w / 2
          const cy = y + up + h / 2
          // Same projection as shape fills: ramp length = the box's projection onto the direction
          const len = Math.abs(gx) * w + Math.abs(gy) * h
          return {
            fillPriority: 'linear-gradient' as const,
            fillLinearGradientStartPoint: { x: cx - (gx * len) / 2, y: cy - (gy * len) / 2 },
            fillLinearGradientEndPoint: { x: cx + (gx * len) / 2, y: cy + (gy * len) / 2 },
            fillLinearGradientColorStops: linearRampStops(run.gradient.stops),
          }
        })()
      : {}),
    ...(run.reflection ? { reflection: true } : {}),
    ...(run.image
      ? {
          image: run.image,
          imageW: run.widthPx,
          imageH: (run.ascentPx ?? run.fontSizePx * 0.8) + (run.equation?.descentPx ?? 0),
          y: run.baselineY - (run.ascentPx ?? run.fontSizePx * 0.8),
        }
      : {}),
  }
}

/** Collect all glyph draws of a laid-out text block (shared by shapes / table cells). */
export function layoutGlyphs(text: RenderTextLayout | undefined): GlyphDraw[] {
  if (!text) return []
  const out: GlyphDraw[] = []
  for (const [index, line] of text.lines.entries()) {
    for (const run of line.runs) {
      const g: GlyphDraw = { ...glyphToDraw(run), line: index }
      // PowerPoint draws the highlight over the full line box (not just the glyph extent).
      // Vertical layouts are skipped entirely: their "lines" are full columns, so the
      // line box would paint a column-tall background.
      if (run.highlight && !text.vert) {
        g.highlight = {
          x: run.x,
          y: line.top,
          w: run.widthPx,
          h: line.height,
          color: normalizeColor(run.highlight),
        }
      }
      out.push(g)
    }
  }
  return out
}

/** Collect all glyph draws in a shape node (including the offset relative to the text box). */
export function shapeGlyphs(node: ShapeRenderNode): GlyphDraw[] {
  return layoutGlyphs(node.text)
}

/** A color and how much of it shows, apart (some PDF backends know no alpha in a stop color). */
export function splitAlpha(color: string): { color: string; opacity?: number } {
  const c = normalizeColor(color)
  const m = /^rgba\((\d+),(\d+),(\d+),([0-9.]+)\)$/.exec(c)
  if (c === 'transparent') return { color: '#000000', opacity: 0 }
  if (!m) return { color: c }
  return { color: `rgb(${m[1]},${m[2]},${m[3]})`, opacity: Number(m[4]) }
}

/** Normalize a color for CSS (#RRGGBB / #RRGGBBAA → rgba). */
export function normalizeColor(c: string): string {
  if (c === 'none') return 'transparent'
  if (/^#?[0-9A-Fa-f]{8}$/.test(c)) {
    const h = c.replace(/^#/, '')
    const r = parseInt(h.slice(0, 2), 16)
    const g = parseInt(h.slice(2, 4), 16)
    const b = parseInt(h.slice(4, 6), 16)
    const a = parseInt(h.slice(6, 8), 16) / 255
    return `rgba(${r},${g},${b},${a.toFixed(3)})`
  }
  return c.startsWith('#') || c.startsWith('rgb') ? c : `#${c}`
}

/** Whether a node is a connector (read-only geometry: no Transformer, no keyboard resize). */
export function isConnectorNode(node: RenderNode): boolean {
  return (node.type === 'shape' || node.type === 'text') && !!(node as ShapeRenderNode).line
}

/** PowerPoint turns no table and no chart: it draws them upright whatever their frame says */
export function canTurn(node: RenderNode): boolean {
  return node.type !== 'table' && node.type !== 'chart'
}

export function isEditableText(node: RenderNode): node is ShapeRenderNode {
  if (node.type !== 'text' && node.type !== 'shape') return false
  // A shape with no text body yet is still editable — setText creates the body and the
  // engine injects <p:txBody>. Connectors are the exception: CT_Connector has no
  // txBody child, so a line can never hold text.
  return !(node as ShapeRenderNode).line
}

/** Polyline smooth → Konva Line tension (0 = polyline, 0.4 ≈ PPT smooth curve). */
export function smoothTension(smooth: boolean | undefined): number {
  return smooth ? 0.4 : 0
}
