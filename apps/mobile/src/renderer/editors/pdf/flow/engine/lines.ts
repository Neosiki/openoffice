/**
 * pdf2docx lines → a text with the place of every line and letter in it.
 *
 * The lines are joined by pdf-structure's own `linesToRuns` (hyphens, Korean
 * words, spaces between scripts), so the flow reads like every other
 * output of the document tree. The analysis keeps no place for a letter, only
 * for whole runs of one style; the letters are found again among the page's
 * characters inside the line's box.
 */
import type { Rect } from '../../../../../../../../packages/pdf2docx/src/geometry'
import type { Line, PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'
import { isCombiningMark } from '../../../../../../../../packages/pdf2docx/src/script'
import {
  linesToRuns,
  runsText,
} from '../../../../../../../../packages/pdf-structure/src/tree/inline'
import type { PageFrame } from '../../../../../../../../packages/pdf-structure/src/writeback/pdfium'
import type { FlowBox, FlowLine, FlowMark, FlowText } from '../types'

/** a line's band around its baseline, in font sizes; drawn letters reaching past it widen it */
const ASCENT = 0.8
const DESCENT = 0.2
/** how far (points) a letter's middle may lie outside its line's box */
const REACH = 1
/** letters of the page a line's text may not name (a list marker, a hyphen) before the next match */
const SKIP = 12
/** share of a line's letters that must be found for the line to have `stops` */
const FOUND = 0.8
/** PDFium's mark for a hyphen at the end of a line */
const HYPHEN_MARKER = 0x02

/** Arabic letters stored by their shape; the analysis folds them back to plain letters */
const SHAPED = /[\uFB50-\uFDFF\uFE70-\uFEFF]/u
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u
const round = (v: number): number => Math.round(v * 100) / 100

export function toUserBox(frame: PageFrame, r: Rect): FlowBox {
  const u = frame.rectToUser(r)
  return [round(u.x0), round(u.y0), round(u.x1), round(u.y1)]
}

/** a character with ink, where it stands in display space */
interface Letter {
  text: string
  left: number
  right: number
  middleX: number
  middleY: number
}

/** The page's letters, to look a line's up in */
export class PageLetters {
  private readonly rows = new Map<number, Letter[]>()
  /** height of a row of the index, points */
  private static readonly ROW = 24

  constructor(chars: readonly PdfChar[]) {
    for (const c of chars) {
      let text = c.code === HYPHEN_MARKER ? '-' : c.text
      if (c.invisible || text.trim() === '' || isCombiningMark(c.code)) continue
      if (c.code <= 0x1f && c.code !== HYPHEN_MARKER) continue
      if (SHAPED.test(text)) text = text.normalize('NFKC').trim()
      const letter: Letter = {
        text,
        // the advance, not the ink: letters of a word then touch
        left: c.looseBox.x0,
        right: Math.max(c.looseBox.x1, c.looseBox.x0),
        middleX: (c.box.x0 + c.box.x1) / 2,
        middleY: (c.box.y0 + c.box.y1) / 2,
      }
      const row = Math.floor(letter.middleY / PageLetters.ROW)
      const list = this.rows.get(row)
      if (list) list.push(letter)
      else this.rows.set(row, [letter])
    }
  }

  /** The letters inside `box`, left to right (as drawn where two stand on one spot) */
  inside(box: Rect): Letter[] {
    const out: Letter[] = []
    const last = Math.floor((box.y1 + REACH) / PageLetters.ROW)
    for (let row = Math.floor((box.y0 - REACH) / PageLetters.ROW); row <= last; row++) {
      for (const l of this.rows.get(row) ?? []) {
        if (l.middleY < box.y0 - REACH || l.middleY > box.y1 + REACH) continue
        if (l.middleX < box.x0 - REACH || l.middleX > box.x1 + REACH) continue
        out.push(l)
      }
    }
    return out.sort((a, b) => a.left - b.left)
  }
}

/** letters one glyph stands for ("ﬁ") share its box: give each its part */
function shareBoxes(found: (Letter | null)[]): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < found.length;) {
    const l = found[i]!
    let n = 1
    while (l && found[i + n] && found[i + n]!.left === l.left && found[i + n]!.right === l.right)
      n++
    for (let k = 0; k < n; k++) {
      if (!l) out.push([NaN, NaN])
      else {
        const w = (l.right - l.left) / n
        out.push([l.left + w * k, l.left + w * (k + 1)])
      }
    }
    i += n
  }
  return out
}

/**
 * Where each unit of `text` begins along the line (and the last one ends),
 * in display space, or null when too few of its letters are where it says.
 */
