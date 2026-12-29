/**
 * A picture under a 3-D camera, drawn once into a canvas: the flat picture (picture-draw.ts)
 * laid through the projection, its walls under it and its bevel over it.
 * Every consumer shows this canvas as an image, so shadow and opacity work as on a flat one.
 */
import {
  triangleMap,
  warpTriangles,
  type PictureProjection,
  type PictureRenderNode,
  type ReliefFaceRender,
  type ReliefLight,
} from '@genoffice/pptx-render'
import { normalizeColor } from './konva-adapter'
import { context2d as context, type Laid } from './silhouette'

const MAX_SIDE = 2400
const WARP_CELLS = 24

type Rect = { x: number; y: number; w: number; h: number }

/**
 * The convex polygon `d` with every edge moved out a hair, or the joints between pieces show
 * as lines. Each corner becomes two points: a sliver's sharp end does not shoot out.
 */
function grown(d: number[], density: number): number[] {
  const n = d.length / 2
  const at = (i: number): [number, number] => [d[(i % n) * 2]!, d[(i % n) * 2 + 1]!]
  let area = 0
  for (let i = 0; i < n; i++) area += at(i)[0] * at(i + 1)[1] - at(i + 1)[0] * at(i)[1]
  const e = ((area < 0 ? -1 : 1) * 0.75) / density
  const push = (i: number): [number, number] => {
    const [x0, y0] = at(i)
    const [x1, y1] = at(i + 1)
    const len = Math.hypot(x1 - x0, y1 - y0) || 1
    return [((y1 - y0) / len) * e, (-(x1 - x0) / len) * e]
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i)
    for (const [px, py] of [push(i + n - 1), push(i)]) out.push(x + px, y + py)
  }
  return out
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: number[]): void {
  ctx.beginPath()
  for (let i = 0; i + 1 < pts.length; i += 2)
    if (i) ctx.lineTo(pts[i]!, pts[i + 1]!)
    else ctx.moveTo(pts[i]!, pts[i + 1]!)
  ctx.closePath()
}

function clipTriangle(ctx: CanvasRenderingContext2D, d: number[], density: number): void {
  tracePolygon(ctx, grown(d, density))
  ctx.clip()
}

/** The flat picture drawn where the plane map `m` puts it */
function layThrough(
  ctx: CanvasRenderingContext2D,
  flat: HTMLCanvasElement,
  src: Rect,
  m: number[],
  affine: boolean,
  density: number,
): void {
  if (affine) {
    ctx.transform(m[0]!, m[3]!, m[1]!, m[4]!, m[2]!, m[5]!)
    ctx.drawImage(flat, src.x, src.y, src.w, src.h)
    return
  }
  for (const t of warpTriangles(m, src, WARP_CELLS)) {
    ctx.save()
    clipTriangle(ctx, t.dst, density)
    ctx.transform(...t.m)
    ctx.drawImage(flat, src.x, src.y, src.w, src.h)
    ctx.restore()
  }
}

// a light gain of 1 is stored as this: gains up to twice the bitmap fit a channel
const GAIN_UNIT = 128
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
const gainColor = (l: ReliefLight) => `rgb(${l.gain.map((v) => byte(v * GAIN_UNIT)).join(',')})`
// the highlight in red, how much shows through in green
const addColor = (l: ReliefLight) => `rgb(${byte(l.add)},${byte((1 - (l.hides ?? 1)) * 255)},0)`

/**
 * The picture on its lit surface: each wall and each strip of the bevel carries the piece
 * of the bitmap that lies on it, and every pixel, the face's too, takes the light of where
 * it lies.
 */
