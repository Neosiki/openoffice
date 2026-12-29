// The surface of one page while [Picture] is on. A tap picks the picture under it, a hold on an
// empty place offers to paste. The picked one has a frame: a drag inside moves it, a corner sizes
// it, the handle beside it turns it, and a second finger sizes and turns it at once. While a crop
// is made the corners cut instead. A drag changes the elements in place; one edit is written when
// the last finger lifts.
import './picture.css'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { PenInputRouter } from '../../../../shared/penInput'
import type { PdfFeatureContext, PdfFeaturePage } from '../../../edit/types'
import type { PageMenuAnchor } from '../menuPlace'
import {
  CORNER_SIGN,
  cornerAt,
  dragCrop,
  FRAME_CORNERS,
  frameHolds,
  frameOf,
  moveFrame,
  pinchFrame,
  resizeFrame,
  shareAt,
  turnFrame,
  type FrameCorner,
  type PictureCrop,
  type PictureFrame,
  type PictureItem,
} from './pictureModel'
import { frameStyle } from './PictureViews'

/** How long a press rests before it is a hold, and how far it may wander meanwhile (CSS px). */
const HOLD_MS = 500
const SLOP_PX = 8
/** Half a handle's press area; how far it may reach into a small picture. */
const HALF_HIT_PX = 24
/** From the frame's edge to the middle of the turning handle. */
const TURN_AWAY_PX = 32

type Point = readonly [number, number]

export interface PictureLayerProps {
  readonly page: PdfFeaturePage
  readonly t: PdfFeatureContext['t']
  readonly items: readonly PictureItem[]
  readonly picked: PictureItem | null
  /** The part to keep, while the picked one is cropped. */
  readonly crop: PictureCrop | null
  readonly router: PenInputRouter
  /** A tap: the topmost picture there, or none. */
  readonly onPick: (item: PictureItem | null) => void
  /** A hold on an empty place, page view units. */
  readonly onHold: (at: Point) => void
  readonly onPlace: (item: PictureItem, frame: PictureFrame) => void
  readonly onCrop: (crop: PictureCrop) => void
  /** The menu beside this box, page CSS px. */
  readonly renderMenu: (anchor: PageMenuAnchor) => ReactNode
}

type Grip = 'body' | 'turn' | FrameCorner

interface Drag {
  readonly grip: Grip
  readonly touch: boolean
  readonly fingers: Map<number, Point>
  /** The frame and the fingers when the last finger came or went. */
  base: PictureFrame
  from: readonly Point[]
  now: PictureFrame
  crop: PictureCrop | null
  moved: boolean
}

interface Rest {
  readonly pointerId: number
  readonly at: Point
  readonly timer: ReturnType<typeof setTimeout>
}

const cropStyle = ({ left, top, right, bottom }: PictureCrop) =>
  ({ '--l': left, '--t': top, '--r': right, '--b': bottom }) as CSSProperties

/** The side of the frame its turning handle stands on: under it, unless that is off the page. */
function turnSide(f: PictureFrame, page: PdfFeaturePage): 'top' | 'bottom' {
  const rad = (f.deg * Math.PI) / 180
  const away = (f.h / 2) * page.scale + TURN_AWAY_PX
  const at = (sign: number): Point => [
    f.cx * page.scale - sign * Math.sin(rad) * away,
    f.cy * page.scale + sign * Math.cos(rad) * away,
  ]
  const onPage = ([x, y]: Point) => x >= 0 && y >= 0 && x <= page.width && y <= page.height
  return !onPage(at(1)) && onPage(at(-1)) ? 'top' : 'bottom'
}

/** The box around the turned frame and its handle, page CSS px. */
function anchorOf(f: PictureFrame, page: PdfFeaturePage, side: 'top' | 'bottom' | null) {
  const points = FRAME_CORNERS.map((corner) => cornerAt(f, corner))
  if (side) {
    const longer = f.h + (2 * (TURN_AWAY_PX + HALF_HIT_PX / 2)) / page.scale
    points.push(
      ...FRAME_CORNERS.slice(side === 'top' ? 0 : 2, side === 'top' ? 2 : 4).map((c) =>
        cornerAt({ ...f, w: 0, h: longer }, c),
      ),
    )
  }
  const xs = points.map(([x]) => x * page.scale)
  const ys = points.map(([, y]) => y * page.scale)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}

