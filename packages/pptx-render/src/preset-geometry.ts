/**
 * Preset geometry → SVG paths (local px, relative to the element box top-left). The shapes come
 * from their definitions (`@genoffice/pptx-engine/preset-shape`); connectors are worked out here,
 * their flips and elbows included.
 */
import { presetGeometry } from '@genoffice/pptx-engine/preset-shape'

/** Connector/line presets (rendered as polylines instead of closed shapes). */
const CONNECTOR_RE = /^(line|lineInv|straightConnector\d?|bentConnector\d|curvedConnector\d)$/

export function isConnectorPreset(preset: string | undefined): boolean {
  return !!preset && CONNECTOR_RE.test(preset)
}

/**
 * Connector points: start/end are decided by flips (xfrm box + flipH/flipV express direction).
 * Flips are baked directly into the points (the render layer no longer scale-flips this node).
 *
 * bentConnector: Manhattan polyline, elbow positions controlled by adj1/adj2.
 * curvedConnector: the same points; `connectorPath` rounds the elbows.
 */
export function connectorPoints(
  preset: string,
  w: number,
  h: number,
  flipH: boolean,
  flipV: boolean,
  adjust?: Record<string, number>,
): number[] {
  let pts: number[]
  if (/^bentConnector|^curvedConnector/.test(preset)) {
    pts = bentConnectorPts(preset, w, h, adjust)
  } else {
    // line / straightConnector: the two ends of a straight line; lineInv is the other diagonal
    pts = preset === 'lineInv' ? [0, h, w, 0] : [0, 0, w, h]
  }
  if (flipH) for (let i = 0; i < pts.length; i += 2) pts[i] = w - pts[i]!
  if (flipV) for (let i = 1; i < pts.length; i += 2) pts[i] = h - pts[i]!
  return pts
}

/**
 * Elbow computation for bent/curved connectors (no flips; the caller bakes flips in).
 * Per the OOXML spec:
 * - bentConnector2: 1 elbow (horizontal→vertical, elbow at the end x)
 * - bentConnector3: 2 elbows (horizontal→vertical→horizontal, adj1 sets the first segment's end x, default 50%)
 * - bentConnector4: 3 elbows, adj1 = first-segment x fraction, adj2 = second-segment y fraction (default 50% each)
 * - bentConnector5: 4 elbows, adj1/adj2/adj3 by analogy
 */
function bentConnectorPts(
  preset: string,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): number[] {
  const n = parseInt(preset.slice(-1), 10) || 2
  // a fraction of a narrow box: an elbow that stands clear of it can be a hundred widths away
  const adj = (name: string, dflt: number) =>
    Number.isFinite(adjust?.[name]) ? adjust![name]! / 100000 : dflt

  if (n <= 2) {
    // bentConnector2: (0,0) → (w,0) → (w,h) — one right-angle elbow, not adjustable
    return [0, 0, w, 0, w, h]
  } else if (n === 3) {
    // bentConnector3: adj1 sets which x the first horizontal segment reaches (0..1, default 50%)
    const a1 = adj('adj1', 0.5)
    const mx = w * a1
    return [0, 0, mx, 0, mx, h, w, h]
  } else if (n === 4) {
    // bentConnector4: adj1 = first-segment x fraction, adj2 = second-segment y fraction (default 50% each)
    const a1 = adj('adj1', 0.5)
    const a2 = adj('adj2', 0.5)
    const mx = w * a1
    const my = h * a2
    return [0, 0, mx, 0, mx, my, w, my, w, h]
  } else {
    // bentConnector5: adj1=x1, adj2=y1, adj3=x2 (the two x legs split y into three parts)
    const a1 = adj('adj1', 0.5)
    const a2 = adj('adj2', 0.5)
    const a3 = adj('adj3', 0.5)
    const x1 = w * a1
    const y1 = h * a2
    const x2 = w * a3
    return [0, 0, x1, 0, x1, y1, x2, y1, x2, h, w, h]
  }
}

/**
 * SVG bezier control points for curved connectors (each segment: [cp1x,cp1y,cp2x,cp2y,ex,ey]).
 * As ECMA-376 defines them, each elbow of the bent connector is rounded from the middle of the
 * leg before it to the middle of the leg after it; the first and last curves run to the ends.
 * An empty array means no curve (use the polyline points directly).
 */
export function connectorBezier(pts: number[]): number[] {
  // At least 3 points are needed to bend (2 points is just a straight line)
  const elbows = pts.length / 2 - 2
  const bezier: number[] = []
  let [fromX, fromY] = [pts[0]!, pts[1]!]
  for (let i = 1; i <= elbows; i++) {
    const [x, y, nextX, nextY] = pts.slice(i * 2, i * 2 + 4) as [number, number, number, number]
    const toX = i === elbows ? nextX : (x + nextX) / 2
    const toY = i === elbows ? nextY : (y + nextY) / 2
    bezier.push((fromX + x) / 2, (fromY + y) / 2, (x + toX) / 2, (y + toY) / 2, toX, toY)
    fromX = toX
    fromY = toY
  }
  return bezier
}

/** The path through the points of a connector (see `connectorPoints`), as SVG path data. */
export function connectorPath(preset: string, pts: number[]): string {
  const px = (list: number[]) => list.map((v) => Math.round(v * 100) / 100).join(' ')
  const curves = /^curvedConnector/.test(preset) ? connectorBezier(pts) : []
  const [op, step, rest] = curves.length
    ? (['C', 6, curves] as const)
    : (['L', 2, pts.slice(2)] as const)
  let path = `M ${px(pts.slice(0, 2))}`
  for (let i = 0; i + step <= rest.length; i += step)
    path += ` ${op} ${px(rest.slice(i, i + step))}`
  return path
}

export interface PresetPathResult {
  /** Main path, fill + stroke */
  path?: string
  /** What is filled, when it is not what is stroked (an arc's sector) */
  fillPath?: string
  /** What is stroked besides `path` (arcs, brackets, the inner edges of a cube) */
  strokePath?: string
}

/** Normalized path (0..1 coordinates) → local px path: even-indexed numbers × w, odd × h (the engine always outputs numbers in x y pairs). */
export function scaleUnitPath(d: string, w: number, h: number): string {
  let i = 0
  return d
    .split(' ')
    .map((tok) => {
      const n = Number(tok)
      if (!Number.isFinite(n)) return tok
      return String(Math.round(n * (i++ % 2 === 0 ? w : h) * 100) / 100)
    })
    .join(' ')
}

/** The outline of a preset in a box; null for a name there is no shape for. */
export function presetPath(
  preset: string | undefined,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): PresetPathResult | null {
  const g = presetGeometry(preset, w, h, adjust)
  if (!g) return null
  const { path, fillPath, strokePath } = g
  return {
    ...(path ? { path: scaleUnitPath(path, w, h) } : {}),
    ...(fillPath ? { fillPath: scaleUnitPath(fillPath, w, h) } : {}),
    ...(strokePath ? { strokePath: scaleUnitPath(strokePath, w, h) } : {}),
  }
}
