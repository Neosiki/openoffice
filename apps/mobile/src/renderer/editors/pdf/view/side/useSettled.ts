// A value for the reference pane: what is written in the document reaches it once the pen has
// rested, so that drawing the pane never takes a frame from a stroke.
import { useEffect, useRef, useState } from 'react'
import { subscribePagePresses, writingOnPages } from '../pagePresses'

/** The same wait as the page previews: the next stroke of a word comes sooner. */
export const SIDE_REST_MS = 400

export function useSettled<T>(value: T, penDown?: () => boolean): T {
  const [settled, setSettled] = useState(value)
  const penDownRef = useRef(penDown)
  penDownRef.current = penDown
  useEffect(() => {
    if (Object.is(settled, value)) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const wait = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        // a press that began meanwhile starts the wait again when it lifts
        if (!writingOnPages(penDownRef.current)) setSettled(value)
      }, SIDE_REST_MS)
    }
    wait()
    const unsubscribe = subscribePagePresses(wait)
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [value, settled])
  return settled
}
