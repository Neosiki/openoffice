// The document area of the mobile PDF editor: pages stacked top to bottom,
// two-finger zoom, fit to width, and bitmaps only for the visible pages and their
// neighbours. Later tasks mount their per-page layers through `renderPageOverlay`.
import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import {
  geomDispSize,
  pdfRectToCss,
  type PageGeom,
} from '../../../../../../pdf/src/renderer/annotations'
import { clampScale } from '../../../../../../pdf/src/renderer/view-config'
import { fitsWidth, useFloatingReporter, useFloatingSurface } from '../../../ds'
import { DEFAULT_FINGER_TAP_OPTIONS } from '../../shared/penInput'
import {
  canFastScroll,
  computePageLayout,
  currentPageAt,
  fitWidthScale,
  inWindow,
  PDF_PAGE_GAP,
  PDF_SIDE_PAD,
  pageLeft,
  renderWindow,
  visiblePageRange,
  type PdfPageLayout,
} from './layout'
import { pdfPageGeom, type PdfOpenedDocument } from './model'
import { filePageCss, grownPageGeom, type PageGrowth } from './pageGrowth'
import { pendingPageGeom, slotIndex, type PdfPageSlots } from './pendingPages'
import { PdfFastScrollbar } from './PdfFastScrollbar'
import { PdfLinkLayer } from './PdfLinkLayer'
import { PdfNotePaper } from './PdfNotePaper'
import { PdfPageCanvas } from './PdfPageCanvas'
import { PdfTextSelection, type PdfSelectionOptions } from './PdfTextSelection'

/** Zoom and position that outlive the viewer (kept by the document while the settings screen shows). */
export interface PdfViewState {
  /** Fit width follows the viewport (rotation, split screen); a pinch turns it off. */
  readonly fitWidth: boolean
  readonly scale: number
  /** Page at the top of the viewport and how far into it (0..1). */
  readonly anchorPage: number
  readonly anchorFraction: number
}

export const INITIAL_PDF_VIEW_STATE: PdfViewState = {
  fitWidth: true,
  scale: 1,
  anchorPage: 0,
  anchorFraction: 0,
}

/** One page as an overlay sees it. */
export interface PdfPageOverlayContext {
  /** 0-based original page index. */
  readonly pageIndex: number
  readonly geom: PageGeom
  readonly scale: number
  /** Page box size in CSS px. */
  readonly width: number
  readonly height: number
  /** The page is in the render window (its bitmap is drawn). */
  readonly rendered: boolean
  /** A page added while editing, not in the file yet (see `PdfViewerProps.pageSlots`). */
  readonly pending?: true
}

type PdfRect = readonly [number, number, number, number]

/** Search hits of one page in PDF user space; the active hit's rects are drawn stronger. */
export interface PdfPageHits {
  readonly rects: readonly PdfRect[]
  readonly activeRects: readonly PdfRect[]
}

/**
 * Writing with a pen straight from view mode (spec S4): every pointer that goes down on a page is
 * shown here first (capture phase); the handler keeps the pens it writes with.
 */
export interface PdfPenDirect {
  pageDown(event: PointerEvent, page: HTMLElement, pageIndex: number): void
  /** The text selection's answer to a pen's long press: a word was picked (true) or none. */
  holdResult(pointerId: number, word: boolean): void
}

export interface PdfViewerHandle {
  /** Pages are named by their 0-based original index everywhere in this handle. */
  scrollToPage(pageIndex: number): void
  /** Brings a PDF user-space rect of a page into view (a third from the top). */
  scrollToPageRect(pageIndex: number, rect: PdfRect): void
  fitToWidth(): void
  getScale(): number
  getCurrentPage(): number
  /**
   * Pages drawn right now (the render window) as positions in the shown column, null before the
   * first layout. The positions are the page indices while no page is pending.
   */
  getRenderWindow(): { first: number; last: number } | null
}

