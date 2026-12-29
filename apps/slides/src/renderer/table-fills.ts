/**
 * Two cells that meet between pixels each cover the pixel in part, and what lies under the table shows
 * through as a faint line, where PowerPoint draws none. Drawn as one path they cover it together.
 */
import type { TableRenderNode } from '@genoffice/pptx-render'

type Cell = TableRenderNode['cells'][number]

/** The part of a cell its fill is for: a bevel has bands of its own around that */
export function cellFace({ x, y, w, h, bevel }: Cell): {
  x: number
  y: number
  width: number
  height: number
} {
  const ring = bevel?.widthPx ?? 0
  return { x: x + ring, y: y + ring, width: w - 2 * ring, height: h - 2 * ring }
}

/** One path for all the cells of a color */
export function solidCells(table: Pick<TableRenderNode, 'cells'>): Map<string, string> {
  const paths = new Map<string, string>()
  for (const cell of table.cells) {
    if (cell.fill.kind !== 'solid') continue
    const { color } = cell.fill
    const { x, y, width, height } = cellFace(cell)
    paths.set(color, `${paths.get(color) ?? ''}M${x} ${y}h${width}v${height}h${-width}z`)
  }
  return paths
}
