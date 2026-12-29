/**
 * Lines at the edge of a page that pdf2docx takes for running heads because
 * only a number in them changes from page to page, and that are text all the
 * same: "Lesson 3" as the title of the third sheet, or the first line of a
 * paragraph that counts the pages. In a Word file such a line comes back as a
 * header; here nothing would be left of it.
 */
import type { PdfChar } from '../../../../../../../../packages/pdf2docx/src/ir'

/** a line this much larger than the page's text is a title */
const TITLE_RATIO = 1.15
/** a line this close to the text (in steps from line to line) belongs to it */
const NEAR_STEPS = 1.35
/** steps longer than this (in letter sizes) are gaps between paragraphs */
const LONGEST_STEP = 3

/** "Page 3 of 20" and the same in other languages, as pdf2docx has them */
const PAGE_WORDS = /^(?:page|of|pg|p|第|页|頁|共|ページ|стр|из|쪽|제|면)+$/iu
const ROMAN = /^[ivxlcdm]+$/i

interface PrintedLine {
  chars: PdfChar[]
  baseline: number
  size: number
}

/** the printed lines of these letters; two that stand beside each other are one */
function linesOf(chars: Iterable<PdfChar>): PrintedLine[] {
  const lines: PrintedLine[] = []
  for (const c of chars) {
    if (c.text.trim() === '' || c.code <= 0x1f) continue
    const line = lines.find((l) => Math.abs(l.baseline - c.originY) < 0.3 * c.fontSize)
    if (!line) lines.push({ chars: [c], baseline: c.originY, size: c.fontSize })
    else {
      line.chars.push(c)
      line.size = Math.max(line.size, c.fontSize)
    }
  }
  return lines
}
const textOf = (line: PrintedLine): string =>
  line.chars
    .map((c) => c.text)
    .join('')
    .normalize('NFKC')
    .toLowerCase()

/** the step from one line of the text to the next one; null for a page with a line or two */
function stepOf(lines: readonly PrintedLine[]): number | null {
  const at = lines.map((l) => l.baseline).sort((a, b) => b - a)
  const steps = at.slice(1).map((y, i) => at[i]! - y)
  const size = Math.max(...lines.map((l) => l.size))
  const usual = steps.filter((s) => s > 0.5 * size && s < LONGEST_STEP * size).sort((a, b) => a - b)
  return usual.length > 0 ? usual[usual.length >> 1]! : null
}

/**
 * The letters of `gone` that are text of the page after all.
 * `chars`: all letters of the page, `others`: those at the edges of the pages
 * around it, `bodySize`: the size most of the text there has.
 */
export function numberedText(
  gone: ReadonlySet<PdfChar>,
  chars: readonly PdfChar[],
  others: readonly (readonly PdfChar[])[],
  bodySize: number,
): Set<PdfChar> {
  const stays = new Set<PdfChar>()
  const candidates = linesOf(gone).filter((line) => {
    const letters = textOf(line).replace(/[^\p{L}]+/gu, '')
    return /\p{N}/u.test(textOf(line)) && letters !== '' && !ROMAN.test(letters)
  })
  if (candidates.length === 0) return stays

  // word for word the same on another page: a head like any other
  const elsewhere = new Set(others.flatMap((page) => linesOf(page).map(textOf)))
  const text = linesOf(chars.filter((c) => !gone.has(c)))
  const step = stepOf(text)
  // from the text outwards: a line may follow one that was just taken back
  const distance = (line: PrintedLine) =>
    Math.min(Infinity, ...text.map((l) => Math.abs(l.baseline - line.baseline)))
  for (const line of [...candidates].sort((a, b) => distance(a) - distance(b))) {
    if (elsewhere.has(textOf(line))) continue
    const isTitle = bodySize > 0 && line.size >= TITLE_RATIO * bodySize
    const isPageNumber = PAGE_WORDS.test(textOf(line).replace(/[^\p{L}]+/gu, ''))
    const isNear = !isPageNumber && step !== null && distance(line) <= NEAR_STEPS * step
    if (!isTitle && !isNear) continue
    text.push(line)
    for (const c of line.chars) stays.add(c)
  }
  return stays
}
