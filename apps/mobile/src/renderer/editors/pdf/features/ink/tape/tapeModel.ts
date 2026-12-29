// Strips of tape over what is to be recalled, without React: the strip a drag lays, and which
// strips are lifted. Lifting is only a matter of the screen: nothing is written to the file and
// nothing counts as a change.
import type { PdfRect } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { Rgb } from '../../draw/drawGeometry'
import type { InkStrokeItem } from '../layer/inkItems'

/** Tape colors, light enough for dark paper and full enough to hide print. */
export const TAPE_COLORS: readonly Rgb[] = [
  [0.953, 0.725, 0.651],
  [0.965, 0.851, 0.541],
  [0.725, 0.847, 0.659],
  [0.663, 0.796, 0.902],
  [0.804, 0.737, 0.902],
  [0.788, 0.8, 0.824],
]

/** A line of print as it lies on the page: page view units, y down. */
export interface PrintLine {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** Its letters follow each other up or down: print on a page that was turned. */
  readonly upright?: boolean
}

/** Height of a strip laid where no line of print is, page view units. */
const PLAIN_HEIGHT = 20
/** A strip reaches this far past the letters above and below (share of the line's height). */
const LINE_PAD = 0.08
/** A drag shorter than this lays nothing: it was a tap. */
const SHORTEST = 6

type Point = readonly [number, number]

/** The line a drag starts on; the nearest one when it starts just beside it. */
function lineAt(lines: readonly PrintLine[], [x, y]: Point): PrintLine | null {
  let best: PrintLine | null = null
  let bestGap = Infinity
  for (const line of lines) {
    if (x < line.x - line.height || x > line.x + line.width + line.height) continue
    const gap = Math.max(line.y - y, y - line.y - line.height, 0)
    if (gap <= line.height * 0.4 && gap < bestGap) {
      best = line
      bestGap = gap
    }
  }
  return best
}

const turned = ([x, y]: Point): Point => [y, x]
const turnedLine = ({ x, y, width, height }: PrintLine): PrintLine => ({
  x: y,
  y: x,
  width: height,
  height: width,
})

/**
 * The strip of a drag from `from` to `to` as [x, y, width, height] in page view units; null for a
 * tap. Along a line of print it is as tall as the line. A drag that goes down or up more than a
 * line and a half covers the whole box it spans (a picture, a formula, several lines).
 * Lines that stand upright are taken as if the page lay on its side.
 */
export function tapeFromDrag(
  from: Point,
  to: Point,
  lines: readonly PrintLine[],
): [number, number, number, number] | null {
  const level = lines.filter((line) => !line.upright)
  const upright = lines.filter((line) => line.upright).map(turnedLine)
  if (lineAt(level, from) || !lineAt(upright, turned(from))) return alongLines(from, to, level)
  const strip = alongLines(turned(from), turned(to), upright)
  return strip && [strip[1], strip[0], strip[3], strip[2]]
}

/** The part of a strip that lies on the page: a drag can begin at its edge and end beside it. */
export function onPage(
  strip: readonly [number, number, number, number] | null,
  page: { readonly width: number; readonly height: number },
): [number, number, number, number] | null {
  if (!strip) return null
  const [x, y, width, height] = strip
  const [left, top] = [Math.max(0, x), Math.max(0, y)]
  const [right, bottom] = [Math.min(page.width, x + width), Math.min(page.height, y + height)]
  return right > left && bottom > top ? [left, top, right - left, bottom - top] : null
}

function alongLines(
  from: Point,
  to: Point,
  lines: readonly PrintLine[],
): [number, number, number, number] | null {
  const [left, right] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])]
  const [top, bottom] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])]
  const line = lineAt(lines, from)
  const tall = line?.height ?? PLAIN_HEIGHT
  if (bottom - top > tall * 1.5) {
    // straight across the lines: as wide as a line is tall
    if (right - left < SHORTEST) return [from[0] - tall / 2, top, tall, bottom - top]
    return [left, top, right - left, bottom - top]
  }
  if (right - left < SHORTEST) return null
  if (!line) return [left, from[1] - tall / 2, right - left, tall]
  const pad = tall * LINE_PAD
  return [left, line.y - pad, right - left, tall + pad * 2]
}

/** The strips lifted by a tap, and whether all of them are. */
export interface LiftedTape {
  readonly all: boolean
  /** With `all`: the ones put back; otherwise the ones lifted (`tapeKey`). */
  readonly but: ReadonlySet<string>
}

export const NO_TAPE_LIFTED: LiftedTape = { all: false, but: new Set() }

/**
 * What a strip is called while the document is open: its place. Saving gives the strips new
 * object numbers and ids, and the ones that were lifted stay lifted.
 */
export const tapeKey = (item: Pick<InkStrokeItem, 'pageIndex' | 'points'>): string =>
  `${item.pageIndex}:${item.points.slice(0, 6).map(Math.round).join(',')}`

export const isLifted = (lifted: LiftedTape, key: string): boolean =>
  lifted.all !== lifted.but.has(key)

export function toggleTape(lifted: LiftedTape, key: string): LiftedTape {
  const but = new Set(lifted.but)
  if (!but.delete(key)) but.add(key)
  return { ...lifted, but }
}

export const liftAll = (all: boolean): LiftedTape => ({ all, but: new Set() })

/** The topmost strip at a point of PDF user space. */
export function tapeAt(items: readonly InkStrokeItem[], [x, y]: Point): InkStrokeItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.kind !== 'tape') continue
    // the box's lower left corner comes first and its upper right one third
    const [x1, y1, x2, y2] = [0, 1, 4, 5].map((k) => item.points[k]!) as PdfRect
    if (x >= x1 && x <= x2 && y >= y1 && y <= y2) return item
  }
  return null
}
