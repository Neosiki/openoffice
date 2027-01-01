/**
 * Static node rendering — draws a RenderNode as Konva shapes (no interaction logic).
 *
 * Reused in three places so canvas / thumbnails / group children / master decoration
 * layer stay visually identical:
 * - SlideCanvas: shape content inside the interactive Group + group children + decoration layer
 * - SlideThumb: whole page statically scaled down
 */
import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type Konva from 'konva'
import { Group, Rect, Ellipse, Text, Line, Image as KImage, Path } from 'react-konva'
import type {
  BevelEdge,
  CellBevelRender,
  RenderNode,
  ShapeRenderNode,
  PictureRenderNode,
  ChipRenderNode,
  TableRenderNode,
  ChartRenderNode,
  GroupRenderNode,
  RenderReflection,
} from '@genoffice/pptx-render'
import {
  extrusionFrontFace,
  fillLayers,
  isMirrored,
  outlineStroke,
  shadowSigma,
} from '@genoffice/pptx-render'
import {
  fillToKonva,
  isPattern,
  hasBlipEffects,
  processedImage,
  processedImageKey,
  flatColorImage,
  isDegenerateImage,
  strokeToKonva,
  shadowToKonva,
  tracePictureClip,
  isOverlayShadow,
  overlayShadowCaster,
  shadowGeom,
  shapeGlowOverlay,
  shapeShadowOverlay,
  type ShadowGeom,
  cropToKonva,
  presetToShapeKind,
  shapeGlyphs,
  layoutGlyphs,
  normalizeColor,
  boxPivotProps,
  centerFillProps,
  headedLineProps,
  subscribeFontsEpoch,
  getFontsEpoch,
} from './konva-adapter'
import { ChartBody } from './ChartBody'
import { needsTextFrameHitArea } from './text-hit-area'
import { measureGlyph, textTilt, tiltGlyphs, warpGlyphs } from './text-warp'
import { CANVAS_COLORS } from './canvas-colors'
import { gradientOutline } from './gradient-outline'
import { cellFace, solidCells } from './table-fills'
import {
  coversFrame,
  outsideOf,
  pictureLayers,
  pictureLine,
  reflected,
  reflectedSpan,
  type PictureLine,
} from './picture-draw'
import { usePicturePreview } from './picture-preview'
import { useShownScale } from './shown-scale'
import { castGlow, castShadow, laidOver, sheet, softenEdges, type Laid } from './silhouette'

export interface NodeBodyProps {
  node: RenderNode
  images: Map<string, HTMLImageElement>
  /** Currently edited in the DOM overlay: skip drawing the shape's text (avoids ghosting under the edit overlay) */
  hideText?: boolean
  /** Table cell being edited (model coordinates): skip drawing that cell's text */
  hideCellText?: { row: number; col: number }
  /** Accumulated mirror parity from flipped ancestor groups (their transform also mirrors this node's text) */
  flipHInherited?: boolean
  flipVInherited?: boolean
}

/**
 * Node content (local coordinates relative to the node box top-left); positioning/rotation/flip
 * are handled by the outer container.
 */
