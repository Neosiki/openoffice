// The picture of one page for the recognizer. It is drawn from the document that is already open
// (no second copy of the file in memory), handed over and let go, one page at a time.
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { geomDispSize, type PageGeom } from '../../../../../../pdf/src/renderer/annotations'
import type { OcrPagePicture } from './ocrDevice'
import { canvasToBlob } from '../../../tools/engine/canvasBlob'

// what the PDF tool gives the recognizer (tools/engine/ocr.ts): 200 dpi, at most 2400 px
const DPI = 200
const MAX_LONG_SIDE_PX = 2400
const JPEG_QUALITY = 0.92
/** Long side of the copy that is looked at for ink: small, but a line of text still shows. */
const INK_SAMPLE_PX = 256
/** How far a sample may be from the paper (its lightest sample) and still count as paper. */
const INK_CONTRAST = 24

/** Whether anything is drawn on the canvas; null when it cannot be told. */
export function canvasHasInk(source: HTMLCanvasElement): boolean | null {
  const long = Math.max(source.width, source.height)
  if (long === 0) return null
  const ratio = Math.min(1, INK_SAMPLE_PX / long)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * ratio))
  canvas.height = Math.max(1, Math.round(source.height * ratio))
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let light = 0
    let dark = 255
    for (let i = 0; i < data.length; i += 4) {
      const grey = (data[i]! + data[i + 1]! + data[i + 2]!) / 3
      light = Math.max(light, grey)
      dark = Math.min(dark, grey)
    }
    return light - dark > INK_CONTRAST
  } catch {
    return null
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/** Draws page `pageIndex` as it is shown (`geom.rot` included); null for a page with nothing on it. */
export async function drawPageForOcr(
  doc: PDFDocumentProxy,
  pageIndex: number,
  geom: PageGeom,
): Promise<OcrPagePicture | null> {
  const shown = geomDispSize(geom)
  const scale = Math.min(DPI / 72, MAX_LONG_SIDE_PX / Math.max(shown.width, shown.height, 1))
  const page = await doc.getPage(pageIndex + 1)
  const canvas = document.createElement('canvas')
  try {
    const viewport = page.getViewport({
      scale,
      rotation: ((geom.rot % 360) + 360) % 360,
    })
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    // opaque white behind the page: a JPEG would turn clear parts black
    const ctx = canvas.getContext('2d', { alpha: false })
    if (ctx) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    await page.render({ canvas, viewport }).promise
    if (canvasHasInk(canvas) === false) return null
    const blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY)
    if (!blob || blob.size === 0) throw new Error('the page picture could not be made')
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      width: canvas.width,
      height: canvas.height,
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
    // the decoded scan is the largest thing here; PDF.js keeps it until told (and waits itself
    // while the viewer is drawing the same page)
    page.cleanup()
  }
}
