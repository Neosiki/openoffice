/**
 * Effects cast from what is really drawn, not from the frame around it: PowerPoint grows,
 * shrinks and blurs the outline of the pixels, so a cut-out picture glows around the cut-out
 * and its line takes part in the shadow.
 */
import { glowSpread, shadowSigma, type RenderGlow, type RenderShadow } from '@genoffice/pptx-render'
import { algnPoint, normalizeColor } from './konva-adapter'

/** A canvas and where it goes (px of the node's box) */
export interface Laid {
  canvas: HTMLCanvasElement
  x: number
  y: number
  w: number
  h: number
}

const MAX_SIDE = 4096
const MAX_BYTES = 96 * 1024 * 1024

const kept = new Map<string, Laid | null>()
let keptBytes = 0
const bytes = (l: Laid | null) => (l ? l.canvas.width * l.canvas.height * 4 : 0)

/** What `make` gives, kept by its key; the ones used longest ago go first */
export function keepLaid(key: string, make: () => Laid | null): Laid | null {
  const hit = kept.get(key)
  if (hit !== undefined) {
    kept.delete(key)
    kept.set(key, hit)
    return hit
  }
  const made = make()
  kept.set(key, made)
  keptBytes += bytes(made)
  for (const [old, laid] of kept) {
    if ((keptBytes <= MAX_BYTES && kept.size <= 400) || old === key) break
    kept.delete(old)
    keptBytes -= bytes(laid)
  }
  return made
}

export function context2d(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return c.getContext('2d')
  } catch {
    return null
  }
}

interface Sheet extends Laid {
  ctx: CanvasRenderingContext2D
  /** Canvas pixels to a px of the box */
  density: number
}

/** An empty canvas over this part of the box, drawn on in px of the box */
export function sheet(
  x: number,
  y: number,
  w: number,
  h: number,
  wantedDensity: number,
): Sheet | null {
  if (typeof document === 'undefined' || !(w > 0) || !(h > 0)) return null
  const density = Math.min(wantedDensity, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * density))
  canvas.height = Math.max(1, Math.round(h * density))
  const ctx = context2d(canvas)
  if (!ctx) return null
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
  ctx.translate(-x, -y)
  return { canvas, ctx, x, y, w, h, density }
}

const lay = (ctx: CanvasRenderingContext2D, l: Laid, dx = 0, dy = 0) =>
  ctx.drawImage(l.canvas, l.x + dx, l.y + dy, l.w, l.h)

const densityOf = (l: Laid) => l.canvas.width / l.w

/** A blur needs few pixels: three to a sigma */
const blurDensity = (l: Laid, sigma: number) =>
  sigma > 0 ? Math.min(densityOf(l), Math.max(3 / sigma, 0.25)) : densityOf(l)

/** `l` laid all around itself, up to `r` px away */
function layGrown(s: Sheet, l: Laid, r: number): void {
  lay(s.ctx, l)
  // rings close enough that no gap is left between two copies of a thin line
  const rings = Math.min(4, Math.ceil((r * s.density) / 4))
  for (let i = 1; i <= rings; i++) {
    const at = (r * i) / rings
    const turns = Math.max(8, Math.min(40, Math.ceil(2 * Math.PI * at * s.density * 0.5)))
    for (let k = 0; k < turns; k++) {
      const a = (2 * Math.PI * k) / turns
      lay(s.ctx, l, Math.cos(a) * at, Math.sin(a) * at)
    }
  }
}

/** `l` blurred onto its own canvas */
function blurred(l: Sheet, sigma: number): Sheet | null {
  if (!(sigma > 0)) return l
  const out = sheet(l.x, l.y, l.w, l.h, l.density)
  if (!out) return null
  // a filter's lengths are in canvas pixels, whatever the transform
  out.ctx.filter = `blur(${sigma * out.density}px)`
  lay(out.ctx, l)
  out.ctx.filter = 'none'
  return out
}

function tint(s: Sheet, color: string): void {
  s.ctx.globalCompositeOperation = 'source-in'
  s.ctx.fillStyle = normalizeColor(color)
  s.ctx.fillRect(s.x, s.y, s.w, s.h)
}

/** `l` with whatever is there at all made solid: a fill one can see through has an edge too */
function solid(l: Laid, density: number): Sheet | null {
  const s = sheet(l.x, l.y, l.w, l.h, density)
  if (!s) return null
  lay(s.ctx, l)
  s.ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 5; i++) lay(s.ctx, s)
  return s
}

/** Everything that is not `of`, over it and `pad` px around it */
function inverse(of: Laid, pad: number, density: number, dx = 0, dy = 0): Sheet | null {
  const l = solid(of, density)
  if (!l) return null
  const s = sheet(l.x - pad, l.y - pad, l.w + 2 * pad, l.h + 2 * pad, density)
  if (!s) return null
  s.ctx.fillStyle = '#000'
  s.ctx.fillRect(s.x, s.y, s.w, s.h)
  s.ctx.globalCompositeOperation = 'destination-out'
  lay(s.ctx, l, dx, dy)
  s.ctx.globalCompositeOperation = 'source-over'
  return s
}

