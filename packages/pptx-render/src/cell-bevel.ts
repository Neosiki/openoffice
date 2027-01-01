/**
 * Table cell <a:cell3D> bevel → shading bands along the four edges.
 *
 * PowerPoint draws a beveled cell as a darkened face with four mitred bands of the bevel
 * width. Every band color is `fill × M + S`: M is how much of the fill the light brings out
 * at that depth, S the white of the highlight, which a black cell shows on its own. The table
 * was read from PowerPoint for Windows (black and dark gray cells exported at four times the
 * size, dkEdge material, flood rig lit from the top) for each of its twelve bevels. Turning the
 * light by a quarter moves the whole pattern on by one edge.
 */

export type BevelEdge = 't' | 'r' | 'b' | 'l'

export interface CellBevelRender {
  /** Band width (px) along each edge */
  widthPx: number
  /** Gradient stops per edge; pos 0 = outer edge, 1 = inner edge */
  edges: Record<BevelEdge, Array<{ pos: number; color: string }>>
}

/** [depth 0..1 from the outer edge, times the fill, plus this much white (0..255)] */
type Shade = readonly [number, number, number]

const FACE = 0.86
const EDGES = ['t', 'r', 'b', 'l'] as const

// prettier-ignore
const BEVELS: Record<string, Record<BevelEdge, readonly Shade[]>> = {
  circle: {
    t: [[0, 0.97, 0], [0.14, 0.97, 1], [0.42, 0.86, 38], [0.77, 0.84, 4], [1, 0.86, 0]],
    r: [[0, 0.28, 0], [0.64, 0.36, 0], [0.8, 0.5, 0], [1, 0.86, 0]],
    b: [[0, 0.81, 0], [0.48, 0.73, 2], [1, 0.86, 0]],
    l: [[0, 2.08, 2], [0.08, 2.08, 2], [0.17, 2.03, 21], [0.3, 1.92, 69], [0.42, 1.77, 71], [0.64, 1.45, 18], [0.8, 1.17, 2], [1, 0.86, 0]],
  },
  relaxedInset: {
    t: [[0, 0.95, 0], [0.23, 0.94, 9], [0.36, 0.88, 35], [0.45, 0.84, 31], [0.48, 0.83, 7], [0.52, 0.81, 0], [1, 0.86, 0]],
    r: [[0, 0.27, 0], [0.45, 0.34, 0], [0.48, 1.56, 34], [0.52, 1.97, 46], [0.61, 1.97, 51], [0.73, 1.8, 75], [0.83, 1.45, 15], [0.95, 0.91, 1], [1, 0.86, 0]],
    b: [[0, 0.8, 0], [0.48, 0.72, 2], [0.52, 0.92, 5], [0.55, 0.95, 8], [0.77, 0.91, 28], [1, 0.86, 0]],
    l: [[0, 2.08, 3], [0.08, 2.08, 3], [0.33, 1.83, 76], [0.36, 1.78, 75], [0.45, 1.59, 40], [0.48, 0.64, 8], [0.52, 0.31, 0], [0.83, 0.39, 0], [1, 0.86, 0]],
  },
  cross: {
    t: [[0, 0.84, 0], [0.36, 0.84, 0], [0.52, 0.91, 13], [0.58, 0.86, 0], [1, 0.86, 0]],
    r: [[0, 0.84, 0], [0.36, 0.83, 0], [0.45, 0.27, 0], [0.48, 0.27, 0], [0.58, 0.83, 0], [1, 0.86, 0]],
    b: [[0, 0.83, 0], [0.39, 0.84, 0], [0.48, 0.75, 0], [1, 0.86, 0]],
    l: [[0, 1.17, 22], [0.08, 1.17, 22], [0.11, 0.86, 1], [0.39, 0.86, 1], [0.42, 1.17, 21], [0.45, 1.64, 52], [0.48, 1.97, 38], [0.52, 1.97, 36], [0.55, 1.67, 53], [0.58, 1.19, 22], [0.61, 0.86, 1], [1, 0.86, 0]],
  },
  coolSlant: {
    t: [[0, 0.97, 0], [0.27, 0.97, 0], [0.45, 0.84, 27], [0.55, 0.84, 1], [1, 0.86, 0]],
    r: [[0, 0.28, 0], [0.42, 0.33, 0], [0.61, 0.84, 0], [1, 0.86, 0]],
    b: [[0, 0.81, 0], [0.33, 0.81, 0], [0.42, 0.72, 2], [0.58, 0.84, 0], [1, 0.86, 0]],
    l: [[0, 2.08, 0], [0.27, 2.08, 4], [0.36, 1.94, 58], [0.52, 1.14, 4], [0.58, 0.88, 0], [1, 0.86, 0]],
  },
  angle: {
    t: [[0, 0.94, 17], [0.8, 0.94, 17], [1, 0.86, 0]],
    r: [[0, 0.34, 0], [0.89, 0.34, 0], [0.98, 0.53, 0], [1, 0.86, 0]],
    b: [[0, 0.78, 0], [1, 0.86, 0]],
    l: [[0, 1.92, 70], [0.89, 1.92, 70], [0.98, 1.5, 44], [1, 0.86, 0]],
  },
  softRound: {
    t: [[0, 0.84, 30], [0.08, 0.84, 30], [0.14, 0.84, 0], [1, 0.86, 0]],
    r: [[0, 0.39, 0], [0.08, 0.39, 0], [0.17, 1.08, 2], [0.26, 1.31, 4], [0.57, 1.03, 0], [1, 0.86, 0]],
    b: [[0, 0.75, 1], [0.23, 0.83, 9], [1, 0.86, 0]],
    l: [[0, 1.55, 43], [0.08, 1.55, 43], [0.14, 0.8, 0], [0.23, 0.44, 0], [1, 0.86, 0]],
  },
  convex: {
    t: [[0, 0.86, 0], [0.08, 0.86, 0], [0.39, 0.86, 36], [0.73, 0.97, 1], [0.86, 0.94, 0], [0.89, 0.92, 13], [1, 0.86, 0]],
    r: [[0, 0.81, 0], [0.08, 0.81, 0], [0.23, 0.39, 0], [0.86, 0.22, 0], [0.89, 0.31, 0], [0.95, 0.73, 0], [1, 0.86, 0]],
    b: [[0, 0.83, 0], [0.39, 0.75, 2], [1, 0.86, 0]],
    l: [[0, 1.17, 21], [0.08, 1.17, 21], [0.11, 0.88, 2], [0.27, 1.45, 15], [0.39, 1.7, 63], [0.52, 1.86, 77], [0.86, 2.06, 2], [0.89, 2.05, 1], [0.92, 1.88, 52], [0.95, 1.52, 47], [1, 0.86, 0]],
  },
  slope: {
    t: [[0, 0.94, 0], [0.14, 0.97, 4], [0.2, 0.91, 27], [0.27, 0.84, 2], [0.64, 0.75, 2], [0.86, 0.81, 0], [0.92, 0.72, 2], [1, 0.86, 0]],
    r: [[0, 0.25, 0], [0.17, 0.28, 0], [0.23, 0.38, 0], [0.36, 0.8, 0], [0.48, 0.84, 0], [0.58, 1.09, 2], [0.64, 1.69, 65], [0.67, 1.91, 52], [0.7, 2.05, 11], [0.73, 2.08, 0], [0.86, 2.08, 0], [0.89, 2.06, 13], [0.92, 1.83, 38], [0.95, 1.45, 40], [1, 0.86, 0]],
    b: [[0, 0.78, 0], [0.55, 0.84, 2], [0.61, 0.91, 27], [0.7, 0.94, 0], [0.83, 0.94, 0], [0.86, 0.95, 2], [0.92, 0.84, 28], [0.95, 0.84, 9], [1, 0.86, 0]],
    l: [[0, 2.08, 0], [0.14, 2.08, 0], [0.17, 2.05, 11], [0.2, 1.91, 52], [0.23, 1.69, 65], [0.3, 1.09, 2], [0.39, 0.84, 0], [0.52, 0.8, 0], [0.64, 0.38, 0], [0.7, 0.28, 0], [0.92, 0.31, 0], [0.95, 0.45, 0], [1, 0.86, 0]],
  },
  divot: {
    t: [[0, 0.95, 0], [0.14, 0.97, 3], [0.27, 0.88, 35], [0.55, 0.81, 1], [0.83, 0.84, 0], [0.89, 0.83, 25], [1, 0.86, 0]],
    r: [[0, 0.28, 0], [0.45, 0.44, 0], [0.52, 0.55, 0], [0.55, 1.12, 0], [0.58, 0.84, 0], [0.83, 0.84, 0], [0.86, 0.48, 0], [0.89, 0.41, 0], [1, 0.86, 0]],
    b: [[0, 0.81, 0], [0.3, 0.73, 2], [0.55, 0.86, 0], [0.83, 0.84, 0], [0.89, 0.73, 2], [1, 0.86, 0]],
    l: [[0, 2.06, 5], [0.08, 2.06, 5], [0.27, 1.78, 72], [0.39, 1.5, 21], [0.52, 1.12, 2], [0.55, 0.75, 0], [0.58, 0.84, 0], [0.83, 0.84, 0], [0.86, 1.47, 7], [0.89, 1.45, 24], [1, 0.86, 0]],
  },
  riblet: {
    t: [[0, 0.95, 0], [0.23, 0.97, 4], [0.48, 0.89, 30], [0.55, 0.83, 27], [0.64, 0.84, 1], [0.7, 0.84, 0], [0.89, 0.92, 0], [0.95, 0.88, 27], [1, 0.86, 0]],
    r: [[0, 0.28, 0], [0.52, 0.36, 0], [0.73, 0.84, 0], [0.83, 0.84, 0], [0.89, 0.3, 0], [1, 0.86, 0]],
    b: [[0, 0.81, 0], [0.52, 0.72, 2], [0.64, 0.83, 0], [0.92, 0.78, 1], [1, 0.86, 0]],
    l: [[0, 2.08, 6], [0.08, 2.08, 6], [0.33, 1.94, 67], [0.42, 1.84, 78], [0.52, 1.53, 30], [0.58, 1.17, 7], [0.73, 0.84, 0], [0.83, 0.84, 0], [0.86, 1.31, 13], [0.89, 1.98, 24], [0.92, 1.61, 62], [0.95, 1.12, 23], [0.98, 0.84, 0], [1, 0.86, 0]],
  },
  hardEdge: {
    t: [[0, 0.91, 0], [0.16, 0.91, 3], [0.21, 0.91, 21], [0.3, 0.84, 0], [0.87, 0.75, 1], [1, 0.86, 0]],
    r: [[0, 0.23, 0], [0.12, 0.23, 0], [0.21, 0.8, 0], [0.54, 0.84, 0], [0.59, 1.41, 32], [0.63, 2.05, 15], [0.73, 1.78, 72], [0.82, 1.42, 14], [0.96, 0.88, 0], [1, 0.86, 0]],
    b: [[0, 0.78, 0], [0.54, 0.84, 0], [0.63, 0.92, 6], [0.73, 0.91, 31], [1, 0.86, 0]],
    l: [[0, 2.05, 0], [0.12, 2.05, 0], [0.16, 2.03, 10], [0.21, 1.61, 61], [0.26, 0.98, 14], [0.3, 0.84, 0], [0.59, 0.84, 0], [0.68, 0.28, 0], [0.87, 0.42, 0], [1, 0.86, 0]],
  },
  artDeco: {
    t: [[0, 0.94, 12], [0.2, 0.86, 23], [0.33, 0.84, 2], [0.39, 0.95, 0], [0.73, 0.86, 23], [0.86, 0.84, 5], [1, 0.86, 0]],
    r: [[0, 0.33, 0], [0.2, 0.36, 0], [0.3, 0.7, 0], [0.33, 0.58, 0], [0.36, 0.27, 0], [0.73, 0.34, 0], [0.86, 0.48, 0], [1, 0.86, 0]],
    b: [[0, 0.78, 0], [0.73, 0.75, 1], [1, 0.86, 0]],
    l: [[0, 1.97, 51], [0.08, 1.97, 51], [0.11, 1.89, 64], [0.2, 1.5, 23], [0.3, 1.02, 6], [0.33, 1.33, 1], [0.36, 2.08, 0], [0.39, 2.08, 4], [0.52, 1.94, 64], [0.55, 1.89, 66], [0.86, 1.2, 2], [1, 0.86, 0]],
  },
}

