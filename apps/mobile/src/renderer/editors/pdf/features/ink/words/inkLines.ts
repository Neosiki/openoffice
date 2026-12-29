// Handwriting put into lines for the recognizer, which reads one line at a time: strokes in the
// order they were written become lines from top to bottom, each with its strokes from left to
// right. No React, no DOM.

/** A stroke's bounds in page view units (y down). */
export interface StrokeBox {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

export interface InkLine {
  /** Indices of the strokes, in the order to read them. */
  readonly strokes: readonly number[]
  readonly box: StrokeBox
}

/** Strokes this many letters apart belong to different lines, side by side (two columns). */
const COLUMN_GAP = 4
/** A gap this wide (letters) parts two words, which may have been written in any order. */
const WORD_GAP = 0.6
/** How far to either side (letters) the line's height is measured: a line may run askew. */
const NEAR = 2.5
/** How far (letters) a line reaches past what it has so far: a letter's last part lies below the
    others, an accent above them. */
const REACH = 0.35

export const boxOfStroke = (xy: readonly number[]): StrokeBox => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < xy.length; i += 2) {
    x0 = Math.min(x0, xy[i]!)
    x1 = Math.max(x1, xy[i]!)
    y0 = Math.min(y0, xy[i + 1]!)
    y1 = Math.max(y1, xy[i + 1]!)
  }
  return { x0, y0, x1, y1 }
}

const around = (boxes: readonly StrokeBox[]): StrokeBox => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y1: Math.max(...boxes.map((b) => b.y1)),
})

/** About the height of a letter: that of the taller strokes (dashes and dots say nothing). */
export function letterSize(boxes: readonly StrokeBox[]): number {
  const at = (sizes: number[], share: number) =>
    sizes.sort((a, b) => a - b)[Math.floor((sizes.length - 1) * share)]!
  const tall = at(
    boxes.map((b) => b.y1 - b.y0),
    0.8,
  )
  const wide = at(
    boxes.map((b) => b.x1 - b.x0),
    0.5,
  )
  return Math.max(tall, wide * 0.5, 1)
}

const gapX = (a: StrokeBox, b: StrokeBox): number => Math.max(a.x0 - b.x1, b.x0 - a.x1, 0)

/** Asked before the costly questions, as most lines of a page are above or below. */
const level = (a: StrokeBox, b: StrokeBox, slack = 0): boolean =>
  a.y0 - slack < b.y1 && b.y0 - slack < a.y1

/**
 * How well a stroke sits in a line, 0 (not at all) to 1: the share of its height that lies within
 * the line's height beside it. Dots and dashes count as a third of a letter tall.
 */
function fit(stroke: StrokeBox, line: readonly StrokeBox[], size: number): number {
  let nearest = Infinity
  for (const b of line) nearest = Math.min(nearest, gapX(stroke, b))
  if (nearest > size * COLUMN_GAP) return 0
  const beside = around(line.filter((b) => gapX(stroke, b) <= nearest + size * NEAR))
  const middle = (stroke.y0 + stroke.y1) / 2
  const half = Math.max(stroke.y1 - stroke.y0, size / 3) / 2
  // a line that has only a dash in it so far is as tall as a letter all the same
  const slack = Math.max(REACH * size, (size - (beside.y1 - beside.y0)) / 2)
  const [top, bottom] = [beside.y0 - slack, beside.y1 + slack]
  const inside = Math.min(middle + half, bottom) - Math.max(middle - half, top)
  return Math.max(0, inside) / Math.min(2 * half, bottom - top)
}

