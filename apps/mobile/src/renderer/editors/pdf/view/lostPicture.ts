// A page can come out empty though PDF.js drew it: when graphics memory runs short the system drops
// a decoded photo or a whole canvas, and tells nobody. PDF.js would go on drawing with the dead
// photo it keeps, for as long as the document is open.
import type { RenderTask } from 'pdfjs-dist'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readRenderOperatorList } from '../../../../../../pdf/src/renderer/night-image-overlay'

const PICTURE_OPS: ReadonlySet<number> = new Set([
  OPS.paintImageXObject,
  OPS.paintImageMaskXObject,
  OPS.paintInlineImageXObject,
])
/** Side of the copy that is looked at: reading the whole page back would hold up the screen. */
const SAMPLE_PX = 32
/** Not less: with 'low', the default, a page with only its number on it looks empty. */
const QUALITY = 'medium'

/** The page made small; by the browser on its own time where it can, or the page itself. */
async function smaller(canvas: HTMLCanvasElement): Promise<ImageBitmap | HTMLCanvasElement> {
  if (typeof createImageBitmap !== 'function') return canvas
  return createImageBitmap(canvas, {
    resizeWidth: SAMPLE_PX,
    resizeHeight: SAMPLE_PX,
    resizeQuality: QUALITY,
  }).catch(() => canvas)
}

/** Whether a page with a picture on it shows one plain color. A blank scan does too. */
export async function looksLost(task: RenderTask, canvas: HTMLCanvasElement): Promise<boolean> {
  const drawn = Array.from(readRenderOperatorList(task)?.fnArray ?? [])
  if (!drawn.some((fn) => PICTURE_OPS.has(fn))) return false
  const sample = document.createElement('canvas')
  sample.width = sample.height = SAMPLE_PX
  const small = await smaller(canvas)
  try {
    const ctx = sample.getContext('2d')
    if (!ctx) return false
    ctx.imageSmoothingQuality = QUALITY
    ctx.drawImage(small, 0, 0, SAMPLE_PX, SAMPLE_PX)
    const { data } = ctx.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX)
    return data.every((value, i) => value === data[i % 4])
  } catch {
    return false
  } finally {
    if (small !== canvas) (small as ImageBitmap).close()
    sample.width = sample.height = 0
  }
}
