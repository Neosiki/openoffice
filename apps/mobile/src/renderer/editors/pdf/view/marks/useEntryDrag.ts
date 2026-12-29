// Taking an entry of the contents by its grip to another place in the list. The rows follow the
// pointer through their own styles and only the gap it would go to is React state.
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { endOf, type ContentsEntry } from './contentsEdit'

/** This near the edge of what scrolls, the list goes on (CSS px). */
const EDGE_PX = 56
const EDGE_STEP_PX = 8

interface Drag {
  readonly pointerId: number
  readonly at: number
  readonly end: number
  readonly startY: number
  readonly scroller: HTMLElement
  readonly startScroll: number
  /** As far as the list goes: the entry on its way makes what scrolls longer. */
  readonly endScroll: number
  /** Top of each row and the end of the last, from the top of the list. */
  readonly tops: readonly number[]
  readonly rows: readonly HTMLElement[]
  y: number
  frame: number | null
}

export interface EntryGap {
  /** Before which row. */
  readonly row: number
  /** Its height in the list. */
  readonly top: number
}

/** The gap nearest to a height in the list. */
export function gapAt(tops: readonly number[], y: number): number {
  let best = 0
  for (let i = 1; i < tops.length; i++)
    if (Math.abs(tops[i]! - y) < Math.abs(tops[best]! - y)) best = i
  return best
}

export function useEntryDrag(
  listRef: RefObject<HTMLDivElement | null>,
  entries: readonly ContentsEntry[],
  onDrop: (at: number, gap: number) => void,
) {
  const [gap, setGap] = useState<EntryGap | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const gapRef = useRef<number | null>(null)

  const follow = () => {
    const drag = dragRef.current
    if (!drag) return
    drag.frame = null
    const { scroller, tops, at, end } = drag
    const view = scroller.getBoundingClientRect()
    const by =
      drag.y < view.top + EDGE_PX
        ? -EDGE_STEP_PX
        : drag.y > view.bottom - EDGE_PX
          ? EDGE_STEP_PX
          : 0
    const before = scroller.scrollTop
    if (by !== 0) scroller.scrollTop = Math.min(before + by, Math.max(before, drag.endScroll))
    const moved = drag.y - drag.startY + scroller.scrollTop - drag.startScroll
    for (const row of drag.rows) row.style.transform = `translateY(${moved}px)`
    const next = gapAt(tops, tops[at]! + moved + (moved > 0 ? tops[end]! - tops[at]! : 0))
    // over itself it stays where it is
    const row = next >= at && next <= end ? null : next
    if (row !== gapRef.current) {
      gapRef.current = row
      setGap(row === null ? null : { row, top: tops[row]! })
    }
    if (scroller.scrollTop !== before) drag.frame = requestAnimationFrame(follow)
  }

  const finish = (drop: boolean) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.frame !== null) cancelAnimationFrame(drag.frame)
    for (const row of drag.rows) {
      row.style.transform = ''
      row.removeAttribute('data-moving')
    }
    const to = gapRef.current
    gapRef.current = null
    setGap(null)
    if (drop && to !== null) onDrop(drag.at, to)
  }
  const finishRef = useRef(finish)
  finishRef.current = finish
  // the entries changed under it, or the sheet closed
  useEffect(() => () => finishRef.current(false), [entries])

  const gripProps = (at: number) => ({
    onPointerDown(e: PointerEvent<HTMLElement>) {
      const list = listRef.current
      const scroller = list?.closest<HTMLElement>('.mobile-sheet-body')
      if (!list || !scroller || dragRef.current || (e.pointerType === 'mouse' && e.button !== 0))
        return
      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      const rows = Array.from(list.children) as HTMLElement[]
      const from = list.getBoundingClientRect().top
      const boxes = rows.map((row) => row.getBoundingClientRect())
      const end = endOf(entries, at)
      const moving = rows.slice(at, end)
      for (const row of moving) row.setAttribute('data-moving', '')
      dragRef.current = {
        pointerId: e.pointerId,
        at,
        end,
        startY: e.clientY,
        scroller,
        startScroll: scroller.scrollTop,
        endScroll: scroller.scrollHeight - scroller.clientHeight,
        tops: [...boxes.map((box) => box.top - from), (boxes.at(-1)?.bottom ?? from) - from],
        rows: moving,
        y: e.clientY,
        frame: null,
      }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const drag = dragRef.current
      if (drag?.pointerId !== e.pointerId) return
      drag.y = e.clientY
      drag.frame ??= requestAnimationFrame(follow)
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const drag = dragRef.current
      if (drag?.pointerId !== e.pointerId) return
      drag.y = e.clientY
      if (drag.frame !== null) cancelAnimationFrame(drag.frame)
      follow()
      finish(true)
    },
    onPointerCancel(e: PointerEvent<HTMLElement>) {
      if (dragRef.current?.pointerId === e.pointerId) finish(false)
    },
  })
  return { gap, gripProps }
}
