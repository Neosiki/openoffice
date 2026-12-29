/**
 * What of a sheet's text can be seen on the printed page. The PDF writes the
 * text as text, so anything written can be found and copied, also what the page
 * does not show: letters in the color of their cell, and the end of a text that
 * its cell cuts off. Only text that is certainly unseen is left out; leaving it
 * out changes nothing on the page.
 */

export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/** Page px, y down. */
export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export function intersect(one: Box, other: Box): Box | null {
  const left = Math.max(one.left, other.left)
  const top = Math.max(one.top, other.top)
  const width = Math.min(one.left + one.width, other.left + other.width) - left
  const height = Math.min(one.top + one.height, other.top + other.height) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

/** Less of a character than this is not seen, px. */
const SLIVER_PX = 0.4
/** Colors closer than this in every channel look the same (0..1). */
const SAME_COLOR = 12 / 255

const PAPER: Rgba = { r: 1, g: 1, b: 1, a: 1 }

const near = (one: Rgba, other: Rgba): boolean =>
  Math.abs(one.r - other.r) < SAME_COLOR &&
  Math.abs(one.g - other.g) < SAME_COLOR &&
  Math.abs(one.b - other.b) < SAME_COLOR

const holds = (outer: Box, inner: Box): boolean =>
  outer.left <= inner.left + SLIVER_PX &&
  outer.top <= inner.top + SLIVER_PX &&
  outer.left + outer.width >= inner.left + inner.width - SLIVER_PX &&
  outer.top + outer.height >= inner.top + inner.height - SLIVER_PX

/** The colors a page's text lies on: paper, and the cells filled over it. */
export class PageGround {
  private readonly fills: { readonly box: Box; readonly color: Rgba }[] = []
  private readonly colors: Rgba[] = [PAPER]

  /** A cell's fill, in the order they are painted. */
  fill(box: Box, color: Rgba): void {
    this.fills.push({ box, color })
    if (!this.colors.some((known) => near(known, color))) this.colors.push(color)
  }

  /** Whether text of `color` in `box` is seen through `clip`: all of the box, a part, or none. */
  shows(box: Box, color: Rgba, clip: Box): 'all' | 'part' | 'none' {
    const inside = intersect(box, clip)
    if (!inside || inside.width < SLIVER_PX || inside.height < SLIVER_PX) return 'none'
    const whole = holds(clip, box) ? 'all' : 'part'
    // The usual case: no cell on the page has this text's color.
    if (!this.colors.some((known) => near(known, color))) return whole
    const under = this.under(inside)
    if (under.every((ground) => near(ground, color))) return 'none'
    return under.some((ground) => near(ground, color)) ? 'part' : whole
  }

  /** Every color that shows somewhere in `box` behind the text. */
  private under(box: Box): Rgba[] {
    const found: Rgba[] = []
    for (let index = this.fills.length - 1; index >= 0; index -= 1) {
      const { box: filled, color } = this.fills[index] as { box: Box; color: Rgba }
      const shared = intersect(filled, box)
      if (!shared || shared.width < SLIVER_PX || shared.height < SLIVER_PX) continue
      found.push(color)
      if (holds(filled, box)) return found
    }
    found.push(PAPER)
    return found
  }
}
