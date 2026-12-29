/**
 * Note page paper (spec S11, S13 "note pages"): light grey ruled lines or a grid
 * drawn in the page content, so the eraser (which only touches annotations)
 * leaves it alone. Blank paper, or none, adds nothing at all.
 *
 * pdf-lib only, like the rest of the save: the PC main process and the phone's
 * engine worker share it. The save calls drawNotePaper on each new blank page.
 */
import { PDFArray, PDFName, PDFNumber, PDFStream, type PDFPage, type PDFRef } from 'pdf-lib'
import type { NotePaper, NotePaperStyle } from '../shared/ipc'
import {
  NOTE_DOT_RADIUS,
  NOTE_PAPER_COLOR,
  NOTE_PAPER_LINE_WIDTH,
  notePaperArt,
  notePaperLines,
  type NotePaperLine,
  type NotePaperOptions,
} from '../shared/note-paper-lines'

// the line placement is shared with the phone's unsaved note page preview
export {
  mmToPt,
  NOTE_GRID_SPACING_MM,
  NOTE_LINE_SPACING_MM,
  NOTE_PAPER_COLOR,
  NOTE_PAPER_LINE_WIDTH,
  type NotePaperOptions,
} from '../shared/note-paper-lines'

/** Number text for content streams: at most two decimals, no trailing zeros */
function fmt(v: number): string {
  const r = Math.round(v * 100) / 100
  return String(Object.is(r, -0) ? 0 : r)
}

type Box = readonly [number, number, number, number]

/**
 * Content-stream operators for `paper` over `box` (the visible page box), with
 * the lines horizontal as shown under `rotation` (/Rotate, clockwise). Null for
 * blank paper or none. Lines start one spacing in from the shown top edge
 * (lined) or the shown top-left corner (grid) and stop before the far edge.
 */
export function notePaperOperators(
  paper: NotePaper | undefined,
  box: Box,
  rotation: number,
  options: NotePaperOptions = {},
): string | null {
  const lines = notePaperLines(paper, box, rotation, options)
  if (lines === null) return null
  const [r, g, b] = options.color ?? NOTE_PAPER_COLOR
  const lineWidth = options.lineWidth ?? NOTE_PAPER_LINE_WIDTH
  const out: string[] = ['q', `${fmt(r!)} ${fmt(g!)} ${fmt(b!)} RG`, `${fmt(lineWidth)} w`]
  for (const l of lines) out.push(`${fmt(l.x1)} ${fmt(l.y1)} m ${fmt(l.x2)} ${fmt(l.y2)} l`)
  out.push('S', 'Q')
  return `${out.join('\n')}\n`
}

/** Operators of any paper in any spacing and tone; null when there is nothing to draw */
function artOperators(
  paper: NotePaper | undefined,
  box: Box,
  rotation: number,
  style: NotePaperStyle,
): string | null {
  const art = notePaperArt(paper, box, rotation, style)
  if (!art) return null
  const gray = NOTE_PAPER_COLOR.map(fmt).join(' ')
  const out: string[] = ['q']
  if (art.fill) {
    const [x, y] = [Math.min(box[0], box[2]), Math.min(box[1], box[3])]
    const [w, h] = [Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])]
    out.push(`${art.fill.join(' ')} rg ${[x, y, w, h].map(fmt).join(' ')} re f`)
  }
  const strokes = (lines: readonly NotePaperLine[], width: number) => {
    if (lines.length === 0) return
    out.push(`${gray} RG ${fmt(width)} w`)
    for (const l of lines) out.push(`${fmt(l.x1)} ${fmt(l.y1)} m ${fmt(l.x2)} ${fmt(l.y2)} l`)
    out.push('S')
  }
  strokes(art.lines, NOTE_PAPER_LINE_WIDTH)
  strokes(art.rules, NOTE_PAPER_LINE_WIDTH * 2)
  if (art.dots.length > 0) {
    // a line of no length with round caps is a dot
    out.push(`${gray} RG 1 J ${fmt(NOTE_DOT_RADIUS * 2)} w`)
    for (const [x, y] of art.dots) out.push(`${fmt(x)} ${fmt(y)} m ${fmt(x)} ${fmt(y)} l`)
    out.push('S')
  }
  out.push('Q')
  return `${out.join('\n')}\n`
}

function boxNumbers(page: PDFPage, name: 'MediaBox' | 'CropBox'): Box | null {
  const value = page.node.getInheritableAttribute(PDFName.of(name))
  if (value === undefined) return null
  const arr = page.doc.context.lookup(value)
  if (!(arr instanceof PDFArray) || arr.size() !== 4) return null
  const nums: number[] = []
  for (let i = 0; i < 4; i++) {
    const n = arr.lookup(i)
    if (!(n instanceof PDFNumber)) return null
    nums.push(n.asNumber())
  }
  return nums as unknown as Box
}

/**
 * Draw `paper` on `page`, beneath whatever content it already has. Returns
 * false and leaves the page untouched for blank paper or none.
 */
export function drawNotePaper(
  page: PDFPage,
  paper: NotePaper | undefined,
  options: NotePaperOptions & { style?: NotePaperStyle } = {},
): boolean {
  const { style } = options
  const plain = !style?.spacing && !style?.tone
  if (paper === undefined || (paper === 'blank' && plain)) return false
  const box = boxNumbers(page, 'CropBox') ?? boxNumbers(page, 'MediaBox')
  if (!box) throw new Error('Page has no readable page box')
  const rotation = page.getRotation().angle
  // plain ruled and grid paper keep the operators files were saved with so far
  const ops =
    plain && (paper === 'lined' || paper === 'grid')
      ? notePaperOperators(paper, box, rotation, options)
      : artOperators(paper, box, rotation, style ?? {})
  if (ops === null) return false
  const context = page.doc.context
  const ref = context.register(context.flateStream(ops))
  const contentsKey = PDFName.of('Contents')
  const existing = page.node.get(contentsKey)
  if (existing === undefined) {
    page.node.set(contentsKey, ref)
    return true
  }
  const resolved = context.lookup(existing)
  if (resolved instanceof PDFArray) resolved.insert(0, ref)
  else if (resolved instanceof PDFStream)
    page.node.set(contentsKey, context.obj([ref, existing as PDFRef]))
  else page.node.set(contentsKey, ref)
  return true
}
