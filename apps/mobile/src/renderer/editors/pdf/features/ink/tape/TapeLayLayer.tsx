// The surface of one page while [Tape] is on: a drag lays a strip (along the line of print it began
// on, or a box over what it spans), a tap picks the strip under it. Which pointer may draw is the
// pens' rule (penInput.ts). The strip being laid is one element changed in place, no render a move.
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { geomDispSize, viewToPdf } from '../../../../../../../../pdf/src/renderer/annotations'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { PdfRect } from '../../../../../../../../pdf/src/shared/saved-annots'
import { claimFinger, type PenInputRouter } from '../../../../shared/penInput'
import type { PdfFeaturePage } from '../../../edit/types'
import type { PdfOpenedDocument } from '../../../view'
import type { Rgb } from '../../draw/drawGeometry'
import { printLines } from './printLines'
import { onPage, tapeFromDrag, type PrintLine } from './tapeModel'

type Point = readonly [number, number]

export interface TapeLayLayerProps {
  readonly page: PdfFeaturePage
  readonly model: PdfOpenedDocument
  readonly color: Rgb
  readonly fingerDraws: boolean
  readonly router: PenInputRouter
  /** A strip was laid, PDF user space. */
  readonly onLay: (pageIndex: number, rect: PdfRect) => void
  /** A tap at this point of PDF user space. */
  readonly onTap: (pageIndex: number, at: [number, number]) => void
}

interface Press {
  readonly pointerId: number
  readonly from: Point
  to: Point
  readonly release: (() => void) | null
}

const NO_LINES: readonly PrintLine[] = []

export function TapeLayLayer(props: TapeLayLayerProps) {
  const { page, model, fingerDraws, router } = props
  const { pageIndex, geom, rendered } = page
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const stripRef = useRef<HTMLSpanElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const linesRef = useRef(NO_LINES)
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })

  // the lines of the pages in view, before the first drag needs them
  const { pw, ph, rot, x0, y0, userUnit } = geom
  useEffect(() => {
    if (!rendered) return
    let live = true
    void printLines(model, pageIndex, propsRef.current.page.geom).then((lines) => {
      if (live) linesRef.current = lines
    })
    return () => {
      live = false
    }
  }, [model, pageIndex, rendered, pw, ph, rot, x0, y0, userUnit])

  // while a pen is down, no touch here may scroll or start a two-finger zoom
  useEffect(() => {
    const el = surfaceRef.current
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

  const show = (box: readonly [number, number, number, number] | null) => {
    const strip = stripRef.current
    if (!strip) return
    strip.hidden = box === null
    if (!box) return
    const { scale } = propsRef.current.page
    const [left, top, width, height] = box.map((v) => `${v * scale}px`)
    Object.assign(strip.style, { left, top, width, height })
  }
  const letGo = (): Press | null => {
    const press = pressRef.current
    pressRef.current = null
    press?.release?.()
    show(null)
    return press
  }
  useEffect(() => () => pressRef.current?.release?.(), [])

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const box = surfaceRef.current!.getBoundingClientRect()
    const { scale } = propsRef.current.page
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale]
  }

  const stripOf = (from: Point, to: Point) =>
    onPage(tapeFromDrag(from, to, linesRef.current), geomDispSize(propsRef.current.page.geom))

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' && e.button !== 0) return
    const decision = router.down(e.pointerId, e.pointerType, {
      button: e.button,
      buttons: e.buttons,
    })
    if (decision.abortLive) letGo()
    if (decision.route === 'pass') return
    e.preventDefault()
    if (decision.route === 'block') return
    const release = e.pointerType === 'touch' ? claimFinger(e.pointerId, () => void letGo()) : null
    if (e.pointerType === 'touch' && !release) return
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still works without capture
    }
    const from = pointOf(e)
    pressRef.current = { pointerId: e.pointerId, from, to: from, release }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const press = pressRef.current
    if (press?.pointerId !== e.pointerId) return
    press.to = pointOf(e)
    show(stripOf(press.from, press.to))
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    router.up(e.pointerId)
    if (pressRef.current?.pointerId !== e.pointerId) return
    const press = letGo()!
    const strip = stripOf(press.from, pointOf(e))
    const { page: on, onLay, onTap } = propsRef.current
    if (!strip) {
      onTap(on.pageIndex, viewToPdf(on.geom, ...press.from))
      return
    }
    const [x, y, width, height] = strip
    const [ax, ay] = viewToPdf(on.geom, x, y)
    const [bx, by] = viewToPdf(on.geom, x + width, y + height)
    onLay(on.pageIndex, [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)])
  }

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    router.up(e.pointerId)
    // the browser took the pointer over (a scroll, a zoom): nothing is laid
    if (pressRef.current?.pointerId === e.pointerId) letGo()
  }

  return (
    <div
      ref={surfaceRef}
      className="m-pdf-tape-surface"
      data-testid={`pdf-tape-surface-${pageIndex}`}
      style={{ touchAction: fingerDraws ? 'none' : 'pan-x pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <span
        ref={stripRef}
        className="m-pdf-tape m-pdf-doc-colors"
        data-live
        style={{ background: cssRgb(props.color) }}
        data-testid={`pdf-tape-live-${pageIndex}`}
        hidden
      />
    </div>
  )
}
