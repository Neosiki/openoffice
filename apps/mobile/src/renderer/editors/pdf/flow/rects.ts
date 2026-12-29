/**
 * Where a stretch of a page's text sits on the page, for the mark that follows
 * the sentence being read. Pure, no engine code.
 */
import type { FlowBox, FlowLine, FlowText } from './types'

/** the part of `line` from `start` to `end` (offsets in the block's text) */
function partOf(line: FlowLine, start: number, end: number): FlowBox {
  const { box, stops } = line
  if (!stops || (start <= line.start && end >= line.end)) return [...box]
  const a = stops[Math.max(start, line.start) - line.start]!
  const b = stops[Math.min(end, line.end) - line.start]!
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  return line.axis === 'x' ? [lo, box[1], hi, box[3]] : [box[0], lo, box[2], hi]
}

/**
 * One box for each printed line `text.slice(start, end)` touches, in PDF user
 * space like the lines themselves. Spaces at either end take no room.
 */
export function rangeBoxes(source: FlowText, start: number, end: number): FlowBox[] {
  let from = Math.max(0, start)
  let to = Math.min(source.text.length, end)
  while (from < to && /\s/u.test(source.text[from]!)) from++
  while (to > from && /\s/u.test(source.text[to - 1]!)) to--
  if (to <= from) return []
  return source.lines
    .filter((line) => line.start < to && line.end > from)
    .map((line) => partOf(line, from, to))
}
