// Where the reader is in the text without the pages, while its height is still being found out:
// only the pages near the view are in the document, and those above may still grow.

/** The place at the top of the view. */
export interface FlowPlace {
  readonly page: number
  /** The block there; null on a page that is not read yet, or for the page as a whole. */
  readonly block: number | null
  /** Its top below the top of the view; above it, the share of it that has gone by. */
  readonly below: number
  readonly gone: number
  /** The scroll position it was seen at. */
  readonly scrollTop: number
}

export const pageStart = (page: number): FlowPlace => ({
  page,
  block: null,
  // the document's own start shows the room above it too
  below: page === 0 ? Infinity : 0,
  gone: 0,
  scrollTop: NaN,
})

/** So many pages tell how high the others will be. */
const ENOUGH = 3

/**
 * Heights of all pages: as measured, and the usual one for those not seen yet. What it says has to
 * be what is drawn, or a place far down the document would be another page than the one there: so
 * the usual height changes only in `settle`, right before drawing, and not for long.
 */
export class PageHeights {
  private readonly known = new Map<number, number>()

  constructor(
    private readonly count: number,
    private usual: number,
  ) {}

  set(page: number, height: number): void {
    this.known.set(page, height)
  }

  private settled = false
  settle(): void {
    if (this.settled || this.known.size === 0) return
    this.usual = [...this.known.values()].reduce((a, h) => a + h, 0) / this.known.size
    this.settled = this.known.size >= Math.min(ENOUGH, this.count)
  }

  of(page: number): number {
    return this.known.get(page) ?? this.usual
  }

  /** From the start of page `from` to that of page `to`. */
  between(from: number, to: number): number {
    if (to <= from) return 0
    let known = 0
    let sum = 0
    for (const [page, height] of this.known) {
      if (page < from || page >= to) continue
      known += 1
      sum += height
    }
    return sum + (to - from - known) * this.usual
  }

  /** The page at this distance from the start of the document, and how far into it. */
  at(distance: number): { page: number; into: number } {
    let left = Math.max(0, distance)
    for (let page = 0; page < this.count - 1; page++) {
      const height = this.of(page)
      if (left < height) return { page, into: left / Math.max(height, 1) }
      left -= height
    }
    const last = Math.max(0, this.count - 1)
    return { page: last, into: Math.min(1, left / Math.max(this.of(last), 1)) }
  }
}

/**
 * How far down the view the page being read is judged: a third, but the top at the start of the
 * document and the bottom at its end, which short pages there would never reach.
 */
export function readingLine(scrollTop: number, max: number, height: number): number {
  const third = height / 3
  if (scrollTop < third) return Math.max(0, Math.min(scrollTop, max > 0 ? third : 0))
  const left = max - scrollTop
  return left < height - third ? Math.max(third, height - Math.max(0, left) - 1) : third
}
