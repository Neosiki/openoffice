/**
 * Which line of a document is which line of the file as it is by now, after a person may have
 * worked on it. A line that reads differently is nobody's partner, and where equal lines cannot
 * be told apart none is given: what the person wrote must never be taken for something else.
 */
import { gapsBetween, matchWords, MOST_STEPS, type Range } from '../changed-order'

export interface MatchLine {
  /** What a line keeps when its text changes: its area, its sheet, its column */
  place: string
  text: string
  /** For a cell: the texts of its row by column, one list for all lines of the row */
  row?: readonly string[]
  /** Its index in `row` */
  column?: number
}

export interface LineMatch {
  /** The same line in the newer file; -1 when it reads differently, is gone or is one of several */
  partner(at: number): number
  /** The line that took its place: what the person made of it; -1 when none can be told */
  successor(at: number): number
  /** Nothing that reads like it stands where it stood */
  isGone(at: number): boolean
}

/** Parts are looked through again this often for lines that only they have once */
const MOST_ROUNDS = 12

/** Entries of `was` with their partners in `now`; of several equal ones the first that fits */
function aligned(was: Int32Array, now: Int32Array): Int32Array {
  const partners = new Int32Array(was.length).fill(-1)
  const align = (here: Range, there: Range, round: number): void => {
    const [old, current] = [was.subarray(here.from, here.to), now.subarray(there.from, there.to)]
    let [at, partner] = [0, 0]
    const keepUntil = (end: number) => {
      while (at < end) partners[here.from + at++] = there.from + partner++
    }
    for (const gap of gapsBetween(old, current)) {
      keepUntil(gap.was.from)
      const [rows, columns] = [gap.was.to - gap.was.from, gap.now.to - gap.now.from]
      if (rows > 0 && columns > 0 && rows * columns <= MOST_STEPS) {
        const inside = matchWords(
          old.subarray(gap.was.from, gap.was.to),
          current.subarray(gap.now.from, gap.now.to),
        )
        for (let n = 0; n < rows; n++) {
          const found = inside.partner(n)
          if (found >= 0) partners[here.from + gap.was.from + n] = there.from + gap.now.from + found
        }
      } else if (rows > 0 && columns > 0 && round < MOST_ROUNDS) {
        align(
          { from: here.from + gap.was.from, to: here.from + gap.was.to },
          { from: there.from + gap.now.from, to: there.from + gap.now.to },
          round + 1,
        )
      }
      ;[at, partner] = [gap.was.to, gap.now.to]
    }
    keepUntil(old.length)
  }
  align({ from: 0, to: was.length }, { from: 0, to: now.length }, 1)
  return partners
}

/** The same from the end: of several equal ones the last that fits */
function alignedFromEnd(was: Int32Array, now: Int32Array): Int32Array {
  const partners = aligned(was.slice().reverse(), now.slice().reverse()).reverse()
  return partners.map((partner) => (partner < 0 ? -1 : now.length - 1 - partner))
}

/** A cell of the same row says more than the lines on both sides */
const IN_ROW = 3
/** Lines with fewer characters than this, all together, are no proof that they are the same ones */
const ENOUGH_CHARS = 12
const HAS_WORD = /\p{L}{2}/u

const lengthOf = ({ text }: MatchLine) =>
  Math.min(ENOUGH_CHARS, text.slice(0, 4 * ENOUGH_CHARS).replace(/\s+/g, '').length)

type Pair = [at: number, partner: number]

/** For each line the next one, either way, that is not equal to it */
type Runs = Readonly<Record<1 | -1, Int32Array>>

function runsOf(lines: Int32Array): Runs {
  const [on, back] = [new Int32Array(lines.length), new Int32Array(lines.length)]
  for (let n = 0; n < lines.length; n++) back[n] = lines[n - 1] === lines[n] ? back[n - 1]! : n - 1
  for (let n = lines.length - 1; n >= 0; n--) on[n] = lines[n + 1] === lines[n] ? on[n + 1]! : n + 1
  return { 1: on, [-1]: back } as Runs
}

/** Whether a pair is that of the two lines right after those of the one before it */
const isNext = (pairs: readonly Pair[], n: number): boolean =>
  n < pairs.length && pairs[n]![0] === pairs[n - 1]![0] + 1 && pairs[n]![1] === pairs[n - 1]![1] + 1

