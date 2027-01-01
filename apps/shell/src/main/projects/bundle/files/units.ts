/**
 * The units a reader gives out, with the pieces of the file their text is made of, and
 * how a new text is put back into those pieces.
 */
import type { TextEdit, TextUnit } from './types'
import { readChars, type CharChange, type CharStyle, type ElementHandler } from './xml-text'

/** Characters of a unit: where they are written in a part, and what they read as */
export interface Piece {
  part: string
  start: number
  end: number
  text: string
  style?: CharStyle
  /** the element loses a space at this edge of its text (no `xml:space="preserve"`) */
  bareStart?: boolean
  bareEnd?: boolean
  /** a number of the file's own stands right before it (a font size): a digit would add to that */
  afterDigit?: boolean
}

/**
 * A piece, or a character that is an element of its own (a tab, a line break) and never
 * changes. `nameOf`: it is the name a table cell has as a field, and this is the cell.
 */
export type Run = Piece | { fixed: string; nameOf?: Span }

export interface Span {
  part: string
  start: number
  end: number
}

/** A unit and what stands behind it in the file */
export interface UnitSource {
  unit: TextUnit
  runs: Run[]
  /** the same text written again elsewhere (the older picture of a text box), changed with it */
  copies: Run[][]
  /** what goes when the text changes: the line positions Hangul stored for it */
  stale: Span[]
}

const isEdgeSpace = (char: string | undefined) =>
  char === ' ' || char === '\n' || char === '\t' || char === '\r'

/** The pieces without the spaces their element drops at its two edges, marked as having none to spare */
function withoutEdgeSpaces(xml: string, pieces: Piece[]): Piece[] {
  const kept = [...pieces]
  const narrow = (at: number, move: (piece: Piece) => void) => {
    for (;;) {
      const piece = kept.at(at)
      if (!piece) return
      const narrowed = { ...piece, ...(at === 0 ? { bareStart: true } : { bareEnd: true }) }
      move(narrowed)
      if (narrowed.start < narrowed.end) {
        narrowed.text = readChars(xml.slice(narrowed.start, narrowed.end), piece.style)
        kept.splice(at, 1, narrowed)
        return
      }
      kept.splice(at, 1)
    }
  }
  narrow(0, (piece) => {
    while (piece.start < piece.end && isEdgeSpace(xml[piece.start])) piece.start++
  })
  narrow(-1, (piece) => {
    while (piece.end > piece.start && isEdgeSpace(xml[piece.end - 1])) piece.end--
  })
  return kept
}

/** The characters of the elements a reader asks for, as pieces of the part */
export class Characters {
  private take: ((piece: Piece) => void) | null = null

  constructor(
    private readonly part: string,
    private readonly xml: string,
    private readonly style?: CharStyle,
  ) {}

  /** the `text` of the handlers the part is scanned with */
  readonly text = (start: number, end: number, cdata: boolean): void => {
    if (!this.take) return
    const style = cdata ? 'cdata' : this.style
    const text = readChars(this.xml.slice(start, end), style)
    this.take({ part: this.part, start, end, text, ...(style && { style }) })
  }

  /** An element with other elements between its characters: each piece as soon as it is read */
  flow(take: (piece: Piece) => void): ElementHandler {
    return { open: () => (this.take = take), close: () => (this.take = null) }
  }

  /** An element that holds characters; `trims`: it drops spaces at its edges unless told not to */
  element(done: (pieces: Piece[]) => void, trims = false): ElementHandler {
    let pieces: Piece[] = []
    let keepsSpace = true
    const take = (piece: Piece) => pieces.push(piece)
    return {
      open: (tag) => {
        pieces = []
        keepsSpace = !trims || tag.keepsSpace
        this.take = take
      },
      close: () => {
        this.take = null
        done(keepsSpace ? pieces : withoutEdgeSpaces(this.xml, pieces))
      },
    }
  }
}

const isFixed = (run: Run): run is Exclude<Run, Piece> => 'fixed' in run

export const textOf = (runs: readonly Run[]): string =>
  runs.map((run) => (isFixed(run) ? run.fixed : run.text)).join('')

/** The part of a piece that an edit covers, in the piece's own positions */
interface Portion {
  piece: Piece
  from: number
  to: number
}

type Changes = { piece: Piece; change: CharChange }[]

const HALF_PAIR = /^[\udc00-\udfff]|[\ud800-\udbff]$/

