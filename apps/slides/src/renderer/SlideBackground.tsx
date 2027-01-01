/** The page of a slide: its background on white paper, which shows through a see-through one. */
import React from 'react'
import { Rect } from 'react-konva'
import type { RenderSlide } from '@genoffice/pptx-render'
import { fillToKonva, isPattern } from './konva-adapter'
import { useShownScale } from './shown-scale'

export function SlideBackground({
  slide,
  images,
}: {
  slide: RenderSlide
  images: Map<string, HTMLImageElement>
}) {
  const page = { x: 0, y: 0, width: slide.widthPx, height: slide.heightPx }
  const fill = fillToKonva(
    slide.background,
    page.width,
    page.height,
    images,
    undefined,
    useShownScale(isPattern(slide.background)),
  )
  return (
    <>
      <Rect {...page} fill="#ffffff" />
      {Object.keys(fill).length > 0 && <Rect {...page} {...fill} />}
    </>
  )
}
