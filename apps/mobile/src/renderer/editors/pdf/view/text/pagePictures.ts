// The pictures of a page in the text without the pages. The flow tells only where they are, so the
// part of the page that holds them is drawn once and cut up; one page at a time.
import type { RenderTask } from 'pdfjs-dist'
import { pdfRectToCss } from '../../../../../../../pdf/src/renderer/annotations'
import {
  planHiddenAnnotRender,
  withHiddenAnnots,
} from '../../../../../../../pdf/src/renderer/hidden-annots'
import type { FlowBox } from '../../flow'
import { pdfPageGeom, type PdfOpenedDocument } from '../model'
import { beginPageRender } from '../pageRenders'
import { holdPage } from '../pageUse'
import { MOBILE_MAX_PAGE_RENDER_PIXELS } from '../PdfPageCanvas'
import { AnnotationMode } from '../pdfjs'

export interface PagePicture {
  readonly box: FlowBox
  readonly canvas: HTMLCanvasElement
  /** How wide it stands on the screen, CSS px. */
  readonly width: number
}

/** Its size on the page as shown, in points. */
export function pictureSize(
  model: PdfOpenedDocument,
  pageIndex: number,
  box: FlowBox,
): { width: number; height: number } {
  const { width, height } = pdfRectToCss(pdfPageGeom(model, pageIndex), box, 1)
  return { width: Math.max(width, 1), height: Math.max(height, 1) }
}

/** Where a box of the page lies on a picture, in shares of it; null beside it. */
export function partOfPicture(
  model: PdfOpenedDocument,
  pageIndex: number,
  picture: FlowBox,
  box: FlowBox,
): { left: string; top: string; width: string; height: string } | null {
  const geom = pdfPageGeom(model, pageIndex)
  const of = pdfRectToCss(geom, picture, 1)
  const at = pdfRectToCss(geom, box, 1)
  const left = Math.max(at.left, of.left)
  const top = Math.max(at.top, of.top)
  const width = Math.min(at.left + at.width, of.left + of.width) - left
  const height = Math.min(at.top + at.height, of.top + of.height) - top
  if (!(width > 0) || !(height > 0)) return null
  const share = (part: number, whole: number) => `${((100 * part) / whole).toFixed(3)}%`
  return {
    left: share(left - of.left, of.width),
    top: share(top - of.top, of.height),
    width: share(width, of.width),
    height: share(height, of.height),
  }
}

let before: Promise<void> = Promise.resolve()

/** Draws them after the pages asked for earlier. The returned function gives the drawing up. */
export function drawPagePictures(
  model: PdfOpenedDocument,
  pageIndex: number,
  pictures: readonly PagePicture[],
  /** PDF.js ids of annotations to leave out. */
  without: readonly string[] = [],
): () => void {
  let cancelled = false
  let task: RenderTask | null = null
  const draw = async () => {
    if (cancelled || pictures.length === 0) return
    const geom = pdfPageGeom(model, pageIndex)
    const parts = pictures.map((picture) => ({
      ...picture,
      at: pdfRectToCss(geom, picture.box, 1),
    }))
    const left = Math.min(...parts.map(({ at }) => at.left))
    const top = Math.min(...parts.map(({ at }) => at.top))
    const width = Math.max(...parts.map(({ at }) => at.left + at.width)) - left
    const height = Math.max(...parts.map(({ at }) => at.top + at.height)) - top
    if (!(width > 0) || !(height > 0)) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const scale = Math.min(
      Math.max(...parts.map(({ at, width: wide }) => (wide * dpr) / Math.max(at.width, 1))),
      Math.sqrt(MOBILE_MAX_PAGE_RENDER_PIXELS / (width * height)),
    )
    if (!(scale > 0)) return
    const end = beginPageRender()
    const whole = document.createElement('canvas')
    let letGo: (() => void) | null = null
    try {
      const page = await model.proxy.getPage(pageIndex + 1)
      if (cancelled) return
      letGo = holdPage(page)
      whole.width = Math.max(1, Math.ceil(width * scale))
      whole.height = Math.max(1, Math.ceil(height * scale))
      const plan = await planHiddenAnnotRender(model.proxy, page, without, AnnotationMode.ENABLE)
      if (cancelled) return
      task = withHiddenAnnots(model.proxy.annotationStorage, plan.storageIds, () =>
        page.render({
          canvas: whole,
          viewport: page.getViewport({ scale, offsetX: -left * scale, offsetY: -top * scale }),
          annotationMode: plan.annotationMode,
        }),
      )
      await task.promise
      if (cancelled) return
      for (const { at, canvas } of parts) {
        canvas.width = Math.max(1, Math.round(at.width * scale))
        canvas.height = Math.max(1, Math.round(at.height * scale))
        canvas
          .getContext('2d')
          ?.drawImage(
            whole,
            -Math.round((at.left - left) * scale),
            -Math.round((at.top - top) * scale),
          )
        canvas.dataset.drawn = 'true'
      }
    } catch {
      // cancelled, or a page PDF.js cannot draw: the place stays empty
    } finally {
      whole.width = 0
      whole.height = 0
      letGo?.()
      end()
    }
  }
  before = before.then(draw, draw)
  return () => {
    cancelled = true
    task?.cancel()
    // iOS frees the memory of a canvas late otherwise
    for (const { canvas } of pictures) {
      canvas.width = 0
      canvas.height = 0
      delete canvas.dataset.drawn
    }
  }
}