export const NodeBody = React.memo(function NodeBody({
  node,
  images,
  hideText,
  hideCellText,
  flipHInherited,
  flipVInherited,
}: NodeBodyProps) {
  // Late-loading FontFaces (private/embedded) change glyph baseline anchors; the epoch
  // subscription re-renders past React.memo so glyph y props recompute (a batchDraw alone
  // repaints stale positions).
  useSyncExternalStore(subscribeFontsEpoch, getFontsEpoch)
  const preview = usePicturePreview(node.sourceId)
  const shown = useShownScale(hasPattern(node))
  const { box } = node

  // Reflection: a flipped fading copy of the node drawn below it, then the node itself
  // (the copy renders through NodeBody recursively with the reflection stripped)
  const nodeRefl =
    node.type === 'group' || node.type === 'chart' || node.type === 'placeholder-chip'
      ? undefined
      : (node as ShapeRenderNode | PictureRenderNode | TableRenderNode).reflection
  if (nodeRefl) {
    const clone = { ...node, reflection: undefined } as RenderNode
    return (
      <>
        <ReflectionCopy
          node={reflected(node)}
          images={images}
          refl={nodeRefl}
          w={box.w}
          h={box.h}
          hideText={hideText}
          flipHInherited={flipHInherited}
          flipVInherited={flipVInherited}
        />
        <NodeBody
          node={clone}
          images={images}
          hideText={hideText}
          hideCellText={hideCellText}
          flipHInherited={flipHInherited}
          flipVInherited={flipVInherited}
        />
      </>
    )
  }

  if (node.type === 'group') {
    const g = node as GroupRenderNode
    // ext/chExt scaling is already baked into children geometry (build-slide); no whole-group stretch here
    return (
      <Group>
        {g.children.map((c) => (
          <StaticNode
            key={c.id}
            node={c}
            images={images}
            flipHInherited={!!box.flipH !== !!flipHInherited}
            flipVInherited={!!box.flipV !== !!flipVInherited}
          />
        ))}
      </Group>
    )
  }

  if (node.type === 'picture') {
    const pic = node as PictureRenderNode
    // a hovered gallery cell stands in for the image; recolor and corrections still go over it
    const rawImg = preview
      ? (preview.image as unknown as HTMLImageElement)
      : pic.dataUrl
        ? images.get(pic.dataUrl)
        : undefined
    const rawKey = preview ? preview.key : (pic.dataUrl ?? '')
    // recolor effects change the pixels; the derived key keeps processed variants out of raw cache slots
    const srcKey = processedImageKey(rawKey, pic)
    const procImg =
      rawImg && hasBlipEffects(pic)
        ? (processedImage(rawImg, rawKey, pic) as HTMLImageElement)
        : rawImg
    // ≤2×2 pictures stretch to one flat color in PowerPoint (crop is meaningless there)
    const tiny = !!procImg && isDegenerateImage(procImg)
    const img = procImg && tiny ? (flatColorImage(procImg, srcKey) as HTMLImageElement) : procImg
    const clip = pic.clip
    const cropProps = tiny || !img ? {} : cropToKonva(pic, img)
    // srcRect inset: the image only covers a sub-rect of the frame. The full frame
    // stays the hit target and carries the outline (PowerPoint selects/strokes the
    // frame, not the visible sub-image).
    const inset = 'x' in cropProps
    const badges = (
      <>
        {pic.media && <MediaBadge kind={pic.media} w={box.w} h={box.h} />}
        {pic.redact && <RedactFrame label={pic.redact} w={box.w} h={box.h} />}
      </>
    )
    const line = pictureLine(pic)
    const fill = pic.fill && (
      <Rect
        width={box.w}
        height={box.h}
        {...fillToKonva(pic.fill, box.w, box.h, images, undefined, shown)}
      />
    )
    if (!img)
      return (
        <>
          {fill}
          {line && <PictureLineShape line={line} pic={pic} hidden={false} />}
          {pic.dataUrl && (
            <Rect width={box.w} height={box.h} fill="#eef" stroke="#99f" dash={[4, 4]} />
          )}
          {badges}
        </>
      )
    const layers = pictureLayers(pic, img, srcKey, cropProps)
    if (layers.drawn)
      return (
        <>
          {layers.under.map(laidImage)}
          {/* selection and clicks stay on the flat frame */}
          <Rect width={box.w} height={box.h} fill="rgba(0,0,0,0)" />
          <KImage {...laidProps(layers.drawn)} opacity={layers.opacity ?? 1} />
          {layers.over.map(laidImage)}
          {badges}
        </>
      )
    const hides = !!line && coversFrame(pic, img, srcKey, cropProps)
    const drawnLine = line && <PictureLineShape line={line} pic={pic} hidden={hides} />
    const content = (
      <>
        {/* spPr fill: PowerPoint always paints it behind the image, even a translucent one */}
        {fill}
        {/* Backdrop only for fully opaque previews: with partial opacity the two alphas would stack */}
        {pic.bgColor && (pic.opacity ?? 1) >= 1 && (
          <Rect width={box.w} height={box.h} {...insetBox(cropProps)} fill={pic.bgColor} />
        )}
        {inset && <Rect width={box.w} height={box.h} fill="rgba(0,0,0,0)" />}
        <KImage
          image={img}
          width={box.w}
          height={box.h}
          {...cropProps}
          {...(pic.opacity != null ? { opacity: pic.opacity } : {})}
        />
      </>
    )
    return (
      <>
        {layers.under.map(laidImage)}
        {hides && drawnLine}
        {clip ? (
          <Group
            clipFunc={(ctx) => {
              const p = tracePictureClip(ctx, clip, box.w, box.h)
              return p ? ([p] as [Path2D]) : undefined
            }}
          >
            {content}
          </Group>
        ) : (
          content
        )}
        {!hides && drawnLine}
        {layers.over.map(laidImage)}
        {badges}
      </>
    )
  }

  if (node.type === 'table') {
    const table = node as TableRenderNode
    const tblW = table.gridX[table.gridX.length - 1] ?? node.box.w
    const tblH = table.gridY[table.gridY.length - 1] ?? node.box.h
    const faces = (
      <>
        {table.bgFill && (
          <Rect
            x={0}
            y={0}
            width={tblW}
            height={tblH}
            {...fillToKonva(table.bgFill, tblW, tblH, images, undefined, shown)}
          />
        )}
        {[...solidCells(table)].map(([color, data]) => (
          <Path key={color} data={data} {...fillToKonva({ kind: 'solid', color }, 0, 0, images)} />
        ))}
        {table.cells.map((cell, i) => (
          <React.Fragment key={i}>
            {cell.fill.kind !== 'solid' && (
              <Rect
                {...cellFace(cell)}
                {...fillToKonva(cell.fill, cell.w, cell.h, images, undefined, shown)}
              />
            )}
            {cell.bevel && <CellBevelBands cell={cell} bevel={cell.bevel} />}
          </React.Fragment>
        ))}
        {/* The lines lie over every fill and under every text: half of each is in the next cell */}
        {table.lines.map((line, i) => (
          <Line
            key={`line${i}`}
            points={[line.x1, line.y1, line.x2, line.y2]}
            {...strokeToKonva(line.stroke)}
          />
        ))}
      </>
    )
    return (
      <>
        {table.shadow ? (
          <TableShadow table={table} w={tblW} h={tblH}>
            {faces}
          </TableShadow>
        ) : (
          faces
        )}
        {table.cells.map((cell, i) => {
          const cellGlyphs =
            hideCellText && cell.row === hideCellText.row && cell.col === hideCellText.col
              ? []
              : layoutGlyphs(cell.text)
          const letters = cellGlyphs.length ? cell.text?.art : undefined
          return (
            <React.Fragment key={i}>
              {/* Highlight backgrounds first, so a run's highlight never covers a neighbor's glyphs */}
              {cellGlyphs.map(
                (g, j) =>
                  g.highlight && (
                    <Rect
                      key={`hl${j}`}
                      x={cell.x + (cell.text?.insets.l ?? 0) + g.highlight.x}
                      y={cell.y + (cell.text?.insets.t ?? 0) + g.highlight.y}
                      width={g.highlight.w}
                      height={g.highlight.h}
                      fill={g.highlight.color}
                      listening={false}
                    />
                  ),
              )}
              {letters?.map((n) => (
                <Group key={n.id} x={cell.x + cell.text!.insets.l} y={cell.y + cell.text!.insets.t}>
                  <StaticNode node={n} images={images} />
                </Group>
              ))}
              {(letters ? [] : cellGlyphs).map((g, j) => (
                <Text
                  key={j}
                  x={cell.x + (cell.text?.insets.l ?? 0) + g.x}
                  y={cell.y + (cell.text?.insets.t ?? 0) + g.y}
                  text={g.text}
                  fontSize={g.fontSize}
                  fontFamily={g.fontFamily}
                  fontStyle={g.fontStyle}
                  textDecoration={g.textDecoration}
                  rotation={g.rotation ?? 0}
                  letterSpacing={g.letterSpacing ?? 0}
                  unkerned={g.unkerned}
                  fill={g.fill}
                  direction={g.direction ?? 'ltr'}
                  {...(g.stroke
                    ? { stroke: g.stroke, strokeWidth: g.strokeWidth, fillAfterStrokeEnabled: true }
                    : {})}
                  {...(g.shadowEnabled
                    ? {
                        shadowColor: g.shadowColor,
                        shadowBlur: g.shadowBlur,
                        shadowOffsetX: g.shadowOffsetX,
                        shadowOffsetY: g.shadowOffsetY,
                      }
                    : {})}
                />
              ))}
            </React.Fragment>
          )
        })}
      </>
    )
  }

  if (node.type === 'chart') {
    return <ChartBody chart={node as ChartRenderNode} images={images} />
  }

  if (node.type === 'placeholder-chip') {
    const chip = node as ChipRenderNode
    return (
      <>
        <Rect
          width={box.w}
          height={box.h}
          fill="#f5f5f7"
          stroke="#c7c7cc"
          dash={[6, 4]}
          cornerRadius={4}
        />
        <Text
          text={`⧉ ${chip.label}`}
          width={box.w}
          height={box.h}
          align="center"
          verticalAlign="middle"
          fontSize={Math.min(16, box.h / 2)}
          fill="#8e8e93"
        />
      </>
    )
  }

  // shape / text
  const shape = node as ShapeRenderNode
  const fillProps = fillToKonva(shape.fill, box.w, box.h, images, gradientOutline(shape), shown)
  const strokeProps = strokeToKonva(outlineStroke(shape), { w: box.w, h: box.h })
  // soft edges take the shadow and the glow with them: SoftEdges casts all three
  const soft = shape.softEdgePx ?? 0
  const glowOv = soft ? null : shapeGlow(shape)
  const shadowProps = soft ? {} : shadowToKonva(shape.shadow, glowOv ? undefined : shape.glow)
  const letters = hideText ? undefined : shape.text?.art
  let glyphs = hideText || (letters && shape.text?.txWarp) ? [] : shapeGlyphs(shape)
  // WordArt envelope warp: per-character transforms replace the straight runs
  const txWarp = shape.text?.txWarp
  const warped =
    txWarp && !letters && glyphs.length
      ? warpGlyphs(
          glyphs,
          Math.max(box.w - (shape.text?.insets.l ?? 0) - (shape.text?.insets.r ?? 0), 1),
          Math.max(box.h - (shape.text?.insets.t ?? 0) - (shape.text?.insets.b ?? 0), 1),
          txWarp,
          measureGlyph,
          shape.text?.lines[0]?.align,
        )
      : null
  if (warped) glyphs = warped
  const tilt = letters || !glyphs.length ? null : textTilt(shape)
  if (tilt) glyphs = tiltGlyphs(glyphs, box.w, box.h, tilt, measureGlyph)

  const line = shape.drawnLine && (
    <Path
      {...headedLineProps(shape.drawnLine, strokeProps)}
      hitStrokeWidth={Math.max(strokeProps.strokeWidth ?? 1, 12)}
      {...(shape.fill.kind === 'none' ? shadowProps : {})}
    />
  )
  if (shape.line)
    return (
      <>
        {glowOv && laidImage(glowOv, 0)}
        {line}
      </>
    )

  let geom: React.ReactNode
  if (shape.extrusion) {
    // scene3d/sp3d extrusion: pre-projected shaded faces in painter order replace the flat
    // geometry; the shadow/glow is cast by the silhouette underneath them
    const front = extrusionFrontFace(shape.extrusion.faces)
    geom = (
      <>
        {shape.extrusion.shadowPath && front && 'shadowColor' in shadowProps && (
          <Path
            data={shape.extrusion.shadowPath}
            {...(front.front ? fillProps : { fill: normalizeColor(front.color) })}
            {...shadowProps}
          />
        )}
        {shape.extrusion.faces.map((f, i) => (
          <Path
            key={i}
            data={f.path}
            {...(f.front
              ? fillProps
              : f.color === 'transparent'
                ? { fillEnabled: false }
                : { fill: normalizeColor(f.color) })}
            {...(f.stroke
              ? { stroke: normalizeColor(f.stroke), strokeWidth: f.strokeWidthPx ?? 1 }
              : {})}
            lineJoin="round"
          />
        ))}
      </>
    )
  } else if (shape.pathData || shape.fillPathData || shape.strokePathData) {
    // presets and freeforms: SVG paths (local px; flip/rot handled by the outer container)
    const layers = fillLayers(shape)
    // fill and outline of a single path go together: the shadow is that of both
    const together = !line && !shape.strokePathData && !shape.fillPathData && layers.length === 1
    const outline = together ? '' : [shape.pathData, shape.strokePathData].filter(Boolean).join(' ')
    geom = (
      <>
        {layers.map((layer, i) => (
          <Path
            key={i}
            data={layer.path}
            fillRule={shape.fillRule ?? 'evenodd'}
            {...(layer.fill === shape.fill
              ? fillProps
              : fillToKonva(layer.fill, box.w, box.h, images, gradientOutline(shape), shown))}
            {...(together ? strokeProps : {})}
            {...(layer.shadow ? shadowProps : {})}
          />
        ))}
        {line ??
          (outline && (
            <Path
              data={outline}
              {...strokeProps}
              fillEnabled={false}
              {...(layers.length ? {} : shadowProps)}
            />
          ))}
      </>
    )
  } else if (shape.polygonPoints) {
    geom = (
      <Line points={shape.polygonPoints} closed {...fillProps} {...strokeProps} {...shadowProps} />
    )
  } else if (presetToShapeKind(shape.presetGeometry) === 'ellipse') {
    geom = (
      <Ellipse
        x={box.w / 2}
        y={box.h / 2}
        radiusX={box.w / 2}
        radiusY={box.h / 2}
        {...centerFillProps(fillProps, box.w, box.h)}
        {...strokeProps}
        {...shadowProps}
      />
    )
  } else {
    const rounded =
      presetToShapeKind(shape.presetGeometry) === 'roundRect' || shape.cornerRadiusPx != null
    const cornerRadius = rounded ? (shape.cornerRadiusPx ?? Math.min(box.w, box.h) * 0.167) : 0
    geom = (
      <Rect
        width={box.w}
        height={box.h}
        cornerRadius={cornerRadius}
        {...fillProps}
        {...strokeProps}
        {...shadowProps}
      />
    )
  }

  // fillOverlay: PowerPoint blends the overlay against the shape's own fill in isolation.
  // Approximation: an opaque white underlay + base fill + overlay with multiply — where the
  // base fill is absent/translucent the multiply hits white (= plain overlay color) instead
  // of bleeding in whatever lies under the shape.
  let overlayUnder: React.ReactNode = null
  let overlayGeom: React.ReactNode = null
  // Extrusion replaces the flat geometry, so a flat-geometry overlay would paint over the
  // 3D faces — the base fill already went through scene3d shading, skip the overlay.
  if (shape.fillOverlay && !shape.extrusion) {
    const oProps = fillToKonva(shape.fillOverlay, box.w, box.h, images, undefined, shown)
    const sameGeom = (props: Record<string, unknown>): React.ReactNode => {
      const common = { listening: false, ...props }
      if (shape.fillPathData || shape.pathData)
        return (
          <Path data={(shape.fillPathData ?? shape.pathData)!} fillRule="evenodd" {...common} />
        )
      if (shape.polygonPoints) return <Line points={shape.polygonPoints} closed {...common} />
      if (presetToShapeKind(shape.presetGeometry) === 'ellipse')
        return (
          <Ellipse
            x={box.w / 2}
            y={box.h / 2}
            radiusX={box.w / 2}
            radiusY={box.h / 2}
            {...common}
          />
        )
      return (
        <Rect width={box.w} height={box.h} cornerRadius={shape.cornerRadiusPx ?? 0} {...common} />
      )
    }
    overlayUnder = sameGeom({ fill: '#ffffff' })
    const isEllipse =
      !shape.fillPathData &&
      !shape.pathData &&
      !shape.polygonPoints &&
      presetToShapeKind(shape.presetGeometry) === 'ellipse'
    overlayGeom = sameGeom({
      ...(isEllipse ? centerFillProps(oProps, box.w, box.h) : oProps),
      globalCompositeOperation: 'multiply' as const,
    })
  }

  // Inner/perspective shadows draw as an offscreen overlay (canvas shadow props can't express them)
  let shapeShadowUnder: React.ReactNode = null
  let shapeShadowOver: React.ReactNode = null
  const caster = overlayShadowCaster(shape)
  if (
    isOverlayShadow(shape.shadow) &&
    caster &&
    !soft &&
    (!shape.extrusion || shape.extrusion.flat) &&
    !shape.line
  ) {
    const ov = shapeShadowOverlay(
      shape.shadow,
      shadowGeom(shape, !!caster.outlinePx),
      box.w,
      box.h,
      caster.outlinePx,
      shape.base,
    )
    if (ov) {
      const img = (
        <KImage image={ov.canvas} x={ov.x} y={ov.y} width={ov.w} height={ov.h} listening={false} />
      )
      if (ov.under) shapeShadowUnder = img
      else shapeShadowOver = img
    }
  }

  const textMirrored = isMirrored(box, !!flipHInherited !== !!flipVInherited)
  return (
    <>
      {/* Text is drawn as individual glyph runs, so line spacing and insets otherwise
          have no hit area. Cover every text-bearing shape (including round/custom
          geometry) so clicks inside its text frame cannot reach a picture underneath. */}
      {needsTextFrameHitArea(shape) && <Rect width={box.w} height={box.h} fill="transparent" />}
      {glowOv && laidImage(glowOv, 0)}
      {shapeShadowUnder}
      {soft ? (
        <SoftEdges shape={shape} images={images} radiusPx={soft}>
          {overlayUnder}
          {geom}
          {overlayGeom}
        </SoftEdges>
      ) : (
        <>
          {overlayUnder}
          {geom}
          {overlayGeom}
        </>
      )}
      {shapeShadowOver}
      {/* The container Group mirrors everything; text is mirrored back (see isMirrored) */}
      <Group scaleX={textMirrored ? -1 : 1} x={textMirrored ? box.w : 0}>
        {/* Text highlight backgrounds: all rects first so a run's highlight never covers a neighbor's glyphs */}
        {glyphs.map(
          (g, i) =>
            g.highlight && (
              <Rect
                key={`hl${i}`}
                x={(shape.text?.insets.l ?? 0) + g.highlight.x}
                y={(shape.text?.insets.t ?? 0) + g.highlight.y}
                width={g.highlight.w}
                height={g.highlight.h}
                fill={g.highlight.color}
                listening={false}
              />
            ),
        )}
        {letters?.map((node) => (
          <Group key={node.id} x={shape.text!.insets.l} y={shape.text!.insets.t}>
            <StaticNode node={node} images={images} />
          </Group>
        ))}
        {/* WordArt text extrusion: dark offset layers behind every glyph; PowerPoint's 3D
          material also tints the face glyphs with the extrusion color (front stays lighter) */}
        {shape.text?.extrusion &&
          !letters &&
          glyphs.flatMap((g, i) =>
            [1, 0.5].map((k) => (
              <Text
                key={`x${i}-${k}`}
                x={(shape.text?.insets.l ?? 0) + g.x + shape.text!.extrusion!.dx * k}
                y={(shape.text?.insets.t ?? 0) + g.y + shape.text!.extrusion!.dy * k}
                text={g.text}
                fontSize={g.fontSize}
                fontFamily={g.fontFamily}
                fontStyle={g.fontStyle}
                rotation={g.rotation ?? 0}
                scaleX={g.scaleX ?? 1}
                scaleY={g.scaleY ?? 1}
                offsetX={g.offsetX ?? 0}
                offsetY={g.offsetY ?? 0}
                letterSpacing={g.letterSpacing ?? 0}
                unkerned={g.unkerned}
                fill={normalizeColor(shadeHex(shape.text!.extrusion!.color, 0.7))}
                listening={false}
              />
            )),
          )}
        {glyphs.map((g, i) => {
          if (letters) return null
          if (g.image) {
            const img = images.get(g.image)
            if (!img) return null
            return (
              <KImage
                key={i}
                image={img}
                x={(shape.text?.insets.l ?? 0) + g.x}
                y={(shape.text?.insets.t ?? 0) + g.y}
                width={g.imageW ?? g.fontSize}
                height={g.imageH ?? g.fontSize}
                listening={false}
              />
            )
          }
          return (
            <Text
              key={i}
              x={(shape.text?.insets.l ?? 0) + g.x}
              y={(shape.text?.insets.t ?? 0) + g.y}
              text={g.text}
              fontSize={g.fontSize}
              fontFamily={g.fontFamily}
              fontStyle={g.fontStyle}
              textDecoration={g.textDecoration}
              rotation={g.rotation ?? 0}
              scaleX={g.scaleX ?? 1}
              scaleY={g.scaleY ?? 1}
              offsetX={g.offsetX ?? 0}
              offsetY={g.offsetY ?? 0}
              skewX={g.skewX ?? 0}
              letterSpacing={g.letterSpacing ?? 0}
              unkerned={g.unkerned}
              fill={
                shape.text?.extrusion
                  ? normalizeColor(shadeHex(shape.text.extrusion.color, 0.35))
                  : g.fill
              }
              direction={g.direction ?? 'ltr'}
              {...(g.fillPriority && !shape.text?.extrusion
                ? {
                    fillPriority: g.fillPriority,
                    fillLinearGradientStartPoint: g.fillLinearGradientStartPoint,
                    fillLinearGradientEndPoint: g.fillLinearGradientEndPoint,
                    fillLinearGradientColorStops: g.fillLinearGradientColorStops,
                  }
                : {})}
              {...(g.stroke
                ? { stroke: g.stroke, strokeWidth: g.strokeWidth, fillAfterStrokeEnabled: true }
                : {})}
              {...(g.shadowEnabled
                ? {
                    shadowColor: g.shadowColor,
                    shadowBlur: g.shadowBlur,
                    shadowOffsetX: g.shadowOffsetX,
                    shadowOffsetY: g.shadowOffsetY,
                  }
                : {})}
            />
          )
        })}
        {/* Reflections: faded mirror below each run (PowerPoint fades it out; approximated flat) */}
        {glyphs.map(
          (g, i) =>
            g.reflection &&
            !letters && (
              <Text
                key={`rf${i}`}
                x={(shape.text?.insets.l ?? 0) + g.x}
                y={(shape.text?.insets.t ?? 0) + g.y + g.fontSize * 1.8}
                scaleY={-1}
                text={g.text}
                fontSize={g.fontSize}
                fontFamily={g.fontFamily}
                fontStyle={g.fontStyle}
                letterSpacing={g.letterSpacing ?? 0}
                unkerned={g.unkerned}
                fill={g.fill}
                opacity={0.15}
                listening={false}
                {...(g.fillPriority
                  ? {
                      fillPriority: g.fillPriority,
                      fillLinearGradientStartPoint: g.fillLinearGradientStartPoint,
                      fillLinearGradientEndPoint: g.fillLinearGradientEndPoint,
                      fillLinearGradientColorStops: g.fillLinearGradientColorStops,
                    }
                  : {})}
              />
            ),
        )}
      </Group>
    </>
  )
})

