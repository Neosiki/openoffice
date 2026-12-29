/**
 * Geometry for the shape draw mode (PowerPoint/WPS parity): after picking a shape in
 * the ribbon gallery the cursor becomes a crosshair — a single click inserts the
 * PowerPoint default size, a drag draws a custom rectangle, and holding Shift
 * constrains shapes to a square / lines to 45-degree increments.
 * Coordinates are slide px in the FIT_WIDTH viewport.
 */
import type { MasterInsertObjectOp } from '../shared/ipc'
import { FIT_WIDTH, PX_PER_INCH } from './app-constants'
import { shapeLabel } from './insert-presets'

/** Inserted box + optional mirroring (lines only: connectors render top-left → bottom-right, flips restore the drag direction). */
export interface DrawRect {
  x: number
  y: number
  w: number
  h: number
  flipH?: boolean
  flipV?: boolean
  /** Plain click (no drag): the box is the kind's default size */
  click?: boolean
}

const LINE_KINDS = new Set(['line', 'lineArrow', 'lineArrowDouble', 'lineBent', 'lineCurved'])

export function isLineDrawKind(kind: string): boolean {
  return LINE_KINDS.has(kind)
}

/**
 * The size, in inches, of a shape put in with a click: read off the files PowerPoint for Windows
 * saves after a click with each shape of its gallery. The ones not named here are an inch each
 * way, lines too: they run from corner to corner.
 */
const CLICK_SIZES: ReadonlyArray<readonly [w: number, h: number, kinds: string]> = [
  [
    1,
    0.67,
    'wedgeRectCallout wedgeRoundRectCallout wedgeEllipseCallout cloudCallout borderCallout1 borderCallout2 borderCallout3 accentCallout1 accentCallout2 accentCallout3 callout1 callout2 callout3 accentBorderCallout1 accentBorderCallout2 accentBorderCallout3 flowChartProcess flowChartAlternateProcess flowChartDecision flowChartInputOutput flowChartPredefinedProcess flowChartDocument flowChartManualOperation flowChartOnlineStorage flowChartMagneticDisk flowChartDisplay',
  ],
  [
    1.14,
    1.14,
    'actionButtonBackPrevious actionButtonForwardNext actionButtonBeginning actionButtonEnd actionButtonHome actionButtonReturn actionButtonMovie actionButtonSound actionButtonHelp bevel',
  ],
  [
    0.67,
    0.67,
    'flowChartInternalStorage flowChartOffpageConnector flowChartSummingJunction flowChartOr flowChartDelay flowChartMagneticTape',
  ],
  [1.07, 0.53, 'rightArrow leftArrow stripedRightArrow notchedRightArrow homePlate'],
  [0.5, 1, 'moon flowChartCollate flowChartSort'],
  [1.33, 1.33, 'quadArrow quadArrowCallout cube'],
  [0.08, 1, 'leftBracket rightBracket'],
  [0.17, 1, 'leftBrace rightBrace'],
  [0.53, 1.07, 'upArrow downArrow'],
  [0.75, 0.75, 'flowChartExtract flowChartMerge'],
  [0.8, 1.33, 'curvedRightArrow curvedLeftArrow'],
  [1, 0.88, 'flowChartPunchedCard flowChartPunchedTape'],
  [1, 1.33, 'trapezoid can'],
  [1.16, 1, 'triangle hexagon'],
  [1.33, 0.67, 'ribbon2 ribbon'],
  [1.33, 0.8, 'curvedUpArrow curvedDownArrow'],
  [1.33, 0.83, 'ellipseRibbon2 ellipseRibbon'],
  [0.5, 0.5, 'flowChartConnector'],
  [0.53, 0.53, 'chevron'],
  [0.53, 1.33, 'upDownArrow'],
  [0.89, 0.95, 'bentArrow'],
  [0.93, 0.8, 'bentUpArrow'],
  [0.93, 0.93, 'leftUpArrow'],
  [0.97, 0.96, 'uturnArrow'],
  [1, 0.33, 'flowChartTerminator'],
  [1, 0.5, 'flowChartManualInput'],
  [1, 0.75, 'flowChartMagneticDrum'],
  [1, 0.9511, 'star5'],
  [1, 0.9749, 'star7'],
  [1, 1.0515, 'star10'],
  [1, 1.1547, 'star6'],
  [1.05, 1, 'pentagon'],
  [1.07, 1.07, 'circularArrow'],
  [1.13, 1.25, 'verticalScroll'],
  [1.16, 0.67, 'flowChartPreparation'],
  [1.16, 0.83, 'flowChartMultidocument'],
  [1.17, 1, 'bracePair'],
  [1.25, 1.13, 'horizontalScroll'],
  [1.33, 0.53, 'leftRightArrow'],
  [1.33, 0.63, 'leftRightArrowCallout'],
  [1.33, 0.93, 'leftRightUpArrow'],
  [1.33, 1, 'parallelogram'],
]
const clickSizes = new Map(
  CLICK_SIZES.flatMap(([w, h, kinds]) => kinds.split(' ').map((kind) => [kind, { w, h }] as const)),
)

