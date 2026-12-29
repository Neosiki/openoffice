/**
 * Lists whose bullets are drawn, not written, the way browsers print them:
 * the text layer holds the words only, so the entries used to come out as the
 * lines of one paragraph. Small filled or hollow shapes standing before the
 * lines turn them into list items (Word output only, `AnalyzeOptions.wordMarks`:
 * the other outputs and the document tree keep the paragraph).
 *
 * As in lists.ts the bias is to miss rather than to misfire: one dot alone is
 * no list, and neither are check boxes, dotted rules and chart markers.
 */
import type { Rect } from '../geometry'
import { bboxOfPoints, maxOf, median, rectCenterX, rectCenterY, rectUnionAll } from '../geometry'
import type { Line, RawPath, RawSubpath, TextBlock } from '../ir'
import { firstWordWidthPt } from './blocks'
import { detectListBlocks, parseListMarker, type ListSeq } from './lists'
import { isNearWhite, rectOfSubpath } from './shapes'
import { isEastAsianScript, scriptOf } from '../script'

/** a bullet against the letters beside it, in their font size: its width … */
const SIZE_EMS = [0.12, 0.65] as const
/** … the gap to the line … */
const GAP_EMS = [0.15, 2.8] as const
/** … and its middle above the baseline */
const HEIGHT_EMS = [0.05, 0.65] as const
/** drawn size in points, whatever stands beside it */
const MIN_PT = 1
const MAX_PT = 12
/** width and height of a bullet differ by at most this share */
const MAX_SKEW = 0.35
/** a round outline fills this much of its box; letters drawn as outlines do not */
const ROUND_MIN_COVER = 0.7
const ROUND_MAX_POINTS = 100
/** a polygon with this many corners stands for a circle */
const POLYGON_ROUND_POINTS = 8
/** translucent paint is decoration */
const MIN_ALPHA = 128
/** more small shapes than this on one page are a drawing */
const MAX_DOTS = 400
/** bullets of one level stand under each other, to this many points … */
const SAME_COLUMN_PT = 1.5
/** … and are of one size, to this share */
const SAME_SIZE = 0.3
/** neighbours nearer than this many times their size are a dotted rule */
const DOTTED_RULE_PITCH = 2.5
/** a deeper level is indented by at least this much */
const DEEPER_PT = 4
/** … or, where a written marker's place is only estimated, by this many ems */
const DEEPER_EMS = 0.6
/** the deepest level the numbering part is used for (0-based) */
const MAX_LEVEL = 2
/** a line starting this far outside the bullet is not part of its entry */
const OUTSIDE_EMS = 0.5
/** a wrapped line stands under the entry's text, to this many ems … */
const HANGING_TOL_EMS = 0.5
/** … at most this far below the line before it … */
const WRAP_PITCH_EMS = 2.05
/** … which reaches this share of the list's width */
const WRAP_MIN_FILL = 0.75
/** entries of one list are at most this far apart */
const LIST_MAX_PITCH_EMS = 4
/** a word gap, when judging whether a word had room */
const WORD_SLACK_EMS = 0.5
/** a line this long is a full one, with no other to compare it with */
const FULL_LINE_EMS = 30
/** full lines end this near to each other, or nearer than the next word is wide */
const RAGGED_EMS = 2
/** type sizes this close are the same */
const SAME_TYPE = 1.15

/** an entry says something; a sign beside a small shape is part of a drawing */
const HAS_WORD = /[\p{L}\p{N}]/u

interface Dot {
  box: Rect
  marker: string
  color: string
}

/** the marker of a check box: never a bullet, and it tells a checklist */
const CHECK_BOX = '□'

/** marker of a list-bullet shape or a check box, null for any other shape */
function markerOf(sub: RawSubpath, box: Rect, hollow: boolean): string | null {
  const round = (): boolean => {
    if (sub.points.length > ROUND_MAX_POINTS) return false
    let twice = 0
    for (const [i, a] of sub.points.entries()) {
      const b = sub.points[(i + 1) % sub.points.length]!
      twice += a.x * b.y - b.x * a.y
    }
    return Math.abs(twice) / 2 >= ROUND_MIN_COVER * (box.x1 - box.x0) * (box.y1 - box.y0)
  }
  if (sub.hasCurves || sub.points.length > POLYGON_ROUND_POINTS) {
    return round() ? (hollow ? '◦' : '•') : null
  }
  if (!rectOfSubpath(sub)) return null
  return hollow ? CHECK_BOX : '▪'
}

