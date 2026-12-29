// The unsaved work over a page of the reference pane, drawn as the page previews draw it: a copy
// of the page picture with the marks painted on it, for a highlight mixes with what is under it.
// Only pages that have unsaved marks get one.
import { memo, useEffect, useRef } from 'react'
import { PHOTOS_CLASS } from '../look/photos'
import { pageRenderDpr } from '../PdfPageCanvas'
import type { PdfPageOverlayContext } from '../PdfViewer'
import type { PdfPageMarks } from '../thumbs/pageMarks'

/** Gives the memory back. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

export const SideMarks = memo(function SideMarks({
  page,
  marks,
  darkPaper,
}: {
  readonly page: PdfPageOverlayContext
  readonly marks: PdfPageMarks
  readonly darkPaper: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const picturesRef = useRef<HTMLCanvasElement>(null)
  const { pageIndex, geom, scale, width, height } = page
  // the viewer makes the geometry anew at every scroll
  const geomRef = useRef(geom)
  geomRef.current = geom
  const geomKey = JSON.stringify(geom)
  useEffect(() => {
    const canvas = ref.current
    const pageBox = canvas?.closest('.m-pdf-page')
    if (!canvas || !pageBox) return
    const under = picturesRef.current
    let live = true
    const paint = () => {
      const file = pageBox.querySelector<HTMLElement>('.m-pdf-page-file')
      const picture = file?.querySelector<HTMLCanvasElement>(`canvas:not(.${PHOTOS_CLASS})`)
      const ctx = canvas.getContext('2d')
      if (!live || !ctx) return
      const dpr = pageRenderDpr(width, height, window.devicePixelRatio)
      const fit = (on: CanvasRenderingContext2D) => {
        on.canvas.width = Math.max(1, Math.floor(width * dpr))
        on.canvas.height = Math.max(1, Math.floor(height * dpr))
        on.setTransform(dpr, 0, 0, dpr, 0, 0)
        return on
      }
      fit(ctx)
      if (under) release(under)
      // most pages have none: its memory is taken with the first one
      let pictures: CanvasRenderingContext2D | null = null
      const picturesOn = under?.getContext('2d')
      // over the picture it would only hide it: the page is drawn first
      if (file && !(picture && picture.width > 0)) return
      const lay = (from: HTMLCanvasElement) =>
        ctx.drawImage(
          from,
          file!.offsetLeft,
          file!.offsetTop,
          file!.offsetWidth,
          file!.offsetHeight,
        )
      if (picture) lay(picture)
      // on dark paper the photos show through, in their own colors, and the marks lie over them
      const photos = file?.querySelector<HTMLCanvasElement>(`.${PHOTOS_CLASS}`)
      if (photos && photos.width > 0) {
        ctx.globalCompositeOperation = 'destination-out'
        lay(photos)
        ctx.globalCompositeOperation = 'source-over'
      }
      marks.paint(
        ctx,
        {
          pageIndex,
          geom: geomRef.current,
          scale,
          width,
          height,
          ...(darkPaper && picturesOn ? { pictures: () => (pictures ??= fit(picturesOn)) } : {}),
        },
        paint,
      )
    }
    paint()
    // the picture is drawn anew for a zoom, or when a saved mark is left out
    const content = pageBox.querySelector('.m-pdf-page-content')
    const observer = content && new MutationObserver(paint)
    observer?.observe(content!, { childList: true })
    return () => {
      live = false
      observer?.disconnect()
      release(canvas)
      if (under) release(under)
    }
  }, [darkPaper, marks, pageIndex, geomKey, scale, width, height])
  return (
    <>
      {darkPaper && (
        <canvas
          ref={picturesRef}
          className="m-pdf-side-marks"
          style={{ width, height }}
          data-testid={`pdf-side-pictures-${pageIndex}`}
        />
      )}
      <canvas
        ref={ref}
        className="m-pdf-side-marks m-pdf-doc-colors"
        style={{ width, height }}
        data-testid={`pdf-side-marks-${pageIndex}`}
      />
    </>
  )
})
