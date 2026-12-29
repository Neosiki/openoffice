/**
 * Dragging a page picture to another place in the grid.
 *
 * The grip starts at once. A picture starts after a long press, so a finger that scrolls the
 * pages never takes one along; a mouse, which does not scroll by dragging, starts after a few
 * pixels. Near the top or bottom edge the pages scroll by themselves while the finger stays.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

export const LONG_PRESS_MS = 300
/** A finger that moved this far is scrolling, not pressing. */
const PRESS_SLOP_PX = 10
const MOUSE_START_PX = 8
const EDGE_PX = 56
const EDGE_STEP_PX = 10
/** The click a browser sends after the finger or the button is up again. */
const CLICK_AFTER_MS = 350

export interface PageDrag {
  readonly id: string
  readonly dx: number
  readonly dy: number
  /** Where the page would go: before the page at this index. Null while over its own place. */
  readonly gap: number | null
}

interface Press {
  readonly id: string
  readonly pointerId: number
  readonly source: HTMLElement
  readonly startX: number
  readonly startY: number
  readonly mouse: boolean
  x: number
  y: number
  timer: ReturnType<typeof setTimeout> | null
  active: boolean
  scroller: HTMLElement | null
  startScroll: number
  frame: number | null
  gap: number | null
}

export interface PageDragOptions {
  readonly ids: readonly string[]
  readonly disabled: boolean
  readonly onDrop: (id: string, gap: number) => void
}

export function usePageDrag({ ids, disabled, onDrop }: PageDragOptions) {
  const [drag, setDrag] = useState<PageDrag | null>(null)
  const pressRef = useRef<Press | null>(null)
  const tilesRef = useRef(new Map<string, HTMLElement>())
  const listRef = useRef<HTMLElement | null>(null)
  const endedAtRef = useRef(Number.NEGATIVE_INFINITY)
  const latest = useRef({ ids, onDrop })
  latest.current = { ids, onDrop }

  const stop = useCallback(() => {
    const press = pressRef.current
    pressRef.current = null
    if (!press) return
    if (press.timer !== null) clearTimeout(press.timer)
    if (press.frame !== null) cancelAnimationFrame(press.frame)
    if (press.active) endedAtRef.current = performance.now()
    setDrag(null)
  }, [])

  // Only a listener that is not passive may keep the browser from scrolling instead.
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const hold = (event: TouchEvent) => {
      if (pressRef.current?.active && event.cancelable) event.preventDefault()
    }
    list.addEventListener('touchmove', hold, { passive: false })
    return () => list.removeEventListener('touchmove', hold)
  }, [])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (disabled) stop()
  }, [disabled, stop])

  const gapAt = (press: Press): number | null => {
    const { ids: order } = latest.current
    for (let i = 0; i < order.length; i++) {
      const tile = tilesRef.current.get(order[i]!)
      if (!tile) continue
      const r = tile.getBoundingClientRect()
      if (order[i] === press.id) {
        // its own place, without the offset it is drawn with
        const dx = press.x - press.startX
        const dy = dragDy(press)
        const inside =
          press.x >= r.left - dx &&
          press.x <= r.right - dx &&
          press.y >= r.top - dy &&
          press.y <= r.bottom - dy
        if (inside) return null
        continue
      }
      if (press.x < r.left || press.x > r.right || press.y < r.top || press.y > r.bottom) continue
      const late = press.x > r.left + r.width / 2
      const rtl = getComputedStyle(tile).direction === 'rtl'
      return late !== rtl ? i + 1 : i
    }
    return press.gap
  }

  const show = (press: Press) => {
    press.gap = gapAt(press)
    setDrag({ id: press.id, dx: press.x - press.startX, dy: dragDy(press), gap: press.gap })
  }

  const followEdge = (press: Press) => {
    press.frame = requestAnimationFrame(() => {
      if (pressRef.current !== press) return
      const { scroller } = press
      if (scroller) {
        const r = scroller.getBoundingClientRect()
        const before = scroller.scrollTop
        if (press.y < r.top + EDGE_PX) scroller.scrollTop -= EDGE_STEP_PX
        else if (press.y > r.bottom - EDGE_PX) scroller.scrollTop += EDGE_STEP_PX
        if (scroller.scrollTop !== before) show(press)
      }
      followEdge(press)
    })
  }

  const begin = (press: Press) => {
    press.active = true
    press.timer = null
    press.scroller = press.source.closest<HTMLElement>('.scan-flow-body')
    press.startScroll = press.scroller?.scrollTop ?? 0
    press.source.setPointerCapture?.(press.pointerId)
    show(press)
    followEdge(press)
  }

  const onDown = (id: string, atOnce: boolean) => (event: ReactPointerEvent<HTMLElement>) => {
    if (disabled || ids.length < 2 || pressRef.current) return
    const mouse = event.pointerType === 'mouse'
    if (mouse && event.button !== 0) return
    const press: Press = {
      id,
      pointerId: event.pointerId,
      source: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      mouse,
      x: event.clientX,
      y: event.clientY,
      timer: null,
      active: false,
      scroller: null,
      startScroll: 0,
      frame: null,
      gap: null,
    }
    pressRef.current = press
    if (atOnce) {
      event.preventDefault()
      begin(press)
    } else if (!mouse) {
      press.timer = setTimeout(() => {
        if (pressRef.current === press) begin(press)
      }, LONG_PRESS_MS)
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return
    press.x = event.clientX
    press.y = event.clientY
    if (press.active) {
      show(press)
      return
    }
    const moved = Math.hypot(press.x - press.startX, press.y - press.startY)
    if (press.mouse) {
      if (moved >= MOUSE_START_PX) begin(press)
    } else if (moved > PRESS_SLOP_PX) {
      stop()
    }
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return
    const { active, gap, id } = press
    stop()
    if (active && gap !== null) latest.current.onDrop(id, gap)
  }

  const onPointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    if (pressRef.current?.pointerId === event.pointerId) stop()
  }

  return {
    drag,
    listRef,
    tileRef: (id: string) => (element: HTMLElement | null) => {
      if (element) tilesRef.current.set(id, element)
      else tilesRef.current.delete(id)
    },
    /** For the element around a page: the pointer events of its picture and grip end there. */
    tileProps: { onPointerMove, onPointerUp, onPointerCancel },
    pictureDown: (id: string) => onDown(id, false),
    gripDown: (id: string) => onDown(id, true),
    /** True for the click that only ends a drag. */
    endedJustNow: () => performance.now() - endedAtRef.current < CLICK_AFTER_MS,
  }
}

/** How far the page is drawn from its place: the finger's way and what scrolled meanwhile. */
function dragDy(press: Press): number {
  const scrolled = (press.scroller?.scrollTop ?? 0) - press.startScroll
  return press.y - press.startY + scrolled
}