export interface PdfViewerProps {
  readonly model: PdfOpenedDocument
  readonly initialView: PdfViewState
  readonly onViewChange: (view: PdfViewState) => void
  readonly onCurrentPageChange?: (pageIndex: number) => void
  /** Whether the zoom is (nearly) the one that fits the width. */
  readonly onFitChange?: (fits: boolean) => void
  /** View mode: two taps on a blank place fit the width. */
  readonly doubleTapFits?: boolean
  readonly onGoToDest: (dest: unknown) => void
  readonly onOpenExternalUrl?: (url: string) => void
  readonly hits?: ReadonlyMap<number, PdfPageHits>
  /** Unsaved rotations (clockwise degrees) by page; none while viewing. */
  readonly rotationDeltas?: ReadonlyMap<number, number>
  /** Unsaved page margins by page (spec S11): the page box changes, a new part is paper. */
  readonly pageGrowth?: ReadonlyMap<number, PageGrowth>
  /**
   * Pages added while editing (spec S11 "note pages") and where they show; left out, the
   * document's pages in file order. Every other prop and callback keeps naming pages by
   * their original index; only the scroll position (`PdfViewState.anchorPage`) and the
   * labels count shown positions.
   */
  readonly pageSlots?: PdfPageSlots
  readonly annotationMode?: number
  /** Saved annotations to leave out of each page's bitmap, by 0-based page (PdfPageCanvas) */
  readonly hiddenAnnotIds?: ReadonlyMap<number, readonly string[]>
  readonly hideFastScrollbar?: boolean
  readonly renderPageOverlay?: (ctx: PdfPageOverlayContext) => ReactNode
  /** View mode: a pen on a page starts writing (spec S4). */
  readonly penDirect?: PdfPenDirect
  /** A pen is writing right now: other touches (a resting palm) neither zoom nor scroll. */
  readonly penDown?: () => boolean
  readonly textSelection?: PdfSelectionOptions
  readonly labels: {
    readonly page: (pageNo: number) => string
    readonly brokenPage: string
    readonly internalLink: string
    readonly scrollbar: string
    readonly scrollPosition: (page: number, count: number) => string
  }
}

/**
 * How far the midpoint of two fingers may drift, and their distance change, before the page
 * follows: a two-finger tap (undo) allows each finger this much, and it must not move the page.
 */
const PAN_SLOP_PX = DEFAULT_FINGER_TAP_OPTIONS.maxMovePx
const ZOOM_SLOP_PX = 2 * DEFAULT_FINGER_TAP_OPTIONS.maxMovePx

interface PinchState {
  startDistance: number
  startScale: number
  ratio: number
  zooming: boolean
  panning: boolean
  /** Midpoint of the fingers when they landed, viewport coordinates. */
  startX: number
  startY: number
  /** From the fingers' midpoint to where the held point shows (the slop, a changed finger). */
  offsetX: number
  offsetY: number
  /** Where the held point of the page shows now, viewport coordinates. */
  clientX: number
  clientY: number
  /** The held point in content coordinates (transform origin). */
  readonly contentX: number
  readonly contentY: number
  /** Widest page and the room under the last page, to stop where scrolling stops. */
  readonly widestPage: number
  readonly bottomRoom: number
  readonly anchor: { page: number; fx: number; fy: number }
}

const clampTo = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

/**
 * Where the held point may show for a wanted place: what the scroller can reach at the new zoom,
 * so nothing jumps back when the fingers lift. Measured from the held point, where the gaps
 * between the pages (which do not grow with the zoom) count for nothing.
 */
function reachable(
  pinch: PinchState,
  layout: PdfPageLayout,
  view: { readonly width: number; readonly height: number },
  wantedX: number,
  wantedY: number,
): { x: number; y: number } {
  const { ratio, contentX, contentY } = pinch
  const below = ratio * (layout.contentHeight - contentY) + pinch.bottomRoom
  // the pages are centred in a column at least as wide as the view
  const column = Math.max(view.width, ratio * pinch.widestPage + PDF_SIDE_PAD * 2)
  const toCentre = ratio * (layout.contentWidth / 2 - contentX)
  return {
    x: clampTo(wantedX + toCentre, view.width - column / 2, column / 2) - toCentre,
    y: Math.min(ratio * contentY, Math.max(wantedY, view.height - below)),
  }
}

