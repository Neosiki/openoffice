/**
 * Lines that read right to left as a whole: Arabic or Hebrew text with
 * numbers, percentages or Latin words in it.
 *
 * Every such number or word is a step to the left in content order, which the
 * line grouping reads as the start of another line. And the display order of a
 * mixed line can only be undone when its reading direction is known: taken
 * from the leftmost letter, a sentence that ENDS in a Latin word comes out as
 * one that starts with it, and taken from the number of letters, a line that
 * starts with "Q1:" or "Dan:" as one that ends in it.
 */
import bidiFactory, { type Bidi } from 'bidi-js'
import type { Rect } from '../geometry'
import { median, rectCenterX, rectUnion } from '../geometry'
import type { PdfChar } from '../ir'
import { isRtlScript } from '../script'

let bidiSingleton: Bidi | null = null
const getBidi = (): Bidi => (bidiSingleton ??= bidiFactory())

const isBlank = (c: PdfChar): boolean => c.code <= 0x20 || c.text.trim() === ''

interface Letters {
  rtl: number
  ltr: number
}

const isLatin = (c: PdfChar): boolean =>
  !isRtlScript(c.script) && !isBlank(c) && getBidi().getBidiCharTypeName(c.text) === 'L'

function lettersOf(chars: readonly PdfChar[]): Letters {
  const letters = { rtl: 0, ltr: 0 }
  for (const c of chars) {
    if (isRtlScript(c.script)) letters.rtl++
    else if (isLatin(c)) letters.ltr++
  }
  return letters
}

/** lines whose ends are this near to each other (ems) end at the same place */
const FLUSH_TOL_EMS = 0.04

interface Ends {
  x0: number
  x1: number
  tol: number
}

/** where a line starts and stops, blanks aside */
function endsOf(chars: readonly PdfChar[]): Ends | null {
  const ends = { x0: Infinity, x1: -Infinity, tol: 0 }
  for (const c of chars) {
    if (isBlank(c)) continue
    ends.x0 = Math.min(ends.x0, c.looseBox.x0)
    ends.x1 = Math.max(ends.x1, c.looseBox.x1)
    ends.tol = Math.max(ends.tol, FLUSH_TOL_EMS * c.fontSize)
  }
  return ends.x0 <= ends.x1 ? ends : null
}

/** the letter furthest left is not a right-to-left one */
function startsLatin(chars: readonly PdfChar[]): boolean {
  let first: PdfChar | undefined
  for (const c of chars) {
    if (!isRtlScript(c.script) && !isLatin(c)) continue
    if (!first || rectCenterX(c.looseBox) < rectCenterX(first.looseBox)) first = c
  }
  return first !== undefined && !isRtlScript(first.script)
}

/**
 * Whether lines read right to left, given the text they stand in: a line with
 * more right-to-left letters than others does, and in such text so does a line
 * that is mostly a foreign name. Null when nothing there is right-to-left.
 *
 * With a foreign word at its left end a line looks the same whether it starts
 * there ("Q1: …", "Dan: …") or stops there. Its place tells: lines that read
 * from the left begin under each other, and the others at their right ends.
 */
export function rtlBaseTest(
  context: ReadonlyArray<readonly PdfChar[]>,
): ((chars: readonly PdfChar[]) => boolean) | null {
  if (!context.some((chars) => chars.some((c) => isRtlScript(c.script)))) return null
  const all = { rtl: 0, ltr: 0 }
  for (const chars of context) {
    const { rtl, ltr } = lettersOf(chars)
    all.rtl += rtl
    all.ltr += ltr
  }
  const ends = context.map(endsOf).filter((e): e is Ends => e !== null)
  /** how many more lines share its right end than its left one */
  const flushRight = (chars: readonly PdfChar[]): number => {
    const own = endsOf(chars)
    if (!own) return 0
    const near = (side: 'x0' | 'x1'): number =>
      ends.filter((e) => Math.abs(e[side] - own[side]) <= own.tol).length
    return near('x1') - near('x0')
  }
  return (chars) => {
    const { rtl, ltr } = lettersOf(chars)
    if (rtl === 0) return false
    const told = chars.reduce((n, c) => n + (c.readsRtl === undefined ? 0 : c.readsRtl ? 1 : -1), 0)
    if (told !== 0) return told > 0
    const most = all.rtl > all.ltr
    if (startsLatin(chars)) return (flushRight(chars) || (most ? 1 : -1)) > 0
    return rtl > ltr || most
  }
}