/** `top` over `below`, as one: PowerPoint casts the shadow of the glow as well */
export function laidOver(below: Laid, top: Laid): Laid {
  const x = Math.min(below.x, top.x)
  const y = Math.min(below.y, top.y)
  const w = Math.max(below.x + below.w, top.x + top.w) - x
  const h = Math.max(below.y + below.h, top.y + top.h) - y
  const s = sheet(x, y, w, h, densityOf(top))
  if (!s) return top
  lay(s.ctx, below)
  lay(s.ctx, top)
  return s
}

export function castGlow(l: Laid, glow: RenderGlow): Laid | null {
  if (!(glow.blurPx > 0)) return null
  const { growPx, sigmaPx } = glowSpread(glow.blurPx)
  const pad = growPx + 3 * sigmaPx + 1
  const s = sheet(l.x - pad, l.y - pad, l.w + 2 * pad, l.h + 2 * pad, blurDensity(l, sigmaPx))
  if (!s) return null
  layGrown(s, l, growPx)
  const out = blurred(s, sigmaPx)
  if (out) tint(out, glow.color)
  return out
}

/** Where an outer shadow puts each point of what casts it, as the numbers of a canvas transform. */
export function shadowMatrix(
  shadow: RenderShadow,
  boxW: number,
  boxH: number,
): [number, number, number, number, number, number] {
  const a = shadow.scaleX ?? 1
  const b = Math.tan(((shadow.skewYDeg ?? 0) * Math.PI) / 180)
  const c = Math.tan(((shadow.skewXDeg ?? 0) * Math.PI) / 180)
  const d = shadow.scaleY ?? 1
  const [ax, ay] = algnPoint(shadow.algn, boxW, boxH)
  return [
    ...[a, b, c, d],
    ax + shadow.offsetX - a * ax - c * ay,
    ay + shadow.offsetY - b * ax - d * ay,
  ] as [number, number, number, number, number, number]
}

/** The shadow alone. `boxW` and `boxH`: the frame a turned or scaled shadow holds on to. */
export function castShadow(l: Laid, shadow: RenderShadow, boxW: number, boxH: number): Laid | null {
  const sigma = shadowSigma(shadow.blurPx)
  if (shadow.inner) {
    // along the edge its direction points at (PowerPoint): the hole moves the other way
    const reach = 3 * sigma + Math.hypot(shadow.offsetX, shadow.offsetY)
    const s = inverse(l, reach, blurDensity(l, sigma), -shadow.offsetX, -shadow.offsetY)
    const soft = s && blurred(s, sigma)
    const out = soft && sheet(l.x, l.y, l.w, l.h, densityOf(l))
    if (!out) return null
    lay(out.ctx, soft)
    tint(out, shadow.color)
    out.ctx.globalCompositeOperation = 'destination-in'
    lay(out.ctx, l)
    return out
  }
  const [a, b, c, d, e, f] = shadowMatrix(shadow, boxW, boxH)
  const map = (x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f]
  const corners = [
    map(l.x, l.y),
    map(l.x + l.w, l.y),
    map(l.x, l.y + l.h),
    map(l.x + l.w, l.y + l.h),
  ]
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  const pad = 3 * sigma + 1
  const [x0, y0] = [Math.min(...xs) - pad, Math.min(...ys) - pad]
  const s = sheet(
    x0,
    y0,
    Math.max(...xs) + pad - x0,
    Math.max(...ys) + pad - y0,
    blurDensity(l, sigma),
  )
  if (!s) return null
  s.ctx.save()
  s.ctx.transform(a, b, c, d, e, f)
  lay(s.ctx, l)
  s.ctx.restore()
  const out = blurred(s, sigma)
  if (out) tint(out, shadow.color)
  return out
}

/**
 * How PowerPoint softens edges by radius r (measured at 2.5, 10 and 25 pt): the outline drawn
 * in by 0.9 r, and that edge blurred with a sigma of a third of r. Nothing is left at the
 * edge itself, half at 0.9 r and all of it at 1.6 r.
 */
export function softenEdges(l: Laid, radiusPx: number): Laid | null {
  if (!(radiusPx > 0)) return l
  const [shrink, sigma] = [radiusPx * 0.9, radiusPx / 3]
  const density = blurDensity(l, sigma)
  const pad = shrink + 3 * sigma + 1
  const around = inverse(l, pad, density)
  const wide = around && sheet(around.x, around.y, around.w, around.h, density)
  if (!wide) return null
  layGrown(wide, around, shrink)
  const soft = blurred(wide, sigma)
  const out = soft && sheet(l.x, l.y, l.w, l.h, densityOf(l))
  if (!out) return null
  lay(out.ctx, l)
  out.ctx.globalCompositeOperation = 'destination-out'
  lay(out.ctx, soft)
  return out
}
