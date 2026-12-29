/**
 * What the mouse finds at a table besides its cells (measured on PowerPoint for Windows). Around any
 * table an arrow picks whole rows and columns. In the one selected, dragging the line between two
 * columns moves it, and the outer one makes the table wider; a double click on a line fits the column
 * before it to its text. The line under a row makes the row higher. A line is there only where it is
 * seen: not across a merged cell.
 */
import { useState } from 'react'
import { Group, Line, Rect } from 'react-konva'
import type Konva from 'konva'
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { Axis, Span } from './table-target'
import { EDGE_GRIP_PX } from './text-hit-area'

/** How broad the strips around a table are in which its rows and columns can be picked (screen px) */
const PICK_PX = 8
/** The narrowest a column and the lowest a row is dragged to (px of the slide) */
const LEAST = { cols: 12, rows: 10 }

const arrow = (d: string, hot: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">' +
      `<path d="${d}" fill="#000" stroke="#fff" stroke-linejoin="round"/></svg>`,
  )}") ${hot}, pointer`
const CURSOR = {
  left: arrow('M 17.5 10 L 11.5 5.5 V 8.5 H 3 V 11.5 H 11.5 V 14.5 Z', '17 10'),
  right: arrow('M 2.5 10 L 8.5 5.5 V 8.5 H 17 V 11.5 H 8.5 V 14.5 Z', '3 10'),
  top: arrow('M 10 17.5 L 5.5 11.5 H 8.5 V 3 H 11.5 V 11.5 H 14.5 Z', '10 17'),
  bottom: arrow('M 10 2.5 L 5.5 8.5 H 8.5 V 17 H 11.5 V 8.5 H 14.5 Z', '10 3'),
}

type MouseEvt = Konva.KonvaEventObject<MouseEvent>
type DragEvt = Konva.KonvaEventObject<DragEvent>

const cursor = (e: MouseEvt, css: string) => {
  const stage = e.target.getStage()
  if (stage) stage.container().style.cursor = css
}
const extentOf = ({ gridX, gridY, box }: TableRenderNode) => ({
  wide: gridX[gridX.length - 1] ?? box.w,
  high: gridY[gridY.length - 1] ?? box.h,
})

export interface TableStripsProps {
  table: TableRenderNode
  zoom: number
  /** px of the stage beyond the slide */
  bleed: number
  onPick: (axis: Axis, span: Span) => void
}

/** The strips on the four sides of a table that pick whole rows or columns, more as the mouse goes on */
export function TableStrips({ table, zoom, bleed, onPick }: TableStripsProps) {
  const { box, gridX, gridY, rtl } = table
  const px = 1 / Math.max(zoom, 0.1)
  const { wide, high } = extentOf(table)
  const [near, deep] = [EDGE_GRIP_PX * px, PICK_PX * px]
  const lineUnder = (axis: Axis, stage: Konva.Stage | null): number => {
    const pos = stage?.getPointerPosition()
    if (!pos) return 0
    const x = pos.x - box.x - bleed
    const at = axis === 'rows' ? pos.y - box.y - bleed : rtl ? wide - x : x
    const grid = axis === 'rows' ? gridY : gridX
    const passed = grid.slice(1, -1).filter((edge) => edge <= at)
    return passed.length
  }
  const pick = (axis: Axis) => (e: MouseEvt) => {
    if (e.evt.button !== 0) return
    e.cancelBubble = true
    const stage = e.target.getStage()
    const first = lineUnder(axis, stage)
    let last = first
    onPick(axis, [first, first])
    const done = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', done)
    }
    const move = (ev: MouseEvent) => {
      if (!stage || (ev.buttons & 1) === 0) return done()
      stage.setPointersPositions(ev)
      const now = lineUnder(axis, stage)
      if (now === last) return
      last = now
      onPick(axis, [Math.min(first, now), Math.max(first, now)])
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', done)
  }
  const strips = [
    ['left', 'rows', -near - deep, 0],
    ['right', 'rows', wide + near, 0],
    ['top', 'cols', 0, -near - deep],
    ['bottom', 'cols', 0, high + near],
  ] as const
  return (
    <Group x={box.x} y={box.y}>
      {strips.map(([side, axis, x, y]) => (
        <Rect
          key={side}
          x={x}
          y={y}
          width={axis === 'rows' ? deep : wide}
          height={axis === 'rows' ? high : deep}
          fill="transparent"
          onMouseEnter={(e) => cursor(e, CURSOR[side])}
          onMouseLeave={(e) => cursor(e, 'default')}
          onMouseDown={pick(axis)}
        />
      ))}
    </Group>
  )
}

