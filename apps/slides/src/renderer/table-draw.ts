/**
 * What a drag of the table pen or the eraser means (measured on PowerPoint for Windows). It goes down
 * or across from where it began, whichever it does more; clearly aslant within one cell it is that
 * cell's diagonal border. The pen beside every table frames a new one. All in px of the slide.
 */
import type { RenderSlide, TableRenderNode } from '@genoffice/pptx-render'
import { tableCellAtPoint, tableLocalPointFromStage } from './table-hit'
import type { Axis } from './table-target'

export type TableTool = 'pen' | 'eraser'
export interface Point {
  x: number
  y: number
}
export type TableGesture =
  | {
      kind: 'line'
      table: TableRenderNode
      /** 'cols' for a line that goes down */
      axis: Axis
      /** in the table as it is seen, from its top left corner */
      at: number
      from: number
      to: number
    }
  | {
      kind: 'diagonal'
      table: TableRenderNode
      cell: TableRenderNode['cells'][number]
      preset: 'diagonalDown' | 'diagonalUp'
    }
  | { kind: 'table'; x: number; y: number; w: number; h: number }

/** A line of the table this close is the one meant (screen px) */
export const NEAR_PX = 8
/** A pen that has moved less than this has drawn nothing (screen px) */
const LEAST_PX = 4
/** This much of the way aside is aslant */
const ASLANT = 1 / 3

const last = (xs: readonly number[]) => xs[xs.length - 1] ?? 0

/** The grid lines of the table as it is seen: `gridX` is in the order of the file */
export const linesOf = (table: TableRenderNode, axis: Axis): number[] =>
  axis === 'rows'
    ? table.gridY
    : table.rtl
      ? table.gridX.map((x) => last(table.gridX) - x).reverse()
      : table.gridX

function tableUnder(slide: RenderSlide, p: Point, near: number) {
  for (const node of [...slide.nodes].reverse()) {
    if (node.type !== 'table' || node.locked || node.decoration) continue
    const { x, y } = tableLocalPointFromStage(p, node.box)
    if (x < -near || y < -near) continue
    if (x <= last(node.gridX) + near && y <= last(node.gridY) + near) return { table: node, x, y }
  }
  return null
}

/** null when it means nothing. `zoom`: how much larger than its px the slide is shown. */
export function tableGesture(
  slide: RenderSlide,
  tool: TableTool,
  a: Point,
  b: Point,
  zoom: number,
): TableGesture | null {
  const near = NEAR_PX / zoom
  const moved = Math.hypot(b.x - a.x, b.y - a.y) * zoom >= LEAST_PX
  if (tool === 'pen' && !moved) return null
  const under = tableUnder(slide, a, near)
  if (!under) {
    const [w, h] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)]
    if (tool === 'eraser' || Math.min(w, h) * zoom < LEAST_PX) return null
    return { kind: 'table', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h }
  }
  const { table } = under
  const end = tableLocalPointFromStage(b, table.box)
  const [dx, dy] = [end.x - under.x, end.y - under.y]
  if (tool === 'pen' && Math.min(Math.abs(dx), Math.abs(dy)) > hypotOf(dx, dy) * ASLANT) {
    const cell = tableCellAtPoint(table, under)
    if (cell && cell === tableCellAtPoint(table, end))
      return { kind: 'diagonal', table, cell, preset: dx * dy > 0 ? 'diagonalDown' : 'diagonalUp' }
  }
  const away = (axis: Axis, v: number) =>
    Math.min(...linesOf(table, axis).map((line) => Math.abs(line - v)))
  // an eraser that is only pressed is on the line that is closest
  const down = moved ? Math.abs(dy) > Math.abs(dx) : away('cols', under.x) <= away('rows', under.y)
  return down
    ? { kind: 'line', table, axis: 'cols', at: under.x, from: under.y, to: end.y }
    : { kind: 'line', table, axis: 'rows', at: under.y, from: under.x, to: end.x }
}
const hypotOf = (dx: number, dy: number) => Math.max(Math.abs(dx), Math.abs(dy))

export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** What is about to come or go, in the table as it is seen: the engine goes by the same rule */
export function gestureLines(gesture: TableGesture, tool: TableTool, zoom: number): Segment[] {
  if (gesture.kind === 'table') return []
  if (gesture.kind === 'diagonal') {
    const { x, y, w, h } = gesture.cell
    const up = gesture.preset === 'diagonalUp'
    return [{ x1: x, y1: up ? y + h : y, x2: x + w, y2: up ? y : y + h }]
  }
  const { table, axis } = gesture
  const near = NEAR_PX / zoom
  const down = axis === 'cols'
  const lines = linesOf(table, axis)
  const closest = lines.reduce((best, line) =>
    Math.abs(line - gesture.at) < Math.abs(best - gesture.at) ? line : best,
  )
  const onLine = Math.abs(closest - gesture.at) <= near
  if (!onLine && (tool === 'eraser' || gesture.at < 0 || gesture.at > last(lines))) return []
  const at = onLine ? closest : gesture.at
  if (tool === 'eraser' && (at === lines[0] || at === last(lines))) return []

  const along = linesOf(table, down ? 'rows' : 'cols')
  const [from, to] = [Math.min(gesture.from, gesture.to), Math.max(gesture.from, gesture.to)]
  const spans = along.slice(1).map((end, i) => [along[i]!, end] as const)
  const passed = spans.filter(([a, b]) => Math.min(to, b) - Math.max(from, a) > near)
  if (!passed.length)
    passed.push(...spans.filter(([a, b]) => (from + to) / 2 >= a && (from + to) / 2 < b))

  const segments = new Map<string, Segment>()
  for (const [a, b] of passed) {
    const mid = (a + b) / 2
    const cell = tableCellAtPoint(table, down ? { x: at, y: mid } : { x: mid, y: at })
    const start = cell && (down ? cell.x : cell.y)
    const inside = start !== undefined && at - start > 0.5
    // a merged cell has no line inside it to erase, and is divided all along
    if (inside && tool === 'eraser') continue
    const [p, q] =
      inside && cell ? (down ? [cell.y, cell.y + cell.h] : [cell.x, cell.x + cell.w]) : [a, b]
    segments.set(
      `${p}`,
      down ? { x1: at, y1: p!, x2: at, y2: q! } : { x1: p!, y1: at, x2: q!, y2: at },
    )
  }
  return [...segments.values()]
}