/** same baseline, as a share of the font size (the line grouping's own tolerance) */
const BASELINE_TOL_RATIO = 0.45
/** letters further apart than this (ems) can stand in two cells or columns … */
const APART_EMS = 1
/** … and in lines set to one width, whose words are spread, than this */
const APART_JUSTIFIED_EMS = 2

/** what stands together on one baseline, over a page */
function stretchesOf(chars: readonly PdfChar[]): PdfChar[][] {
  const rows: PdfChar[][] = []
  for (const c of [...chars].sort((a, b) => b.originY - a.originY)) {
    if (isBlank(c)) continue
    const first = rows.at(-1)?.[0]
    if (first && first.originY - c.originY <= BASELINE_TOL_RATIO * first.fontSize) {
      rows.at(-1)!.push(c)
    } else rows.push([c])
  }
  const ends = rows.map((row) => endsOf(row)!)
  return rows.flatMap((row, i) => {
    const { x0, x1, tol } = ends[i]!
    const isJustified = ends.some(
      (e, j) => j !== i && Math.abs(e.x0 - x0) <= tol && Math.abs(e.x1 - x1) <= tol,
    )
    const out: PdfChar[][] = []
    let reach = -Infinity
    for (const c of row.sort((a, b) => a.looseBox.x0 - b.looseBox.x0)) {
      const apart = (isJustified ? APART_JUSTIFIED_EMS : APART_EMS) * c.fontSize
      if (c.looseBox.x0 - reach > apart) out.push([])
      out.at(-1)!.push(c)
      reach = Math.max(reach, c.looseBox.x1)
    }
    return out
  })
}

/**
 * Notes on the letters of a page's mixed lines from which side they are read,
 * in place. The analysis takes the page apart, down to a table cell with one
 * line in it, and there is no telling any more where other lines begin.
 */
export function markReadingSides(chars: readonly PdfChar[]): void {
  if (!chars.some((c) => isRtlScript(c.script))) return
  const stretches = stretchesOf(chars)
  const readsRtl = rtlBaseTest(stretches)!
  for (const stretch of stretches) {
    const { rtl, ltr } = lettersOf(stretch)
    if (rtl === 0 || ltr === 0) continue
    const is = readsRtl(stretch)
    for (const c of stretch) c.readsRtl = is
  }
}

interface LinePiece {
  chars: PdfChar[]
  baseline: number
  box: Rect
  endsWithHyphen: boolean
}

/** a piece may reach this far (ems) into the one it continues: overhanging glyphs */
const OVERLAP_MAX_EMS = 0.5

/** `next` goes on where `line` stopped, to its left on the same baseline */
function continuesLeft(line: LinePiece, next: LinePiece): boolean {
  const size = Math.max(line.chars.at(-1)!.fontSize, next.chars[0]!.fontSize, 1)
  return (
    Math.abs(line.baseline - next.baseline) <= BASELINE_TOL_RATIO * size &&
    next.box.x1 <= line.box.x0 + OVERLAP_MAX_EMS * size
  )
}

/**
 * Put right-to-left lines back together that were cut wherever the content
 * steps left over a number or a Latin word. As with left-to-right lines, the
 * width of the gap does not matter here: wide ones are judged later.
 */
export function joinRtlPieces<T extends LinePiece>(lines: readonly T[]): T[] {
  if (!lines.some((line) => line.chars.some((c) => isRtlScript(c.script)))) return [...lines]
  const rows: { whole: T; pieces: T[] }[] = []
  for (let i = 0; i < lines.length;) {
    let whole = lines[i]!
    let end = i + 1
    for (; end < lines.length && continuesLeft(whole, lines[end]!); end++) {
      const next = lines[end]!
      const chars = [...whole.chars, ...next.chars]
      whole = {
        ...whole,
        chars,
        baseline: median(chars.filter((c) => !isBlank(c)).map((c) => c.originY)),
        box: rectUnion(whole.box, next.box),
        endsWithHyphen: next.endsWithHyphen,
      }
    }
    rows.push({ whole, pieces: lines.slice(i, end) })
    i = end
  }
  const readsRtl = rtlBaseTest(rows.map(({ whole }) => whole.chars))!
  return rows.flatMap(({ whole, pieces }) =>
    pieces.length > 1 && readsRtl(whole.chars) ? [whole] : pieces,
  )
}

