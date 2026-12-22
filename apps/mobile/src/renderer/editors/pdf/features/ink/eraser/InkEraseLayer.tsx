// The pointer surface of one page while [Eraser] is on (spec S4, S7). The pen erases (the finger
// too when "draw with finger too" is on; otherwise it scrolls), one press being one undo step. A
// circle shows where the eraser reaches while it is down; it is updated in place, never through a
// React render per pointer move.
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { viewToPdf } from '../../../../../../../../pdf/src/renderer/annotations'
import type { PdfFeaturePage } from '../../../edit/types'
import type { PenInputRouter } from '../../../../shared/penInput'
import type { EraserOptions } from './erasePlan'
import type { InkEraseGesture, InkEraser } from './useInkEraser'

/** How far (CSS px) around the pen or finger the eraser reaches (spec S19, tunable). */
export const ERASER_RADIUS_PX: Readonly<Record<string, number>> = { pen: 8, touch: 14, mouse: 10 }

export const eraserRadiusPx = (pointerType: string): number =>
  ERASER_RADIUS_PX[pointerType] ?? ERASER_RADIUS_PX.pen!

/** A client point on the page → PDF user space, and a CSS px radius → PDF units. */
export function erasePoint(
  page: PdfFeaturePage,
  box: { left: number; top: number },
  clientX: number,
  clientY: number,
): [number, number] {
  return viewToPdf(page.geom, (clientX - box.left) / page.scale, (clientY - box.top) / page.scale)
}

export const eraseRadius = (page: PdfFeaturePage, px: number): number =>
  px / Math.max(page.scale, 0.01) / (page.geom.userUnit ?? 1)

export interface InkEraseLayerProps {
  readonly page: PdfFeaturePage
  readonly eraser: InkEraser
  readonly options: EraserOptions
  readonly fingerErases: boolean
  readonly router: PenInputRouter
}

interface Press {
  readonly pointerId: number
  readonly radiusPx: number
  readonly gesture: InkEraseGesture
}

export function InkEraseLayer(props: InkEraseLayerProps) {
  const { page, fingerErases, router } = props
  const { pageIndex, width, height, rendered } = page
  const svgRef = useRef<SVGSVGElement | null>(null)
  const cursorRef = useRef<SVGCircleElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })

  // the page is read as soon as the eraser is on over it, not at the first touch (the pages in
  // view only: this layer lies on every page of the document)
  useEffect(() => {
    if (rendered) props.eraser.prepare([pageIndex])
  }, [props.eraser, pageIndex, rendered])

  // While a pen is down, no touch on this layer may scroll or start a two-finger zoom.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      const stylus = [...(e.changedTouches ?? [])].some(
        (touch) => (touch as Touch & { touchType?: string }).touchType === 'stylus',
      )
      if (!stylus && !router.penDown()) return
      e.preventDefault()
      e.stopPropagation()
    }
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    return () => el.removeEventListener('touchstart', onTouchStart)
  }, [router])

  const showCursor = (x: number | null, y = 0, r = 0) => {
    const c = cursorRef.current
    if (!c) return
    if (x === null) {
      c.setAttribute('visibility', 'hidden')
      return
    }
    c.setAttribute('cx', String(x))
    c.setAttribute('cy', String(y))
    c.setAttribute('r', String(r))
    c.setAttribute('visibility', 'visible')
  }

  /** Erases through these client points (one pointer event and its coalesced ones). */
  const eraseAt = (press: Press, points: readonly { clientX: number; clientY: number }[]) => {
    const el = svgRef.current
    const last = points[points.length - 1]
    if (!el || !last) return
    const box = el.getBoundingClientRect()
    const { page: p, eraser } = propsRef.current
    const xy: number[] = []
    for (const pt of points) xy.push(...erasePoint(p, box, pt.clientX, pt.clientY))
    showCursor(last.clientX - box.left, last.clientY - box.top, press.radiusPx)
    eraser.eraseTo(press.gesture, xy, eraseRadius(p, press.radiusPx))
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    // the main button only, except a pen's side button or eraser end (it erases here as well)
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const decision = router.down(e.pointerId, e.pointerType, {
      button: e.button,
      buttons: e.buttons,
    })
    if (decision.route === 'pass') return
    e.preventDefault()
    if (decision.route === 'block') return
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still works without capture
    }
    const { eraser, options } = propsRef.current
    const press: Press = {
      pointerId: e.pointerId,
      radiusPx: eraserRadiusPx(e.pointerType),
      gesture: eraser.begin(pageIndex, options),
    }
    pressRef.current = press
    eraseAt(press, [e])
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== e.pointerId) return
    router.move(e.pointerId, { button: e.button, buttons: e.buttons })
    const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? []
    eraseAt(press, coalesced.length > 0 ? coalesced : [e.nativeEvent])
  }

  const end = (e: ReactPointerEvent<SVGSVGElement>) => {
    router.up(e.pointerId)
    if (pressRef.current?.pointerId !== e.pointerId) return
    pressRef.current = null
    showCursor(null)
  }

  return (
    <svg
      ref={svgRef}
      className="m-pdf-ink-erase"
      data-testid={`pdf-ink-erase-layer-${pageIndex}`}
      width={width}
      height={height}
      style={{ touchAction: fingerErases ? 'none' : 'pan-x pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <circle
        ref={cursorRef}
        className="m-pdf-ink-eraser-cursor"
        data-testid={`pdf-ink-eraser-cursor-${pageIndex}`}
        visibility="hidden"
        r={0}
      />
    </svg>
  )
}