const widthOf = (d: Dot): number => d.box.x1 - d.box.x0
const oneSize = (a: Dot, b: Dot): boolean =>
  Math.abs(widthOf(a) - widthOf(b)) <= SAME_SIZE * Math.max(widthOf(a), widthOf(b))
const alike = (a: Dot, b: Dot): boolean => a.color === b.color && oneSize(a, b)
/** of one size, under each other */
const inColumn = (a: Dot, b: Dot): boolean =>
  oneSize(a, b) && Math.abs(a.box.x0 - b.box.x0) <= SAME_COLUMN_PT
const oneColumn = (a: Dot, b: Dot): boolean =>
  a.marker === b.marker && a.color === b.color && inColumn(a, b)

/** The shapes of a page that can be bullets, and its check boxes */
export function drawnDots(paths: readonly RawPath[]): Dot[] {
  const small: { box: Rect; marker: string | null; color: string }[] = []
  for (const path of paths) {
    // an outline with a fill nobody sees is an outline
    const filled = path.filled && path.fillAlpha !== 0
    if (!filled && !path.stroked) continue
    if (filled && (path.fillAlpha ?? 255) < MIN_ALPHA) continue
    const boxes = path.subpaths.map((sub) => bboxOfPoints(sub.points))
    for (const [i, sub] of path.subpaths.entries()) {
      if (sub.points.length < 3) continue
      const box = boxes[i]!
      const w = box.x1 - box.x0
      const h = box.y1 - box.y0
      if (!(w >= MIN_PT && w <= MAX_PT && Math.abs(w - h) <= MAX_SKEW * Math.max(w, h))) continue
      const clip = path.clipBox
      if (clip) {
        const x = rectCenterX(box)
        const y = rectCenterY(box)
        if (x < clip.x0 || x > clip.x1 || y < clip.y0 || y > clip.y1) continue
      }
      // a ring may be painted as a filled outline with a hole in it
      const around = (a: Rect, b: Rect): boolean =>
        a.x0 < b.x0 && a.x1 > b.x1 && a.y0 < b.y0 && a.y1 > b.y1
      if (filled && boxes.some((o) => around(o, box))) continue
      const hollow = !filled || boxes.some((o) => around(box, o))
      const color = filled ? path.fillColor : path.strokeColor
      small.push({ box, marker: markerOf(sub, box, hollow), color })
      if (small.length > MAX_DOTS) return []
    }
  }
  const dots: Dot[] = []
  for (const [i, d] of small.entries()) {
    if (d.marker === null) continue
    const dot: Dot = { ...d, marker: d.marker }
    const size = widthOf(dot)
    const spoiled = small.some((o, j) => {
      if (j === i) return false
      const dx = Math.abs(rectCenterX(o.box) - rectCenterX(d.box))
      const dy = Math.abs(rectCenterY(o.box) - rectCenterY(d.box))
      const twin = o.marker === d.marker && o.color === d.color && dx < 0.5 && dy < 0.5
      // the same shape drawn twice counts once
      if (twin) return j < i
      const reach = DOTTED_RULE_PITCH * size
      return (dx <= size && dy < reach) || (dy <= size && dx < reach)
    })
    if (!spoiled) dots.push(dot)
  }
  return dots
}

const within = (v: number, [low, high]: readonly [number, number]): boolean => v >= low && v <= high

const typeSize = (line: Line): number => Math.max(0, ...line.spans.map((s) => s.fontSize))
const oneTypeSize = (a: Line, b: Line): boolean =>
  Math.max(typeSize(a), typeSize(b)) <= SAME_TYPE * Math.min(typeSize(a), typeSize(b))

/** x measured inwards from the side the line starts at */
const startOf = (box: Rect, rtl: boolean): number => (rtl ? -box.x1 : box.x0)
const endOf = (box: Rect, rtl: boolean): number => (rtl ? -box.x0 : box.x1)

function dotBefore(line: Line, dots: readonly Dot[], rtl: boolean): Dot | undefined {
  const em = typeSize(line)
  if (em === 0 || !line.spans.some((s) => HAS_WORD.test(s.text))) return undefined
  return dots.find(
    (d) =>
      within(widthOf(d) / em, SIZE_EMS) &&
      within((startOf(line.box, rtl) - endOf(d.box, rtl)) / em, GAP_EMS) &&
      within((rectCenterY(d.box) - line.baseline) / em, HEIGHT_EMS) &&
      // white on white is not seen
      (!isNearWhite(d.color) || line.spans.every((s) => isNearWhite(s.color))),
  )
}

