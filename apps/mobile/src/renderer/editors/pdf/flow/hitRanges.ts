/**
 * From places on the page to places in its text: a search hit is known by its boxes on the page,
 * and the text without the pages has to mark the words. Pure, no engine code.
 */
import { flowTexts } from './texts'
import type { FlowBox, FlowLine, FlowPage, FlowText } from './types'

export interface FlowRange {
  /** The text's name, see `flowTexts` */
  readonly key: string
  readonly start: number
  readonly end: number
}

/** share of a line's height a box has to cover to be on it */
const ON_LINE = 0.4
/** share of a letter a box has to cover to take it in */
const ON_LETTER = 0.5

type Span = readonly [low: number, high: number]
const along = (box: readonly number[], axis: 'x' | 'y'): Span =>
  axis === 'x' ? [box[0]!, box[2]!] : [box[1]!, box[3]!]
const shared = (a: Span, b: Span): number => Math.min(a[1], b[1]) - Math.max(a[0], b[0])

/** How much of the line's height the box covers; 0 beside it */
function onLine(line: FlowLine, box: readonly number[]): number {
  const across = line.axis === 'x' ? 'y' : 'x'
  if (shared(along(line.box, line.axis), along(box, line.axis)) <= 0) return 0
  const [low, high] = along(line.box, across)
  return shared([low, high], along(box, across)) / Math.max(high - low, 1e-6)
}

/** The letters of the line under the box; the whole line where its letters have no places */
function lettersIn(line: FlowLine, box: readonly number[]): [number, number] | null {
  const { stops } = line
  if (!stops) return [line.start, line.end]
  const wanted = along(box, line.axis)
  let first = -1
  let last = -1
  for (let i = 0; i + 1 < stops.length; i++) {
    const letter: Span = [Math.min(stops[i]!, stops[i + 1]!), Math.max(stops[i]!, stops[i + 1]!)]
    if (shared(letter, wanted) < ON_LETTER * (letter[1] - letter[0]) || letter[1] <= letter[0])
      continue
    if (first < 0) first = i
    last = i
  }
  return first < 0 ? null : [line.start + first, line.start + last + 1]
}

/** The letters of the text under the box, on each line it lies over */
export const lettersUnder = (source: FlowText, box: Readonly<FlowBox>): [number, number][] =>
  source.lines.flatMap((line) => {
    const letters = onLine(line, box) >= ON_LINE ? lettersIn(line, box) : null
    return letters ? [letters] : []
  })

/** units a hit may start away from where its box says */
const OFF = 12

/**
 * The hits of `query` whose boxes these are. A box is only about right where letters differ in
 * width, so each takes the place of the words themselves that is nearest to it.
 */
export function hitRanges(
  page: FlowPage,
  boxes: readonly Readonly<FlowBox>[],
  query: string | undefined,
): FlowRange[] {
  const about = rangesUnder(page, boxes)
  const wanted = query?.trim().toLowerCase()
  if (!wanted) return about
  const texts = new Map(flowTexts(page).map(({ key, source }) => [key, source.text.toLowerCase()]))
  const out = new Map<string, FlowRange>()
  for (const range of about) {
    const text = texts.get(range.key)!
    let best = -1
    // a hit that goes on in the next line has a box there too
    const from = Math.max(0, range.start - OFF - wanted.length)
    for (let at = text.indexOf(wanted, from); at >= 0; at = text.indexOf(wanted, at + 1)) {
      if (at > range.start + OFF) break
      if (best < 0 || Math.abs(at - range.start) < Math.abs(best - range.start)) best = at
    }
    const hit = best < 0 ? range : { key: range.key, start: best, end: best + wanted.length }
    out.set(`${hit.key}/${hit.start}`, hit)
  }
  return [...out.values()]
}

/**
 * The words under the boxes, in the order of the boxes. A box over something the text leaves out
 * (a running head, a page number) has none.
 */
export function rangesUnder(page: FlowPage, boxes: readonly Readonly<FlowBox>[]): FlowRange[] {
  const texts = flowTexts(page)
  return boxes.flatMap((box): FlowRange[] => {
    let best: { key: string; line: FlowLine; share: number } | null = null
    for (const { key, source } of texts) {
      for (const line of source.lines) {
        const share = onLine(line, box)
        if (share >= ON_LINE && share > (best?.share ?? 0)) best = { key, line, share }
      }
    }
    if (!best) return []
    const letters = lettersIn(best.line, box)
    return letters ? [{ key: best.key, start: letters[0], end: letters[1] }] : []
  })
}
