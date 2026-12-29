/**
 * Joining and cutting lists of ranges, in time that goes with their number.
 *
 * Univer compares every range with every line on which one of them begins or
 * ends, and once more for each range that is cut away. A data validation of two
 * kinds of rows, pasted over four thousand of them, took half a minute. What
 * comes out here is the same, in the same order.
 */
import { Rectangle, type IRange } from '@univerjs/core'

/** The columns some ranges cover in one row: first and last, from left to right. */
type Stretches = readonly (readonly [first: number, last: number])[]

const byPlace = (a: IRange, b: IRange): number =>
  a.startRow - b.startRow || a.startColumn - b.startColumn

const isWhole = ({ startRow, endRow, startColumn, endColumn }: IRange): boolean =>
  Number.isFinite(startRow + endRow + startColumn + endColumn)

const NOTHING: Stretches = []

/** Tells what the ranges cover in each of the rows it is asked for, from the top down. */
function coverOf(ranges: readonly IRange[]): (row: number) => Stretches {
  const waiting = ranges
    .filter((one) => one.startRow <= one.endRow && one.startColumn <= one.endColumn)
    .sort(byPlace)
  let next = 0
  let open: IRange[] = []
  let until = Infinity
  let cover = NOTHING
  return (row) => {
    const arrives = next < waiting.length && waiting[next]!.startRow <= row
    if (!arrives && row <= until) return cover
    open = open.filter((one) => one.endRow >= row)
    for (; next < waiting.length && waiting[next]!.startRow <= row; next += 1) {
      if (waiting[next]!.endRow >= row) open.push(waiting[next]!)
    }
    open.sort((a, b) => a.startColumn - b.startColumn)
    until = Infinity
    const joined: [number, number][] = []
    for (const { startColumn, endColumn, endRow } of open) {
      until = Math.min(until, endRow)
      const last = joined.at(-1)
      if (last && startColumn <= last[1] + 1) last[1] = Math.max(last[1], endColumn)
      else joined.push([startColumn, endColumn])
    }
    cover = joined.length > 0 ? joined : NOTHING
    return cover
  }
}

function without(cover: Stretches, taken: Stretches): Stretches {
  if (cover.length === 0 || taken.length === 0) return cover
  const left: [number, number][] = []
  let at = 0
  for (const [first, last] of cover) {
    let from = first
    while (at < taken.length && taken[at]![1] < from) at += 1
    for (let cut = at; cut < taken.length && taken[cut]![0] <= last; cut += 1) {
      if (taken[cut]![0] > from) left.push([from, taken[cut]![0] - 1])
      from = Math.max(from, taken[cut]![1] + 1)
    }
    if (from <= last) left.push([from, last])
  }
  return left
}

/** What the ranges cover and `taken` does not, as few ranges as rows of equal width make. */
function rangesOf(ranges: readonly IRange[], taken: readonly IRange[]): IRange[] {
  const lines = new Set<number>()
  for (const list of [ranges, taken]) {
    for (const { startRow, endRow } of list) lines.add(startRow).add(endRow + 1)
  }
  const edges = [...lines].sort((a, b) => a - b)
  const [covered, cut] = [coverOf(ranges), coverOf(taken)]
  const found: IRange[] = []
  const above = new Map<number, IRange>()
  edges.slice(0, -1).forEach((startRow, at) => {
    const endRow = edges[at + 1]! - 1
    for (const [startColumn, endColumn] of without(covered(startRow), cut(startRow))) {
      const upper = above.get(startColumn)
      if (upper && upper.endRow === startRow - 1 && upper.endColumn === endColumn) {
        upper.endRow = endRow
        continue
      }
      const range = { startRow, endRow, startColumn, endColumn }
      above.set(startColumn, range)
      found.push(range)
    }
  })
  return found.sort((a, b) => a.startColumn - b.startColumn || a.startRow - b.startRow)
}

let installed = false

export function installRangeMath(): void {
  if (installed) return
  installed = true
  const { mergeRanges, subtractMulti } = Rectangle
  Rectangle.mergeRanges = (ranges) =>
    // Univer leaves the list it is given in this order.
    ranges.every(isWhole) ? rangesOf(ranges.sort(byPlace), []) : mergeRanges(ranges)
  Rectangle.subtractMulti = (ranges, taken) => {
    if (taken.length === 0) return ranges
    return ranges.every(isWhole) && taken.every(isWhole)
      ? rangesOf(ranges, taken)
      : subtractMulti(ranges, taken)
  }
}
