/** The table pen and the eraser at work: over the slide, whatever lies under them. */
import { useEffect, useRef, useState } from 'react'
import { Group, Line, Rect } from 'react-konva'
import type Konva from 'konva'
import type { RenderSlide } from '@genoffice/pptx-render'
import { gestureLines, tableGesture, type Point, type TableTool } from './table-draw'

const cursor = (d: string, hot: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" stroke-linejoin="round" stroke-linecap="round">' +
      `<path d="${d}" fill="#fff" stroke="#fff" stroke-width="4"/>` +
      `<path d="${d}" fill="#fff" stroke="#232425" stroke-width="1.6"/></svg>`,
  )}") ${hot}, crosshair`
const CURSOR: Record<TableTool, string> = {
  pen: cursor('M 3 21 L 4.3 16.4 L 16 4.7 L 19.3 8 L 7.6 19.7 Z M 13.6 7.1 L 16.9 10.4', '3 21'),
  eraser: cursor('M 4 16.5 L 14 5 L 20 10.2 L 11.5 20 H 7 Z M 8.4 11.4 L 14.4 16.7', '6 19'),
}

export function TableDraw({
  slide,
  tool,
  pen,
  zoom,
  onDraw,
}: {
  slide: RenderSlide
  tool: TableTool
  /** what the pen draws with, in px of the slide */
  pen: { color: string; width: number }
  zoom: number
  onDraw: (from: Point, to: Point) => void
}) {
  const groupRef = useRef<Konva.Group | null>(null)
  const [from, setFrom] = useState<Point | null>(null)
  const [now, setNow] = useState<Point | null>(null)
  const gesture = useRef({ from, now, onDraw })
  gesture.current = { from, now, onDraw }

  useEffect(() => {
    const el = groupRef.current?.getStage()?.container()
    if (el) el.style.cursor = CURSOR[tool]
    const onUp = () => {
      const { from: a, now: b, onDraw: draw } = gesture.current
      setFrom(null)
      if (a && b) draw(a, b)
    }
    window.addEventListener('mouseup', onUp)
    return () => {
      if (el) el.style.cursor = ''
      window.removeEventListener('mouseup', onUp)
    }
  }, [tool])

  const at = (): Point | null => groupRef.current?.getRelativePointerPosition() ?? null
  const swallow = (e: Konva.KonvaEventObject<Event>) => {
    e.cancelBubble = true
  }
  const line = 1 / Math.max(zoom, 0.1)
  // the eraser shows what it would take before it is pressed
  const start = from ?? (tool === 'eraser' ? now : null)
  const shown = start && now && tableGesture(slide, tool, start, now, zoom)
  const box = shown && shown.kind !== 'table' ? shown.table.box : null
  const look =
    tool === 'pen'
      ? { stroke: pen.color, strokeWidth: Math.max(pen.width, line) }
      : { stroke: '#d13438', strokeWidth: 3 * line, opacity: 0.8 }
  return (
    <Group ref={groupRef} name="table-draw">
      <Rect
        name="table-draw-surface"
        x={-slide.widthPx}
        y={-slide.heightPx}
        width={slide.widthPx * 3}
        height={slide.heightPx * 3}
        fill="transparent"
        onMouseDown={(e: Konva.KonvaEventObject<MouseEvent>) => {
          swallow(e)
          const p = at()
          if (e.evt.button !== 0 || !p) return
          setFrom(p)
          setNow(p)
        }}
        onMouseMove={() => setNow(at())}
        onMouseLeave={() => !from && setNow(null)}
        onClick={swallow}
        onDblClick={swallow}
        onContextMenu={(e: Konva.KonvaEventObject<PointerEvent>) => {
          swallow(e)
          e.evt.preventDefault()
        }}
      />
      {shown?.kind === 'table' && (
        <Rect
          x={shown.x}
          y={shown.y}
          width={shown.w}
          height={shown.h}
          {...look}
          listening={false}
        />
      )}
      {box && (
        <Group
          x={box.x + box.w / 2}
          y={box.y + box.h / 2}
          offsetX={box.w / 2}
          offsetY={box.h / 2}
          rotation={box.rotationDeg}
          scaleX={box.flipH ? -1 : 1}
          scaleY={box.flipV ? -1 : 1}
          listening={false}
        >
          {gestureLines(shown!, tool, zoom).map(({ x1, y1, x2, y2 }) => (
            <Line key={`${x1},${y1}`} points={[x1, y1, x2, y2]} {...look} />
          ))}
        </Group>
      )}
    </Group>
  )
}
