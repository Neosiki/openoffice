/**
 * The pages the page view shows, for the PDF: it takes them from there rather
 * than laying the document out a second time. A long document's pages are
 * hundreds of megabytes.
 */
export interface LaidOutPages {
  /** The element the page styles and the document's own values hang on. */
  readonly root: HTMLElement
  readonly pages: readonly HTMLElement[]
}

interface Showing {
  current: LaidOutPages | null
  /** Settles with the first pages, or null when there will be none. */
  readonly first: Promise<LaidOutPages | null>
  settle(pages: LaidOutPages | null): void
}

let showing: Showing | null = null

/** The page view opened: its pages are on the way. */
export function announcePages(): {
  shows(pages: LaidOutPages): void
  gone(): void
} {
  let settle: Showing['settle'] = () => undefined
  const first = new Promise<LaidOutPages | null>((resolve) => (settle = resolve))
  const mine: Showing = { current: null, first, settle }
  showing = mine
  return {
    shows(pages) {
      mine.current = pages
      settle(pages)
    },
    gone() {
      mine.current = null
      settle(null)
      if (showing === mine) showing = null
    },
  }
}

/** The pages on the screen, waited for while they are being laid out; null without a page view. */
export async function pagesOnScreen(): Promise<LaidOutPages | null> {
  const asked = showing
  if (!asked) return null
  await asked.first
  return asked.current
}