/**
 * Reflection copy: the node's content vertically flipped below it, fading out along
 * the fade extent. The group is cached onto its own bitmap so the destination-out
 * gradient (and the optional blur filter) composites against the copy only, never
 * against the slide underneath.
 */
function ReflectionCopy({
  node,
  images,
  refl,
  w,
  h,
  hideText,
  flipHInherited,
  flipVInherited,
}: {
  node: RenderNode
  images: Map<string, HTMLImageElement>
  refl: RenderReflection
  w: number
  h: number
  hideText?: boolean
  flipHInherited?: boolean
  flipVInherited?: boolean
}) {
  const srcRef = useRef<Konva.Group>(null)
  const [bitmap, setBitmap] = useState<Laid | null>(null)
  // The hidden group is only a RENDER SOURCE, see groupBitmap.
  // Fade + blur composite on our own offscreen canvas (native gaussian blur), so no
  // destination-out ever touches the live layer.
  useLayoutEffect(() => {
    const { top, bottom, reach } = reflectedSpan(node)
    const sigma = shadowSigma(refl.blurPx)
    const pad = Math.ceil(3 * sigma + reach) + 2
    // Adaptive resolution: a blurred image carries no detail beyond its blur radius
    const ratio = Math.min(globalThis.devicePixelRatio || 1, 2)
    const drawn = groupBitmap(srcRef.current, w, h, pad, Math.min(ratio, 4 / sigma))
    const out = drawn && sheet(-pad, -pad, w + 2 * pad, h + 2 * pad, drawn.canvas.width / drawn.w)
    if (!out) return setBitmap(null)
    const { ctx } = out
    if (sigma) ctx.filter = `blur(${sigma * out.density}px)`
    ctx.drawImage(drawn.canvas, drawn.x, drawn.y, drawn.w, drawn.h)
    ctx.filter = 'none'
    // Fade: fully kept at the touching edge, fully erased past the fade extent
    ctx.globalCompositeOperation = 'destination-out'
    const fade = ctx.createLinearGradient(
      0,
      bottom,
      0,
      bottom - (bottom - top) * Math.max(refl.endPos, 0.02),
    )
    fade.addColorStop(0, 'rgba(0,0,0,0)')
    fade.addColorStop(1, 'rgba(0,0,0,1)')
    ctx.fillStyle = fade
    ctx.fillRect(out.x, out.y, out.w, out.h)
    setBitmap(out)
  }, [node, images, refl, w, h, hideText])
  return (
    <>
      <Group ref={srcRef} visible={false} listening={false}>
        <NodeBody
          node={node}
          images={images}
          hideText={hideText}
          flipHInherited={flipHInherited}
          flipVInherited={flipVInherited}
        />
      </Group>
      {bitmap && (
        <KImage
          {...laidProps(bitmap)}
          y={2 * reflectedSpan(node).bottom + refl.distPx - bitmap.y}
          scaleY={-1}
          opacity={refl.startAlpha}
          listening={false}
        />
      )}
    </>
  )
}