/** line → its bullet, for the lines that are entries of a list */
function entriesOf(blocks: readonly TextBlock[], dots: readonly Dot[]): Map<Line, Dot> {
  const found = new Map<Line, Dot>()
  for (const block of blocks) {
    for (const line of block.lines) {
      const dot = dotBefore(line, dots, block.dir === 'rtl')
      if (dot) found.set(line, dot)
    }
  }
  const lines = blocks.flatMap((b) => b.lines)
  /** the lines above and below one, as far as the text goes on at this pitch */
  const around = (i: number, pitchEms: number): Line[][] =>
    [-1, 1].map((step) => {
      const near: Line[] = []
      for (let j = i + step; j >= 0 && j < lines.length; j += step) {
        const pitch = Math.abs(lines[j]!.baseline - lines[j - step]!.baseline)
        if (pitch > pitchEms * typeSize(lines[i]!) || !oneTypeSize(lines[j]!, lines[i]!)) break
        near.push(lines[j]!)
      }
      return near
    })
  // squares among check boxes are the checked ones: as entries of a list they
  // would take in the words of the unchecked ones
  const isCheck = (i: number, dot: Dot): boolean =>
    dot.marker === CHECK_BOX ||
    around(i, LIST_MAX_PITCH_EMS)
      .flat()
      .some((l) => found.get(l)?.marker === CHECK_BOX && inColumn(found.get(l)!, dot))
  const checks = lines.filter((l, i) => found.has(l) && isCheck(i, found.get(l)!))
  for (const line of checks) found.delete(line)

  const all = [...found.values()]
  const entries = new Map([...found].filter(([, d]) => all.some((o) => o !== d && oneColumn(o, d))))
  for (const [i, line] of lines.entries()) {
    const dot = found.get(line)
    if (!dot || entries.has(line)) continue
    const nearest = (pitchEms: number): Dot[] =>
      around(i, pitchEms).flatMap((near) => {
        const entry = near.find((l) => entries.has(l))
        return entry ? [entries.get(entry)!] : []
      })
    if (
      // the only entry of a deeper list: right above or below an entry
      nearest(WRAP_PITCH_EMS).some((d) => alike(d, dot)) ||
      // the only one of its colour, where the colours tell a state
      nearest(LIST_MAX_PITCH_EMS).some((d) => d.marker === dot.marker && inColumn(d, dot))
    ) {
      entries.set(line, dot)
    }
  }
  return entries
}

function piece(from: TextBlock, lines: Line[], isStart: boolean): TextBlock {
  const [first, ...rest] = lines as [Line, ...Line[]]
  const { hardBreakBefore: _, ...opening } = first
  return {
    ...from,
    lines: [opening, ...rest],
    box: rectUnionAll(lines.map((l) => l.box)),
    firstLineIndentPt: isStart ? from.firstLineIndentPt : 0,
  }
}

/** the end of a right-to-left row that was cut in two comes after its start */
function inRowOrder(lines: readonly Line[], entries: ReadonlyMap<Line, Dot>, rtl: boolean): Line[] {
  const out = [...lines]
  for (let i = 1; rtl && i < out.length; i++) {
    const [end, start] = [out[i - 1]!, out[i]!]
    const isRow = Math.abs(end.baseline - start.baseline) < 0.3 * typeSize(start)
    if (isRow && entries.has(start) && !entries.has(end) && end.box.x1 <= start.box.x0) {
      out[i - 1] = start
      out[i] = end
    }
  }
  return out
}

