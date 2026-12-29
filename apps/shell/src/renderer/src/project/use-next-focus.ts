import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { rowMain } from './focus'

/**
 * For an action that takes its own row off the screen: names the rows that take
 * the focus then, the first of them that is there. Without one it is the first
 * row of `box`, or its title.
 */
export function useNextFocus(box: RefObject<HTMLElement | null>): (rows: string[]) => void {
  const wanted = useRef<string[] | null>(null)
  // no dependencies: the row may go with any later commit
  useLayoutEffect(() => {
    const node = box.current
    if (!node || !wanted.current || document.activeElement !== document.body) return
    const next = [
      ...wanted.current.map((row) => rowMain(node, row)),
      node.querySelector<HTMLElement>('[data-row-main]:not(:disabled)'),
      node.querySelector<HTMLElement>('h2'),
    ].find((each) => !!each)
    wanted.current = null
    next?.focus()
  })
  return useCallback((rows) => {
    wanted.current = rows
  }, [])
}