/** What a hidden group draws, with `pad` px around the box; null where there is no canvas */
function groupBitmap(
  g: Konva.Group | null,
  w: number,
  h: number,
  pad: number,
  pixelRatio: number,
): Laid | null {
  if (!g || w < 1 || h < 1) return null
  const [width, height] = [Math.ceil(w + 2 * pad), Math.ceil(h + 2 * pad)]
  // what is inside a hidden group is not drawn, not even into its cache
  g.visible(true)
  try {
    g.cache({ x: -pad, y: -pad, width, height, pixelRatio })
    const cache = g as unknown as { _getCanvasCache(): { scene: { _canvas: HTMLCanvasElement } } }
    const drawn = cache._getCanvasCache().scene._canvas
    // the cache gives its canvas back when it is cleared
    const copy = sheet(-pad, -pad, width, height, drawn.width / width)
    copy?.ctx.drawImage(drawn, -pad, -pad, width, height)
    return copy
  } catch {
    // jsdom has no canvas to draw on
    return null
  } finally {
    g.clearCache()
    g.visible(false)
  }
}

/**
 * A shape with soft edges: fill and line are drawn as one bitmap, whose own outline fades, and
 * the shadow and the glow are those of what is left. The text stays outside, as in PowerPoint.
 */
function SoftEdges({
  shape,
  images,
  radiusPx,
  children,
}: {
  shape: ShapeRenderNode
  images: Map<string, HTMLImageElement>
  radiusPx: number
  children: React.ReactNode
}) {
  const srcRef = useRef<Konva.Group>(null)
  const [laid, setLaid] = useState<Laid[]>([])
  const { w, h } = shape.box
  useLayoutEffect(() => {
    const pad = Math.ceil((shape.stroke?.widthPx ?? 0) / 2) + 1
    const drawn = groupBitmap(srcRef.current, w, h, pad, 2)
    const soft = drawn && softenEdges(drawn, radiusPx)
    if (!soft) return setLaid([])
    const glow = shape.glow && castGlow(soft, shape.glow)
    const caster = glow && !shape.shadow?.inner ? laidOver(glow, soft) : soft
    const shadow = shape.shadow && castShadow(caster, shape.shadow, w, h)
    const under = shape.shadow?.inner ? [glow, soft, shadow] : [shadow, glow, soft]
    setLaid(under.filter((l): l is Laid => !!l))
  }, [shape, images, radiusPx, w, h])
  return (
    <>
      <Group ref={srcRef} visible={false} listening={false}>
        {children}
      </Group>
      {/* what one clicks on is the shape, not what is left of it */}
      <Rect width={w} height={h} fill="rgba(0,0,0,0)" />
      {laid.map(laidImage)}
    </>
  )
}

