import { useEffect, useRef, type FocusEvent, type RefObject } from 'react'

/**
 * Where the focus goes when what had it goes away. A row carries `data-row`
 * (what it is about, the same in whichever list it stands) and marks what takes
 * the focus for it with `data-row-main`, itself or something in it.
 */
export interface FocusSpot {
  element: HTMLElement
  row: string | undefined
}

export function spotOf(element: Element | null): FocusSpot | null {
  if (!(element instanceof HTMLElement) || element === document.body) return null
  return { element, row: element.closest<HTMLElement>('[data-row]')?.dataset.row }
}

/** What takes the focus for a row, in whichever list it is */
export function rowMain(box: HTMLElement, row: string | undefined): HTMLElement | null {
  const rows = [...box.querySelectorAll<HTMLElement>('[data-row]')]
  const found = rows.find((each) => each.dataset.row === row)
  if (!found) return null
  return found.matches('[data-row-main]') ? found : found.querySelector('[data-row-main]')
}

const takesFocus = (element: HTMLElement | null): element is HTMLElement =>
  !!element?.isConnected && !element.matches(':disabled') && !element.closest('[hidden]')

/** Focuses the spot; if it is gone its row, else the row a list has its tab stop on, else the box */
export function focusSpot(
  box: HTMLElement,
  spot: (Pick<FocusSpot, 'row'> & { element?: HTMLElement }) | null,
): void {
  const next = [
    spot?.element ?? null,
    rowMain(box, spot?.row),
    spot ? box.querySelector<HTMLElement>('[data-row-main][tabindex="0"]') : null,
  ].find(takesFocus)
  ;(next ?? box).focus({ preventScroll: next === undefined })
}

/** Keeps the keyboard's place in `box` when what had the focus is taken off the screen */
export function useKeptFocus(box: RefObject<HTMLElement | null>): {
  onFocus: (event: FocusEvent) => void
} {
  const last = useRef<FocusSpot | null>(null)
  useEffect(() => {
    const node = box.current
    if (!node) return
    const watch = new MutationObserver(() => {
      const spot = last.current
      if (!spot || spot.element.isConnected || document.activeElement !== document.body) return
      if (node.closest('[hidden]')) return
      last.current = null
      focusSpot(node, spot)
    })
    watch.observe(node, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [box])
  return {
    onFocus: (event) => {
      last.current = spotOf(event.target)
    },
  }
}
