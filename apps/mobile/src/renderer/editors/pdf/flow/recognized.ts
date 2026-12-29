/**
 * The text of a scanned page that was read on the device (ocr/), as a page of the flow: the
 * recognizer gives lines, and lines close together in letters of one size are a paragraph.
 */
import type { OcrPageData } from '../../../../../../pdf/src/renderer/ocr-layer'
import { guessLanguageFromText } from '../../../../../../../packages/pdf-structure/src/epub/language'
import {
  wordsGoOn,
  type LineBreak,
} from '../../../../../../../packages/pdf2docx/src/analyze/wordwrap'
import type { FlowBox, FlowLine, FlowPage, FlowParagraph } from './types'

interface ReadLine {
  readonly text: string
  readonly box: FlowBox
  readonly stops: number[]
}

/** baseline to baseline of one paragraph, in line heights */
const PITCH = 1.9
/** how much the heights of two lines of a paragraph may differ */
const SAME_HEIGHT = 1.35
/** line heights the end of a paragraph's last line stays away from the right edge */
const SHORT = 3

/** The axis the lines run along; a page stored turned a quarter has them along y */
function axisOf({ text, items }: OcrPageData['entry']): 'x' | 'y' {
  let x = 0
  let y = 0
  for (let i = 1; i < items.length; i++) {
    if (text.slice(items[i - 1]!.end, items[i]!.start).includes('\n')) continue
    x += Math.abs(items[i]!.x - items[i - 1]!.x)
    y += Math.abs(items[i]!.y - items[i - 1]!.y)
  }
  return y > x ? 'y' : 'x'
}

function linesOf({ entry }: OcrPageData, axis: 'x' | 'y'): ReadLine[] {
  const out: ReadLine[] = []
  let from = 0
  for (const text of entry.text.split('\n')) {
    const to = from + text.length
    const words = entry.items.filter((item) => item.start >= from && item.end <= to)
    if (words.length > 0) {
      const box: FlowBox = [
        Math.min(...words.map((w) => w.x)),
        Math.min(...words.map((w) => w.y)),
        Math.max(...words.map((w) => w.x + w.w)),
        Math.max(...words.map((w) => w.y + w.h)),
      ]
      const at = (w: (typeof words)[number]): number => (axis === 'x' ? w.x : w.y)
      const long = (w: (typeof words)[number]): number => (axis === 'x' ? w.w : w.h)
      const back = words.length > 1 && at(words[words.length - 1]!) < at(words[0]!)
      const stops = new Array<number>(text.length + 1).fill(NaN)
      for (const w of words) {
        const n = w.end - w.start
        for (let k = 0; k <= n; k++) {
          const share = back ? 1 - k / n : k / n
          stops[w.start - from + k] = at(w) + long(w) * share
        }
      }
      for (let i = 1; i < stops.length; i++) if (Number.isNaN(stops[i]!)) stops[i] = stops[i - 1]!
      if (Number.isNaN(stops[0]!))
        stops.fill(
          stops.find((v) => !Number.isNaN(v))!,
          0,
          1,
        )
      out.push({ text: text.trimEnd(), box, stops: stops.slice(0, text.trimEnd().length + 1) })
    }
    from = to + 1
  }
  return out
}

export function recognizedFlowPage(pageIndex: number, data: OcrPageData): FlowPage {
  const axis = axisOf(data.entry)
  const lines = linesOf(data, axis)
  const height = ({ box }: ReadLine) => (axis === 'x' ? box[3] - box[1] : box[2] - box[0])
  const span = ({ box }: ReadLine) => (axis === 'x' ? [box[0], box[2]] : [box[1], box[3]])
  const middle = ({ box }: ReadLine) => (axis === 'x' ? box[1] + box[3] : box[0] + box[2]) / 2
  const goesOn = (a: ReadLine, b: ReadLine): boolean => {
    const h = Math.max(height(a), height(b))
    if (h > SAME_HEIGHT * Math.min(height(a), height(b))) return false
    if (Math.abs(middle(a) - middle(b)) > PITCH * h) return false
    const [aFrom, aTo] = span(a)
    const [bFrom, bTo] = span(b)
    if (Math.min(aTo!, bTo!) - Math.max(aFrom!, bFrom!) <= 0) return false
    // the line above stops short of the one below on both sides or at its end: it was the last
    return aTo! - aFrom! >= bTo! - bFrom! - SHORT * h
  }

  const groups: ReadLine[][] = []
  for (const line of lines) {
    const group = groups[groups.length - 1]
    if (group && goesOn(group[group.length - 1]!, line)) group.push(line)
    else groups.push([line])
  }
  const breaks = groups.flatMap((group) =>
    group.slice(1).map((next, i): LineBreak & { at: ReadLine } => ({
      at: group[i]!,
      before: group[i]!.text,
      after: next.text,
    })),
  )
  const cut = wordsGoOn(
    lines.map((line) => line.text),
    breaks,
  )
  const joined = new Set(breaks.flatMap(({ at }, i) => (cut[i] ? [at] : [])))

  const blocks = groups.map((group): FlowParagraph => {
    const out: FlowLine[] = []
    let text = ''
    group.forEach((line, i) => {
      if (i > 0 && !joined.has(group[i - 1]!)) text += ' '
      const start = text.length
      text += line.text
      out.push({ start, end: text.length, box: line.box, axis, stops: line.stops })
    })
    return { kind: 'paragraph', text, lines: out }
  })
  const lang = guessLanguageFromText(data.entry.text)
  return {
    pageIndex,
    status: blocks.length > 0 ? 'text' : 'empty',
    ...(lang ? { lang } : {}),
    blocks,
  }
}