export function letterStops(text: string, onLine: readonly Letter[]): number[] | null {
  const rtl = RTL.test(text)
  const line = rtl ? [...onLine].reverse() : onLine
  const wanted: { at: number; text: string }[] = []
  for (let i = 0; i < text.length;) {
    const code = text.codePointAt(i)!
    const ch = String.fromCodePoint(code)
    if (ch.trim() !== '' && !isCombiningMark(code)) wanted.push({ at: i, text: ch })
    i += ch.length
  }
  if (wanted.length === 0) return null

  const found: (Letter | null)[] = []
  let from = 0
  wanted.forEach((w, k) => {
    let at = -1
    for (let j = from; j < line.length && j <= from + SKIP; j++) {
      if (line[j]!.text !== w.text) continue
      // passing over several letters: the one after must agree, or a repeated letter misleads
      const next = wanted[k + 1]
      if (j > from + 1 && next && line[j + 1] && line[j + 1]!.text !== next.text) continue
      at = j
      break
    }
    if (at >= 0) from = at + 1
    found.push(at >= 0 ? line[at]! : null)
  })
  if (found.filter(Boolean).length < FOUND * wanted.length) return null

  const spans = shareBoxes(rtl ? [...found].reverse() : found)
  if (rtl) spans.reverse()
  const stops: number[] = new Array<number>(text.length + 1).fill(NaN)
  let end = NaN
  spans.forEach(([left, right], k) => {
    if (Number.isNaN(left)) return
    const { at, text: ch } = wanted[k]!
    stops[at] = rtl ? right : left
    end = rtl ? left : right
    // a space after the letter starts at its far edge
    stops[at + ch.length] = end
  })
  stops[text.length] = end
  // what was not found (and the second half of a surrogate pair) lies between its neighbours
  const known = stops.flatMap((v, i) => (Number.isNaN(v) ? [] : [i]))
  if (known.length < 2) return null
  for (let i = 0, k = 0; i <= text.length; i++) {
    while (k + 1 < known.length && known[k + 1]! <= i) k++
    if (!Number.isNaN(stops[i]!)) continue
    const a = known[k]!
    const b = known[Math.min(k + 1, known.length - 1)]!
    const share = b === a ? 0 : Math.max(0, (i - a) / (b - a))
    stops[i] = stops[a]! + (stops[b]! - stops[a]!) * share
  }
  // letters set over each other (accents, kerning) must not turn the line back
  for (let i = 1; i <= text.length; i++) {
    stops[i] = rtl ? Math.min(stops[i]!, stops[i - 1]!) : Math.max(stops[i]!, stops[i - 1]!)
  }
  return stops
}

/** the line's place for `text` (its part of the joined text) */
function placeLine(line: Line, text: string, start: number, page: LinePlaces): FlowLine {
  const { frame, letters } = page
  const quarter = frame.rotation % 2 === 1
  const stops = letterStops(text, letters.inside(line.box))
  const size = line.spans.reduce((max, s) => Math.max(max, s.fontSize), 0)
  const box: Rect = stops
    ? {
        x0: Math.min(stops[0]!, stops[stops.length - 1]!),
        x1: Math.max(stops[0]!, stops[stops.length - 1]!),
        y0: Math.min(line.box.y0, line.baseline - DESCENT * size),
        y1: Math.max(line.box.y1, line.baseline + ASCENT * size),
      }
    : line.box
  const out: FlowLine = {
    start,
    end: start + text.length,
    box: toUserBox(frame, box),
    axis: quarter ? 'y' : 'x',
  }
  if (stops) {
    out.stops = stops.map((v) => {
      const [x, y] = frame.toUser(v, line.baseline)
      return round(quarter ? y : x)
    })
  }
  return out
}

export interface LinePlaces {
  frame: PageFrame
  letters: PageLetters
  /** printed number of the footnote with this id */
  noteMarker: (id: string) => string | undefined
}

const NO_TARGETS = { pageNumberOf: () => undefined }
const textOf = (lines: Line[]): string => runsText(linesToRuns(lines, NO_TARGETS))

function commonLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  let i = 0
  while (i < n && a[i] === b[i]) i++
  return i
}

/** The lines as one text */
export function flowText(lines: Line[], page: LinePlaces): FlowText {
  // a footnote number taken off the end leaves its space
  const text = textOf(lines).trimEnd()
  const out: FlowText = { text, lines: [] }
  /** after the space between two lines → before it, where the first one ends with a note's number */
  const lineEnds = new Map<number, number>()
  let from = 0
  lines.forEach((line, i) => {
    // up to here the lines read alone; joining the next one only takes back a hyphen
    const to =
      i + 1 === lines.length ? text.length : commonLength(textOf(lines.slice(0, i + 1)), text)
    while (from < to && /\s/u.test(text[from]!)) from++
    if (to > from) out.lines.push(placeLine(line, text.slice(from, to), from, page))
    from = Math.max(from, to)
    if (line.spans.at(-1)?.noteRef !== undefined && text[to] === ' ') lineEnds.set(to + 1, to)
  })

  const marks: FlowMark[] = []
  const notes: { at: number; marker: string }[] = []
  let at = 0
  for (const run of linesToRuns(lines, NO_TARGETS)) {
    if (run.kind === 'footnoteRef') {
      const marker = page.noteMarker(run.id)
      if (marker) notes.push({ at: lineEnds.get(at) ?? at, marker })
    } else if (run.kind === 'text') {
      const end = Math.min(at + run.text.length, text.length)
      if ((run.bold || run.italic) && run.text.trim() !== '') {
        const last = marks[marks.length - 1]
        const same = last?.end === at && last.bold === run.bold && last.italic === run.italic
        if (same) last.end = end
        else {
          marks.push({
            start: at,
            end,
            ...(run.bold ? { bold: true as const } : {}),
            ...(run.italic ? { italic: true as const } : {}),
          })
        }
      }
      at = end
    } else if (run.kind === 'lineBreak') at += 1
  }
  if (marks.length > 0) out.marks = marks
  if (notes.length > 0) out.notes = notes
  return out
}

/** Paragraphs of one table cell as one text, a line break between them */
export function joinTexts(parts: readonly FlowText[]): FlowText {
  const out: FlowText = { text: '', lines: [] }
  const marks: FlowMark[] = []
  const notes: { at: number; marker: string }[] = []
  for (const part of parts) {
    const by = out.text === '' ? 0 : out.text.length + 1
    out.text = out.text === '' ? part.text : `${out.text}\n${part.text}`
    for (const l of part.lines) out.lines.push({ ...l, start: l.start + by, end: l.end + by })
    for (const k of part.marks ?? []) marks.push({ ...k, start: k.start + by, end: k.end + by })
    for (const n of part.notes ?? []) notes.push({ ...n, at: n.at + by })
  }
  if (marks.length > 0) out.marks = marks
  if (notes.length > 0) out.notes = notes
  return out
}