/** Two lines that are one: a word written between them later closed the gap that parted them. */
function continues(a: readonly StrokeBox[], b: readonly StrokeBox[], size: number): boolean {
  const [whole, other] = [around(a), around(b)]
  if (!level(whole, other)) return false
  let gap = Infinity
  for (const p of a) for (const q of b) gap = Math.min(gap, gapX(p, q))
  if (gap > size * COLUMN_GAP) return false
  const facing = (line: readonly StrokeBox[], to: StrokeBox) =>
    around(line.filter((s) => gapX(s, to) <= gap + size * NEAR))
  const [p, q] = [facing(a, other), facing(b, whole)]
  const shared = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0)
  return shared > 0.5 * Math.min(p.y1 - p.y0, q.y1 - q.y0) && shared > size / 3
}

/** Strokes of one line in reading order: words from left to right, each as it was written. */
function readingOrder(
  strokes: readonly number[],
  boxes: readonly StrokeBox[],
  size: number,
): number[] {
  const words: { strokes: number[]; x1: number }[] = []
  for (const i of [...strokes].sort((a, b) => boxes[a]!.x0 - boxes[b]!.x0 || a - b)) {
    const word = words.at(-1)
    if (word && boxes[i]!.x0 - word.x1 <= size * WORD_GAP) {
      word.strokes.push(i)
      word.x1 = Math.max(word.x1, boxes[i]!.x1)
    } else words.push({ strokes: [i], x1: boxes[i]!.x1 })
  }
  return words.flatMap((w) => w.strokes.sort((a, b) => a - b))
}

/** `boxes` in the order the strokes were written. */
export function inkLines(boxes: readonly StrokeBox[]): InkLine[] {
  const usable = boxes
    .map((_, i) => i)
    .filter((i) => Object.values(boxes[i]!).every(Number.isFinite))
  if (usable.length === 0) return []
  const size = letterSize(usable.map((i) => boxes[i]!))
  const lines: number[][] = []
  /** Of `lines`, while they are begun */
  const extents: StrokeBox[] = []
  for (const i of usable) {
    let best: number | null = null
    let bestFit = 0.5
    // the line written last is asked first and wins a draw
    for (let k = lines.length - 1; k >= 0; k--) {
      if (!level(boxes[i]!, extents[k]!, size)) continue
      const how = fit(
        boxes[i]!,
        lines[k]!.map((j) => boxes[j]!),
        size,
      )
      if (how > bestFit) [best, bestFit] = [k, how]
    }
    if (best === null) {
      lines.push([i])
      extents.push(boxes[i]!)
    } else {
      lines[best]!.push(i)
      extents[best] = around([extents[best]!, boxes[i]!])
    }
  }
  // a line begun by a stray mark (a dot, an accent above the letters) joins the one it stands in
  for (const line of [...lines].sort((a, b) => a.length - b.length)) {
    if (line.length > 2 || lines.length === 1) continue
    const own = around(line.map((j) => boxes[j]!))
    if (own.y1 - own.y0 > size * 0.6) continue
    const host = lines.find(
      (other) =>
        other !== line &&
        other.length > line.length &&
        fit(
          { ...own, y0: own.y0 - size * 0.4, y1: own.y1 + size * 0.4 },
          other.map((j) => boxes[j]!),
          size,
        ) > 0.35,
    )
    if (!host) continue
    host.push(...line)
    lines.splice(lines.indexOf(line), 1)
  }
  for (let i = 0; i < lines.length; i++) {
    for (let k = lines.length - 1; k > i; k--) {
      const [a, b] = [lines[i]!, lines[k]!].map((l) => l.map((j) => boxes[j]!))
      if (!continues(a!, b!, size)) continue
      lines[i]!.push(...lines.splice(k, 1)[0]!)
      // longer now: it may reach one that was too far before
      k = lines.length
    }
  }
  return lines
    .map((strokes) => ({
      strokes: readingOrder(strokes, boxes, size),
      box: around(strokes.map((i) => boxes[i]!)),
    }))
    .sort((a, b) =>
      // side by side: left before right; otherwise from the top
      Math.min(a.box.y1, b.box.y1) - Math.max(a.box.y0, b.box.y0) > size * 0.5
        ? a.box.x0 - b.box.x0
        : a.box.y0 - b.box.y0,
    )
}
