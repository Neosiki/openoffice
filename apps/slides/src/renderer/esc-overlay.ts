import { useEffect, useRef, useSyncExternalStore } from 'react'

// Overlays that consume Escape from their own window listeners register here so
// the global shortcut handler (attached first, so it cannot see their
// preventDefault) leaves the key to them.
let openCount = 0
const listeners = new Set<() => void>()
const notify = (): void => listeners.forEach((l) => l())

/**
 * `first`: the overlay takes the key before anything it opened over, which does not get it. A list of
 * the ribbon is open while the caret stays in the text, and the text would end its editing. A field in
 * the overlay itself still gets it.
 */
/** Open overlays that take the key first, outermost first: a flyout closes before its menu */
const layers: object[] = []

export function useEscOverlay(open: boolean, onEscape?: () => void, first = false): void {
  const cb = useRef(onEscape)
  useEffect(() => {
    cb.current = onEscape
  }, [onEscape])
  useEffect(() => {
    if (!open) return
    openCount++
    notify()
    const me = {}
    if (first) layers.push(me)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || (first && layers.at(-1) !== me)) return
      if (first && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault()
        e.stopPropagation()
      }
      cb.current?.()
    }
    window.addEventListener('keydown', onKey, first)
    return () => {
      window.removeEventListener('keydown', onKey, first)
      if (first) layers.splice(layers.indexOf(me), 1)
      openCount--
      notify()
    }
  }, [open, first])
}

export function useEscOverlayOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => openCount > 0,
  )
}