class Matching {
  private readonly was: Int32Array
  private readonly now: Int32Array
  private readonly runs: Runs
  private readonly runsNow: Runs
  /** Whether both files have a line exactly once */
  private readonly isOnce: (line: number) => boolean

  constructor(
    private readonly before: readonly MatchLine[],
    private readonly after: readonly MatchLine[],
  ) {
    // equal lines get equal numbers
    const numbers = new Map<string, number>()
    const numbered = (lines: readonly MatchLine[]) =>
      Int32Array.from(lines, ({ place, text }) => {
        const key = `${place}\n${text}`
        const known = numbers.get(key) ?? numbers.size
        numbers.set(key, known)
        return known
      })
    this.was = numbered(before)
    this.now = numbered(after)
    const [counts, countsNow] = [new Int32Array(numbers.size), new Int32Array(numbers.size)]
    for (const line of this.was) counts[line]!++
    for (const line of this.now) countsNow[line]!++
    this.isOnce = (line) => counts[line] === 1 && countsNow[line] === 1
    this.runs = runsOf(this.was)
    this.runsNow = runsOf(this.now)
  }

  pairs(): Pair[] {
    const first = aligned(this.was, this.now)
    const last = alignedFromEnd(this.was, this.now)
    const sure: Pair[] = []
    const doubtful: Pair[] = []
    first.forEach((partner, at) => {
      if (partner === last[at]) {
        if (partner >= 0) sure.push([at, partner])
        return
      }
      if (partner >= 0) doubtful.push([at, partner])
      if (last[at]! >= 0) doubtful.push([at, last[at]!])
    })
    const pairs = this.unrivalled(inOrder([...sure, ...this.told(doubtful)]))
    return this.credible(this.rowByRow(pairs))
  }

  /** The cells of one row belong to one row: where they went to several, only the most count */
  private rowByRow(pairs: readonly Pair[]): Pair[] {
    type Row = readonly string[]
    const counts = new Map<Row, Map<Row, number>>()
    const rowsOf = ([at, partner]: Pair) =>
      [this.before[at]!.row, this.after[partner]!.row] as const
    const add = (one: Row, other: Row, weight: number) => {
      const own = counts.get(one) ?? new Map<Row, number>()
      counts.set(one, own.set(other, (own.get(other) ?? 0) + weight))
    }
    for (const pair of pairs) {
      const [row, other] = rowsOf(pair)
      if (!row || !other) continue
      // an empty cell says less than any text
      const weight = this.before[pair[0]]!.text === '' ? 1 : row.length + 1
      add(row, other, weight)
      add(other, row, weight)
    }
    const isMost = (one: Row, other: Row) => {
      const own = counts.get(one)!
      return [...own].every(([row, count]) => row === other || count < own.get(other)!)
    }
    return pairs.filter((pair) => {
      const [row, other] = rowsOf(pair)
      return !row || !other || (isMost(row, other) && isMost(other, row))
    })
  }

  /**
   * Without the pairs whose place an equal line beside them could have as well: which of two
   * equal lines a person took away or put in shows only in what stands around them.
   */
  private unrivalled(pairs: readonly Pair[]): Pair[] {
    const out: Pair[] = []
    for (let from = 0, to = 1; from < pairs.length; from = to++) {
      const [at, partner] = pairs[from]!
      const own = this.was[at]
      // equal lines that follow one another stand or fall together
      while (to < pairs.length && this.was[pairs[to]![0]] === own && isNext(pairs, to)) to++
      const [last, lastNow] = pairs[to - 1]!
      const [before, beforeNow] = pairs[from - 1] ?? [-1, -1]
      const [behind, behindNow] = pairs[to] ?? [this.was.length, this.now.length]
      let score = -1
      const hasRival = (lines: Int32Array, gap: Range, scoreOf: (line: number) => number) => {
        for (let n = gap.from; n < gap.to; n++) {
          if (lines[n] !== own) continue
          if (score < 0) score = this.agreement(at, partner)
          if (scoreOf(n) >= score || this.isLoose(at, partner)) return true
        }
        return false
      }
      const isDoubtful =
        hasRival(this.was, { from: before + 1, to: at }, (n) => this.agreement(n, partner)) ||
        hasRival(this.was, { from: last + 1, to: behind }, (n) => this.agreement(n, lastNow)) ||
        hasRival(this.now, { from: beforeNow + 1, to: partner }, (n) => this.agreement(at, n)) ||
        hasRival(this.now, { from: lastNow + 1, to: behindNow }, (n) => this.agreement(last, n))
      if (!isDoubtful) for (let n = from; n < to; n++) out.push(pairs[n]!)
    }
    return out
  }

