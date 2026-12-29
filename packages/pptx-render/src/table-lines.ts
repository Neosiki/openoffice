/**
 * The lines of a table as strokes, the way PowerPoint for Windows draws them (measured there):
 * those across lie over those down, the ones from corner to corner over both. Where a line ends
 * at others that cross it, it goes on to their far side, so that corners are closed; not where the
 * next cell goes on with a line as thick.
 */
import type { Stroke, TableElement } from '@genoffice/pptx-engine'
import { resolveStroke } from './fill'
import type { Viewport } from './coords'
import type { RenderStroke } from './render-tree'

/** A straight stroke, px from the corner of the table's box */
export interface TableLine {
  x1: number
  y1: number
  x2: number
  y2: number
  stroke: RenderStroke
}

/** A compound line's strands: where across the line the middle of each is and how wide it is, in parts of its width */
export const STRANDS: Record<string, ReadonlyArray<readonly [number, number]>> = {
  dbl: [
    [-1 / 3, 1 / 3],
    [1 / 3, 1 / 3],
  ],
  thickThin: [
    [-0.2, 0.6],
    [0.4, 0.2],
  ],
  thinThick: [
    [-0.4, 0.2],
    [0.2, 0.6],
  ],
  tri: [
    [-5 / 12, 1 / 6],
    [0, 1 / 3],
    [5 / 12, 1 / 6],
  ],
}

function strandsOf(line: TableLine): TableLine[] {
  const { compound, ...stroke } = line.stroke
  const strands = compound && STRANDS[compound]
  if (!strands) return [line]
  const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1) || 1
  // the first strand is the one on the left of somebody going along the line
  const across = { x: -(line.y2 - line.y1) / length, y: (line.x2 - line.x1) / length }
  return strands.map(([at, part]) => {
    const [dx, dy] = [across.x * at * stroke.widthPx, across.y * at * stroke.widthPx]
    return {
      x1: line.x1 + dx,
      y1: line.y1 + dy,
      x2: line.x2 + dx,
      y2: line.y2 + dy,
      stroke: { ...stroke, widthPx: stroke.widthPx * part },
    }
  })
}

/** Straight strokes that go on in each other are one, unless a pattern would start over. */
function joined(lines: TableLine[]): TableLine[] {
  const out: TableLine[] = []
  for (const line of lines) {
    const last = out[out.length - 1]
    if (
      last &&
      last.stroke === line.stroke &&
      !line.stroke.dash &&
      Math.abs(last.x2 - line.x1) < 1e-6 &&
      Math.abs(last.y2 - line.y1) < 1e-6
    )
      out[out.length - 1] = { ...last, x2: line.x2, y2: line.y2 }
    else out.push({ ...line })
  }
  return out
}

/** `gridX` and `gridY`: where the columns and rows begin and end, in the order of the file. */
export function tableLinesPx(
  el: Pick<TableElement, 'lines' | 'rtl'>,
  gridX: readonly number[],
  gridY: readonly number[],
  diagonals: ReadonlyArray<{
    x: number
    y: number
    w: number
    h: number
    down?: Stroke
    up?: Stroke
  }>,
  vp: Viewport,
): TableLine[] {
  const known = new Map<Stroke, RenderStroke | undefined>()
  const px = (stroke: Stroke | undefined): RenderStroke | undefined => {
    if (!stroke) return undefined
    if (!known.has(stroke)) known.set(stroke, resolveStroke(stroke, vp))
    return known.get(stroke)
  }
  const h = (el.lines?.h ?? []).map((row) => row.map(px))
  const v = (el.lines?.v ?? []).map((row) => row.map(px))
  const wide = gridX[gridX.length - 1] ?? 0
  const reach = (
    own: RenderStroke,
    next: RenderStroke | undefined,
    crossing: Array<RenderStroke | undefined>,
  ) =>
    next && next.widthPx >= own.widthPx
      ? 0
      : Math.max(0, ...crossing.map((line) => line?.widthPx ?? 0)) / 2

  const downward = Array.from({ length: gridX.length }, (_col, i) =>
    v.flatMap((row, r): TableLine[] => {
      const stroke = row[i]
      if (!stroke) return []
      const x = el.rtl ? wide - gridX[i]! : gridX[i]!
      return [
        {
          x1: x,
          y1: gridY[r]! - reach(stroke, v[r - 1]?.[i], [h[r]?.[i - 1], h[r]?.[i]]),
          x2: x,
          y2: gridY[r + 1]! + reach(stroke, v[r + 1]?.[i], [h[r + 1]?.[i - 1], h[r + 1]?.[i]]),
          stroke,
        },
      ]
    }),
  )
  const across = h.map((row, i) => {
    const runs = row.flatMap((stroke, c): TableLine[] => {
      if (!stroke) return []
      const from = gridX[c]! - reach(stroke, row[c - 1], [v[i - 1]?.[c], v[i]?.[c]])
      const to = gridX[c + 1]! + reach(stroke, row[c + 1], [v[i - 1]?.[c + 1], v[i]?.[c + 1]])
      return [
        el.rtl
          ? { x1: wide - to, y1: gridY[i]!, x2: wide - from, y2: gridY[i]!, stroke }
          : { x1: from, y1: gridY[i]!, x2: to, y2: gridY[i]!, stroke },
      ]
    })
    return el.rtl ? runs.reverse() : runs
  })
  const corners = diagonals.flatMap(({ x, y, w, h: high, down, up }): TableLine[] => {
    // a table from right to left is drawn in the mirror, its diagonals as well
    const falling = px(el.rtl ? up : down)
    const rising = px(el.rtl ? down : up)
    return [
      ...(falling ? [{ x1: x, y1: y, x2: x + w, y2: y + high, stroke: falling }] : []),
      ...(rising ? [{ x1: x, y1: y + high, x2: x + w, y2: y, stroke: rising }] : []),
    ]
  })
  return [...[...downward, ...across].flatMap(joined), ...corners].flatMap(strandsOf)
}