/** The fills and the lines of a table over the shadow they cast together, or under an inner one */
function TableShadow({
  table,
  w,
  h,
  children,
}: {
  table: TableRenderNode
  w: number
  h: number
  children: React.ReactNode
}) {
  const srcRef = useRef<Konva.Group>(null)
  const [cast, setCast] = useState<Laid | null>(null)
  useLayoutEffect(() => {
    // half of an outer line is outside the box
    const pad = Math.ceil(Math.max(0, ...table.lines.map((l) => l.stroke.widthPx)) / 2) + 1
    const drawn = groupBitmap(srcRef.current, w, h, pad, 2)
    setCast(drawn && table.shadow ? castShadow(drawn, table.shadow, w, h) : null)
  }, [table, w, h])
  return (
    <>
      <Group ref={srcRef} visible={false} listening={false}>
        {children}
      </Group>
      {cast && !table.shadow?.inner && laidImage(cast, 0)}
      {children}
      {cast && table.shadow?.inner && laidImage(cast, 0)}
    </>
  )
}

/** The line around a picture: only what is outside the picture shows of it */
function PictureLineShape({
  line,
  pic,
  hidden,
}: {
  line: PictureLine
  pic: PictureRenderNode
  hidden: boolean
}) {
  const { w, h } = pic.box
  const stroke = { ...strokeToKonva(pic.stroke, { w, h }), strokeWidth: line.widthPx }
  if (line.kind === 'frame') {
    // under a picture that hides it the line reaches a little further in, so that no seam is left
    const more = hidden && !pic.stroke?.dash ? Math.min(1, line.widthPx / 2) : 0
    return (
      <Rect
        x={line.x + more / 2}
        y={line.y + more / 2}
        width={line.w - more}
        height={line.h - more}
        cornerRadius={line.r}
        {...stroke}
        strokeWidth={line.widthPx + more}
      />
    )
  }
  const path = <Path data={line.d} {...stroke} fillEnabled={false} />
  if (hidden || pic.body) return path
  return (
    <Group clipFunc={() => [new Path2D(outsideOf(line.d, w, h, line.widthPx)), 'evenodd'] as never}>
      {path}
    </Group>
  )
}