export interface TableGripsProps {
  table: TableRenderNode
  zoom: number
  /** Color of the dashed line that goes with a drag */
  stroke: string
  /** px of the stage beyond the slide */
  bleed: number
  /** whether the drag that ends was given up (Esc) */
  givenUp: () => boolean
  onColumn: (col: number, wPx: number) => void
  onRow: (row: number, hPx: number) => void
  onFit: (col: number) => void
}

export function TableGrips({
  table,
  zoom,
  stroke,
  bleed,
  givenUp,
  onColumn,
  onRow,
  onFit,
}: TableGripsProps) {
  const [guide, setGuide] = useState<{ axis: Axis; at: number } | null>(null)
  const { box, gridX, gridY, rtl } = table
  const px = 1 / Math.max(zoom, 0.1)
  const { wide, high } = extentOf(table)
  // a table from right to left is drawn in the mirror: its first column is the one on the right
  const seen = (x: number) => (rtl ? wide - x : x)
  const half = Math.min(3, 2.5 * px)

  /** The pieces of a line that no merged cell lies over */
  const pieces = (axis: Axis, at: number): Span[] => {
    const down = axis === 'cols'
    const over = table.cells
      .map(({ x, y, w, h }) => (down ? [x, x + w, y, y + h] : [y, y + h, x, x + w]))
      .filter(([from, to]) => from! < at - 0.5 && to! > at + 0.5)
      .sort((a, b) => a[2]! - b[2]!)
    const free: Span[] = []
    let from = 0
    for (const [, , start, end] of over) {
      if (start! > from + 0.5) free.push([from, start!])
      from = Math.max(from, end!)
    }
    const all = down ? high : wide
    if (all > from + 0.5) free.push([from, all])
    return free
  }

  /** A piece of a line that can be dragged: where it is, and what a drag to `at` makes of it */
  const grip = (
    axis: Axis,
    i: number,
    at: number,
    [start, end]: Span,
    drop: (at: number) => void,
  ) => {
    const down = axis === 'cols'
    const place = (e: DragEvt) => (down ? e.target.x() : e.target.y()) + half
    const home = down ? { x: at - half, y: start } : { x: start, y: at - half }
    return (
      <Rect
        key={`${axis}${i}-${start}`}
        {...home}
        width={down ? 2 * half : end - start}
        height={down ? end - start : 2 * half}
        fill="transparent"
        draggable
        dragDistance={3 * px}
        dragBoundFunc={(pos) =>
          down ? { x: pos.x, y: box.y + bleed + start } : { x: box.x + bleed + start, y: pos.y }
        }
        onMouseEnter={(e) => cursor(e, down ? 'col-resize' : 'row-resize')}
        onMouseLeave={(e) => cursor(e, 'default')}
        onDragMove={(e) => setGuide({ axis, at: place(e) })}
        onDragEnd={(e) => {
          setGuide(null)
          const to = place(e)
          // back on its line: a drag that comes to nothing moves no line
          e.target.position(home)
          if (!givenUp()) drop(to)
        }}
        onDblClick={down ? () => onFit(i) : undefined}
      />
    )
  }

  return (
    <Group x={box.x} y={box.y}>
      {gridX.slice(1).flatMap((x, col) => {
        const from = seen(gridX[col]!)
        const next = gridX[col + 2]
        // the column after it gives the room, down to its least; after the last one there is none
        const most = next === undefined ? Infinity : next - gridX[col]! - LEAST.cols
        return pieces('cols', seen(x)).map((piece) =>
          grip('cols', col, seen(x), piece, (at) =>
            onColumn(col, Math.min(Math.max(LEAST.cols, rtl ? from - at : at - from), most)),
          ),
        )
      })}
      {gridY
        .slice(1)
        .flatMap((y, row) =>
          pieces('rows', y).map((piece) =>
            grip('rows', row, y, piece, (at) => onRow(row, Math.max(LEAST.rows, at - gridY[row]!))),
          ),
        )}
      {guide && (
        <Line
          points={
            guide.axis === 'cols' ? [guide.at, 0, guide.at, high] : [0, guide.at, wide, guide.at]
          }
          stroke={stroke}
          strokeWidth={px}
          dash={[4 * px, 3 * px]}
          listening={false}
        />
      )}
    </Group>
  )
}