function reliefPicture(
  p: PictureProjection,
  flat: HTMLCanvasElement,
  src: Rect,
  width: number,
  height: number,
  density: number,
): HTMLCanvasElement | null {
  const relief = p.relief!
  const b = p.bounds
  const layer = (): [HTMLCanvasElement, CanvasRenderingContext2D] | null => {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = context(c)
    if (!ctx) return null
    ctx.setTransform(density, 0, 0, density, -b.x * density, -b.y * density)
    return [c, ctx]
  }
  const made = layer()
  if (!made) return null
  const [out, ctx] = made
  // a piece that stands higher than the raised face goes after it, the others before
  const under = relief.faces.filter((f) => !f.over)
  const over = relief.faces.filter((f) => f.over)
  if (relief.cap) {
    const lay = (pieces: ReliefFaceRender[]) => {
      for (const f of pieces) {
        const m = f.src && triangleMap(f.src, f.dst)
        if (!m) continue
        ctx.save()
        clipTriangle(ctx, f.dst, density)
        ctx.transform(...m)
        ctx.drawImage(flat, src.x, src.y, src.w, src.h)
        ctx.restore()
      }
    }
    lay(under)
    const plane = relief.cap.plane
    ctx.save()
    ctx.clip(new Path2D(relief.cap.path), 'evenodd')
    layThrough(ctx, flat, src, plane, plane[6] === 0 && plane[7] === 0, density)
    ctx.restore()
    lay(over)
  } else ctx.drawImage(flat, src.x, src.y, src.w, src.h)
  // the light as its own pictures, the face's all over and each piece's on top in painter
  // order: what the bitmap is multiplied by, and the highlight added to it
  const lights = [...relief.faces, ...relief.faces.flatMap((f) => (f.inner ? [f.inner] : []))]
  const paint = (
    color: (l: ReliefLight) => string,
  ): [HTMLCanvasElement, CanvasRenderingContext2D] | null => {
    const lit = layer()
    if (!lit) return null
    const [, lctx] = lit
    lctx.fillStyle = color(relief.face)
    lctx.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2)
    const light = (pieces: ReliefFaceRender[]) => {
      for (const f of pieces) {
        if (f.inner) {
          const [x0, y0, x1, y1] = f.inner.axis as [number, number, number, number]
          const across = lctx.createLinearGradient(x0, y0, x1, y1)
          across.addColorStop(0, color(f))
          across.addColorStop(1, color(f.inner))
          lctx.fillStyle = across
        } else lctx.fillStyle = color(f)
        tracePolygon(lctx, grown(f.dst, density))
        lctx.fill()
      }
    }
    light(under)
    if (relief.cap) {
      // the raised face hides the strips that run behind it
      lctx.fillStyle = color(relief.face)
      lctx.fill(new Path2D(relief.cap.path), 'evenodd')
    }
    light(over)
    return lit
  }
  const gains = paint(gainColor)
  const adds = [relief.face, ...lights].some((l) => l.add > 0 || l.hides != null)
    ? paint(addColor)
    : null
  if (!gains) return out
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  let px: ImageData
  let gain: ImageData
  let add: ImageData | undefined
  try {
    px = ctx.getImageData(0, 0, width, height)
    gain = gains[1].getImageData(0, 0, width, height)
    add = adds?.[1].getImageData(0, 0, width, height)
  } catch {
    // pixels that may not be read back: the picture stays on its surface, unlit
    return out
  }
  if (!px?.data || !gain?.data) return out
  const d = px.data
  const gd = gain.data
  const ad = add?.data
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    const lift = ad ? ad[i]! : 0
    for (let c = 0; c < 3; c++) d[i + c] = (d[i + c]! * gd[i + c]!) / GAIN_UNIT + lift
    if (ad?.[i + 1]) d[i + 3] = d[i + 3]! * (1 - ad[i + 1]! / 255)
  }
  ctx.putImageData(px, 0, 0)
  return out
}

/** `plain`, the flat picture with its line, as the camera sees it; null without a 2D canvas. */
export function projectedPicture(
  pic: PictureRenderNode,
  p: PictureProjection,
  plain: Laid,
  hasAlpha: boolean,
): Laid | null {
  const { w, h } = pic.box
  const b = p.bounds
  if (w < 1 || h < 1 || b.w < 1 || b.h < 1) return null
  const flat = plain.canvas
  const density = Math.max(
    0.1,
    Math.min(flat.width / plain.w, MAX_SIDE / Math.max(b.w, b.h, plain.w, plain.h)),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(b.w * density))
  canvas.height = Math.max(1, Math.ceil(b.h * density))
  const ctx = context(canvas)
  if (!ctx) return null
  const toLocal = () => ctx.setTransform(density, 0, 0, density, -b.x * density, -b.y * density)
  toLocal()
  for (const f of p.behind) {
    const path = new Path2D(f.path)
    if (f.color !== 'transparent') {
      if (f.blend) {
        const [x0, y0, x1, y1] = f.blend.axis
        const g = ctx.createLinearGradient(x0!, y0!, x1!, y1!)
        g.addColorStop(0, normalizeColor(f.blend.from))
        g.addColorStop(1, normalizeColor(f.blend.to))
        ctx.fillStyle = g
      } else ctx.fillStyle = normalizeColor(f.color)
      ctx.fill(path)
    }
    if (f.stroke) {
      ctx.strokeStyle = normalizeColor(f.stroke)
      ctx.lineWidth = f.strokeWidthPx ?? 1
      ctx.lineJoin = 'round'
      ctx.stroke(path)
    }
  }
  const src = { x: plain.x, y: plain.y, w: plain.w, h: plain.h }
  if (p.relief) {
    // a steep strip stretches the outermost pixels many times over: the half-covered ones at
    // the edge are made solid, or they show as a gap beside the walls
    const fctx = hasAlpha ? null : context(flat)
    if (fctx) {
      fctx.setTransform(1, 0, 0, 1, 0, 0)
      fctx.globalCompositeOperation = 'destination-over'
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        fctx.drawImage(flat, dx, dy)
    }
    const raised = reliefPicture(p, flat, src, canvas.width, canvas.height, density)
    if (!raised) return null
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(raised, 0, 0)
    return { canvas, x: b.x, y: b.y, w: b.w, h: b.h }
  }
  layThrough(ctx, flat, src, p.matrix, p.affine, density)
  if (p.veils.length) {
    // summed on their own layer so that neighbouring strips meet without a seam, then laid
    // only where the picture has pixels
    const layer = document.createElement('canvas')
    layer.width = canvas.width
    layer.height = canvas.height
    const lctx = context(layer)
    if (lctx) {
      lctx.setTransform(density, 0, 0, density, -b.x * density, -b.y * density)
      lctx.globalCompositeOperation = 'lighter'
      for (const v of p.veils) {
        lctx.fillStyle = normalizeColor(v.color)
        lctx.fill(new Path2D(v.path))
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-atop'
      ctx.drawImage(layer, 0, 0)
    }
  }
  return { canvas, x: b.x, y: b.y, w: b.w, h: b.h }
}