const laidProps = (l: Laid) => ({ image: l.canvas, x: l.x, y: l.y, width: l.w, height: l.h })

const laidImage = (l: Laid, key: number) => (
  <KImage key={`fx${key}`} {...laidProps(l)} listening={false} />
)

/** Where a cropped image with bands around it lies in its frame */
const insetBox = (crop: ReturnType<typeof cropToKonva>) =>
  'x' in crop ? { x: crop.x, y: crop.y, width: crop.width, height: crop.height } : {}

/** The glow of a shape, cast from its outline */
function shapeGlow(shape: ShapeRenderNode) {
  const { glow, box, drawnLine } = shape
  if (!glow) return null
  const strokePx = shape.stroke?.widthPx ?? 0
  const filled = shape.fill.kind !== 'none'
  const cast = (geom: ShadowGeom, fill: boolean) =>
    fill || strokePx > 0
      ? shapeGlowOverlay(glow, geom, box.w, box.h, { strokePx, filled: fill })
      : null
  if (drawnLine && !filled)
    return cast({ kind: 'path', data: `${drawnLine.path} ${drawnLine.heads ?? ''}` }, false)
  if (shape.extrusion) {
    const path = shape.extrusion.shadowPath
    return path ? cast({ kind: 'path', data: path }, true) : null
  }
  return cast(shadowGeom(shape, !filled), filled)
}