/** The blocks with every entry of a drawn list as a list item of its own */
function splitAtDots(
  blocks: readonly TextBlock[],
  entries: ReadonlyMap<Line, Dot>,
): { blocks: TextBlock[]; dotOf: Map<TextBlock, Dot> } {
  const out: TextBlock[] = []
  const dotOf = new Map<TextBlock, Dot>()
  /** the entry the next line may go on with */
  let open: { from: TextBlock; lines: Line[]; dot: Dot } | undefined
  const listEnd = maxOf(
    blocks.flatMap((b) =>
      b.lines.filter((l) => entries.has(l)).map((l) => endOf(l.box, b.dir === 'rtl')),
    ),
  )
  /** where the longest line of these blocks ends */
  const endOfLines = (of: readonly TextBlock[]): number =>
    maxOf(of.flatMap((b) => b.lines.map((l) => endOf(l.box, b.dir === 'rtl'))))
  /** the first word of `line` had room behind the line above it */
  const hadRoom = (above: Line, line: Line, end: number, rtl: boolean): boolean =>
    end - endOf(above.box, rtl) >= firstWordWidthPt(line) + WORD_SLACK_EMS * typeSize(line)
  /**
   * `above` is a line that was wrapped: the next word had no room in its
   * paragraph, and plain text beside the entries is wrapped at the same place
   */
  const isFull = (above: Line, line: Line, block: TextBlock): boolean => {
    const rtl = block.dir === 'rtl'
    const end = endOf(above.box, rtl)
    const em = typeSize(line)
    if (hadRoom(above, line, endOfLines([block]), rtl)) return false
    if (end - startOf(above.box, rtl) >= FULL_LINE_EMS * em) return true
    const ragged = Math.max(RAGGED_EMS * em, firstWordWidthPt(line))
    return blocks.some(
      (b) =>
        b.dir === block.dir &&
        b.lines.some(
          (l) =>
            l !== above &&
            l !== line &&
            !entries.has(l) &&
            Math.abs(endOf(l.box, rtl) - end) <= ragged,
        ),
    )
  }
  const close = (): void => {
    if (!open) return
    const item: TextBlock = {
      ...piece(open.from, open.lines, false),
      align: open.from.dir === 'rtl' ? 'right' : 'left',
      list: { kind: 'bullet', level: 0, marker: open.dot.marker },
    }
    dotOf.set(item, open.dot)
    out.push(item)
    open = undefined
  }
  for (const block of blocks) {
    const rtl = block.dir === 'rtl'
    /** a wrapped line that the paragraph rules took for a paragraph */
    const goesOn = (line: Line): boolean => {
      if (!open || (open.from.dir === 'rtl') !== rtl) return false
      const above = open.lines[open.lines.length - 1]!
      const left = startOf(open.lines[0]!.box, rtl)
      const em = typeSize(line)
      const pitch = above.baseline - line.baseline
      return (
        oneTypeSize(above, line) &&
        Math.abs(startOf(line.box, rtl) - left) <= HANGING_TOL_EMS * em &&
        pitch > 0 &&
        pitch <= WRAP_PITCH_EMS * em &&
        endOf(above.box, rtl) - left >= WRAP_MIN_FILL * (listEnd - left) &&
        !parseListMarker(line)
      )
    }
    /**
     * The paragraph rules judged the breaks of all entries together, as those
     * of a poem: one stays only where the next word had room above.
     */
    const joined = (line: Line): Line => {
      const above = open!.lines[open!.lines.length - 1]!
      if (hadRoom(above, line, endOfLines([open!.from, block]), rtl)) return line
      const { hardBreakBefore: _, ...wrapped } = line
      return wrapped
    }
    let plain: Line[] = []
    let isStart = true
    const flush = (): void => {
      if (plain.length > 0) out.push(piece(block, plain, isStart))
      plain = []
      isStart = false
    }
    for (const [i, line] of inRowOrder(block.lines, entries, rtl).entries()) {
      const dot = entries.get(line)
      if (dot) {
        flush()
        close()
        isStart = false
        open = { from: block, lines: [line], dot }
        continue
      }
      if (open && plain.length === 0) {
        const em = typeSize(line)
        const start = startOf(line.box, rtl)
        const dotStart = startOf(open.dot.box, rtl)
        const textStart = startOf(open.lines[0]!.box, rtl)
        const above = open.lines[open.lines.length - 1]!
        // under the bullet stand the wrapped lines of some lists, but also the
        // next question of a test, a heading, or the text after the list
        const underDot =
          start < (dotStart + textStart) / 2 &&
          (parseListMarker(line) !== null || !isFull(above, line, block))
        const outside = start < dotStart - OUTSIDE_EMS * em || underDot
        const nested = parseListMarker(line) !== null && start > textStart + DEEPER_EMS * em
        const sameBlock = i > 0 && !outside && !nested
        if (sameBlock || (!underDot && goesOn(line))) {
          open.lines.push(joined(line))
          continue
        }
        close()
      }
      plain.push(line)
    }
    // untouched blocks stay the objects they were
    if (plain.length === block.lines.length) out.push(block)
    else flush()
  }
  close()
  return { blocks: out, dotOf }
}

/** how many columns text takes, a Chinese, Japanese or Korean character two */
const columnsOf = (text: string): number =>
  [...text].reduce((n, c) => n + (isEastAsianScript(scriptOf(c.codePointAt(0)!)) ? 2 : 1), 0)