/** Where a viewport point lands: page and fractions inside it. */
function anchorAt(
  layout: PdfPageLayout,
  contentX: number,
  contentY: number,
): { page: number; fx: number; fy: number } {
  const range = visiblePageRange(layout, contentY, 1)
  const page = range ? range.first : 0
  const top = layout.tops[page] ?? 0
  const h = layout.heights[page] || 1
  const w = layout.widths[page] || 1
  return {
    page,
    fx: (contentX - pageLeft(layout, page)) / w,
    fy: (contentY - top) / h,
  }
}

function touchDistance(touches: TouchList): number {
  const a = touches[0]!
  const b = touches[1]!
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

/** Midpoint of the first two touches, relative to `el`. */
function touchMidpoint(touches: TouchList, el: HTMLElement): [number, number] {
  const rect = el.getBoundingClientRect()
  return [
    (touches[0]!.clientX + touches[1]!.clientX) / 2 - rect.left,
    (touches[0]!.clientY + touches[1]!.clientY) / 2 - rect.top,
  ]
}

export const PdfViewer = forwardRef<PdfViewerHandle, PdfViewerProps>(function PdfViewer(
  {
    model,
    initialView,
    onViewChange,
    onCurrentPageChange,
    onFitChange,
    doubleTapFits = false,
    onGoToDest,
    onOpenExternalUrl,
    hits,
    rotationDeltas,
    pageGrowth,
    pageSlots,
    annotationMode,
    hiddenAnnotIds,
    hideFastScrollbar,
    renderPageOverlay,
    penDirect,
    penDown,
    textSelection,
    labels,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollId = useId()
  const pagesRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [fitWidth, setFitWidth] = useState(initialView.fitWidth)
  const [manualScale, setManualScale] = useState(initialView.scale)
  const [scrollTop, setScrollTop] = useState(0)
  const scrubbing = useRef(false)
  const [pinching, setPinching] = useState(false)
  /** Scroll target applied after the next layout (keeps a page point in place across zoom). */
  const pendingAnchorRef = useRef<{
    page: number
    fx: number
    fy: number
    clientX: number
    clientY: number
  } | null>({
    page: initialView.anchorPage,
    fx: 0,
    fy: initialView.anchorFraction,
    clientX: 0,
    clientY: 0,
  })
  const pinchRef = useRef<PinchState | null>(null)
  const floating = useFloatingReporter()

  // the shown column: original page indices top to bottom (layout arrays count positions)
  const documentPages = model.pages.length
  const order = useMemo(
    () => pageSlots?.order ?? Array.from({ length: documentPages }, (_, i) => i),
    [pageSlots, documentPages],
  )
  const slotOf = useMemo(() => slotIndex(order), [order])
  const pending = pageSlots?.pending
  const slotsRef = useRef({ order, slotOf })
  slotsRef.current = { order, slotOf }

  /** The page geometry with its unsaved rotation and margin. */
  const geomOf = useCallback(
    (i: number) => {
      const rotation = rotationDeltas?.get(i) ?? 0
      const added = pending?.get(i)
      const base = added ? pendingPageGeom(added, rotation) : pdfPageGeom(model, i, rotation)
      return grownPageGeom(base, pageGrowth?.get(i))
    },
    [model, rotationDeltas, pageGrowth, pending],
  )
  const sizes = useMemo(() => order.map((i) => geomDispSize(geomOf(i))), [order, geomOf])
  // looks at every page: not again on each scroll render
  const fitScale = useMemo(() => fitWidthScale(sizes, viewport.width), [sizes, viewport.width])
  const scale = fitWidth && viewport.width > 0 ? fitScale : manualScale
  const layout = useMemo(
    () => computePageLayout(sizes, scale, viewport.width),
    [sizes, scale, viewport.width],
  )
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const penDownRef = useRef(penDown)
  penDownRef.current = penDown
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  const visible = visiblePageRange(layout, scrollTop, viewport.height || 1)
  const win = renderWindow(visible, sizes.length)
  const currentPage = currentPageAt(layout, scrollTop, viewport.height)

  // viewport size: measured now and whenever the stage changes (rotation, split screen)
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () =>
      setViewport((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight
          ? prev
          : { width: el.clientWidth, height: el.clientHeight },
      )
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // a pending anchor lands once the new layout is in the DOM
  useLayoutEffect(() => {
    const el = scrollRef.current
    const anchor = pendingAnchorRef.current
    if (!el || !anchor || viewport.width === 0 || layout.tops.length === 0) return
    pendingAnchorRef.current = null
    const page = Math.min(Math.max(anchor.page, 0), layout.tops.length - 1)
    const top = layout.tops[page]! + anchor.fy * layout.heights[page]! - anchor.clientY
    const left = pageLeft(layout, page) + anchor.fx * layout.widths[page]! - anchor.clientX
    floating.programScroll()
    el.scrollTop = Math.max(0, top)
    el.scrollLeft = Math.max(0, left)
    setScrollTop(el.scrollTop)
  }, [layout, viewport.width, floating])

  // what outlives the viewer: zoom and the page at the top
  useEffect(() => {
    const top = anchorAt(layout, 0, scrollTop)
    onViewChange({
      fitWidth,
      scale,
      anchorPage: top.page,
      anchorFraction: Math.min(Math.max(top.fy, 0), 1),
    })
  }, [fitWidth, scale, scrollTop, layout, onViewChange])

  const currentPageIndex = order[currentPage] ?? currentPage
  useEffect(() => {
    onCurrentPageChange?.(currentPageIndex)
  }, [currentPageIndex, onCurrentPageChange])

  const fits = viewport.width === 0 || fitsWidth(scale, fitScale)
  useEffect(() => {
    onFitChange?.(fits)
  }, [fits, onFitChange])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (el && !scrubbing.current) setScrollTop(el.scrollTop)
  }, [])

  const onScrubChange = useCallback(
    (active: boolean) => {
      // Keep the bitmap window in place until the thumb reaches its destination.
      scrubbing.current = active
      if (active) floating.programScroll()
      else onScroll()
    },
    [floating, onScroll],
  )

  /** Keeps the page point at the viewport top in place while the scale changes. */
  const anchorTop = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const a = anchorAt(layoutRef.current, el.scrollLeft, el.scrollTop)
    pendingAnchorRef.current = { ...a, clientX: 0, clientY: 0 }
  }, [])

  // Two fingers zoom and move the page at once: the point under their midpoint when they landed
  // follows the midpoint. Moving scrolls for real (the pages drawn follow); while zooming the
  // page column is scaled with a transform (cheap), and the new scale is committed and drawn when
  // a finger lifts. What the scroll cannot give is a shift of that transform.
  useEffect(() => {
    const el = scrollRef.current
    const surface = viewportRef.current
    if (!el || !surface) return
    // The pen's own touch: the first one after the pen came down (touches do not say which they
    // are on Android). A layer that writes with the pen stops it there; one that gets this far
    // is nobody's, and scrolls the page.
    let penLanding = false
    let penTouch: number | null = null
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'pen') return
      penLanding = e.type === 'pointerdown'
      penTouch = null
    }
    const onAnyStart = (e: TouchEvent) => {
      if (penLanding) penTouch = e.changedTouches[0]?.identifier ?? null
      penLanding = false
    }
    /** A pen is down: its touch is left to the browser, any other (a palm) does nothing. */
    const heldByPen = (e: TouchEvent): boolean => {
      if (!penDownRef.current?.()) return false
      const own = penTouch !== null && [...e.changedTouches].some((t) => t.identifier === penTouch)
      if (own) return true
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
      return true
    }
    const onStart = (e: TouchEvent) => {
      if (heldByPen(e)) return
      if (e.touches.length !== 2) return
      setPinching(true)
      floating.zooming(true)
      const [clientX, clientY] = touchMidpoint(e.touches, el)
      const contentX = el.scrollLeft + clientX
      const contentY = el.scrollTop + clientY
      const l = layoutRef.current
      pinchRef.current = {
        startDistance: Math.max(1, touchDistance(e.touches)),
        startScale: scaleRef.current,
        ratio: 1,
        zooming: false,
        panning: false,
        startX: clientX,
        startY: clientY,
        offsetX: 0,
        offsetY: 0,
        clientX,
        clientY,
        contentX,
        contentY,
        widestPage: l.widths.reduce((max, w) => Math.max(max, w), 0),
        bottomRoom: Number.parseFloat(getComputedStyle(el).paddingBottom) || 0,
        anchor: anchorAt(l, contentX, contentY),
      }
    }
    const onMove = (e: TouchEvent) => {
      if (heldByPen(e)) return
      const pinch = pinchRef.current
      if (!pinch || e.touches.length !== 2) return
      // not cancelable: the browser is scrolling already and goes on by itself
      const ours = e.cancelable
      if (ours) e.preventDefault()
      const distance = touchDistance(e.touches)
      const [midX, midY] = touchMidpoint(e.touches, el)
      if (!pinch.zooming) {
        const spread = distance - pinch.startDistance
        if (Math.abs(spread) > ZOOM_SLOP_PX) {
          pinch.zooming = true
          // the zoom starts from here, without a leap by the slop
          pinch.startDistance = Math.max(1, pinch.startDistance + Math.sign(spread) * ZOOM_SLOP_PX)
        }
      }
      if (!pinch.panning) {
        const dx = midX - pinch.startX
        const dy = midY - pinch.startY
        const travel = Math.hypot(dx, dy)
        if (travel > PAN_SLOP_PX || pinch.zooming) {
          pinch.panning = true
          const slop = travel > 0 ? Math.min(PAN_SLOP_PX, travel) / travel : 0
          // on top of what a changed pair of fingers left
          pinch.offsetX -= dx * slop
          pinch.offsetY -= dy * slop
        }
      }
      if (!pinch.panning) return
      if (pinch.zooming) {
        const target = clampScale((pinch.startScale * distance) / pinch.startDistance)
        pinch.ratio = target / pinch.startScale
      }
      const at = reachable(
        pinch,
        layoutRef.current,
        { width: el.clientWidth, height: el.clientHeight },
        midX + pinch.offsetX,
        midY + pinch.offsetY,
      )
      pinch.clientX = at.x
      pinch.clientY = at.y
      if (ours) {
        el.scrollLeft = pinch.contentX - at.x
        el.scrollTop = pinch.contentY - at.y
      }
      const pages = pagesRef.current
      if (pages) {
        const restX = at.x - (pinch.contentX - el.scrollLeft)
        const restY = at.y - (pinch.contentY - el.scrollTop)
        pages.style.transformOrigin = `${pinch.contentX}px ${pinch.contentY}px`
        pages.style.transform = `translate(${restX}px, ${restY}px) scale(${pinch.ratio})`
      }
    }
    const onEnd = (e: TouchEvent) => {
      const pinch = pinchRef.current
      if (!pinch) return
      if (e.touches.length >= 2) {
        // one of three fingers lifted: go on with the two left from where the page is
        const [midX, midY] = touchMidpoint(e.touches, el)
        pinch.offsetX = pinch.clientX - midX
        pinch.offsetY = pinch.clientY - midY
        pinch.startX = midX
        pinch.startY = midY
        pinch.startDistance = Math.max(1, touchDistance(e.touches)) / pinch.ratio
        return
      }
      pinchRef.current = null
      setPinching(false)
      floating.zooming(false)
      const pages = pagesRef.current
      if (pages) {
        pages.style.transform = ''
        pages.style.transformOrigin = ''
      }
      if (pinch.ratio === 1) {
        if (!pinch.panning) return
        // moved only: the page is where the fingers left it
        floating.programScroll()
        el.scrollLeft = pinch.contentX - pinch.clientX
        el.scrollTop = pinch.contentY - pinch.clientY
        setScrollTop(el.scrollTop)
        return
      }
      pendingAnchorRef.current = {
        ...pinch.anchor,
        clientX: pinch.clientX,
        clientY: pinch.clientY,
      }
      setFitWidth(false)
      setManualScale(clampScale(pinch.startScale * pinch.ratio))
    }
    surface.addEventListener('pointerdown', onPointer, true)
    surface.addEventListener('pointerup', onPointer, true)
    surface.addEventListener('pointercancel', onPointer, true)
    surface.addEventListener('touchstart', onAnyStart, { capture: true, passive: true })
    surface.addEventListener('touchstart', onStart, { passive: false })
    surface.addEventListener('touchmove', onMove, { passive: false })
    surface.addEventListener('touchend', onEnd)
    surface.addEventListener('touchcancel', onEnd)
    return () => {
      surface.removeEventListener('pointerdown', onPointer, true)
      surface.removeEventListener('pointerup', onPointer, true)
      surface.removeEventListener('pointercancel', onPointer, true)
      surface.removeEventListener('touchstart', onAnyStart, true)
      surface.removeEventListener('touchstart', onStart)
      surface.removeEventListener('touchmove', onMove)
      surface.removeEventListener('touchend', onEnd)
      surface.removeEventListener('touchcancel', onEnd)
    }
  }, [floating])

  const scrollToPage = useCallback(
    (pageIndex: number) => {
      const el = scrollRef.current
      const l = layoutRef.current
      if (!el || l.tops.length === 0) return
      // a page outside the column (out of range) clamps to the nearest end, as before
      const page = slotsRef.current.slotOf.get(pageIndex) ?? (pageIndex < 0 ? 0 : l.tops.length - 1)
      floating.programScroll()
      el.scrollTop = Math.max(0, l.tops[page]! - PDF_PAGE_GAP)
      setScrollTop(el.scrollTop)
    },
    [floating],
  )

  const fitToWidth = useCallback(() => {
    anchorTop()
    setFitWidth(true)
  }, [anchorTop])
  useFloatingSurface(scrollRef, {
    selection: 'reported',
    onDoubleTap: () => {
      if (doubleTapFits && !fits) fitToWidth()
    },
  })

  useImperativeHandle(
    ref,
    (): PdfViewerHandle => ({
      scrollToPage,
      scrollToPageRect(pageIndex, rect) {
        const el = scrollRef.current
        const l = layoutRef.current
        const slot = slotsRef.current.slotOf.get(pageIndex)
        if (!el || slot === undefined || slot >= l.tops.length) return
        const box = pdfRectToCss(geomOf(pageIndex), rect, l.scale)
        floating.programScroll()
        el.scrollTop = Math.max(0, l.tops[slot]! + box.top - el.clientHeight / 3)
        const left = pageLeft(l, slot) + box.left
        if (left < el.scrollLeft || left + box.width > el.scrollLeft + el.clientWidth) {
          el.scrollLeft = Math.max(0, left - el.clientWidth / 4)
        }
        setScrollTop(el.scrollTop)
      },
      fitToWidth,
      getScale: () => scaleRef.current,
      getCurrentPage: () => {
        const slot = currentPageAt(layoutRef.current, scrollTop, viewport.height)
        return slotsRef.current.order[slot] ?? slot
      },
      getRenderWindow: () => win,
    }),
    [fitToWidth, floating, geomOf, scrollToPage, scrollTop, viewport.height, win],
  )

  return (
    <div ref={viewportRef} className="m-pdf-viewport">
      <div
        id={scrollId}
        ref={scrollRef}
        className="m-pdf-scroll"
        onScroll={onScroll}
        data-testid="pdf-scroll"
      >
        <div
          ref={pagesRef}
          className="m-pdf-pages"
          style={{ width: layout.contentWidth, height: layout.contentHeight }}
        >
          {order.map((i, slot) => {
            const rendered = inWindow(win, slot)
            const rotation = rotationDeltas?.get(i) ?? 0
            const geom = geomOf(i)
            const width = layout.widths[slot]!
            const height = layout.heights[slot]!
            const pageHits = rendered ? hits?.get(i) : undefined
            const added = pending?.get(i)
            const broken = !added && model.failedPages.has(i + 1)
            const style = {
              top: layout.tops[slot],
              left: pageLeft(layout, slot),
              width,
              height,
              // PDF.js sizes the text layer from this variable
              '--scale-factor': scale,
            } as CSSProperties
            return (
              <div
                key={i}
                className="m-pdf-page"
                style={style}
                data-page={i}
                data-rendered={rendered}
                data-pending={added ? 'true' : undefined}
                role="group"
                aria-label={labels.page(slot + 1)}
                onPointerDownCapture={
                  penDirect
                    ? (e) => penDirect.pageDown(e.nativeEvent, e.currentTarget, i)
                    : undefined
                }
              >
                {added ? (
                  <PdfNotePaper
                    paper={added.paper}
                    geom={geom}
                    scale={scale}
                    width={width}
                    height={height}
                  />
                ) : broken ? (
                  <div className="m-pdf-page-broken">{labels.brokenPage}</div>
                ) : (
                  // the file's page inside the shown one: a margin can be on any side of it
                  <div
                    className="m-pdf-page-file"
                    style={filePageCss(geom, pdfPageGeom(model, i, rotation), scale)}
                  >
                    <PdfPageCanvas
                      doc={model.proxy}
                      pageNo={i + 1}
                      scale={scale}
                      rotationDelta={rotation}
                      rendered={rendered}
                      annotationMode={annotationMode}
                      hiddenAnnotIds={hiddenAnnotIds?.get(i)}
                    />
                  </div>
                )}
                {pageHits?.rects.map((rect, k) => (
                  <div
                    key={`h${k}`}
                    className="m-pdf-hit"
                    style={pdfRectToCss(geom, rect, scale)}
                    data-testid="pdf-search-hit"
                  />
                ))}
                {pageHits?.activeRects.map((rect, k) => (
                  <div
                    key={`a${k}`}
                    className="m-pdf-hit m-pdf-hit-active"
                    style={pdfRectToCss(geom, rect, scale)}
                    data-testid="pdf-search-hit-active"
                  />
                ))}
                {rendered && !added && !broken && (
                  <PdfLinkLayer
                    doc={model.proxy}
                    pageNo={i + 1}
                    geom={geom}
                    scale={scale}
                    onGoToDest={onGoToDest}
                    onOpenExternalUrl={onOpenExternalUrl}
                    internalLinkLabel={labels.internalLink}
                  />
                )}
                {renderPageOverlay?.({
                  pageIndex: i,
                  geom,
                  scale,
                  width,
                  height,
                  rendered,
                  ...(added ? { pending: true as const } : {}),
                })}
              </div>
            )
          })}
        </div>
      </div>
      {!hideFastScrollbar && !pinching && canFastScroll(layout, viewport.height) && (
        <PdfFastScrollbar
          scrollRef={scrollRef}
          scrollId={scrollId}
          layout={layout}
          viewportHeight={viewport.height}
          label={labels.scrollbar}
          pageLabel={labels.scrollPosition}
          onScrubChange={onScrubChange}
        />
      )}
      {textSelection && (
        <PdfTextSelection
          scrollRef={scrollRef}
          model={model}
          layout={layout}
          geomOf={geomOf}
          options={textSelection}
        />
      )}
    </div>
  )
})