/** The change without what both texts share at their ends */
function trimmed(piece: Piece, from: number, was: string, now: string): Changes {
  let head = 0
  while (head < was.length && head < now.length && was[head] === now[head]) head++
  let tail = 0
  while (
    tail < was.length - head &&
    tail < now.length - head &&
    was.at(-1 - tail) === now.at(-1 - tail)
  ) {
    tail++
  }
  if (head === was.length && head === now.length) return []
  const to = from + was.length - tail
  return [{ piece, change: { from: from + head, to, text: now.slice(head, now.length - tail) } }]
}

const wasOf = ({ piece, from, to }: Portion) => piece.text.slice(from, to)

/** The whole new text in the first piece, nothing in the others */
function inFirst(portions: readonly Portion[], now: string): Changes {
  return portions.flatMap((portion, n) =>
    trimmed(portion.piece, portion.from, wasOf(portion), n === 0 ? now : ''),
  )
}

/** The portions that hold the characters `from`..`to` of what the portions read as together */
function narrowed(portions: readonly Portion[], from: number, to: number): Portion[] {
  const out: Portion[] = []
  let at = 0
  for (const { piece, from: start, to: end } of portions) {
    const first = Math.max(from, at)
    const last = Math.min(to, at + end - start)
    // an empty range stands at the end of the piece before it, as typed characters do
    if (first < last || (from === to && first === last && out.length === 0)) {
      out.push({ piece, from: start + first - at, to: start + last - at })
    }
    at += end - start
  }
  return out
}

/** A changed stretch of text: each half into its own piece when the length is the same */
function stretch(portions: readonly Portion[], was: string, now: string): Changes {
  if (was.length === now.length) {
    const slices: string[] = []
    let at = 0
    for (const { from, to } of portions) slices.push(now.slice(at, (at += to - from)))
    if (!slices.some((slice) => HALF_PAIR.test(slice))) {
      return portions.flatMap((portion, n) =>
        trimmed(portion.piece, portion.from, wasOf(portion), slices[n]!),
      )
    }
  }
  let head = 0
  while (head < was.length && head < now.length && was[head] === now[head]) head++
  let tail = 0
  while (
    tail < was.length - head &&
    tail < now.length - head &&
    was.at(-1 - tail) === now.at(-1 - tail)
  ) {
    tail++
  }
  return inFirst(narrowed(portions, head, was.length - tail), now.slice(head, now.length - tail))
}

const NUMBERS = /\d+(?:,\d{3})*|\D+/g
const isNumber = (token: string) => /^\d/.test(token)

/** Number by number and word by word, so that each keeps its look; null when they do not match up */
function byParts(portions: readonly Portion[], was: string, now: string): Changes | null {
  const before = was.match(NUMBERS) ?? []
  const after = now.match(NUMBERS) ?? []
  if (before.length !== after.length) return null
  if (before.some((token, n) => isNumber(token) !== isNumber(after[n]!))) return null
  const out: Changes = []
  let at = 0
  before.forEach((token, n) => {
    if (token !== after[n]) {
      out.push(...stretch(narrowed(portions, at, at + token.length), token, after[n]!))
    }
    at += token.length
  })
  return out
}

function changed(piece: Piece, changes: Changes): string {
  let text = ''
  let at = 0
  for (const { piece: of, change } of changes) {
    if (of !== piece) continue
    text += piece.text.slice(at, change.from) + change.text
    at = change.to
  }
  return text + piece.text.slice(at)
}

/** Whether a piece whose element does not keep them would begin or end with a space */
const losesSpace = (piece: Piece, changes: Changes): boolean => {
  if (!piece.bareStart && !piece.bareEnd) return false
  const text = changed(piece, changes)
  return Boolean((piece.bareStart && /^\s/.test(text)) || (piece.bareEnd && /\s$/.test(text)))
}

function fill(portions: readonly Portion[], was: string, now: string): Changes {
  for (const changes of [
    byParts(portions, was, now),
    stretch(portions, was, now),
    inFirst(portions, now),
  ]) {
    if (changes && !portions.some(({ piece }) => losesSpace(piece, changes))) return changes
  }
  throw new Error('a space at the edge of the new text would be lost')
}

const SPACES = /\s+/g

