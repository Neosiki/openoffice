/**
 * HTML full screen handed from one show to the next. Leaving it takes a round
 * trip through the window, so a show started right after another ended still
 * finds the document full screen, and loses it a moment later.
 */

let leaving = false

/** The Keyboard Lock API, which TypeScript's DOM library leaves out */
type KeyLock = { lock?: (keys: string[]) => Promise<void>; unlock?: () => void }
const keyLock = (): KeyLock => (navigator as { keyboard?: KeyLock }).keyboard ?? {}

/**
 * Asks for full screen, with Escape the show's. Left to the browser, Escape leaves full screen
 * without the page hearing of it, and that ends the show: with the pen in hand, over the open
 * menu, and before the ink is asked about. Held down it still leaves.
 */
export function enterShowFullscreen(doc: Document = document): void {
  void doc.documentElement
    .requestFullscreen?.()
    .then(() => keyLock().lock?.(['Escape']))
    .catch(() => {})
}

/** Gives the screen back as a show ends. */
export function leaveShowFullscreen(doc: Document = document): void {
  keyLock().unlock?.()
  if (!doc.fullscreenElement) return
  leaving = true
  const landed = (): void => {
    if (doc.fullscreenElement) return
    leaving = false
    doc.removeEventListener('fullscreenchange', landed)
  }
  doc.addEventListener('fullscreenchange', landed)
  void doc.exitFullscreen().catch(() => {
    leaving = false
    doc.removeEventListener('fullscreenchange', landed)
  })
}

/**
 * Whether the full screen a starting show finds is the one the show before it
 * is giving up: losing it is not the presenter leaving this show.
 */
export function fullscreenIsLeaving(doc: Document = document): boolean {
  return leaving && !!doc.fullscreenElement
}