export function PictureLayer(props: PictureLayerProps) {
  const { page, t, picked, crop, router } = props
  const { pageIndex, geom, scale } = page
  const rootRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const restRef = useRef<Rest | null>(null)
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })

  // two fingers on the picture are not the page's zoom, and a finger on it scrolls nothing
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const mine = (e: TouchEvent) => {
      const stylus = [...(e.changedTouches ?? [])].some(
        (touch) => (touch as Touch & { touchType?: string }).touchType === 'stylus',
      )
      if (!dragRef.current && !(e.type === 'touchstart' && (stylus || router.penDown()))) return
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
    }
    const kinds = ['touchstart', 'touchmove'] as const
    for (const kind of kinds) root.addEventListener(kind, mine, { passive: false })
    return () => {
      for (const kind of kinds) root.removeEventListener(kind, mine)
    }
  }, [router])

  useEffect(
    () => () => {
      if (restRef.current) clearTimeout(restRef.current.timer)
    },
    [],
  )

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const box = rootRef.current!.parentElement!.getBoundingClientRect()
    const { scale: s } = propsRef.current.page
    return [(e.clientX - box.left) / s, (e.clientY - box.top) / s]
  }
  const hit = ([x, y]: Point): PictureItem | null => {
    const { items, page: on } = propsRef.current
    return items.filter((item) => frameHolds(frameOf(item.place, on.geom), x, y)).at(-1) ?? null
  }

  /** A pen on the page counts for the pens' rule; a palm beside it does nothing. */
  const refused = (e: ReactPointerEvent): boolean => {
    if (e.pointerType !== 'touch') {
      if (e.button !== 0) return true
      router.down(e.pointerId, e.pointerType, { button: e.button, buttons: e.buttons })
      return false
    }
    return router.penDown()
  }
  const capture = (e: ReactPointerEvent) => {
    try {
      ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still works without capture
    }
  }

  // ── the frame ─────────────────────────────────────────────────────────────

  const show = (drag: Drag) => {
    const { page: on, picked: item } = propsRef.current
    const root = rootRef.current
    if (!root || !item) return
    if (drag.crop) {
      const { left, top, right, bottom } = drag.crop
      const names = { '--l': left, '--t': top, '--r': right, '--b': bottom }
      for (const [name, share] of Object.entries(names))
        frameRef.current?.style.setProperty(name, `${share}`)
      return
    }
    const image = root.parentElement?.querySelector<HTMLElement>(`[data-picture-key="${item.key}"]`)
    for (const el of [frameRef.current, image])
      if (el) Object.assign(el.style, frameStyle(drag.now, on.scale))
  }

  /** The fingers changed: what they do from here on starts from the frame as it is now. */
  const rebase = (drag: Drag) => {
    drag.base = drag.now
    drag.from = [...drag.fingers.values()]
  }

  const grab = (e: ReactPointerEvent, grip: Grip) => {
    const item = propsRef.current.picked
    if (!item || refused(e)) return
    e.preventDefault()
    e.stopPropagation()
    const drag = dragRef.current
    if (drag) {
      join(e)
      return
    }
    capture(e)
    const frame = frameOf(item.place, geom)
    dragRef.current = {
      grip,
      touch: e.pointerType === 'touch',
      fingers: new Map([[e.pointerId, pointOf(e)]]),
      base: frame,
      from: [pointOf(e)],
      now: frame,
      crop: propsRef.current.crop,
      moved: false,
    }
    rootRef.current?.setAttribute('data-busy', '')
  }

  /** A second finger, on the picture or beside it: the two size and turn it. */
  const join = (e: ReactPointerEvent) => {
    const drag = dragRef.current
    if (!drag?.touch || e.pointerType !== 'touch' || drag.crop) return
    if (drag.grip !== 'body' || drag.fingers.size !== 1) return
    capture(e)
    drag.fingers.set(e.pointerId, pointOf(e))
    drag.moved = true
    rebase(drag)
  }

  const move = (e: ReactPointerEvent) => {
    const drag = dragRef.current
    if (!drag?.fingers.has(e.pointerId)) return
    drag.fingers.set(e.pointerId, pointOf(e))
    const [a, b] = [...drag.fingers.values()]
    const [a0, b0] = drag.from
    const { base } = drag
    if (!a || !a0) return
    if (!drag.moved) {
      const way = Math.hypot(a[0] - a0[0], a[1] - a0[1]) * propsRef.current.page.scale
      if (way < SLOP_PX / 2) return
      drag.moved = true
    }
    const [dx, dy] = [a[0] - a0[0], a[1] - a0[1]]
    if (drag.grip === 'turn') {
      // the handle under the frame points away from its top
      const under = turnSide(base, propsRef.current.page) === 'bottom' ? -1 : 1
      const [x, y] = [base.cx + under * (a[0] - base.cx), base.cy + under * (a[1] - base.cy)]
      drag.now = turnFrame(base, x, y)
    } else if (drag.crop && drag.grip !== 'body') {
      drag.crop = dragCrop(drag.crop, drag.grip, shareAt(base, a[0], a[1]), base)
    } else if (drag.grip !== 'body') {
      const [x, y] = cornerAt(base, drag.grip)
      drag.now = resizeFrame(base, drag.grip, x + dx, y + dy)
    } else if (b && b0) {
      const [before, after] = [
        [b0[0] - a0[0], b0[1] - a0[1]],
        [b[0] - a[0], b[1] - a[1]],
      ] as const
      const by = {
        k: Math.hypot(...after) / Math.max(1, Math.hypot(...before)),
        deg: ((Math.atan2(after[1], after[0]) - Math.atan2(before[1], before[0])) * 180) / Math.PI,
        dx: (dx + b[0] - b0[0]) / 2,
        dy: (dy + b[1] - b0[1]) / 2,
      }
      drag.now = pinchFrame(base, by, geom)
    } else if (!drag.crop) drag.now = moveFrame(base, dx, dy, geom)
    show(drag)
  }

  const lift = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch') router.up(e.pointerId)
    const drag = dragRef.current
    if (!drag?.fingers.delete(e.pointerId)) return
    if (drag.fingers.size > 0) {
      rebase(drag)
      return
    }
    dragRef.current = null
    rootRef.current?.removeAttribute('data-busy')
    const { picked: item, onPlace, onCrop, onPick } = propsRef.current
    if (!item) return
    if (drag.moved) {
      if (drag.crop) onCrop(drag.crop)
      else onPlace(item, drag.now)
    } else if (drag.grip === 'body' && !drag.crop) {
      // a tap on a picture that lies over the picked one
      const other = hit(drag.from[0]!)
      if (other && other.key !== item.key) onPick(other)
    }
  }

  // ── beside it ─────────────────────────────────────────────────────────────

  const letRest = (): Rest | null => {
    const rest = restRef.current
    restRef.current = null
    if (rest) clearTimeout(rest.timer)
    return rest
  }
  const press = (e: ReactPointerEvent) => {
    if (dragRef.current) {
      e.preventDefault()
      join(e)
      return
    }
    // two fingers zoom the page: neither was a tap
    if (letRest() || refused(e)) return
    const at = pointOf(e)
    const timer = setTimeout(() => {
      restRef.current = null
      if (!hit(at)) propsRef.current.onHold(at)
    }, HOLD_MS)
    restRef.current = { pointerId: e.pointerId, at, timer }
  }
  const wander = (e: ReactPointerEvent) => {
    if (dragRef.current) move(e)
    const rest = restRef.current
    if (rest?.pointerId !== e.pointerId) return
    const [x, y] = pointOf(e)
    if (Math.hypot(x - rest.at[0], y - rest.at[1]) * scale > SLOP_PX) letRest()
  }
  const leave = (e: ReactPointerEvent) => {
    if (dragRef.current) lift(e)
    else if (e.pointerType !== 'touch') router.up(e.pointerId)
    if (restRef.current?.pointerId !== e.pointerId) return
    const rest = letRest()
    if (rest && e.type === 'pointerup' && !propsRef.current.crop) props.onPick(hit(rest.at))
  }

  const frame = picked && frameOf(picked.place, geom)
  const side = frame && !crop ? turnSide(frame, page) : null
  const reach = frame
    ? Math.min(HALF_HIT_PX, (Math.min(frame.w, frame.h) * scale) / 4)
    : HALF_HIT_PX
  const handles = FRAME_CORNERS.map((corner) => {
    const [x, y] = CORNER_SIGN[corner]
    return (
      <span
        key={corner}
        className="m-pdf-picture-handle"
        data-x={x}
        data-y={y}
        role="button"
        aria-label={t(crop ? 'pdfPictureCrop' : 'pdfInkLassoResize')}
        data-testid={`pdf-picture-${corner}`}
        onPointerDown={(e) => grab(e, corner)}
      />
    )
  })
  return (
    <div ref={rootRef} className="m-pdf-picture-layer">
      <div
        className="m-pdf-picture-surface"
        data-testid={`pdf-picture-surface-${pageIndex}`}
        onPointerDown={press}
        onPointerMove={wander}
        onPointerUp={leave}
        onPointerCancel={leave}
      />
      {frame && (
        <div
          ref={frameRef}
          className="m-pdf-picture-frame"
          style={
            {
              ...frameStyle(frame, scale),
              ...(crop ? cropStyle(crop) : {}),
              '--reach': `${reach}px`,
            } as CSSProperties
          }
          data-testid="pdf-picture-frame"
          onPointerMove={move}
          onPointerUp={lift}
          onPointerCancel={lift}
        >
          {crop ? (
            <>
              <div className="m-pdf-picture-shade" />
              <div className="m-pdf-picture-crop">
                <div className="m-pdf-picture-body" />
                {handles}
              </div>
            </>
          ) : (
            <>
              <div
                className="m-pdf-picture-body"
                role="button"
                aria-label={t('pdfPictureTool')}
                data-testid="pdf-picture-body"
                onPointerDown={(e) => grab(e, 'body')}
              />
              {handles}
              <span
                className="m-pdf-picture-turn"
                data-side={side ?? undefined}
                role="button"
                aria-label={t('pdfInkLassoRotate')}
                data-testid="pdf-picture-turn"
                onPointerDown={(e) => grab(e, 'turn')}
              />
            </>
          )}
        </div>
      )}
      {frame && props.renderMenu(anchorOf(frame, page, side))}
    </div>
  )
}