/**
 * The new text cut at the fixed characters inside the old one. They stay where they are,
 * so a space of the new text gives way to the tab or line break that stood there. When
 * the new text has no place for them, all of it comes before the first.
 */
function cutAtFixed(was: string, fixedAt: readonly number[], now: string): string[] {
  const cut = (text: string): string[] | null => {
    const out: string[] = []
    let from = 0
    for (const at of fixedAt) {
      const nth = was.slice(0, at).split(was[at]!).length - 1
      let found = -1
      for (let n = 0; n <= nth; n++) {
        found = text.indexOf(was[at]!, found + 1)
        if (found < 0) return null
      }
      if (found < from) return null
      out.push(text.slice(from, found))
      from = found + 1
    }
    return [...out, text.slice(from)]
  }
  const exact = cut(now)
  if (exact) return exact
  const spaces = was.match(SPACES) ?? []
  if (spaces.length === (now.match(SPACES) ?? []).length) {
    let n = 0
    const respaced = cut(now.replace(SPACES, () => spaces[n++]!))
    if (respaced) return respaced
  }
  return [now, ...fixedAt.map(() => '')]
}

function placeOne(runs: readonly Run[], starts: readonly number[], edit: Omit<TextEdit, 'unitId'>) {
  const { start, end, text } = edit
  const stretches: { portions: Portion[]; was: string }[] = [{ portions: [], was: '' }]
  const fixedAt: number[] = []
  let was = ''
  let n = firstRunAt(starts, start)
  for (; n < runs.length && starts[n]! <= end; n++) {
    const run = runs[n]!
    const from = Math.max(start, starts[n]!) - starts[n]!
    const to = Math.min(end, starts[n + 1]!) - starts[n]!
    if (isFixed(run)) {
      if (from >= to) continue
      fixedAt.push(was.length)
      was += run.fixed
      stretches.push({ portions: [], was: '' })
      continue
    }
    const current = stretches.at(-1)!
    if (from < to || (start === end && current.portions.length === 0)) {
      current.portions.push({ piece: run, from, to })
      current.was += run.text.slice(from, to)
      was += run.text.slice(from, to)
    }
  }
  const texts = fixedAt.length > 0 ? cutAtFixed(was, fixedAt, text) : [text]
  // the first stretch that can hold characters takes those of one that cannot
  const holder = stretches.findIndex(({ portions }) => portions.length > 0)
  if (holder < 0) throw new Error('no text to change here')
  stretches.forEach(({ portions }, k) => {
    if (portions.length > 0 || k === holder || !texts[k]) return
    texts[holder] = k < holder ? texts[k] + texts[holder]! : texts[holder] + texts[k]!
    texts[k] = ''
  })
  return stretches.flatMap(({ portions, was: old }, k) =>
    portions.length > 0 ? fill(portions, old, texts[k]!) : [],
  )
}

/** The last run that begins at or before a position, so that an insertion goes to its end */
function firstRunAt(starts: readonly number[], position: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (starts[middle + 1]! >= position) high = middle
    else low = middle + 1
  }
  return low
}

/**
 * What each piece has to change so that the runs read as the edited text. A value split
 * over runs keeps the look of each: numbers change where they stand, and when the parts
 * of the old and the new text do not match up, only the middle that differs is written,
 * into the first of its runs. Throws for edits that overlap or lie outside the text.
 */
export function placeEdits(
  runs: readonly Run[],
  edits: readonly Omit<TextEdit, 'unitId'>[],
): Map<Piece, CharChange[]> {
  const starts = [0]
  for (const run of runs) {
    starts.push(starts.at(-1)! + (isFixed(run) ? run.fixed : run.text).length)
  }
  const out = new Map<Piece, CharChange[]>()
  let last = 0
  let lastWasEmpty = false
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const { start, end } = edit
    if (start > end || start < 0 || end > starts.at(-1)!)
      throw new Error('an edit outside the text')
    if (start < last || (start === last && start === end && lastWasEmpty)) {
      throw new Error('edits that overlap')
    }
    for (const { piece, change } of placeOne(runs, starts, edit)) {
      if (piece.afterDigit && change.from === 0) {
        if (/^\d/.test(change.text || piece.text.slice(change.to))) change.text = ` ${change.text}`
      }
      const changes = out.get(piece)
      if (changes) changes.push(change)
      else out.set(piece, [change])
    }
    last = end
    lastWasEmpty = start === end
  }
  return out
}