/** how to read a right-to-left line */
export interface RtlReading {
  /** the PDF maps a bracket to the shape it draws, not to the character typed */
  drawnBrackets: boolean
}

const mirrored = (text: string): string =>
  text.length === 1 ? (getBidi().getMirroredCharacter(text) ?? text) : text

/** 'R' or 'L' for letters, '' for everything else */
const strongSides = (visual: readonly PdfChar[]): string[] =>
  visual.map((c) => {
    if (isRtlScript(c.script)) return 'R'
    return !isBlank(c) && getBidi().getBidiCharTypeName(c.text) === 'L' ? 'L' : ''
  })

/**
 * The characters the PDF maps its glyphs to. PDFium swaps the two sides of a
 * mirrored character ("(" for ")") where it reads right to left, which is
 * wherever the last letter before it was right-to-left, so the closing
 * bracket after a Latin word arrives unswapped. Undone here by the same rule
 * (CPDF_TextPage::CloseTempLine).
 */
function mappedTexts(visual: readonly PdfChar[], sides: readonly string[]): string[] {
  // PDFium goes through the line from the right when at least half of its
  // letter runs are right-to-left
  const runs = (side: string): number =>
    sides.filter((s, i) => s === side && sides[i - 1] !== side).length
  const fromRight = runs('R') >= runs('L')
  const texts = visual.map((c) => c.text)
  let last = fromRight ? 'R' : 'L'
  for (let k = 0; k < visual.length; k++) {
    const i = fromRight ? visual.length - 1 - k : k
    if (sides[i]) last = sides[i]!
    else if (last === 'R') texts[i] = mirrored(texts[i]!)
  }
  return texts
}

const OPENING = '([{<«‹'

/**
 * The shapes a line draws, left to right. Some PDFs map a bracket to the
 * character typed, which right-to-left text draws the other way round, and
 * some to the shape. A pair needs no telling: its left one opens. `vote` is
 * above 0 when the pairs around right-to-left text were mapped to their
 * shapes and below 0 when they were mapped as typed.
 */
function drawnShapes(
  visual: readonly PdfChar[],
  drawnBrackets: boolean,
): { shapes: string[]; vote: number } {
  const sides = strongSides(visual)
  const shapes = mappedTexts(visual, sides)
  const letterLeft: string[] = []
  sides.forEach((side, i) => letterLeft.push(side || (letterLeft[i - 1] ?? '')))
  let letterRight = ''
  /** between two Latin letters: drawn as typed */
  const inLatin = sides.map(() => false)
  for (let i = sides.length - 1; i >= 0; i--) {
    letterRight = sides[i] || letterRight
    inLatin[i] = letterLeft[i] === 'L' && letterRight === 'L'
  }

  let vote = 0
  const open: number[] = []
  for (const [i, text] of shapes.entries()) {
    const other = mirrored(text)
    if (other === text) continue
    const start = open.at(-1)
    if (start !== undefined && shapes[start] === other && !(inLatin[i] && OPENING.includes(text))) {
      open.pop()
      if (OPENING.includes(text)) {
        shapes[start] = text
        shapes[i] = other
        vote--
      } else if (!inLatin[start] && !inLatin[i]) vote++
    } else open.push(i)
  }
  // one side only (the other is on the next line): as the rest of the text has it
  for (const i of open) if (!drawnBrackets && !inLatin[i]) shapes[i] = mirrored(shapes[i]!)
  return { shapes, vote }
}

/** see drawnShapes; `chars` in any order */
export const bracketVote = (chars: readonly PdfChar[]): number =>
  drawnShapes(
    [...chars].sort((a, b) => rectCenterX(a.looseBox) - rectCenterX(b.looseBox)),
    false,
  ).vote

