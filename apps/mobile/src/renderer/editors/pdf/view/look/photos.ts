// The photos of a page on dark paper (PC "night mode", night-image-overlay.ts): the page picture is
// turned dark whole (paper.css), and its photos are drawn once more over it in their own colors.
import type { PDFDocumentProxy, PDFPageProxy, PageViewport, RenderTask } from 'pdfjs-dist'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  compositeOpaqueOverlaidPixels,
  planNightImageOverlay,
  readRenderOperatorList,
  startNightImageOverlayRender,
  type NightImageOverlayPlan,
  type RenderOperatorList,
} from '../../../../../../../pdf/src/renderer/night-image-overlay'
import { withHiddenAnnots } from '../../../../../../../pdf/src/renderer/hidden-annots'

/** A picture of a page that PDF.js has finished, with how it was asked for. */
export interface DrawnPicture {
  readonly doc: PDFDocumentProxy
  readonly page: PDFPageProxy
  readonly task: RenderTask
  readonly canvas: HTMLCanvasElement
  readonly viewport: PageViewport
  readonly dpr: number
  readonly annots: { readonly annotationMode: number; readonly storageIds: string[] }
}

export interface PicturePhotos {
  readonly task: RenderTask
  /** The canvas to lay over the picture; null when nothing is to be laid there. */
  readonly done: Promise<HTMLCanvasElement | null>
}

/** For taking it away again, and for paper.css to leave it as it is. */
export const PHOTOS_CLASS = 'm-pdf-photos'

const PHOTO_OPS: ReadonlySet<number> = new Set([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat,
])

function release(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

/** An image as PDF.js holds it. */
interface HeldImage {
  readonly width: number
  readonly height: number
  readonly bitmap?: CanvasImageSource | null
  readonly data?: ArrayLike<number> | null
}

/** The images painted by annotations: their places in the list, and the image or its name. */
export function annotPictures({ fnArray, argsArray }: RenderOperatorList) {
  const pictures: { readonly index: number; readonly image: unknown }[] = []
  let inside = false
  for (let index = 0; index < fnArray.length; index++) {
    const fn = fnArray[index]
    if (fn === OPS.beginAnnotation) inside = true
    else if (fn === OPS.endAnnotation) inside = false
    else if (inside && (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject))
      pictures.push({ index, image: (argsArray[index] as ArrayLike<unknown> | null)?.[0] })
  }
  return pictures
}

/** Less than half of it is covered. */
function mostlyClear(rgba: ArrayLike<number>): boolean {
  let covered = 0
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 127) covered++
  return covered < rgba.length / 8
}

/** Most of the picture is see-through: line art on nothing, a signature. */
export function isLineArt(picture: CanvasImageSource): boolean {
  const sample = document.createElement('canvas')
  sample.width = sample.height = 64
  const ctx = sample.getContext('2d', { willReadFrequently: true })
  if (!ctx) return false
  ctx.drawImage(picture, 0, 0, 64, 64)
  return mostlyClear(ctx.getImageData(0, 0, 64, 64).data)
}

function isLineArtOf(image: unknown, page: PDFPageProxy): boolean {
  let held = image as HeldImage | null | undefined
  if (typeof image === 'string') {
    const objs = image.startsWith('g_') ? page.commonObjs : page.objs
    held = objs.has(image) ? (objs.get(image) as HeldImage | null) : null
  }
  if (held?.bitmap) return isLineArt(held.bitmap)
  // other layouts have no room for what shows through
  const pixels = held ? held.width * held.height : 0
  if (!held?.data || pixels === 0 || held.data.length !== pixels * 4) return false
  return mostlyClear(held.data)
}

/**
 * Dark ink in its own color would be gone on dark paper: a signature is left out, to turn with the
 * page. The image itself says what it is; its place on the page also has what lies beside a turned
 * photo, and other photos.
 */
function withoutLineArt(
  plan: NightImageOverlayPlan,
  ops: RenderOperatorList,
  page: PDFPageProxy,
): NightImageOverlayPlan | null {
  const lineArt = annotPictures(ops).filter(({ image }) => isLineArtOf(image, page))
  if (lineArt.length === 0) return plan
  const keep = plan.keep.slice()
  for (const { index } of lineArt) keep[index] = 0
  if (!keep.some((kept, i) => kept === 1 && PHOTO_OPS.has(ops.fnArray[i]!))) return null
  // where it lies on a photo it is brought back like a text
  return { keep, hasOverlayAfterImage: true }
}

/**
 * Starts drawing the photos of a finished picture; null when it has none. A picture covered by
 * them is a scan, whose paper turns like any other; `part` is a picture of only a part of a page
 * that shows its photos, where covering it says nothing.
 */
export function startPhotos(picture: DrawnPicture, part = false): PicturePhotos | null {
  const ops = readRenderOperatorList(picture.task)
  const photos = ops && planNightImageOverlay(ops)
  const plan = photos && withoutLineArt(photos, ops, picture.page)
  if (!plan) return null
  const canvas = document.createElement('canvas')
  canvas.className = PHOTOS_CLASS
  canvas.style.width = picture.canvas.style.width
  canvas.style.height = picture.canvas.style.height
  // asked for like the first picture: PDF.js then goes through the same list
  const started = withHiddenAnnots(picture.doc.annotationStorage, picture.annots.storageIds, () =>
    startNightImageOverlayRender({
      page: picture.page,
      baseCanvas: picture.canvas,
      imageCanvas: canvas,
      viewport: picture.viewport,
      dpr: picture.dpr,
      annotationMode: picture.annots.annotationMode,
      plan,
    }),
  )
  if (!started) return null
  const nothing = () => {
    release(canvas)
    return null
  }
  return {
    task: started.task,
    done: started.promise
      .then((wanted) => {
        if (!wanted && !part) return nothing()
        // the pass stops there before it brings back what is written on the photos
        if (!wanted && plan.hasOverlayAfterImage)
          compositeOpaqueOverlaidPixels(picture.canvas, canvas)
        return canvas
      })
      // cancelled
      .catch(nothing),
  }
}

/** The page on screen has its photos over it: it is on dark paper, and not a scan. */
export const pageShowsPhotos = (pageIndex: number): boolean =>
  document.querySelector(`.m-pdf-page[data-page="${pageIndex}"] .${PHOTOS_CLASS}`) !== null

/** Takes the photos of a picture away and gives their memory back. */
export function removePhotos(holder: HTMLElement): void {
  for (const canvas of holder.querySelectorAll<HTMLCanvasElement>(`.${PHOTOS_CLASS}`)) {
    release(canvas)
    canvas.remove()
  }
}
