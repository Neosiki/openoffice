// One page bitmap plus its text layer, with the PC PdfPage.tsx rules: draw while the
// page is in the render window, release the bitmap once it leaves, and keep the old
// bitmap on screen until a re-render (zoom) has finished so the page never flashes.
import { useEffect, useRef } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { latestRender } from './latestRender'
import { looksLost } from './lostPicture'
import { removePhotos, startPhotos, PHOTOS_CLASS, type DrawnPicture } from './look/photos'
import { fingersOnPages, pagesStillFor, writingOnPages } from './pagePresses'
import { beginInTurn, beginPageRender } from './pageRenders'
import { usePageInUse } from './pageUse'
import { AnnotationMode, TextLayer } from './pdfjs'
import {
  hiddenAnnotIdsKey,
  planHiddenAnnotRender,
  withHiddenAnnots,
} from '../../../../../../pdf/src/renderer/hidden-annots'

/**
 * Pixel budget of one page bitmap. iOS web views refuse canvases above ~16.7M
 * pixels (they draw blank), so deep zoom trades device pixels for this budget,
 * as the PC editor does with its larger one. It limits resolution, not pages.
 */
export const MOBILE_MAX_PAGE_RENDER_PIXELS = 16_000_000

/** Device pixel ratio for a page bitmap: at most 2x, and within the pixel budget. */
export function pageRenderDpr(
  width: number,
  height: number,
  devicePixelRatio: number,
  budget = MOBILE_MAX_PAGE_RENDER_PIXELS,
): number {
  return Math.min(devicePixelRatio || 1, 2, Math.sqrt(budget / Math.max(1, width * height)))
}

export interface PdfPageCanvasProps {
  readonly doc: PDFDocumentProxy
  /** 1-based. */
  readonly pageNo: number
  readonly scale: number
  /** Unsaved rotation (clockwise degrees) on top of the page's own /Rotate. */
  readonly rotationDelta?: number
  /** In the render window: draw; out of it: release the bitmap. */
  readonly rendered: boolean
  /** Shows now; a page beside those that do is drawn after them. */
  readonly inView?: boolean
  /**
   * Which annotations PDF.js paints into the bitmap. Viewing paints form fields'
   * appearances (no form layer yet); a task that adds an HTML form layer switches to
   * `AnnotationMode.ENABLE_FORMS` like the PC editor, or values are drawn twice.
   */
  readonly annotationMode?: number
  /**
   * PDF.js ids ("123R") of saved annotations to leave out of the bitmap: the ones a
   * pending delete, rewrite or move holds (`hiddenAnnotIdsByPage`, spec S12 "who draws")
   */
  readonly hiddenAnnotIds?: readonly string[]
  /** On dark paper: the photos lie over the turned picture in their own colors. */
  readonly keepPhotos?: boolean
}

/** A page that shows for this long is looked at, whether its picture came out. */
const LOOK_AFTER_MS = 400

/** Reading a canvas holds the screen up for a frame or two: not while anything moves on it. */
const atRest = () => !writingOnPages() && !fingersOnPages() && pagesStillFor() >= LOOK_AFTER_MS

/** Zero a canvas's backing store: iOS WebKit frees canvas memory only on GC otherwise. */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

function releaseCanvases(holder: HTMLElement): void {
  for (const canvas of holder.querySelectorAll('canvas')) releaseCanvas(canvas)
}