  /** Of the pairs that share a line the one whose surroundings agree best, if it is only one */
  private told(pairs: readonly Pair[]): Pair[] {
    const rivals = new Map<string, number[]>()
    const scores = pairs.map(([at, partner]) => this.agreement(at, partner))
    pairs.forEach(([at, partner], n) => {
      for (const key of [`was ${at}`, `now ${partner}`]) {
        const own = rivals.get(key)
        if (own) own.push(n)
        else rivals.set(key, [n])
      }
    })
    return pairs.filter(([at, partner], n) =>
      [`was ${at}`, `now ${partner}`].every((key) =>
        rivals.get(key)!.every((other) => other === n || scores[other]! < scores[n]!),
      ),
    )
  }

  /** How many other cells of the rows of two equal lines read the same */
  private cellsInCommon(at: number, partner: number): number {
    const { row = [], column } = this.before[at]!
    const other = this.after[partner]!.row ?? []
    return row.filter((cell, n) => cell && n !== column && cell === other[n]).length
  }

  /** A cell of a row in which every other cell is empty or was rewritten: it could be of any row */
  private isLoose(at: number, partner: number): boolean {
    const { text, row = [], column } = this.before[at]!
    const hasMore = text === '' || row.some((cell, n) => cell && n !== column)
    return hasMore && this.cellsInCommon(at, partner) === 0
  }

  /**
   * How much speaks for two equal lines to be the same one. Of the lines around them only the
   * nearest other ones count: a longer stretch on one side says no more than a shorter one.
   */
  private agreement(at: number, partner: number): number {
    const own = this.was[at]!
    const beside = (lines: Int32Array, runs: Runs, from: number, step: 1 | -1) =>
      lines[lines[from + step] === own ? runs[step][from + step]! : from + step]
    const agrees = (step: 1 | -1) => {
      const next = beside(this.was, this.runs, at, step)
      return next !== undefined && next === beside(this.now, this.runsNow, partner, step)
    }
    return IN_ROW * this.cellsInCommon(at, partner) + Number(agrees(1)) + Number(agrees(-1))
  }

  /** Words that each file has once, and not in rows with nothing else in common */
  private isTelling([at, partner]: Pair): boolean {
    const { text, column = 0 } = this.before[at]!
    // the first cell is what a row goes by
    const isSameRow = column === 0 || this.cellsInCommon(at, partner) > 0
    return isSameRow && this.isOnce(this.was[at]!) && HAS_WORD.test(text)
  }

  /**
   * Pairs that stand by themselves between rewritten lines, with next to no text ("0", "-"),
   * count only when as many lines lie between them and the next ones in both files: a person
   * may have typed the same few characters somewhere else.
   */
  private credible(pairs: readonly Pair[]): Pair[] {
    const [end, endNow] = [this.was.length, this.now.length]
    const runs: { from: number; to: number; isSolid: boolean }[] = []
    for (let from = 0, to = 1; from < pairs.length; from = to++) {
      while (isNext(pairs, to)) to++
      const [[at, partner], [last, lastNow]] = [pairs[from]!, pairs[to - 1]!]
      const touches = (at === 0 && partner === 0) || (last === end - 1 && lastNow === endNow - 1)
      let chars = 0
      let isSolid = touches
      for (let n = from; n < to && !isSolid; n++) {
        chars += lengthOf(this.before[pairs[n]![0]]!)
        isSolid = chars >= ENOUGH_CHARS || this.isTelling(pairs[n]!)
      }
      runs.push({ from, to, isSolid })
    }
    const following: Pair[] = []
    let next: Pair = [end, endNow]
    for (let n = runs.length - 1; n >= 0; n--) {
      following[n] = next
      if (runs[n]!.isSolid) next = pairs[runs[n]!.from]!
    }
    const out: Pair[] = []
    runs.forEach(({ from, to, isSolid }, n) => {
      const isSameWay = ([at, partner]: Pair, [other, otherPartner]: Pair) =>
        at - other === partner - otherPartner
      const counts =
        isSolid ||
        isSameWay(pairs[from]!, out.at(-1) ?? [-1, -1]) ||
        isSameWay(pairs[to - 1]!, following[n]!)
      if (counts) for (let k = from; k < to; k++) out.push(pairs[k]!)
    })
    return out
  }
}

