/**
 * Where a pattern fill's dots lie. PowerPoint starts them at the top-left corner of the page
 * and keeps them there: a shape that is turned or flipped, by itself or with its group, turns
 * over dots that stay put. A fill is drawn in the coordinates of its shape, so it carries the
 * way from there to the page.
 */
import type { PlacedBox } from './coords'
import type {
  ChartRenderNode,
  GroupRenderNode,
  PictureRenderNode,
  RenderFill,
  RenderNode,
  ShapeRenderNode,
  TableRenderNode,
} from './render-tree'

/** [a, b, c, d, e, f] of a 2D transform, as a canvas takes it: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type PlaneMatrix = [number, number, number, number, number, number]

const PAGE: PlaneMatrix = [1, 0, 0, 1, 0, 0]

/** The points of `n` mapped first by `n`, then by `m`. */
function through(m: PlaneMatrix, n: PlaneMatrix): PlaneMatrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

/** From the inside of a box (its top-left corner is 0,0) to what the box lies in. */
function outOfBox(box: PlacedBox): PlaneMatrix {
  const turn = (box.rotationDeg * Math.PI) / 180
  // a quarter turn is exact: its dots have to fall on whole ones
  const cos = box.rotationDeg % 90 === 0 ? Math.round(Math.cos(turn)) : Math.cos(turn)
  const sin = box.rotationDeg % 90 === 0 ? Math.round(Math.sin(turn)) : Math.sin(turn)
  const sx = box.flipH ? -1 : 1
  const sy = box.flipV ? -1 : 1
  const [a, b, c, d] = [cos * sx, sin * sx, -sin * sy, cos * sy]
  const cx = box.w / 2
  const cy = box.h / 2
  return [a, b, c, d, box.x + cx - a * cx - c * cy, box.y + cy - b * cx - d * cy]
}

function pin(fill: RenderFill | undefined, m: PlaneMatrix, at?: { x: number; y: number }): void {
  if (fill?.kind === 'pattern') fill.toPage = at ? through(m, [1, 0, 0, 1, at.x, at.y]) : m
}

/** Tells every pattern fill under these nodes the way to the page. */
export function pinPatterns(nodes: RenderNode[], outer: PlaneMatrix = PAGE): void {
  for (const node of nodes) {
    const m = through(outer, outOfBox(node.box))
    switch (node.type) {
      case 'group':
        pinPatterns((node as GroupRenderNode).children, m)
        break
      case 'picture':
        pin((node as PictureRenderNode).fill, m)
        break
      case 'table': {
        const table = node as TableRenderNode
        pin(table.bgFill, m)
        for (const cell of table.cells) pin(cell.fill, m, cell)
        break
      }
      case 'chart': {
        const chart = node as ChartRenderNode
        pin(chart.bgFill, m)
        pin(chart.plotRect?.fill, m, chart.plotRect)
        for (const bar of chart.bars) pin(bar.fill, m, bar)
        break
      }
      case 'shape':
      case 'text': {
        const shape = node as ShapeRenderNode
        pin(shape.fill, m)
        pin(shape.fillOverlay, m)
      }
    }
  }
}
