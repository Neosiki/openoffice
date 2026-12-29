// For a line that comes and goes over the pages while they are read.
import { useLayoutEffect, useRef } from 'react'
import { useFloatingReporter } from '../../../ds'

/** What is read: the pages one below the other, or their text. Pages beside each other are centred. */
const PAGES = '.m-pdf-scroll[data-main][data-flow="down"], .m-pdf-flow'

/** The place of the line is taken from the pages: they are scrolled by as much, and stay in place. */
export function usePagesStay() {
  const ref = useRef<HTMLDivElement>(null)
  const floating = useFloatingReporter()
  useLayoutEffect(() => {
    const line = ref.current
    const pages = line?.closest('.m-pdf-stage')?.querySelector(PAGES)
    if (!line || !pages) return
    let tall = 0
    const take = (height: number) => {
      if (height === tall) return
      floating.programScroll()
      pages.scrollTop += height - tall
      tall = height
    }
    take(line.offsetHeight)
    if (typeof ResizeObserver === 'undefined') return () => take(0)
    const observer = new ResizeObserver(() => take(line.offsetHeight))
    observer.observe(line)
    return () => {
      observer.disconnect()
      take(0)
    }
  }, [floating])
  return ref
}
