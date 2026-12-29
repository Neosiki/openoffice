/**
 * An object over the cells that is not a picture (a chart), as one picture and
 * the text seen in it.
 *
 * The desktop draws a chart with an SVG and a few HTML boxes around it (title,
 * legend). Laid out in the hidden page (visualStage.ts), all of it becomes one
 * SVG (domSvg.ts) and that a picture. The picture holds the text too; what goes
 * over it unseen, to be searched and copied, is decided by the picture
 * (textLayer.ts): a label nobody can read on the chart stays out of the PDF.
 */
import { svgOf } from '../../shared/domSvg'
import {
  findVisibleGlyphs,
  linesOf,
  markFromSvg,
  readSvgGlyphs,
  type SvgGlyph,
  type TextLine,
} from '../../shared/textLayer'
import { drawSvgOn, pixelsOf } from '../../shared/svgCanvas'
import { canvasToBlob } from '../../../tools/engine/canvasBlob'

/** Picture pixels per sheet px: 288 dots an inch at full size. */
const PICTURE_DOTS = 3
/** What a canvas of a phone's web view can hold. */
const MAX_PICTURE_PIXELS = 16_000_000
/** The picture the text is looked for in. */
const TEXT_DOTS = 2
const MAX_TEXT_PIXELS = 4_000_000

/** Text of one color, in px of the object's box. */
export interface SeenText {
  /** RGB, 0..255. */
  readonly ink: readonly [number, number, number]
  readonly lines: readonly TextLine[]
}

export interface DrawnVisual {
  readonly picture: Blob
  readonly texts: readonly SeenText[]
}

export async function drawVisual(
  top: HTMLElement,
  width: number,
  height: number,
): Promise<DrawnVisual> {
  const { svg } = await svgOf(top, width, height)
  const canvas = canvasOf(width, height, PICTURE_DOTS, MAX_PICTURE_PIXELS)
  try {
    await drawSvgOn(canvas, svg, null)
    const picture = await canvasToBlob(canvas, 'image/png')
    if (!picture) throw new Error('Failed to encode an object of the sheet')
    return { picture, texts: await textsOf(svg, width, height) }
  } finally {
    canvas.width = canvas.height = 0
  }
}

function canvasOf(width: number, height: number, dots: number, most: number): HTMLCanvasElement {
  const scale = Math.min(dots, Math.sqrt(most / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  return canvas
}

async function textsOf(svg: string, width: number, height: number): Promise<SeenText[]> {
  const glyphs = readSvgGlyphs(svg, width, height)
  if (glyphs.length === 0) return []
  markFromSvg(svg, glyphs)
  const page = canvasOf(width, height, TEXT_DOTS, MAX_TEXT_PIXELS)
  const other = canvasOf(width, height, TEXT_DOTS, MAX_TEXT_PIXELS)
  try {
    const seen = await findVisibleGlyphs(
      svg,
      glyphs,
      pixelsOf(await drawSvgOn(page, svg)),
      { x: page.width / width, y: page.height / height },
      async (rest) => pixelsOf(await drawSvgOn(other, rest)),
    )
    return byInk(seen).map(({ ink, group }) => ({ ink, lines: linesOf(group) }))
  } finally {
    page.width = page.height = 0
    other.width = other.height = 0
  }
}

function byInk(glyphs: readonly SvgGlyph[]): { ink: SeenText['ink']; group: SvgGlyph[] }[] {
  const groups: { ink: SeenText['ink']; group: SvgGlyph[] }[] = []
  for (const glyph of glyphs) {
    // Every text written below says its color; one that does not is not trusted.
    if (!glyph.ink) continue
    const last = groups[groups.length - 1]
    if (last && last.ink.join() === glyph.ink.join()) last.group.push(glyph)
    else groups.push({ ink: glyph.ink, group: [glyph] })
  }
  return groups
}
