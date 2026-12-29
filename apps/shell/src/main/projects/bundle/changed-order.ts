/** Two versions of a list side by side: what stayed in its order, and what stands between */

export interface Range {
  from: number
  to: number
}

/** Between two entries both versions have: what stood there, and what stands there now */
export interface Gap {
  was: Range
  now: Range
}

type Marks = ArrayLike<number | string>

/** A gap without what its two sides have in common at both ends; null when nothing is left */
function trimmed(was: Marks, now: Marks, gap: Gap): Gap | null {
  let { from, to } = gap.was
  let { from: at, to: end } = gap.now
  for (; from < to && at < end && was[from] === now[at]; at++) from++
  for (; from < to && at < end && was[to - 1] === now[end - 1]; end--) to--
  return from < to || at < end ? { was: { from, to }, now: { from: at, to: end } } : null
}

/** The longest run of rising `now` among pairs that rise in `was` */
function rising(pairs: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  const ends: number[] = []
  const previous = new Array<number>(pairs.length)
  pairs.forEach(([, now], n) => {
    let [low, high] = [0, ends.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (pairs[ends[middle]!]![1] < now) low = middle + 1
      else high = middle
    }
    previous[n] = low > 0 ? ends[low - 1]! : -1
    ends[low] = n
  })
  const out: (readonly [number, number])[] = []
  for (let n = ends.at(-1) ?? -1; n >= 0; n = previous[n]!) out.push(pairs[n]!)
  return out.reverse()
}

/**
 * The parts in which two versions of a long list differ. Entries each version has once hold
 * them together, so that it takes little more time than reading both.
 */
export function gapsBetween(was: Marks, now: Marks): Gap[] {
  const whole = { was: { from: 0, to: was.length }, now: { from: 0, to: now.length } }
  const middle = trimmed(was, now, whole)
  if (!middle) return []
  const once = (list: Marks, { from, to }: Range) => {
    const at = new Map<number | string, number>()
    for (let i = from; i < to; i++) at.set(list[i]!, at.has(list[i]!) ? -1 : i)
    return at
  }
  const [here, there] = [once(was, middle.was), once(now, middle.now)]
  const pairs: [number, number][] = []
  for (const [mark, at] of here) {
    const partner = there.get(mark) ?? -1
    if (at >= 0 && partner >= 0) pairs.push([at, partner])
  }
  const anchors = rising(pairs.sort(([a], [b]) => a - b))
  const gaps: Gap[] = []
  let [from, at] = [middle.was.from, middle.now.from]
  for (const [to, end] of [...anchors, [middle.was.to, middle.now.to] as const]) {
    const gap = trimmed(was, now, { was: { from, to }, now: { from: at, to: end } })
    if (gap) gaps.push(gap)
    ;[from, at] = [to + 1, end + 1]
  }
  return gaps
}

/** More than this many steps would keep a worker busy for one paragraph */
const MOST_STEPS = 1_000_000

/**
 * The same for the words of a paragraph, by their longest common sequence. `partner` is where
 * an entry of `was` that stayed stands now, and -1 for any other.
 */
export function matchWords(
  was: readonly string[],
  now: readonly string[],
): { gaps: Gap[]; partner(at: number): number } {
  const whole = { was: { from: 0, to: was.length }, now: { from: 0, to: now.length } }
  const middle = trimmed(was, now, whole)
  const partners = new Map<number, number>()
  const gaps: Gap[] = []
  const lead = middle?.was.from ?? was.length
  for (let i = 0; i < lead; i++) partners.set(i, i)
  if (middle) {
    for (let i = middle.was.to; i < was.length; i++) {
      partners.set(i, i - middle.was.to + middle.now.to)
    }
    const [rows, columns] = [middle.was.to - lead, middle.now.to - middle.now.from]
    const steps: [number, number][] = []
    if (rows * columns <= MOST_STEPS) {
      const width = columns + 1
      const best = new Uint32Array((rows + 1) * width)
      const isSame = (row: number, column: number) =>
        was[lead + row] === now[middle.now.from + column]
      for (let row = rows - 1; row >= 0; row--) {
        for (let column = columns - 1; column >= 0; column--) {
          best[row * width + column] = isSame(row, column)
            ? best[(row + 1) * width + column + 1]! + 1
            : Math.max(best[(row + 1) * width + column]!, best[row * width + column + 1]!)
        }
      }
      for (let [row, column] = [0, 0]; row < rows && column < columns;) {
        if (isSame(row, column)) steps.push([lead + row++, middle.now.from + column++])
        else if (best[(row + 1) * width + column]! >= best[row * width + column + 1]!) row++
        else column++
      }
    }
    let [from, at] = [lead, middle.now.from]
    for (const [to, end] of [...steps, [middle.was.to, middle.now.to] as const]) {
      if (from < to || at < end) gaps.push({ was: { from, to }, now: { from: at, to: end } })
      if (to < middle.was.to) partners.set(to, end)
      ;[from, at] = [to + 1, end + 1]
    }
  }
  return { gaps, partner: (at) => partners.get(at) ?? -1 }
}