/** where a written marker's text starts, estimated from its share of the line */
function writtenTextStart(block: TextBlock, rtl: boolean): number {
  const line = block.lines[0]!
  const marker = columnsOf(block.list!.marker)
  const text = columnsOf(line.spans.map((s) => s.text).join(''))
  const width = line.box.x1 - line.box.x0
  return startOf(line.box, rtl) + (width * marker) / Math.max(1, marker + text)
}

/** a written entry and its neighbour: right under each other, in one type size */
function isOneList(above: TextBlock, block: TextBlock): boolean {
  const [end, start] = [above.lines[above.lines.length - 1]!, block.lines[0]!]
  const pitch = end.baseline - start.baseline
  return (
    above.dir === block.dir &&
    oneTypeSize(end, start) &&
    pitch <= LIST_MAX_PITCH_EMS * typeSize(start)
  )
}

/** Levels of the lists that have drawn bullets, from how far their entries are indented */
function setLevels(
  blocks: readonly TextBlock[],
  dotOf: ReadonlyMap<TextBlock, Dot>,
  seq: ListSeq,
): void {
  let run: TextBlock[] = []
  const flush = (): void => {
    const drawn = run.filter((b) => dotOf.has(b))
    if (drawn.length > 0) {
      const rtl = drawn[0]!.dir === 'rtl'
      const dotStart = (b: TextBlock): number => startOf(dotOf.get(b)!.box, rtl)
      const gap = median(drawn.map((b) => startOf(b.lines[0]!.box, rtl) - dotStart(b)))
      const em = median(drawn.map((b) => typeSize(b.lines[0]!)))
      const written = run.length > drawn.length
      const step = written ? Math.max(DEEPER_PT, DEEPER_EMS * em) : DEEPER_PT
      const at = new Map(
        run.map((b) => [b, dotOf.has(b) ? dotStart(b) : writtenTextStart(b, rtl) - gap]),
      )
      /**
       * How many levels stand further out. A numbered entry is one only for the
       * entries after it: the notes under a page's last list hold no list. The
       * drawn ones all count, for a list that goes on from the page before.
       */
      const levelOf = (block: TextBlock, i: number): number => {
        const levels: number[] = []
        const outer = run.filter((b, j) => (j < i || dotOf.has(b)) && at.get(b)! < at.get(block)!)
        for (const x of outer.map((b) => at.get(b)!).sort((p, q) => p - q)) {
          const next = levels.length === 0 || x - levels[levels.length - 1]! > step
          if (next && at.get(block)! - x > step) levels.push(x)
        }
        return Math.min(MAX_LEVEL, levels.length)
      }
      /** the entries of one numbered run share a level */
      const ofRun = new Map<number, number>()
      for (const [i, block] of run.entries()) {
        const list = block.list!
        let level = levelOf(block, i)
        if (list.seqId !== undefined) {
          level = ofRun.get(list.seqId) ?? level
          ofRun.set(list.seqId, level)
          if (seq.lastOrdered?.seqId === list.seqId) seq.lastOrdered.level = level
        }
        block.list = { ...list, level }
      }
    }
    run = []
  }
  for (const block of blocks) {
    // outline numbers ("3.1.") carry their level themselves
    const joins = block.list !== undefined && block.list.style !== 'multi'
    const above = run[run.length - 1]
    const drawn = above && dotOf.has(above) && dotOf.has(block) && above.dir === block.dir
    if (!joins || (above && !drawn && !isOneList(above, block))) flush()
    if (joins) run.push(block)
  }
  flush()
}

/** detectListBlocks for a column whose lists may have drawn bullets */
export function detectLists(
  blocks: TextBlock[],
  dots: readonly Dot[],
  seq: ListSeq,
  bodyLeftX0?: number,
): TextBlock[] {
  const entries = dots.length > 0 ? entriesOf(blocks, dots) : new Map<Line, Dot>()
  if (entries.size === 0) return detectListBlocks(blocks, seq, bodyLeftX0)
  const split = splitAtDots(blocks, entries)
  const lists = detectListBlocks(split.blocks, seq, bodyLeftX0, (block, above) => {
    // bullets under a numbered entry do not end the numbers, nor do the ones of
    // a test that stand right under the number of the question
    const line = block.lines[0]!
    const inwards = block.dir === 'rtl' ? above.x0 - line.box.x1 : line.box.x0 - above.x0
    return inwards > 0 && oneTypeSize(line, above.lines[0]!)
  })
  setLevels(lists, split.dotOf, seq)
  return lists
}
