/**
 * The pictures over a sheet's cells on one laid-out print page: PDF operators
 * that draw them, and what they hide. The desktop's markup (WorkbookVisuals.tsx)
 * fits, crops, turns and mirrors a picture with CSS; the same steps become a
 * matrix and clips here.
 */
import { PDFName, PDFNumber, type PDFPage } from 'pdf-lib'
import type { SheetPicture } from './domToPdf'
import {
  IDENTITY,
  invert,
  multiply,
  PictureCovers,
  SOLID,
  type Cover,
  type Matrix,
} from './pictureCover'
import type { TextLine } from '../../shared/textLayer'
import type { Box, PageGround } from './textVisibility'
import type { VisualText } from './visualStage'

const PX_TO_PT = 0.75

export interface PlacedPictures {
  /** Content stream operators, in painting order. */
  readonly operators: string
  readonly covers: readonly Cover[]
  readonly drawn: number
  readonly failed: number
}

export interface PicturePage {
  readonly page: PDFPage
  /** Layout px (the print frame's viewport) to page px. */
  readonly toPage: Matrix
  /** Page px everything is cut to. */
  readonly clip: Box
  /** What lies under the pictures. */
  readonly ground: PageGround
  picture(src: string): Promise<SheetPicture | null>
  /** The text drawn into a picture, if it was made here. */
  text(src: string): VisualText | undefined
  /** Operators for invisible text on the page. */
  unseenText(lines: readonly TextLine[]): string
}

const fixed = (value: number) => {
  const text = value.toFixed(5)
  return text.replace(/\.?0+$/, '') || '0'
}
const cm = (matrix: Matrix) => `${matrix.map(fixed).join(' ')} cm`
const cut = (box: Box) =>
  `${[box.left, box.top, box.width, box.height].map(fixed).join(' ')} re W n`

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

/** The CSS transforms between `element` and `top`, and the boxes as they are without them. */
function layoutOf(
  element: HTMLElement,
  crop: HTMLElement | null,
  top: HTMLElement,
): { box: Box; crop: Box | null; matrix: Matrix; opacity: number } {
  const view = element.ownerDocument.defaultView as Window & typeof globalThis
  const turned: { element: HTMLElement; matrix: Matrix; origin: number[]; own: string }[] = []
  let opacity = 1
  for (let at: HTMLElement | null = element; at && at !== top; at = at.parentElement) {
    const style = view.getComputedStyle(at)
    opacity *= parseFloat(style.opacity) || 0
    if (style.transform === 'none' || style.transform === '') continue
    const { a, b, c, d, e, f } = new view.DOMMatrix(style.transform)
    turned.push({
      element: at,
      matrix: [a, b, c, d, e, f],
      origin: style.transformOrigin.split(' ').map(parseFloat),
      own: at.style.transform,
    })
  }
  for (const { element: at } of turned) at.style.transform = 'none'
  const box = boxOf(element)
  const cropBox = crop && boxOf(crop)
  let matrix = IDENTITY
  // From the inside out: each one turns everything in it about its own origin.
  for (const { element: at, matrix: own, origin } of turned) {
    const { left, top: above } = boxOf(at)
    const x = left + (origin[0] ?? 0)
    const y = above + (origin[1] ?? 0)
    matrix = multiply(multiply(multiply([1, 0, 0, 1, x, y], own), [1, 0, 0, 1, -x, -y]), matrix)
  }
  for (const { element: at, own } of turned) at.style.transform = own
  return { box, crop: cropBox, matrix, opacity }
}

/** The part of its box a picture fills (`object-fit`). */
function fitted(element: HTMLImageElement, box: Box, { image, turn }: SheetPicture): Box {
  const fit = element.ownerDocument.defaultView?.getComputedStyle(element).objectFit
  // The element may only stand for the picture; a photo can be stored on its side.
  const [naturalWidth, naturalHeight] =
    turn[0] === 0 ? [image.height, image.width] : [image.width, image.height]
  if (fit !== 'contain' || !naturalWidth || !naturalHeight) return box
  const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight)
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  }
}

