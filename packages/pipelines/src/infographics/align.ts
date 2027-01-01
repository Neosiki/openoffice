/**
 * Which text of a document as it stood when a conversation started still
 * stands in the document now, in the same order: only that text may back a
 * value. Format-neutral: an editor turns its document into a list of text
 * pieces (text runs of a page, paragraphs of a slide) and gets back the
 * passages a quote may come from.
 */

/** Stands where withheld content was: no evidence can be quoted across it. */
export const WITHHELD_MARK = '\uFFFC'

export interface InfographicAlignLimits {
  /** Edits (items left out or added) past which two lists are not aligned; the trace grows with their square. */
  edits: number
  /** Comparison steps past which the alignment gives up the same way. */
  steps: number
}

/** The limits past which two documents count as too far apart to align. */
export const INFOGRAPHIC_ALIGN_LIMITS: Readonly<InfographicAlignLimits> = Object.freeze({
  edits: 2000,
  steps: 20_000_000,
})

/**
 * A longest common subsequence of `a` and `b` (Myers): for each item of `a`,
 * the index of the item of `b` it is matched with, or -1. Matched items keep
 * their order in both lists, so a moved or copied item matches at most once.
 * Null when the lists differ by more edits or need more steps than allowed;
 * the caller then trusts nothing.
 */
export function alignSequences(
  a: readonly number[],
  b: readonly number[],
  limits: InfographicAlignLimits = INFOGRAPHIC_ALIGN_LIMITS,
): Int32Array | null {
  const match = new Int32Array(a.length).fill(-1)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) {
    match[head] = head
    head++
  }
  let endA = a.length
  let endB = b.length
  while (endA > head && endB > head && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
    match[endA] = endB
  }
  const n = endA - head
  const m = endB - head
  if (n === 0 || m === 0) return match

  const limit = Math.min(limits.edits, n + m)
  const off = limit + 1
  // furthest x reached on each diagonal k = x - y, at v[off + k]
  const v = new Int32Array(2 * limit + 3)
  // trace[d][k + d]: v after d edits, for the walk back
  const trace: Int32Array[] = []
  let steps = 0
  let edits = -1
  search: for (let d = 0; d <= limit; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!)
          ? v[off + k + 1]!
          : v[off + k - 1]! + 1
      let y = x - k
      steps++
      while (x < n && y < m && a[head + x] === b[head + y]) {
        x++
        y++
        steps++
      }
      v[off + k] = x
      if (x >= n && y >= m) {
        edits = d
        break search
      }
    }
    if (steps > limits.steps) return null
    trace.push(v.slice(off - d, off + d + 1))
  }
  if (edits < 0) return null

  let x = n
  let y = m
  for (let d = edits; d > 0; d--) {
    const prev = trace[d - 1]!
    const at = (k: number) => prev[k + d - 1]!
    const k = x - y
    const fromK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const fromX = at(fromK)
    const fromY = fromX - fromK
    while (x > fromX && y > fromY) {
      x--
      y--
      match[head + x] = head + y
    }
    x = fromX
    y = fromY
  }
  while (x > 0 && y > 0) {
    x--
    y--
    match[head + x] = head + y
  }
  return match
}

/** A wall between two parts of a document; walls match each other but join nothing. */
const WALL: unique symbol = Symbol('wall')
type Key = string | null | typeof WALL

/** For each item of `start`, the index of the item of `now` it stays as, or -1. */
function matchKeys(
  start: readonly Key[],
  now: readonly Key[],
  limits: InfographicAlignLimits,
): Int32Array | null {
  const ids = new Map<string, number>()
  let unique = -2
  const idsOf = (list: readonly Key[]) =>
    list.map((key) => {
      if (key === WALL) return -1
      if (key === null) return unique--
      let id = ids.get(key)
      if (id === undefined) ids.set(key, (id = ids.size))
      return id
    })
  return alignSequences(idsOf(start), idsOf(now), limits)
}

export interface EvidencePieceAlignment {
  /** For each piece of the start list, whether it still stands in the list now. */
  kept: boolean[]
  /**
   * For each piece of the start list, whether the piece before it was kept
   * and this one does not follow it now (it was cut, or something now stands
   * between them): no quote may span the two.
   */
  breakBefore: boolean[]
}

/**
 * Aligns the pieces of a document at the start of a conversation with its
 * pieces now. A piece is its text, compared as given, or null for a
 * withheld piece, which never matches anything (not even another withheld
 * piece). Null when the lists are too far apart to align (see
 * `alignSequences`); the caller then trusts nothing.
 */
export function alignEvidencePieces(
  start: readonly (string | null)[],
  now: readonly (string | null)[],
  limits: InfographicAlignLimits = INFOGRAPHIC_ALIGN_LIMITS,
): EvidencePieceAlignment | null {
  const match = matchKeys(start, now, limits)
  if (!match) return null
  const kept = start.map((_, i) => match[i]! >= 0)
  const breakBefore = start.map(
    (_, i) => i > 0 && match[i - 1]! >= 0 && match[i]! !== match[i - 1]! + 1,
  )
  return { kept, breakBefore }
}

const pieceKey = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * The passages of a document's starting text that may back a value now.
 *
 * Both documents are lists of parts (slides, pages) with walls between them,
 * each part a list of pieces in reading order (paragraphs, text runs). A
 * piece is its text, or null where content is withheld. Pieces are compared
 * with whitespace runs collapsed; empty ones are skipped. A withheld mark
 * (`WITHHELD_MARK`) inside a piece stays in the passage, so no quote can be
 * found across it.
 *
 * A piece of `start` backs something only while `now` still holds it in the
 * same order. Its passage ends at a wall, at a withheld or vanished piece,
 * and wherever the next kept piece no longer follows it in `now` (text was
 * put between them, or a wall). Pieces of one passage are joined by a space.
 * So text written, changed, moved or copied since the start backs nothing.
 *
 * Null when the documents are too far apart to align; then nothing backs
 * anything. An empty list when nothing survives.
 */
export function survivingEvidence(
  start: readonly (readonly (string | null)[])[],
  now: readonly (readonly (string | null)[])[],
  limits: InfographicAlignLimits = INFOGRAPHIC_ALIGN_LIMITS,
): string[] | null {
  const flatten = (parts: readonly (readonly (string | null)[])[]): Key[] => {
    const out: Key[] = []
    parts.forEach((part, i) => {
      if (i > 0) out.push(WALL)
      for (const piece of part) {
        if (piece === null) out.push(null)
        else {
          const key = pieceKey(piece)
          if (key) out.push(key)
        }
      }
    })
    return out
  }
  const before = flatten(start)
  const match = matchKeys(before, flatten(now), limits)
  if (!match) return null
  const passages: string[] = []
  let current: string[] = []
  const close = () => {
    if (current.length > 0) passages.push(current.join(' '))
    current = []
  }
  before.forEach((key, i) => {
    if (key === WALL || key === null || match[i]! < 0) return close()
    if (current.length > 0 && match[i]! !== match[i - 1]! + 1) close()
    current.push(key)
  })
  close()
  return passages
}