/** Darken a #RRGGBB color by factor (extrusion side layers). */
function shadeHex(color: string, f: number): string {
  const m = /^#([0-9a-f]{6})/i.exec(color)
  if (!m) return color
  const ch = (i: number) =>
    Math.round(parseInt(m[1]!.slice(i, i + 2), 16) * f)
      .toString(16)
      .padStart(2, '0')
  return `#${ch(0)}${ch(2)}${ch(4)}`
}

/** Play/speaker badge on audio/video poster frames (centered translucent circle + white glyph). */
function MediaBadge({ kind, w, h }: { kind: 'video' | 'audio'; w: number; h: number }) {
  const r = Math.max(10, Math.min(32, Math.min(w, h) * 0.18))
  const cx = w / 2
  const cy = h / 2
  return (
    <Group listening={false}>
      <Ellipse x={cx} y={cy} radiusX={r} radiusY={r} fill="rgba(0,0,0,0.55)" />
      {kind === 'video' ? (
        <Line
          points={[cx - r * 0.3, cy - r * 0.5, cx - r * 0.3, cy + r * 0.5, cx + r * 0.55, cy]}
          closed
          fill="#ffffff"
          lineJoin="round"
        />
      ) : (
        <Text
          text="♪"
          x={cx - r}
          y={cy - r}
          width={r * 2}
          height={r * 2}
          align="center"
          verticalAlign="middle"
          fontSize={r * 1.2}
          fill="#ffffff"
        />
      )}
    </Group>
  )
}

