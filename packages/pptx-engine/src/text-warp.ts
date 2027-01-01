/** The curves a text warp lays its text along, read from their definitions (text-warps.ts). */
import { evalGuides } from './custgeom'
import {
  guidesOf,
  handlesOf,
  readPath,
  shapeFrom,
  valueIn,
  type AdjustHandle,
  type PresetShape,
} from './preset-shape'
import { TEXT_WARPS } from './text-warps'

/** A stretch of a warp's path: a Bézier curve of any degree, or the arc of an ellipse (radians). */
export type WarpSegment =
  | { points: Array<[number, number]> }
  | { cx: number; cy: number; rx: number; ry: number; from: number; to: number }

export interface TextWarp {
  paths: WarpSegment[][]
  /** The letters keep their form and stand along the paths, line by line; they are fitted between
   *  each two of them otherwise */
  along: boolean
}

const ALONG = new Set(['textArchUp', 'textArchDown', 'textCircle', 'textButton'])

/** Follow Path: the paths are what a line of text stands on. Its lines are never broken. */
export const warpsAlongPath = (name: string | undefined): boolean => !!name && ALONG.has(name)

const byName = new Map<string, PresetShape>(
  TEXT_WARPS.map(([name, adjust, guides, paths, handles]) => [
    name,
    shapeFrom(adjust, guides, paths, '', '', handles),
  ]),
)

export const TEXT_WARP_NAMES: readonly string[] = TEXT_WARPS.map(([name]) => name)

const radians = (a: number): number => (a / 60000 / 180) * Math.PI

/** The paths of a warp in a box of the given size; undefined for a name there is no warp for. */
export function textWarp(
  name: string,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): TextWarp | undefined {
  const shape = w > 0 && h > 0 ? byName.get(name) : undefined
  if (!shape) return undefined
  const at = valueIn(evalGuides(guidesOf(shape, adjust), w, h))
  const paths = shape.paths.split('|').map((path) => {
    const out: WarpSegment[] = []
    let pen: [number, number] = [0, 0]
    for (const cmd of readPath(`:${path}`).cmds) {
      if (cmd.c === 'A') {
        const [rx, ry] = [at(cmd.arc!.wR), at(cmd.arc!.hR)]
        const [start, sweep] = [radians(at(cmd.arc!.stAng)), radians(at(cmd.arc!.swAng))]
        // The start lies where the ray at that angle meets the ellipse, as in any shape. PowerPoint
        // takes the angles for the ellipse's own from there on: drawn at 200°, the arc of a wide
        // box starts at 200° of its parameter, not at the 224° of the ray.
        const ray = Math.atan2(rx * Math.sin(start), ry * Math.cos(start))
        const cx = pen[0] - rx * Math.cos(ray)
        const cy = pen[1] - ry * Math.sin(ray)
        const to = start + sweep
        out.push({ cx, cy, rx, ry, from: start, to })
        pen = [cx + rx * Math.cos(to), cy + ry * Math.sin(to)]
        continue
      }
      const points = (cmd.pts ?? []).map(([x, y]) => [at(x), at(y)] as [number, number])
      if (!points.length) continue
      if (cmd.c !== 'M') out.push({ points: [pen, ...points] })
      pen = points[points.length - 1]!
    }
    return out
  })
  return { paths, along: ALONG.has(name) }
}

/** The handles of a warp in a box of the given size. */
export function textWarpHandles(
  name: string,
  w: number,
  h: number,
  adjust?: Record<string, number>,
): AdjustHandle[] {
  return handlesOf(w > 0 && h > 0 ? byName.get(name) : undefined, w, h, adjust)
}