/**
 * A Latin letter with what belongs to it on its right: "Windows 11", "file_01",
 * "World Health Organization (WHO)", "Smith, 2019". Any sign can stand between
 * the two, but a comma or a full stop that stands off the word and touches the
 * number ("Smith ,2019") closes the number, which came first ("2019, Smith").
 */
const LATIN_AND_ITS_OWN =
  /L(?:[^ RLN()]*(?: +(?:[^ RLN()]+ +)?[^ RLN(),.;:!?]*)?(?:N+%?|\([^R()]*\)))+/g

/**
 * A unit at the left of a number, where a right-to-left line shows it when it
 * was typed behind the number: "GB 25" for "25 GB"
 */
const UNIT_AND_NUMBER =
  /^(?:[kKMGT]B|[kcmnµμ]?m[²³]?|km\/h|[kmµμ]?g|m?[lL]|[KMG]bps|kWh?|[kMG]?Hz|USD|EUR|GBP|ILS|[AP]M|[CF]°) +\d[\d.,×-]*$/

/**
 * Logical order of a line that reads right to left, from its chars in display
 * order (word gaps already present as spaces).
 *
 * The bidi rules look at what comes BEFORE a number, so they run over the line
 * read from the right, where a number still follows the word it follows in the
 * text. Only the insides of left-to-right runs are backwards then, and those
 * are the runs the rules find. A number right of a Latin word, on the other
 * hand, belongs to it ("Windows 11"), although the reversed line shows it first.
 */
export function logicalFromRight(visual: readonly PdfChar[], reading: RtlReading): PdfChar[] {
  const bidi = getBidi()
  const { shapes } = drawnShapes(visual, reading.drawnBrackets)

  /**
   * one code unit per char, so that positions in the string are chars;
   * brackets turned, so that they still pair up in the reversed line
   */
  const units = shapes.map((text) =>
    text.codePointAt(0)! > 0xffff ? '\ufffc' : mirrored(text)[0]!,
  )
  const kinds = units.map((unit, i) => {
    if (isBlank(visual[i]!)) return ' '
    if (isRtlScript(visual[i]!.script)) return 'R'
    if (mirrored(unit) !== unit && !'<>'.includes(unit))
      return OPENING.includes(shapes[i]!) ? '(' : ')'
    const type = bidi.getBidiCharTypeName(unit)
    return type === 'L' ? 'L' : type === 'EN' ? 'N' : unit
  })
  const line = kinds.join('')
  for (const { 0: found, index } of line.matchAll(LATIN_AND_ITS_OWN)) {
    // where the word begins whose last letter was found
    const start = line.slice(0, index).search(/[^ R(),.;:!?]*$/)
    const isAlone = !/[LN][^R]*$/.test(line.slice(0, start))
    const phrase = shapes.slice(start, index + found.length).join('')
    if (isAlone && UNIT_AND_NUMBER.test(phrase)) continue
    for (let i = index; i < index + found.length; i++) if (kinds[i] !== ' ') units[i] = 'a'
  }

  const n = visual.length
  const text = [...units].reverse().join('')
  const levels = bidi.getEmbeddingLevels(text, 'rtl')
  const order = bidi.getReorderedIndices(text, levels).reverse()

  const out: PdfChar[] = []
  /** the right-to-left script of the line, for signs that would join a Latin run */
  const script = visual.find((c) => isRtlScript(c.script))!.script
  let afterLatin = false
  for (const at of order) {
    const i = n - 1 - at
    const c = visual[i]!
    const odd = (levels.levels[at]! & 1) === 1
    const type = bidi.getBidiCharTypeName(units[i]!)
    if (isRtlScript(c.script)) afterLatin = false
    else if (type === 'L') afterLatin = true
    const logical = odd ? mirrored(shapes[i]!) : shapes[i]!
    // a sign the line shows right-to-left must not end up in the Latin run
    // before it: a word processor lays a run out in the run's own direction
    const own = odd && afterLatin && !isBlank(c) && c.script === 'common'
    out.push(logical === c.text && !own ? c : { ...c, text: logical, ...(own ? { script } : {}) })
    if (own) afterLatin = false
  }
  return out
}
