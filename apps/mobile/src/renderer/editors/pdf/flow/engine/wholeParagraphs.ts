/**
 * Paragraphs that the analysis left in pieces. A paragraph of two lines says little about its own
 * shape, and the analysis, made for a Word file where a wrong join is worse than a wrong cut, then
 * keeps the lines apart. Read on a narrow screen or aloud, the sentence breaks off in the middle.
 *
 * Only what cannot be the end of a paragraph is joined: a line that fills its column and does not
 * end a sentence, with the next one right under it in the same letters.
 */
import type { Line, PageBlock, TextBlock } from '../../../../../../../../packages/pdf2docx/src/ir'
import { lineText } from '../../../../../../../../packages/pdf-structure/src/tree/inline'
import type { FlowParagraph, FlowText } from '../types'

const ENDS_SENTENCE = /[.!?…:;。！？：；؟۔।]["'”’»)\]）」』】]*$/u
/** baseline to baseline, in letter sizes: from a line set over another one to wide line spacing */
const PITCH = [0.9, 2.2] as const
/** letter sizes a full line may stay away from the right edge: a long word went to the next */
const RAGGED = 3
/** letter sizes a line's left edge may differ from the one above */
const ALIGNED = 0.5
/** …and the first line of a paragraph may be indented by */
const INDENT = 2.5
/** a line shorter than this (in letter sizes) may be broken off on purpose: a verse, an address */
const LONG = 20

interface Style {
  readonly size: number
  readonly bold: boolean
}

function styleOf(line: Line): Style {
  let best = line.spans[0]
  for (const span of line.spans) {
    if (span.text.trim().length > (best?.text.trim().length ?? 0)) best = span
  }
  return { size: best?.fontSize ?? 0, bold: best?.bold ?? false }
}

const plain = (block: PageBlock | undefined): block is TextBlock =>
  block?.kind === 'text' &&
  block.lines.length > 0 &&
  !block.list &&
  !block.tocEntry &&
  block.dir === 'ltr' &&
  (block.align === 'left' || block.align === 'justify')

/** The right edge of the column that `line` stands in: the farthest line that starts where it does */
function columnRight(line: Line, all: readonly Line[], size: number): number {
  let right = line.box.x1
  for (const other of all) {
    if (Math.abs(other.box.x0 - line.box.x0) <= INDENT * size) right = Math.max(right, other.box.x1)
  }
  return right
}

const goesOn = (a: TextBlock, b: TextBlock, all: readonly Line[]): boolean =>
  lineGoesOn(a.lines[a.lines.length - 1]!, b.lines[0]!, a.lines.length === 1, all)

function lineGoesOn(last: Line, next: Line, isFirst: boolean, all: readonly Line[]): boolean {
  const style = styleOf(last)
  const after = styleOf(next)
  if (Math.abs(style.size - after.size) > 0.5 || style.bold !== after.bold) return false
  const { size } = style
  if (ENDS_SENTENCE.test(lineText(last).trimEnd())) return false
  const pitch = (last.baseline - next.baseline) / size
  if (!(pitch >= PITCH[0] && pitch <= PITCH[1])) return false
  const back = (last.box.x0 - next.box.x0) / size
  if (back < -ALIGNED || back > (isFirst ? INDENT : ALIGNED)) return false
  return last.box.x1 >= columnRight(last, all, size) - RAGGED * size
}

/**
 * The block without the breaks that are none: the analysis takes a line for
 * broken off when the first letters of the next would have fitted, which in a
 * wide column they often do.
 */
function withoutBreaks(block: TextBlock, all: readonly Line[]): TextBlock {
  if (!block.lines.some((line) => line.hardBreakBefore)) return block
  const lines = block.lines.map((line, i) => {
    const last = block.lines[i - 1]
    if (!line.hardBreakBefore || !last) return line
    const isLong = last.box.x1 - last.box.x0 >= LONG * styleOf(last).size
    return isLong && lineGoesOn(last, line, i === 1, all)
      ? { ...line, hardBreakBefore: false }
      : line
  })
  return { ...block, lines }
}

/** The blocks with the pieces of a paragraph put together; `keep` are left as they are */
export function wholeParagraphs(
  blocks: readonly PageBlock[],
  keep: (block: PageBlock) => boolean,
): PageBlock[] {
  const lines = blocks.flatMap((b) => (b.kind === 'text' ? b.lines : []))
  const out: PageBlock[] = []
  for (const given of blocks) {
    const block = plain(given) && !keep(given) ? withoutBreaks(given, lines) : given
    const before = out[out.length - 1]
    if (plain(before) && plain(block) && !keep(before) && !keep(block)) {
      if (goesOn(before, block, lines)) {
        out[out.length - 1] = {
          ...before,
          lines: [...before.lines, ...block.lines],
          box: {
            x0: Math.min(before.box.x0, block.box.x0),
            y0: Math.min(before.box.y0, block.box.y0),
            x1: Math.max(before.box.x1, block.box.x1),
            y1: Math.max(before.box.y1, block.box.y1),
          },
        }
        continue
      }
    }
    out.push(block)
  }
  return out
}

/** The part of `source` from `start` to `end`, as a text of its own */
export function partOfText(source: FlowText, start: number, end: number): FlowText {
  const cut = <T extends { start: number; end: number }>(ranges: readonly T[] | undefined): T[] =>
    (ranges ?? [])
      .filter((r) => r.start < end && r.end > start)
      .map((r) => ({
        ...r,
        start: Math.max(r.start, start) - start,
        end: Math.min(r.end, end) - start,
      }))
  const marks = cut(source.marks)
  const notes = (source.notes ?? []).flatMap((n) =>
    n.at > start && n.at <= end ? [{ ...n, at: n.at - start }] : [],
  )
  return {
    text: source.text.slice(start, end),
    lines: cut(source.lines),
    ...(marks.length > 0 ? { marks } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    ...(source.dir ? { dir: source.dir } : {}),
  }
}

/** "그림 4-1 물의 순환": a label, its number and words of its own */
const NAMED = /\d\S*\s+\S/u

/**
 * A caption with the paragraph under it, which stands close enough to be taken for more of it:
 * the caption alone, and the rest where there is one.
 */
export function captionAndRest(text: FlowText): [caption: FlowText, rest: FlowParagraph | null] {
  const at = text.text.indexOf('\n')
  if (at < 0 || !NAMED.test(text.text.slice(0, at))) return [text, null]
  const rest = text.text.slice(at + 1)
  if (!ENDS_SENTENCE.test(rest.trimEnd()) || rest.length < at) return [text, null]
  return [
    partOfText(text, 0, at),
    { kind: 'paragraph', ...partOfText(text, at + 1, text.text.length) },
  ]
}
