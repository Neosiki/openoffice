/**
 * What a gradient of path="shape" follows. PowerPoint for Windows shrinks the outline of the shape toward
 * the focus in 114 of its presets; arrows, ribbons, speech bubbles and the others below get the rings of
 * path="circle", and so does a shape drawn by hand (all of them measured).
 */
import type { ShapeRenderNode } from '@genoffice/pptx-render'
import { presetToShapeKind } from './konva-adapter'

const IN_RINGS =
  /Arrow|ibbon|Scroll|[bB]race|Tabs$|[wW]ave$|^wedge|^(?:blockArc|chevron|cloudCallout|donut|funnel|lightningBolt|moon|noSmoking|smileyFace|sun)$|^flowChart(?:Display|Document|MagneticDisk|Multidocument|PunchedTape)$/

/** SVG path data in px; undefined for the box of the shape, null for rings. */
export function gradientOutline(shape: ShapeRenderNode): string | null | undefined {
  const { box, fill, presetGeometry, polygonPoints, cornerRadiusPx } = shape
  if (fill.kind !== 'gradient' || fill.path !== 'shape') return undefined
  const drawn = shape.fillPathData ?? shape.pathData
  if (presetGeometry ? IN_RINGS.test(presetGeometry) : drawn) return null
  if (drawn) return drawn
  if (polygonPoints) {
    const points = polygonPoints.flatMap((x, i) => (i % 2 ? [] : [`${x} ${polygonPoints[i + 1]}`]))
    return `M${points.join('L')}Z`
  }
  const kind = presetToShapeKind(presetGeometry)
  const { w, h } = box
  const round = cornerRadiusPx ?? (kind === 'roundRect' ? Math.min(w, h) * 0.167 : 0)
  const r = Math.min(round, w / 2, h / 2)
  const [rx, ry] = kind === 'ellipse' ? [w / 2, h / 2] : [r, r]
  if (!rx || !ry) return undefined
  const corner = (x: number, y: number) => `A${rx} ${ry} 0 0 1 ${x} ${y}`
  return (
    `M${rx} 0H${w - rx}${corner(w, ry)}V${h - ry}${corner(w - rx, h)}` +
    `H${rx}${corner(0, h - ry)}V${ry}${corner(rx, 0)}Z`
  )
}
