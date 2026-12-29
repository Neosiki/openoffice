// Where a small menu goes beside what it is for, on the page that thing is on: over it, or under it
// when the page has no room above, and never out of sight from side to side. A menu wider than its
// page (two pages beside each other on a phone) lies over the page beside it.
import { useLayoutEffect, useState, type RefObject } from 'react'

/** What the menu stays clear of, page box px. */
export interface PageMenuAnchor {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

interface Size {
  readonly width: number
  readonly height: number
}

export interface PageMenuPlace {
  readonly left: number
  readonly top: number
  readonly above: boolean
  /** Give the menu `PAGE_MENU_WIDE_CLASS` then: its page stops cutting off what goes past it. */
  readonly wide: boolean
}

export const PAGE_MENU_WIDE_CLASS = 'm-pdf-page-menu-wide'

/** Space between the menu and its thing or an edge (CSS px). */
const GAP_PX = 8

export function placePageMenu(
  anchor: PageMenuAnchor,
  menu: Size,
  page: Size,
  /** What shows of the pages from side to side, from the page's left edge. */
  view: { readonly from: number; readonly to: number },
  /** For a tall menu: what shows of the pages from top to bottom, from the page's top. */
  seen: { readonly top: number; readonly bottom: number } | null = null,
): PageMenuPlace {
  const over = anchor.top - GAP_PX - menu.height
  const above = over >= GAP_PX
  const beside = above
    ? over
    : Math.max(0, Math.min(anchor.bottom + GAP_PX, page.height - menu.height - GAP_PX))
  const top = seen
    ? Math.max(seen.top + GAP_PX, Math.min(beside, seen.bottom - menu.height - GAP_PX))
    : beside
  const wide = menu.width + GAP_PX > page.width && view.to > view.from
  const [from, to] = wide ? [view.from + GAP_PX, view.to] : [0, page.width]
  const centre = (anchor.left + anchor.right) / 2
  const left = Math.max(from, Math.min(centre - menu.width / 2, to - menu.width - GAP_PX))
  return { left, top, above, wide }
}

/**
 * The place of the menu in `ref`, which stands inside the page box. It is measured again when
 * `content` changes: a text that names what the menu shows.
 */
export function usePageMenuPlace(
  ref: RefObject<HTMLElement | null>,
  anchor: PageMenuAnchor,
  page: Size,
  content: string,
  /** Taller than the room beside most things: it stays in what is seen, over its thing if need be. */
  tall = false,
): PageMenuPlace {
  const [box, setBox] = useState({ width: 0, height: 0, from: 0, to: 0, top: 0, bottom: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const pageBox = el.closest('.m-pdf-page')?.getBoundingClientRect()
    const shown = el.closest('.m-pdf-viewport')?.getBoundingClientRect()
    const next = {
      width: el.offsetWidth,
      height: el.offsetHeight,
      from: pageBox && shown ? shown.left - pageBox.left : 0,
      to: pageBox && shown ? shown.right - pageBox.left : 0,
      top: pageBox && shown ? shown.top - pageBox.top : 0,
      bottom: pageBox && shown ? shown.bottom - pageBox.top : 0,
    }
    const names = ['width', 'height', 'from', 'to', 'top', 'bottom'] as const
    setBox((cur) => (names.every((name) => cur[name] === next[name]) ? cur : next))
  }, [ref, content, page.width])
  return placePageMenu(anchor, box, page, box, tall && box.bottom > box.top ? box : null)
}