/** Light-rig dir → eighths of a turn clockwise from the top */
const DIR_EIGHTHS: Record<string, number> = { t: 0, tr: 1, r: 2, br: 3, b: 4, bl: 5, l: 6, tl: 7 }

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** #RRGGBBAA alpha suffix (translucent fills keep it on the face and the bands) */
function alphaOf(hex: string): string {
  const h = hex.replace('#', '')
  return h.length === 8 ? h.slice(6, 8).toUpperCase() : ''
}

function shade(rgb: [number, number, number], m: number, s: number, alpha: string): string {
  const hex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * m + s)))
      .toString(16)
      .padStart(2, '0')
  return '#' + rgb.map(hex).join('').toUpperCase() + alpha
}

/** What a band has at one depth, between the two stops around it. */
function at(band: readonly Shade[], pos: number): Shade {
  const i = band.findIndex((s) => s[0] >= pos)
  const b = band[i]!
  if (i === 0 || b[0] === pos) return [pos, b[1], b[2]]
  const a = band[i - 1]!
  const k = (pos - a[0]) / (b[0] - a[0])
  return [pos, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/** Light from a corner: halfway between the two sides it is between. */
function halfway(a: readonly Shade[], b: readonly Shade[]): Shade[] {
  const depths = [...new Set([...a, ...b].map((s) => s[0]))].sort((x, y) => x - y)
  return depths.map((pos) => {
    const p = at(a, pos)
    const q = at(b, pos)
    return [pos, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]
  })
}

/** Darkened face color of a beveled cell (#RRGGBB). */
export function bevelFaceColor(fill: string): string {
  return shade(parseHex(fill), FACE, 0, alphaOf(fill))
}

export function buildCellBevel(
  fill: string,
  widthPx: number,
  preset: string | undefined,
  lightDir: string | undefined,
): CellBevelRender {
  const rgb = parseHex(fill)
  const alpha = alphaOf(fill)
  const bands = BEVELS[preset ?? 'circle'] ?? BEVELS['circle']!
  const eighths = DIR_EIGHTHS[lightDir ?? 't'] ?? 0
  const quarter = Math.floor(eighths / 2)
  const edges = {} as CellBevelRender['edges']
  EDGES.forEach((edge, i) => {
    const lit = (turns: number) => bands[EDGES[(i - turns + 8) % 4]!]
    const band = eighths % 2 ? halfway(lit(quarter), lit(quarter + 1)) : lit(quarter)
    edges[edge] = band.map(([pos, m, s]) => ({ pos, color: shade(rgb, m, s, alpha) }))
  })
  return { widthPx, edges }
}