export function PdfPageCanvas({
  doc,
  pageNo,
  scale,
  rotationDelta = 0,
  rendered,
  inView = true,
  annotationMode = AnnotationMode.ENABLE,
  hiddenAnnotIds,
  keepPhotos = false,
}: PdfPageCanvasProps) {
  const holderRef = useRef<HTMLDivElement>(null)
  const keepPhotosRef = useRef(keepPhotos)
  keepPhotosRef.current = keepPhotos
  const inViewRef = useRef(inView)
  inViewRef.current = inView
  /** Begins the drawing that waits for its turn. */
  const beginRef = useRef<(() => void) | null>(null)
  /** The picture on screen, for when its photos are wanted later. */
  const shownRef = useRef<DrawnPicture | null>(null)
  // not let go for a zoom: a scanned page would be decoded again before it is sharp
  const inUse = usePageInUse(doc, pageNo, rendered)
  const hiddenKey = hiddenAnnotIdsKey(hiddenAnnotIds)
  /** The list the bitmap should be drawn with; a change of it alone asks for one more render. */
  const wantedKeyRef = useRef(hiddenKey)
  const redrawRef = useRef<((again?: boolean) => void) | null>(null)
  // before the render effect: a render that starts in the same commit takes the new list
  useEffect(() => {
    wantedKeyRef.current = hiddenKey
    redrawRef.current?.()
  }, [hiddenKey])
  useEffect(() => {
    const holder = holderRef.current
    if (!holder) return
    if (!rendered) {
      shownRef.current = null
      releaseCanvases(holder)
      holder.replaceChildren()
      return
    }
    let cancelled = false
    let renderTask: RenderTask | null = null
    let photosTask: RenderTask | null = null
    let endRender: (() => void) | null = null
    let takeBack: (() => boolean) | null = null
    let lookTimer: ReturnType<typeof setTimeout> | undefined
    /** Once for a picture: a page can be plain, or beyond PDF.js. */
    let retried = false

    /** Draws once more, with nothing of what PDF.js read before: some of it is dead. */
    const drawAfresh = (page: PDFPageProxy) => {
      clearTimeout(lookTimer)
      if (cancelled) return
      if (page.cleanup?.() === false) lookTimer = setTimeout(drawAfresh, LOOK_AFTER_MS, page)
      else redrawRef.current?.(true)
    }

    /** Draws the page once without the annotations of `key`, and shows it. */
    const draw = async (key: string) => {
      const page = await doc.getPage(pageNo)
      if (cancelled) return
      inUse(page)
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotationDelta) % 360 })
      const dpr = pageRenderDpr(
        viewport.width,
        viewport.height,
        window.devicePixelRatio,
        // the photos are a second canvas of the same size
        MOBILE_MAX_PAGE_RENDER_PIXELS / (keepPhotosRef.current ? 2 : 1),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`
      // the graphics process went down, and the photos with it
      canvas.addEventListener('contextrestored', () => {
        if (canvas.isConnected) drawAfresh(page)
      })
      const plan = await planHiddenAnnotRender(
        doc,
        page,
        key ? key.split(',') : [],
        annotationMode,
      ).catch(() => ({ annotationMode, storageIds: [] }))
      if (cancelled) {
        releaseCanvas(canvas)
        return
      }
      renderTask = withHiddenAnnots(doc.annotationStorage, plan.storageIds, () =>
        page.render({
          canvas,
          viewport,
          annotationMode: plan.annotationMode,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        }),
      )
      try {
        await renderTask.promise
      } catch {
        releaseCanvas(canvas)
        if (!cancelled && !retried) {
          retried = true
          drawAfresh(page)
        }
        return
      }
      if (cancelled) {
        releaseCanvas(canvas)
        return
      }
      const picture = { doc, page, task: renderTask, canvas, viewport, dpr, annots: plan }
      const started = keepPhotosRef.current ? startPhotos(picture) : null
      photosTask = started?.task ?? null
      // photos that show already must not flash in turned colors
      const wait = started && holder.querySelector(`.${PHOTOS_CLASS}`) !== null
      const early = wait ? await started.done : null
      if (cancelled) {
        releaseCanvas(canvas)
        if (early) releaseCanvas(early)
        return
      }
      const textDiv = document.createElement('div')
      textDiv.className = 'textLayer'
      releaseCanvases(holder)
      holder.replaceChildren(canvas, ...(early ? [early] : []), textDiv)
      shownRef.current = picture
      const textLayer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: textDiv,
        viewport,
      })
      void textLayer.render().catch(() => {})
      const { task } = picture
      const look = async () => {
        if (retried) return
        if (!atRest()) {
          lookTimer = setTimeout(look, LOOK_AFTER_MS)
          return
        }
        // it may be gone, or another in its place, once it is read
        if (!(await looksLost(task, canvas)) || cancelled || retried || !canvas.isConnected) return
        retried = true
        drawAfresh(page)
      }
      clearTimeout(lookTimer)
      lookTimer = setTimeout(look, LOOK_AFTER_MS)
      const late = wait ? null : ((await started?.done) ?? null)
      if (!late) return
      if (cancelled || !keepPhotosRef.current) releaseCanvas(late)
      else canvas.after(late)
    }

    // a page PDF.js cannot draw stays blank; the probe already reported it
    const redraw = latestRender(
      () => wantedKeyRef.current,
      (key) =>
        new Promise((resolve, reject) => {
          const begin = () => {
            endRender = beginPageRender()
            draw(key).finally(endRender).then(resolve, reject)
          }
          if (inViewRef.current) return begin()
          const back = (takeBack = beginInTurn(begin))
          beginRef.current = () => {
            if (back()) begin()
          }
        }),
      () => cancelled,
    )
    redrawRef.current = redraw
    redraw()
    return () => {
      cancelled = true
      clearTimeout(lookTimer)
      redrawRef.current = null
      takeBack?.()
      renderTask?.cancel()
      photosTask?.cancel()
      endRender?.()
    }
  }, [doc, pageNo, scale, rotationDelta, rendered, annotationMode, inUse])

  useEffect(() => {
    if (inView) beginRef.current?.()
  }, [inView])

  // a page flicked past goes from the document at once, without leaving the render window first
  useEffect(() => {
    const holder = holderRef.current
    return () => {
      shownRef.current = null
      if (holder) releaseCanvases(holder)
    }
  }, [])

  // the paper changed under a page already drawn: only its photos come or go
  useEffect(() => {
    const holder = holderRef.current
    if (!holder) return
    if (!keepPhotos) return removePhotos(holder)
    const shown = shownRef.current
    if (!shown || holder.querySelector(`.${PHOTOS_CLASS}`)) return
    let gone = false
    const photos = startPhotos(shown)
    const end = photos && beginPageRender()
    void photos?.done
      .then((canvas) => {
        if (!canvas) return
        if (gone || shownRef.current !== shown) releaseCanvas(canvas)
        else shown.canvas.after(canvas)
      })
      .finally(() => end?.())
    return () => {
      gone = true
      photos?.task.cancel()
      end?.()
    }
  }, [keepPhotos])
  return (
    <div
      ref={holderRef}
      className="m-pdf-page-content"
      data-rendered={rendered}
      data-hidden-annots={hiddenKey || undefined}
    />
  )
}
