/**
 * Where the lines of a note page's paper go (spec S11, S13 "note pages"), as plain
 * numbers: the save writes them into the page content (main/note-paper.ts) and the
 * phone's viewer draws the same lines on a note page that is not saved yet.
 */
import type { NotePaper, NotePaperStyle } from './ipc'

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

/** One straight line in page space (points) */
export interface NotePaperLine {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

type Box = readonly [number, number, number, number]

/**
 * The lines of `paper` over `box` (the visible page box), horizontal as shown under
 * `rotation` (/Rotate, clockwise), in drawing order. Null for blank paper or none.
 * Lines start one spacing in from the shown top edge (lined) or the shown top-left
 * corner (grid) and stop before the far edge.
 */
export function notePaperLines(
  paper: NotePaper | undefined,
  box: Box,
  rotation: number,
  options: Pick<NotePaperOptions, 'spacing'> = {},
): NotePaperLine[] | null {
  if (paper !== 'lined' && paper !== 'grid') return null
  const spacing =
    options.spacing ?? mmToPt(paper === 'lined' ? NOTE_LINE_SPACING_MM : NOTE_GRID_SPACING_MM)
  if (!(Number.isFinite(spacing) && spacing >= MIN_SPACING))
    throw new Error(`Note paper spacing must be at least ${MIN_SPACING}pt`)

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

  const out: NotePaperLine[] = []
  // Lines of constant y (page space) at y = corner.y + dy·k·spacing
  const constantY = (): void => {
    for (let k = 1; k * spacing < y2 - y1; k++) {
      const y = corner.y + corner.dy * k * spacing
      out.push({ x1, y1: y, x2, y2: y })
    }
  }
  const constantX = (): void => {
    for (let k = 1; k * spacing < x2 - x1; k++) {
      const x = corner.x + corner.dx * k * spacing
      out.push({ x1: x, y1, x2: x, y2 })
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
  return out
}

/** Cream paper, as RGB 0..1 */
export const NOTE_PAPER_CREAM: readonly [number, number, number] = [0.984, 0.957, 0.886]

/** Spacing of narrow and wide paper as a share of the medium one */
const SPACING = { narrow: 0.75, medium: 1, wide: 1.25 } as const

/** Everything drawn on a note page, in page space (points) */
export interface NotePaperArt {
  /** Paper color laid over the whole page; null leaves it as it is */
  readonly fill: readonly [number, number, number] | null
  /** Light lines (NOTE_PAPER_LINE_WIDTH) */
  readonly lines: readonly NotePaperLine[]
  /** Lines that part the page, drawn twice as heavy */
  readonly rules: readonly NotePaperLine[]
  /** Dot centres (NOTE_DOT_RADIUS) */
  readonly dots: readonly (readonly [number, number])[]
}

export const NOTE_DOT_RADIUS = 0.6

/**
 * The art of any note paper over `box`, upright as shown under `rotation`. Null when there is
 * nothing to draw: no paper, or blank paper in white.
 */
export function notePaperArt(
  paper: NotePaper | undefined,
  box: Box,
  rotation: number,
  style: NotePaperStyle = {},
): NotePaperArt | null {
  const fill = paper !== undefined && style.tone === 'cream' ? NOTE_PAPER_CREAM : null
  const factor = SPACING[style.spacing ?? 'medium']
  const mm = mmToPt(1)
  const lines: NotePaperLine[] = []
  const rules: NotePaperLine[] = []
  const dots: [number, number][] = []

  if (paper === 'lined' || paper === 'grid') {
    const base = mmToPt(paper === 'lined' ? NOTE_LINE_SPACING_MM : NOTE_GRID_SPACING_MM)
    lines.push(...notePaperLines(paper, box, rotation, { spacing: base * factor })!)
    return { fill, lines, rules, dots }
  }

  // The other papers are laid out as shown (x right, y down from the top left corner) and
  // turned into page space at the end
  const quarter = ((Math.round(rotation / 90) % 4) + 4) % 4
  const x1 = Math.min(box[0], box[2])
  const y1 = Math.min(box[1], box[3])
  const x2 = Math.max(box[0], box[2])
  const y2 = Math.max(box[1], box[3])
  const [w, h] = quarter % 2 === 1 ? [y2 - y1, x2 - x1] : [x2 - x1, y2 - y1]
  const toPage = (x: number, y: number): [number, number] =>
    quarter === 0
      ? [x1 + x, y2 - y]
      : quarter === 1
        ? [x1 + y, y1 + x]
        : quarter === 2
          ? [x2 - x, y1 + y]
          : [x2 - y, y2 - x]
  const line = (to: NotePaperLine[], ax: number, ay: number, bx: number, by: number): void => {
    const [px1, py1] = toPage(ax, ay)
    const [px2, py2] = toPage(bx, by)
    to.push({ x1: px1, y1: py1, x2: px2, y2: py2 })
  }
  /** Level lines from `from` down to before `to` */
  const ruled = (left: number, right: number, from: number, to: number, gap: number): void => {
    for (let y = from; y < to - 1; y += gap) line(lines, left, y, right, y)
  }

  if (paper === 'dots') {
    const gap = NOTE_GRID_SPACING_MM * mm * factor
    for (let y = gap; y < h - 1; y += gap) {
      for (let x = gap; x < w - 1; x += gap) dots.push(toPage(x, y))
    }
  } else if (paper === 'cornell') {
    const gap = NOTE_LINE_SPACING_MM * mm * factor
    const [head, cue, foot] = [22 * mm, w * 0.28, h * 0.8]
    ruled(cue, w, head + gap, foot, gap)
    ruled(0, w, foot + gap, h, gap)
    line(rules, 0, head, w, head)
    line(rules, cue, head, cue, foot)
    line(rules, 0, foot, w, foot)
  } else if (paper === 'staff') {
    const [gap, side] = [2 * mm * factor, 12 * mm]
    const block = gap * 10
    for (let top = 16 * mm; top + gap * 4 < h - 10 * mm; top += block) {
      for (let i = 0; i < 5; i++) line(lines, side, top + i * gap, w - side, top + i * gap)
    }
  } else if (paper === 'checklist') {
    const [row, size, side] = [9 * mm * factor, 4 * mm, 14 * mm]
    for (let y = 18 * mm; y + row < h - 10 * mm; y += row) {
      const [left, right, top] = [side, side + size, y + (row - size) / 2]
      const low = top + size
      line(rules, left, top, right, top)
      line(rules, right, top, right, low)
      line(rules, right, low, left, low)
      line(rules, left, low, left, top)
      line(lines, side + size * 1.8, y + row - mm, w - side, y + row - mm)
    }
  } else if (paper === 'week') {
    const [side, head, day] = [10 * mm, 20 * mm, 26 * mm]
    const row = (h - head - side) / 7
    const gap = NOTE_LINE_SPACING_MM * mm * factor
    for (let i = 0; i < 7; i++) {
      ruled(side + day, w - side, head + i * row + gap, head + (i + 1) * row - gap / 2, gap)
    }
    for (let i = 0; i <= 7; i++) line(rules, side, head + i * row, w - side, head + i * row)
    line(rules, side + day, head, side + day, head + row * 7)
  }
  const empty = lines.length === 0 && rules.length === 0 && dots.length === 0
  return empty && !fill ? null : { fill, lines, rules, dots }
}
