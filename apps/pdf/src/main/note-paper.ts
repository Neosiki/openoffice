/**
 * Note page paper (spec S11, S13 "note pages"): light grey ruled lines or a grid
 * drawn in the page content, so the eraser (which only touches annotations)
 * leaves it alone. Blank paper, or none, adds nothing at all.
 *
 * pdf-lib only, like the rest of the save: the PC main process and the phone's
 * engine worker share it. The save calls drawNotePaper on each new blank page.
 */
import { PDFArray, PDFName, PDFNumber, PDFStream, type PDFPage, type PDFRef } from 'pdf-lib'
import type { NotePaper } from '../shared/ipc'

/** Ruled line spacing (spec S19 default) */
export const NOTE_LINE_SPACING_MM = 8
/** Grid spacing (spec S19 default) */
export const NOTE_GRID_SPACING_MM = 5
/** Light grey, as RGB 0..1 */
export const NOTE_PAPER_COLOR: readonly [number, number, number] = [0.8, 0.8, 0.8]
/** Stroke width in points */
export const NOTE_PAPER_LINE_WIDTH = 0.5

/** Smallest spacing drawn, in points: anything denser is a caller mistake */
const MIN_SPACING = 1

export interface NotePaperOptions {
  /** Distance between lines in points; defaults to 8mm (lined) or 5mm (grid) */
  spacing?: number
  /** Stroke color, RGB 0..1 */
  color?: readonly [number, number, number]
  /** Stroke width in points */
  lineWidth?: number
}

export const mmToPt = (mm: number): number => (mm * 72) / 25.4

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
  if (paper !== 'lined' && paper !== 'grid') return null
  const spacing =
    options.spacing ?? mmToPt(paper === 'lined' ? NOTE_LINE_SPACING_MM : NOTE_GRID_SPACING_MM)
  if (!(Number.isFinite(spacing) && spacing >= MIN_SPACING))
    throw new Error(`Note paper spacing must be at least ${MIN_SPACING}pt`)
  const [r, g, b] = options.color ?? NOTE_PAPER_COLOR
  const lineWidth = options.lineWidth ?? NOTE_PAPER_LINE_WIDTH

  const x1 = Math.min(box[0], box[2])
  const y1 = Math.min(box[1], box[3])
  const x2 = Math.max(box[0], box[2])
  const y2 = Math.max(box[1], box[3])
  const quarter = (((Math.round(rotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3
  // The box corner shown at the top left, and which way "down" and "right" run in page space
  const corner = (
    [
      { x: x1, y: y2, dx: 1, dy: -1 }, // 0
      { x: x1, y: y1, dx: 1, dy: 1 }, // 90: left edge on top, bottom edge on the left
      { x: x2, y: y1, dx: -1, dy: 1 }, // 180
      { x: x2, y: y2, dx: -1, dy: -1 }, // 270: right edge on top, top edge on the left
    ] as const
  )[quarter]
  const turned = quarter % 2 === 1

  const out: string[] = ['q', `${fmt(r!)} ${fmt(g!)} ${fmt(b!)} RG`, `${fmt(lineWidth)} w`]
  // Lines of constant y (page space) at y = corner.y + dy·k·spacing
  const constantY = (): void => {
    for (let k = 1; k * spacing < y2 - y1; k++) {
      const y = fmt(corner.y + corner.dy * k * spacing)
      out.push(`${fmt(x1)} ${y} m ${fmt(x2)} ${y} l`)
    }
  }
  const constantX = (): void => {
    for (let k = 1; k * spacing < x2 - x1; k++) {
      const x = fmt(corner.x + corner.dx * k * spacing)
      out.push(`${x} ${fmt(y1)} m ${x} ${fmt(y2)} l`)
    }
  }
  if (paper === 'lined') {
    // Shown-horizontal lines are page-vertical on a quarter-turned page
    if (turned) constantX()
    else constantY()
  } else {
    constantY()
    constantX()
  }
  out.push('S', 'Q')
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
  options: NotePaperOptions = {},
): boolean {
  if (paper !== 'lined' && paper !== 'grid') return false
  const box = boxNumbers(page, 'CropBox') ?? boxNumbers(page, 'MediaBox')
  if (!box) throw new Error('Page has no readable page box')
  const ops = notePaperOperators(paper, box, page.getRotation().angle, options)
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
