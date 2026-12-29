// The writing on a page as the recognizer takes it: line by line, without what is not writing, and
// each line with a mark that names what was written wherever it stands on the page. No React.
import type { InkStroke } from '@genoffice/mobile-bridge/handwriting'
import { pdfToView, type PageGeom } from '../../../../../../../../pdf/src/renderer/annotations'
import { normRot } from '../../../../../../../../pdf/src/shared/page-geom'
import type { InkStrokeItem } from '../layer/inkItems'
import { boxOfStroke, inkLines, letterSize, type StrokeBox } from './inkLines'

export interface WrittenLine {
  readonly pageIndex: number
  /** The strokes in the order to read them */
  readonly items: readonly InkStrokeItem[]
  /** The same, in page view units from the corner of the line (y down) */
  readonly strokes: readonly InkStroke[]
  /** The room of the line, a letter wide and tall at least: a dash has no height of its own */
  readonly area: { readonly width: number; readonly height: number }
  /** Height of a letter, in points of the page */
  readonly letter: number
  /** The line's top left corner, page view units */
  readonly at: readonly [number, number]
  /** Where the line lies, PDF user space [x1, y1, x2, y2] */
  readonly rect: [number, number, number, number]
  /** The same for the same writing, also after it was saved */
  readonly mark: string
}

/**
 * A line drawn under words or through them is this many letters long, and nearly level. On a page
 * of print that somebody underlined, those lines are most of what the pen wrote, so the long ones
 * are known without the size of a letter (points, and height by length).
 */
const RULE_LONG = 3
const RULE_TALL = 0.3
const RULE_POINTS = 60
const RULE_LEVEL = 0.1
/** Circles around words, braces and margin lines are this many letters tall. */
const DRAWN_TALL = 4

/** Written with a pen: no marker, shape, tape or signature. */
const isWriting = (item: InkStrokeItem): boolean =>
  item.kind === 'ink' &&
  item.tool !== 'highlighter' &&
  (item.opacity ?? 1) === 1 &&
  !item.protected &&
  item.points.length >= 2

const isLongRule = (box: StrokeBox, unit: number): boolean =>
  box.x1 - box.x0 > RULE_POINTS * unit && box.y1 - box.y0 < (box.x1 - box.x0) * RULE_LEVEL

const isLetter = (box: StrokeBox, letter: number): boolean => {
  const [wide, tall] = [box.x1 - box.x0, box.y1 - box.y0]
  return tall <= letter * DRAWN_TALL && !(wide > letter * RULE_LONG && tall < letter * RULE_TALL)
}

/**
 * Names what was written, by two checksums of 32 bits: a line is known again by them, so one would
 * be too few. They count in the hundredths of a point that the file keeps, from the corner of the
 * line, and the turn of the page: the same strokes read another way on a page that lies on its side.
 */
function markOf(items: readonly InkStrokeItem[], geom: PageGeom): string {
  const paths = items.map(({ points }) => points.map((v) => Math.round(v * 100)))
  const corner = [0, 1].map((side) =>
    Math.min(
      ...paths.map((p) => p.reduce((m, v, i) => (i % 2 === side ? Math.min(m, v) : m), p[side]!)),
    ),
  )
  let [a, b] = [0x811c9dc5, 0x41c6ce57]
  const add = (n: number) => {
    a = Math.imul(a ^ n, 0x01000193)
    b = Math.imul(b ^ (n + 0x9e37), 0x5bd1e995)
    b ^= b >>> 15
  }
  add(normRot(geom.rot))
  for (const path of paths) {
    add(-1 - path.length)
    path.forEach((v, i) => add(v - corner[i % 2]!))
  }
  return [a, b].map((n) => (n >>> 0).toString(36)).join('-')
}

const sameGeom = (a: PageGeom, b: PageGeom): boolean =>
  a === b ||
  (['pw', 'ph', 'rot', 'x0', 'y0', 'userUnit'] as const).every((key) => a[key] === b[key])

const cache = new WeakMap<readonly InkStrokeItem[], { geom: PageGeom; lines: WrittenLine[] }>()

/**
 * The lines on a page from top to bottom. `items`: the page's strokes (`strokesOn`), the same array
 * while they stay the same, so asking again costs nothing.
 */
export function writtenLines(
  pageIndex: number,
  items: readonly InkStrokeItem[],
  geom: PageGeom,
): readonly WrittenLine[] {
  const known = cache.get(items)
  if (known && sameGeom(known.geom, geom)) return known.lines
  const lines = linesOf(pageIndex, items, geom)
  cache.set(items, { geom, lines })
  return lines
}

function linesOf(
  pageIndex: number,
  items: readonly InkStrokeItem[],
  geom: PageGeom,
): WrittenLine[] {
  const unit = geom.userUnit ?? 1
  const pens = items
    .filter(isWriting)
    .map((item) => {
      const xy: number[] = []
      for (let i = 0; i + 1 < item.points.length; i += 2) {
        xy.push(...pdfToView(geom, item.points[i]!, item.points[i + 1]!))
      }
      return { item, xy, box: boxOfStroke(xy) }
    })
    .filter(({ box }) => !isLongRule(box, unit))
  if (pens.length === 0) return []
  const letter = letterSize(pens.map(({ box }) => box))
  const written = pens.filter(({ box }) => isLetter(box, letter))
  return inkLines(written.map(({ box }) => box)).map(({ strokes: order, box }) => {
    const inOrder = order.map((i) => written[i]!)
    const strokes = inOrder.map(({ xy }): InkStroke => {
      const [x, y]: [number[], number[]] = [[], []]
      for (let i = 0; i < xy.length; i += 2) {
        x.push(xy[i]! - box.x0)
        y.push(xy[i + 1]! - box.y0)
      }
      return { x, y }
    })
    const own = inOrder.map(({ item }) => item)
    const ends = own.map(({ points }) => boxOfStroke(points))
    const size = letterSize(inOrder.map((s) => s.box))
    return {
      pageIndex,
      items: own,
      strokes,
      area: { width: Math.max(box.x1 - box.x0, size), height: Math.max(box.y1 - box.y0, size) },
      letter: size / unit,
      at: [box.x0, box.y0],
      rect: [
        Math.min(...ends.map((b) => b.x0)),
        Math.min(...ends.map((b) => b.y0)),
        Math.max(...ends.map((b) => b.x1)),
        Math.max(...ends.map((b) => b.y1)),
      ],
      mark: markOf(own, geom),
    }
  })
}