/**
 * A shape withheld from the model: a dashed frame plus the reader's own label in the
 * corner. Drawn the way MediaBadge is — a `listening={false}` group over the node — so
 * it rides along in thumbnails and group children without a second code path, and
 * without covering the picture: the reader still has to see what they chose to hide.
 */
function RedactFrame({ label, w, h }: { label: string; w: number; h: number }) {
  const pad = 2
  const fontSize = Math.max(9, Math.min(13, Math.min(w, h) * 0.12))
  const chipH = fontSize * 1.9
  // The label is the reader's own, so it is shown as they wrote it (capped: a long one
  // would swallow the picture it is standing on)
  const text = `{{${label.length > 22 ? `${label.slice(0, 22)}…` : label}}}`
  return (
    <Group listening={false}>
      <Rect
        x={-pad}
        y={-pad}
        width={w + pad * 2}
        height={h + pad * 2}
        stroke={CANVAS_COLORS.redactFrame.stroke}
        strokeWidth={1.5}
        dash={[6, 4]}
        cornerRadius={3}
        listening={false}
      />
      <Rect
        x={0}
        y={0}
        width={Math.min(w, fontSize * 0.62 * text.length + 8)}
        height={chipH}
        fill={CANVAS_COLORS.redactFrame.chip}
        cornerRadius={3}
        listening={false}
      />
      <Text
        text={text}
        x={4}
        y={chipH / 2}
        width={w - 8}
        height={fontSize}
        align="left"
        fontSize={fontSize}
        fill={CANVAS_COLORS.redactFrame.label}
        ellipsis
        listening={false}
      />
    </Group>
  )
}

/**
 * Statically positioned node: container (position/rotation/flip) + NodeBody.
 * Rotation and flip pivot on the box center (boxPivotProps), matching OOXML.
 */
export const StaticNode = React.memo(function StaticNode({
  node,
  images,
  flipHInherited,
  flipVInherited,
}: NodeBodyProps) {
  const { box } = node
  return (
    <Group {...boxPivotProps(box)} listening={false}>
      <NodeBody
        node={node}
        images={images}
        flipHInherited={flipHInherited}
        flipVInherited={flipVInherited}
      />
    </Group>
  )
})

/** Whether a node has a pattern fill of its own (a group's are its members') */
function hasPattern(node: RenderNode): boolean {
  if (node.type === 'table') {
    const table = node as TableRenderNode
    return isPattern(table.bgFill) || table.cells.some((cell) => isPattern(cell.fill))
  }
  const { fill, fillOverlay } = node as ShapeRenderNode
  return isPattern(fill) || isPattern(fillOverlay)
}

/** Four mitred bevel bands of a cell3D table cell, each a linear gradient from the outer edge
    inward. They stay listening: the face rect is inset under them, so the ring is the cell's
    pointer target there. */
function CellBevelBands({
  cell,
  bevel,
}: {
  cell: { x: number; y: number; w: number; h: number }
  bevel: CellBevelRender
}) {
  const { x, y, w, h } = cell
  const b = bevel.widthPx
  const bands: Array<{
    key: BevelEdge
    points: number[]
    from: { x: number; y: number }
    to: { x: number; y: number }
  }> = [
    {
      key: 't',
      points: [x, y, x + w, y, x + w - b, y + b, x + b, y + b],
      from: { x, y },
      to: { x, y: y + b },
    },
    {
      key: 'r',
      points: [x + w, y, x + w, y + h, x + w - b, y + h - b, x + w - b, y + b],
      from: { x: x + w, y },
      to: { x: x + w - b, y },
    },
    {
      key: 'b',
      points: [x, y + h, x + w, y + h, x + w - b, y + h - b, x + b, y + h - b],
      from: { x, y: y + h },
      to: { x, y: y + h - b },
    },
    {
      key: 'l',
      points: [x, y, x, y + h, x + b, y + h - b, x + b, y + b],
      from: { x, y },
      to: { x: x + b, y },
    },
  ]
  return (
    <>
      {bands.map((band) => (
        <Line
          key={band.key}
          points={band.points}
          closed
          fillLinearGradientStartPoint={band.from}
          fillLinearGradientEndPoint={band.to}
          fillLinearGradientColorStops={bevel.edges[band.key].flatMap((s) => [s.pos, s.color])}
        />
      ))}
    </>
  )
}