/** Pairs in the order of the lines; those that would cross the one before them are left out */
function inOrder(pairs: Pair[]): Pair[] {
  const out: Pair[] = []
  for (const pair of pairs.sort(([a], [b]) => a - b)) {
    if (pair[1] > (out.at(-1)?.[1] ?? -1)) out.push(pair)
  }
  return out
}

/** More lines than this without a partner are not looked through for one that is alike */
const MOST_ALIKE = 400
const ALIKE = 0.3

const twosOf = (text: string): Map<string, number> => {
  const out = new Map<string, number>()
  const solid = text.slice(0, 2000).replace(/\s+/g, '')
  for (let at = 0; at + 1 < Math.max(2, solid.length); at++) {
    const two = solid.slice(at, at + 2)
    out.set(two, (out.get(two) ?? 0) + 1)
  }
  return out
}

/** How much two texts have in common, 0 to 1 */
function likeness(a: string, b: string): number {
  if (a === b) return 1
  const [left, right] = [twosOf(a), twosOf(b)]
  const count = (twos: Map<string, number>) => [...twos.values()].reduce((sum, n) => sum + n, 0)
  let shared = 0
  for (const [two, n] of left) shared += Math.min(n, right.get(two) ?? 0)
  return (2 * shared) / Math.max(1, count(left) + count(right))
}

export function matchLines(before: readonly MatchLine[], after: readonly MatchLine[]): LineMatch {
  const partners = new Int32Array(before.length).fill(-1)
  for (const [at, partner] of new Matching(before, after).pairs()) partners[at] = partner

  /** The lines around `at` that have no partner, and what stands there now */
  const gapAt = (at: number): { was: Range; now: Range } => {
    let [from, to] = [at, at + 1]
    while (from > 0 && partners[from - 1]! < 0) from--
    while (to < before.length && partners[to]! < 0) to++
    const now = {
      from: from > 0 ? partners[from - 1]! + 1 : 0,
      to: to < before.length ? partners[to]! : after.length,
    }
    return { was: { from, to }, now }
  }

  /** The line of a stretch that is most like this one, -1 when none is alike enough */
  const mostLike = (line: MatchLine, lines: readonly MatchLine[], { from, to }: Range) => {
    let [best, most] = [-1, ALIKE]
    for (let n = from; n < to; n++) {
      if (lines[n]!.place !== line.place) continue
      const alike = likeness(line.text, lines[n]!.text)
      if (alike > most) [best, most] = [n, alike]
    }
    return { line: best, alike: most }
  }

  return {
    partner: (at) => partners[at]!,
    successor(at) {
      if (partners[at]! >= 0) return partners[at]!
      const { was, now } = gapAt(at)
      const [rows, columns] = [was.to - was.from, now.to - now.from]
      if (columns === 0 || rows + columns > MOST_ALIKE) return -1
      const line = before[at]!
      const found = mostLike(line, after, now)
      // it may be another line that became this one
      if (found.line >= 0 && mostLike(after[found.line]!, before, was).alike <= found.alike) {
        return found.line
      }
      // one line went between two that stayed, and one is there
      return rows === 1 && columns === 1 && after[now.from]!.place === line.place ? now.from : -1
    },
    isGone(at) {
      if (partners[at]! >= 0) return false
      const { place, text } = before[at]!
      const { from, to } = gapAt(at).now
      // the lines at both ends have other partners, but an equal one could be this one, too
      for (const line of after.slice(Math.max(0, from - 1), to + 1)) {
        if (line.place === place && line.text === text) return false
      }
      return true
    },
  }
}
