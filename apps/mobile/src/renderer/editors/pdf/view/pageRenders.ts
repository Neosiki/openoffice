// How many page bitmaps of the viewer are being drawn: the page the person looks at comes before
// its neighbours, and those before the page previews, which wait while one is drawn
// (thumbs/thumbDrawer.ts). PDF.js finishes reading a page once it began, also when the drawing is
// cancelled: a page begun too early holds up the one that is looked at.

let running = 0
const listeners = new Set<() => void>()
/** Pages beside the ones in view, each to begin when nothing else is drawn. */
const waiting = new Set<() => void>()

function nextTurn() {
  if (running > 0) return
  const [first] = waiting
  if (first) {
    waiting.delete(first)
    first()
  } else for (const listener of [...listeners]) listener()
}

/**
 * Calls `begin` (which calls `beginPageRender`) when no page is being drawn; not at once, for the
 * pages in view may be about to begin. The returned function takes it back, and tells whether it
 * had not begun yet.
 */
export function beginInTurn(begin: () => void): () => boolean {
  waiting.add(begin)
  queueMicrotask(nextTurn)
  return () => {
    const waited = waiting.delete(begin)
    if (waited) queueMicrotask(nextTurn)
    return waited
  }
}

/**
 * One page bitmap is being drawn until the returned function is called (more calls do nothing).
 * The page calls it when it goes too: a render of a document that was freed may never settle.
 */
export function beginPageRender(): () => void {
  let ended = false
  running += 1
  return () => {
    if (ended) return
    ended = true
    running -= 1
    nextTurn()
  }
}

export const pagesRendering = (): boolean => running > 0 || waiting.size > 0

/** Calls `listener` whenever the last page bitmap is done. Returns the unsubscribe function. */
export function subscribePagesRendered(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
