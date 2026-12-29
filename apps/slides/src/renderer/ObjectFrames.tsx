/** The frames of several objects selected at once, one for each; what is locked has no handles. */
import { useEffect, useRef, type ComponentProps, type RefObject } from 'react'
import type Konva from 'konva'
import { Group, Path, Rect, Transformer } from 'react-konva'
import type { RenderNode } from '@genoffice/pptx-render'
import { CANVAS_COLORS } from './canvas-colors'
import { follow, type Placed } from './object-frames'

/** A node of the canvas as it is drawn now: its size is that of its box, times what a gesture made of it */
const placed = (node: Konva.Node): Placed => ({
  x: node.x(),
  y: node.y(),
  w: node.offsetX() * 2 * Math.abs(node.scaleX()),
  h: node.offsetY() * 2 * Math.abs(node.scaleY()),
  rotation: node.rotation(),
})

function place(node: Konva.Node, to: Placed): void {
  const scale = (length: number, box: number, was: number) =>
    box > 0 ? (Math.sign(was) || 1) * (length / box) : was
  node.setAttrs({
    x: to.x,
    y: to.y,
    rotation: to.rotation,
    scaleX: scale(to.w, node.offsetX() * 2, node.scaleX()),
    scaleY: scale(to.h, node.offsetY() * 2, node.scaleY()),
  })
}

export function ObjectFrames({
  nodes,
  layerRef,
  frames,
  slide,
  chrome,
  onFrame,
}: {
  /** the objects that are free, connectors among them */
  nodes: readonly RenderNode[]
  layerRef: RefObject<Konva.Layer | null>
  /** the transformers on show, for what changes them as a whole */
  frames: RefObject<Set<Konva.Transformer>>
  /** with every change of it, the objects are other nodes of the canvas */
  slide: unknown
  /** the look and the rules of the frame of one object */
  chrome: (node: RenderNode) => ComponentProps<typeof Transformer>
  onFrame: (tr: Konva.Transformer) => void
}) {
  const own = useRef(new Map<string, Konva.Transformer>())
  const gesture = useRef<{
    from: Placed
    others: Array<{ node: Konva.Node; start: Placed; keepRatio: boolean }>
  } | null>(null)
  const canvasNode = (id: string) => layerRef.current?.findOne(`#node_${id}`)

  useEffect(() => {
    for (const [id, tr] of own.current) {
      const node = canvasNode(id)
      tr.nodes(node ? [node] : [])
    }
    own.current.values().next().value?.getLayer()?.batchDraw()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, slide])

  const fire = (type: string, evt: unknown) =>
    gesture.current?.others.forEach(({ node }) => node.fire(type, { evt, target: node }))

  return (
    <>
      {nodes.map((n) => {
        const props = chrome(n)
        return (
          <Transformer
            key={n.sourceId}
            {...props}
            ref={(tr) => {
              const was = own.current.get(n.sourceId)
              if (was) frames.current.delete(was)
              if (tr) {
                own.current.set(n.sourceId, tr)
                frames.current.add(tr)
                onFrame(tr)
              } else own.current.delete(n.sourceId)
            }}
            onTransformStart={(e) => {
              const leader = e.target
              gesture.current = {
                from: placed(leader),
                others: nodes.flatMap((other) => {
                  const node = other === n ? undefined : canvasNode(other.sourceId)
                  return node
                    ? [{ node, start: placed(node), keepRatio: !!other.aspectLocked }]
                    : []
                }),
              }
              fire('transformstart', e.evt)
            }}
            onTransform={(e) => {
              const g = gesture.current
              const tr = own.current.get(n.sourceId)
              if (!g || !tr) return
              const to = placed(e.target)
              const alt = !!(e.evt as MouseEvent | undefined)?.altKey
              const how = { centered: tr.centeredScaling() || alt }
              for (const { node, start, keepRatio } of g.others)
                place(node, follow(start, g.from, to, tr.getActiveAnchor(), { ...how, keepRatio }))
              fire('transform', e.evt)
              layerRef.current?.batchDraw()
            }}
            onTransformEnd={(e) => {
              fire('transformend', e.evt)
              gesture.current = null
              props.onTransformEnd?.(e)
            }}
          />
        )
      })}
    </>
  )
}

/** The frame of an object that is locked: no handles, and a padlock over its corner */
export function LockedFrame({
  node,
  stroke,
  hairline,
  zoom,
}: {
  node: RenderNode
  stroke: string
  hairline: number
  zoom: number
}) {
  const { box } = node
  const k = 1 / Math.max(zoom, 0.1)
  return (
    <Group
      x={box.x + box.w / 2}
      y={box.y + box.h / 2}
      offsetX={box.w / 2}
      offsetY={box.h / 2}
      rotation={box.rotationDeg}
      listening={false}
    >
      {stroke === '#ffffff' && (
        <Rect
          x={-hairline}
          y={-hairline}
          width={box.w + 2 * hairline}
          height={box.h + 2 * hairline}
          stroke={CANVAS_COLORS.selectionEdge}
          strokeWidth={hairline}
        />
      )}
      <Rect width={box.w} height={box.h} stroke={stroke} strokeWidth={hairline} />
      <Group x={box.w} y={0} rotation={-box.rotationDeg} scaleX={k} scaleY={k}>
        <Rect
          x={-9}
          y={-9}
          width={18}
          height={18}
          cornerRadius={9}
          fill="#ffffff"
          stroke={CANVAS_COLORS.selectionEdge}
          strokeWidth={0.85}
        />
        <Path
          data="M-3.6 -0.8h7.2v5.2h-7.2z M-2.3 -0.8v-1.9a2.3 2.3 0 0 1 4.6 0v1.9"
          stroke={CANVAS_COLORS.selectionEdge}
          strokeWidth={1.3}
          lineJoin="round"
        />
      </Group>
    </Group>
  )
}