export async function placePictures(
  layer: HTMLElement,
  target: PicturePage,
): Promise<PlacedPictures> {
  const parts: string[] = []
  const covers: Cover[] = []
  const texts: PictureText[] = []
  let drawn = 0
  let failed = 0
  const height = target.page.getHeight()
  const layerBox = boxOf(layer)
  for (const holder of layer.querySelectorAll<HTMLElement>(':scope > .pv')) {
    const images = [...holder.querySelectorAll('img')]
    if (images.length === 0) failed += 1
    for (const image of images) {
      const made = await target.picture(image.getAttribute('src') ?? '')
      if (!made) {
        failed += 1
        continue
      }
      const { box, crop, matrix, opacity } = layoutOf(
        image,
        image.closest<HTMLElement>('.xlsx-image-crop'),
        holder,
      )
      const shown = fitted(image, box, made)
      if (!(shown.width > 0) || !(shown.height > 0) || opacity === 0) continue
      const name = target.page.node.newXObject('Picture', made.image.ref).asString()
      const lines = [
        'q',
        cm([PX_TO_PT, 0, 0, -PX_TO_PT, 0, height]),
        cut(target.clip),
        cm(target.toPage),
        cut(layerBox),
        cut(boxOf(holder)),
        cm(matrix),
        ...(crop ? [cut(crop)] : []),
      ]
      if (opacity < 1) lines.push(`${seeThrough(target.page, opacity)} gs`)
      // A picture fills the unit square, its top at y = 1.
      lines.push(
        cm([shown.width, 0, 0, shown.height, shown.left, shown.top]),
        cm(multiply(made.turn, [1, 0, 0, -1, 0, 1])),
        `${name} Do`,
        'Q',
      )
      parts.push(lines.join('\n'))
      drawn += 1

      const fromPicture = multiply(
        target.toPage,
        multiply(matrix, [shown.width, 0, 0, shown.height, shown.left, shown.top]),
      )
      const toPicture = invert(fromPicture)
      const clip = clipOf(target, [layerBox, boxOf(holder)])
      const hides = opacity >= 0.99 && toPicture !== null && clip !== null
      const text = target.text(image.getAttribute('src') ?? '')
      if (text && clip) {
        texts.push({
          text,
          matrix: multiply(fromPicture, [1 / text.width, 0, 0, 1 / text.height, 0, 0]),
          clip,
          solid: made.opacity === SOLID && opacity === 1,
          // Past its own cover, which is added below under the same conditions.
          under: covers.length + (hides ? 1 : 0),
        })
      }
      if (!hides || !toPicture || !clip) continue
      covers.push({
        toPicture,
        clip,
        opacity: crop
          ? {
              at: (u, v) => {
                const x = shown.left + u * shown.width
                const y = shown.top + v * shown.height
                return (
                  x >= crop.left &&
                  x <= crop.left + crop.width &&
                  y >= crop.top &&
                  y <= crop.top + crop.height &&
                  made.opacity.at(u, v)
                )
              },
            }
          : made.opacity,
      })
    }
  }
  const lines = texts.flatMap((text) =>
    seenLines(text, target.ground, new PictureCovers(covers.slice(text.under))),
  )
  if (lines.length > 0) parts.push(target.unseenText(lines))
  return { operators: parts.join('\n'), covers, drawn, failed }
}

interface PictureText {
  readonly text: VisualText
  /** From px of the picture's box to page px. */
  readonly matrix: Matrix
  readonly clip: Box
  /** Nothing under the picture shows through it. */
  readonly solid: boolean
  /** The covers from here on lie over it. */
  readonly under: number
}

/** The text of a picture this page shows: not what is on another page or under a later picture. */
function seenLines(
  { text, matrix, clip, solid }: PictureText,
  ground: PageGround,
  over: PictureCovers,
): TextLine[] {
  const [a, b, c, d, e, f] = matrix
  const scale = Math.sqrt(Math.abs(a * d - b * c))
  return text.texts.flatMap(({ ink, lines }) => {
    const color = { r: ink[0] / 255, g: ink[1] / 255, b: ink[2] / 255, a: 1 }
    return lines.flatMap((line) => {
      const ux = (a * line.ux + c * line.uy) / scale
      const uy = (b * line.ux + d * line.uy) / scale
      const x = a * line.x + c * line.y + e
      const y = b * line.x + d * line.y + f
      const size = line.size * scale
      const chars = line.chars
        .map((char) => ({ text: char.text, at: char.at * scale, advance: char.advance * scale }))
        .filter((char) => {
          const box = charBox(x + ux * char.at, y + uy * char.at, ux, uy, char.advance, size)
          // A picture that is not solid may let the text's own color through from below.
          const seen = solid ? inside(box, clip) : ground.shows(box, color, clip) !== 'none'
          return seen && over.hides(box) !== 'all'
        })
      return chars.some((char) => char.text.trim() !== '') ? [{ x, y, ux, uy, size, chars }] : []
    })
  })
}

const inside = (box: Box, clip: Box) =>
  box.left + box.width / 2 > clip.left &&
  box.left + box.width / 2 < clip.left + clip.width &&
  box.top + box.height / 2 > clip.top &&
  box.top + box.height / 2 < clip.top + clip.height

/** The page box around a character standing at (x, y) and written along (ux, uy). */
function charBox(x: number, y: number, ux: number, uy: number, advance: number, size: number): Box {
  const corners = [0, advance].flatMap((along) =>
    [-0.8 * size, 0.2 * size].map((down) => [
      x + ux * along - uy * down,
      y + uy * along + ux * down,
    ]),
  )
  const xs = corners.map(([left]) => left as number)
  const ys = corners.map(([, top]) => top as number)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}

/** Boxes in layout px and the page's own cut, as one box in page px. */
function clipOf({ toPage, clip }: PicturePage, boxes: readonly Box[]): Box | null {
  let { left, top } = clip
  let right = left + clip.width
  let bottom = top + clip.height
  const [scaleX, , , scaleY, x, y] = toPage
  for (const box of boxes) {
    left = Math.max(left, box.left * scaleX + x)
    top = Math.max(top, box.top * scaleY + y)
    right = Math.min(right, (box.left + box.width) * scaleX + x)
    bottom = Math.min(bottom, (box.top + box.height) * scaleY + y)
  }
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null
}

function seeThrough(page: PDFPage, opacity: number): string {
  const { context } = page.doc
  const state = context.obj({ Type: PDFName.of('ExtGState'), ca: PDFNumber.of(opacity) })
  return page.node.newExtGState('See', state).asString()
}
