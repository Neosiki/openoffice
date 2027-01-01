/**
 * What lies over a picked 3D model: the handle that turns it, and while Pan & Zoom is on, its frame,
 * in which the model is dragged, and the handle that zooms it. While either is held the model is
 * drawn live, on the canvas that then takes the place of its picture.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  pannedView,
  turnedBy,
  zoomedView,
  type Model3dView,
} from '@genoffice/pptx-engine/model3d-view'
import { Icon3d, IconZoom } from '../components/icons'
import { useEscOverlay } from '../esc-overlay'
import { useI18n } from '../i18n/locale'
import { frameFor, type Model3dNode, type OpenModel } from '../use-model3d'

/** Degrees a pixel of the pointer turns the model, and an arrow key */
const DEGREES_PER_PX = 0.5
const KEY_DEGREES = 15
/** Pixels up on the zoom handle that make the model twice as large */
const DOUBLE_PX = 100
/** A pan key moves the model by this part of its frame */
const KEY_PAN = 0.05
const WHEEL_PAUSE_MS = 300

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

type Way = 'turn' | 'pan' | 'zoom'

export function Model3dOverlay({
  node,
  slideWidthPx,
  panning,
  onPanEnd,
  open,
  store,
  onLive,
}: {
  node: Model3dNode
  slideWidthPx: number
  panning: boolean
  onPanEnd: () => void
  open: () => Promise<OpenModel | null>
  store: (opened: OpenModel, view: Model3dView) => Promise<void>
  onLive: (live: boolean) => void
}) {
  const { t } = useI18n()
  const holderRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  /** what is held: where the pointer went down, what it changes, and the model once it is there */
  const heldRef = useRef<{
    way: Way
    x: number
    y: number
    dx: number
    dy: number
    opened: OpenModel | null
    view: Model3dView | null
  } | null>(null)
  const busyRef = useRef(false)
  const [turning, setTurning] = useState(false)
  useEscOverlay(panning, onPanEnd)

  useEffect(() => {
    if (!panning) return
    // a press outside the model ends it, but for the ribbon's own button, which does so itself
    const away = (e: MouseEvent) => {
      const at = e.target as HTMLElement | null
      if (!at?.closest?.('.m3d, .ribbon')) onPanEnd()
    }
    window.addEventListener('mousedown', away, true)
    return () => window.removeEventListener('mousedown', away, true)
  }, [panning, onPanEnd])

  /** screen pixels per slide pixel, whatever the zoom of the stage */
  const shownScale = () => {
    const el = rootRef.current
    return el && el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth || 1 : 1
  }

  const viewOf = (way: Way, opened: OpenModel, dx: number, dy: number): Model3dView => {
    const { view, frame, slideWidth } = opened.state
    if (way === 'turn') return turnedBy3d(view, dx, dy)
    if (way === 'zoom') return zoomedView(view, frame, 2 ** (-dy / DOUBLE_PX))
    const emu = slideWidth / slideWidthPx / (node.box.rotationDeg ? 1 : shownScale())
    return pannedView(view, frame, dx * emu, dy * emu)
  }

  const draw = () => {
    const held = heldRef.current
    const holder = holderRef.current
    if (!held?.opened || !holder) return
    const { opened } = held
    const view = viewOf(held.way, opened, held.dx, held.dy)
    held.view = view
    const frame = frameFor(opened, view)
    const px = slideWidthPx / opened.state.slideWidth
    const [w, h] = [frame.cx * px, frame.cy * px]
    const { canvas } = opened.model
    if (canvas.parentElement !== holder) holder.replaceChildren(canvas)
    Object.assign(canvas.style, {
      left: `${(node.box.w - w) / 2}px`,
      top: `${(node.box.h - h) / 2}px`,
      width: `${w}px`,
      height: `${h}px`,
    })
    opened.model.draw(view, frame, w, h, Math.min(3, (window.devicePixelRatio || 1) * shownScale()))
    onLive(true)
  }

  /** Lets go: what the model was last drawn as is what the deck keeps. */
  const settle = async () => {
    const held = heldRef.current
    heldRef.current = null
    setTurning(false)
    if (held?.opened && held.view && (held.dx || held.dy)) {
      busyRef.current = true
      await store(held.opened, held.view).catch(() => undefined)
      busyRef.current = false
    }
    holderRef.current?.replaceChildren()
    onLive(false)
  }

  const hold = (way: Way, x: number, y: number) => {
    const held = { way, x, y, dx: 0, dy: 0, opened: null as OpenModel | null, view: null }
    heldRef.current = held
    return open().then((opened) => {
      held.opened = opened
      if (heldRef.current === held) draw()
      return opened
    })
  }

  const press = (way: Way) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    if (busyRef.current || heldRef.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setTurning(way === 'turn')
    void hold(way, e.clientX, e.clientY)
  }
  const move = (e: PointerEvent) => {
    const held = heldRef.current
    if (!held) return
    // a frame turned on the slide: along its own sides
    const angle = (-(node.box.rotationDeg ?? 0) * Math.PI) / 180
    const [x, y] = [e.clientX - held.x, e.clientY - held.y]
    held.dx = x * Math.cos(angle) - y * Math.sin(angle)
    held.dy = x * Math.sin(angle) + y * Math.cos(angle)
    draw()
  }
  const pointer = (way: Way) => ({
    onPointerDown: press(way),
    onPointerMove: move,
    onPointerUp: () => void settle(),
    onPointerCancel: () => void settle(),
    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  })

  /** One step by the keyboard: `dx`, `dy` as the pointer would have gone. */
  const step = async (way: Way, dx: number, dy: number) => {
    if (busyRef.current || heldRef.current) return
    const holding = hold(way, 0, 0)
    Object.assign(heldRef.current!, { dx, dy })
    await holding
    await settle()
  }

  const wheelRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (wheelRef.current && clearTimeout(wheelRef.current)), [])
  useEffect(() => {
    const el = rootRef.current
    if (!panning || !el) return
    const wheel = (e: globalThis.WheelEvent) => {
      // the stage must not scroll or zoom under it
      e.preventDefault()
      e.stopPropagation()
      if (busyRef.current || (heldRef.current && !wheelRef.current)) return
      if (!heldRef.current) void hold('zoom', 0, 0)
      heldRef.current!.dy += Math.max(-60, Math.min(60, e.deltaY)) / 4
      draw()
      if (wheelRef.current) clearTimeout(wheelRef.current)
      wheelRef.current = setTimeout(() => {
        wheelRef.current = null
        void settle()
      }, WHEEL_PAUSE_MS)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handlers read refs
  }, [panning])

  const turnKeys = (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    e.stopPropagation()
    const k = KEY_DEGREES / DEGREES_PER_PX
    void step('turn', arrow[0] * k, arrow[1] * k)
  }
  const panKeys = (e: KeyboardEvent) => {
    const arrow = ARROWS[e.key]
    const zoom = e.key === '+' || e.key === '=' ? -1 : e.key === '-' ? 1 : 0
    if (!arrow && !zoom) return
    e.preventDefault()
    e.stopPropagation()
    if (zoom) void step('zoom', 0, zoom * 20)
    else {
      const k = KEY_PAN * shownScale()
      void step('pan', arrow![0] * node.box.w * k, arrow![1] * node.box.h * k)
    }
  }

  return (
    <div
      ref={rootRef}
      className={`m3d${panning ? ' panning' : ''}${turning ? ' turning' : ''}`}
      style={{
        left: node.box.x,
        top: node.box.y,
        width: node.box.w,
        height: node.box.h,
        transform: node.box.rotationDeg ? `rotate(${node.box.rotationDeg}deg)` : undefined,
      }}
    >
      <div ref={holderRef} className="m3d-live" />
      {panning ? (
        <>
          <button
            className="m3d-pan"
            data-testid="model3d-pan"
            autoFocus
            aria-label={t('ribbonModel3dPanZoomTip')}
            {...pointer('pan')}
            onKeyDown={panKeys}
          />
          <button
            className="m3d-handle m3d-zoom"
            data-testid="model3d-zoom"
            data-tip={t('ribbonModel3dZoomTip')}
            aria-label={t('ribbonModel3dZoomTip')}
            {...pointer('zoom')}
            onKeyDown={panKeys}
          >
            <IconZoom size={18} />
          </button>
        </>
      ) : (
        <button
          className="m3d-handle m3d-turn"
          data-testid="model3d-turn"
          data-tip={t('ribbonModel3dTurnTip')}
          aria-label={t('ribbonModel3dTurnTip')}
          {...pointer('turn')}
          onKeyDown={turnKeys}
        >
          <Icon3d size={20} />
        </button>
      )}
    </div>
  )
}

const turnedBy3d = (view: Model3dView, dx: number, dy: number): Model3dView => ({
  ...view,
  rot: turnedBy(view.rot, dx * DEGREES_PER_PX, dy * DEGREES_PER_PX),
})
