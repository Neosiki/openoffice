/** What the editor alone shows over a diagram: the prompts of empty items, the icons of empty picture places, the item picked. */
import { Path, Rect, Text } from 'react-konva'
import type { RenderFill } from '@genoffice/pptx-render'
import { CANVAS_COLORS } from './canvas-colors'
import { useI18n } from './i18n/locale'
import {
  emptySmartArtLines,
  emptySmartArtNodes,
  samePath,
  type DiagramNode,
} from './smartart-design'
import { PICTURE_ICON_BOX, PICTURE_ICON_PATH, slotIconBox } from './smartart-picture'

type Box = { x: number; y: number; w: number; h: number }

const isDark = (color: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return 0.299 * r! + 0.587 * g! + 0.114 * b! < 160
}

/** The prompt reads on the shape it stands in: the topmost one drawn under its middle */
function promptInk(node: DiagramNode, at: Box): string {
  const [x, y] = [at.x + at.w / 2, at.y + at.h / 2]
  const under = [...node.children].reverse().find((c) => {
    const { box } = c
    const fill = (c as { fill?: RenderFill }).fill
    return (
      !!fill &&
      fill.kind !== 'none' &&
      x >= box.x &&
      x <= box.x + box.w &&
      y >= box.y &&
      y <= box.y + box.h
    )
  })
  const fill = (under as { fill?: RenderFill } | undefined)?.fill
  const color =
    fill?.kind === 'solid'
      ? fill.color
      : fill?.kind === 'gradient'
        ? fill.stops[0]?.color
        : undefined
  const { onDark, onLight } = CANVAS_COLORS.smartArtPrompt
  return color && isDark(color) ? onDark : onLight
}

export function DiagramHints({
  node,
  prompts,
  pick,
  zoom,
}: {
  node: DiagramNode
  /** `[Text]` and the picture icons are drawn; not while the page is photographed */
  prompts: boolean
  pick: number[] | null
  zoom: number
}) {
  const { t } = useI18n()
  const text = t('ribbonSmartArtTextPlaceholder')
  const px = 1 / Math.max(zoom, 0.1)
  return (
    <>
      {prompts && (
        <>
          {emptySmartArtNodes(node).map((n, i) => (
            <Text
              key={`node${i}`}
              text={text}
              x={n.x}
              y={n.y}
              width={n.w}
              height={n.h}
              align="center"
              verticalAlign="middle"
              fontSize={Math.max(8, Math.min(24, n.h * 0.3, n.w * 0.18))}
              fill={promptInk(node, n)}
              listening={false}
            />
          ))}
          {emptySmartArtLines(node).map((line, i) => (
            <Text
              key={`line${i}`}
              text={text}
              x={line.x}
              y={line.y}
              width={line.w}
              height={line.h}
              align={line.align}
              verticalAlign="middle"
              fontSize={line.fontSize}
              fill={promptInk(node, line)}
              listening={false}
            />
          ))}
          {(node.smartArt.slots ?? [])
            .filter((slot) => !slot.filled)
            .map((slot, i) => {
              const icon = slotIconBox(slot)
              return (
                <Path
                  key={`slot${i}`}
                  x={icon.x}
                  y={icon.y}
                  data={PICTURE_ICON_PATH}
                  scaleX={icon.size / PICTURE_ICON_BOX}
                  scaleY={icon.size / PICTURE_ICON_BOX}
                  fill={CANVAS_COLORS.smartArtPicture.fill}
                  fillRule="evenodd"
                  stroke={CANVAS_COLORS.smartArtPicture.halo}
                  strokeWidth={1}
                  listening={false}
                />
              )
            })}
        </>
      )}
      {pick &&
        node.smartArt.nodes
          .filter((n) => samePath(n.path, pick))
          .map((n, i) => (
            <Rect
              key={`pick${i}`}
              x={n.x + n.w / 2}
              y={n.y + n.h / 2}
              offsetX={n.w / 2}
              offsetY={n.h / 2}
              width={n.w}
              height={n.h}
              rotation={n.rot ?? 0}
              stroke={CANVAS_COLORS.smartArtPick}
              strokeWidth={px}
              dash={[4 * px, 3 * px]}
              listening={false}
            />
          ))}
    </>
  )
}
