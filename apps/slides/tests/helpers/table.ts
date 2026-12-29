import type { TableRenderNode } from '@genoffice/pptx-render'

type Cell = TableRenderNode['cells'][number]
const W = 100
const H = 40

/** A table of `rows` by `cols` cells of 100 x 40 px; `merged` gives cells that stand for several */
export function makeTable(
  rows: number,
  cols: number,
  {
    merged = [],
    ...over
  }: Partial<TableRenderNode> & {
    merged?: Array<{ row: number; col: number; gridSpan?: number; rowSpan?: number }>
  } = {},
): TableRenderNode {
  const cells: Cell[] = []
  const taken = new Set<string>()
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      if (taken.has(`${row},${col}`)) continue
      const { gridSpan = 1, rowSpan = 1 } = merged.find((m) => m.row === row && m.col === col) ?? {}
      for (let r = 0; r < rowSpan; r++)
        for (let c = 0; c < gridSpan; c++) taken.add(`${row + r},${col + c}`)
      cells.push({
        x: over.rtl ? (cols - col - gridSpan) * W : col * W,
        y: row * H,
        w: gridSpan * W,
        h: rowSpan * H,
        row,
        col,
        ...(gridSpan > 1 ? { gridSpan } : {}),
        ...(rowSpan > 1 ? { rowSpan } : {}),
        fill: { kind: 'none' },
        text: { insets: { l: 9.6, t: 4.8, r: 9.6, b: 4.8 }, lines: [] },
      } as unknown as Cell)
    }
  return {
    id: 'tbl',
    sourceId: 'tbl',
    type: 'table',
    box: { x: 50, y: 60, w: cols * W, h: rows * H, rotationDeg: 0 },
    cells,
    lines: [],
    gridX: Array.from({ length: cols + 1 }, (_, i) => i * W),
    gridY: Array.from({ length: rows + 1 }, (_, i) => i * H),
    ...over,
  } as unknown as TableRenderNode
}