/** The box a click puts a shape in, on a slide drawn at `scale` (its px per 96 dpi px). */
export function defaultDrawSize(kind: string, scale: number): { w: number; h: number } {
  const { w, h } = clickSizes.get(kind) ?? { w: 1, h: 1 }
  return { w: w * PX_PER_INCH * scale, h: h * PX_PER_INCH * scale }
}

/** A text box no wider than its insets has no room to type in. */
const TEXT_BOX_MIN_PX = 20

/**
 * What to put in for a gesture. A text box that is clicked in widens with what is typed; one that
 * is drawn keeps its width and grows down. Either closes on its one line when it is put in.
 */
export function drawnObject(kind: string, rect: DrawRect): MasterInsertObjectOp {
  const { x, y, w, h, flipH, flipV, click } = rect
  const frame = { kind, xPx: x, yPx: y, wPx: w, hPx: h, fitWidthPx: FIT_WIDTH }
  if (kind === 'textbox')
    return { ...frame, wPx: Math.max(w, TEXT_BOX_MIN_PX), wrap: click ? 'none' : 'square' }
  return { ...frame, name: shapeLabel(kind), flipH, flipV }
}

/**
 * Resolve a drag gesture (anchor x1/y1 → pointer x2/y2) into the box to insert.
 * Shapes: Shift locks a square on the larger delta, growing in the drag direction.
 * Lines: Shift snaps the segment to the nearest 45°; the box spans the endpoints and
 * flipH/flipV mark drags that go left/up so the connector (and its arrowheads) keeps
 * the drawn direction.
 */
export function resolveDrawRect(
  kind: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shift: boolean,
): DrawRect {
  let dx = x2 - x1
  let dy = y2 - y1
  if (isLineDrawKind(kind)) {
    if (shift) {
      const len = Math.hypot(dx, dy)
      const angle = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4
      dx = Math.round(len * Math.cos(angle))
      dy = Math.round(len * Math.sin(angle))
      // Kill float noise on the axis-aligned snaps so horizontal/vertical are exact
      if (Math.abs(dx) < 1) dx = 0
      if (Math.abs(dy) < 1) dy = 0
    }
    const rect: DrawRect = {
      x: Math.min(x1, x1 + dx),
      y: Math.min(y1, y1 + dy),
      w: Math.abs(dx),
      h: Math.abs(dy),
    }
    if (dx < 0) rect.flipH = true
    if (dy < 0) rect.flipV = true
    return rect
  }
  if (shift) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = dx < 0 ? -side : side
    dy = dy < 0 ? -side : side
  }
  return {
    x: Math.min(x1, x1 + dx),
    y: Math.min(y1, y1 + dy),
    w: Math.abs(dx),
    h: Math.abs(dy),
  }
}
