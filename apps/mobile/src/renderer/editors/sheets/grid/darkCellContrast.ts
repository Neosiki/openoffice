/**
 * Makes the sheet readable in the dark theme.
 *
 * Univer 0.25.1 inverts every colour it paints on its own. A strong fill keeps about its brightness
 * while the black text on it turns white, so yellow, orange and green cells fall to 2.5:1. An empty
 * cell shows the page (`#1F2124`) while a cell filled white turns pure black, and the gridlines come
 * out at 1.07:1.
 *
 * Here the painted colours are put right as they are painted: black lands on the page's colour, the
 * gridlines get a colour of their own, and text that would be hard to read on its cell's fill is
 * moved towards black or white, whichever stands out more.
 *
 * Nothing of this is in the cells. A style interceptor (as the conditional formats use) would be
 * simpler, but Univer reads intercepted styles back into the workbook when it copies cells or takes
 * over the style of a neighbour for a new row, and the dark theme's colours would be saved.
 */
import {
  ColorKit,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  invertColorByMatrix,
  ThemeService,
} from '@univerjs/core'
import { Documents, Font, ICanvasColorService, Spreadsheet } from '@univerjs/engine-render'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'

type Rgb = readonly [red: number, green: number, blue: number]

/** An empty cell in the dark theme: Univer's own `gray.800` behind the canvas. */
export const DARK_PAGE: Rgb = [0x1f, 0x21, 0x24]
/** 2.2:1 on the page. The light theme's lines are 1.4:1. */
export const DARK_GRIDLINE: Rgb = [0x4e, 0x55, 0x65]
/** The contrast body text needs (apps/mobile/DESIGN.md). */
export const READABLE = 4.5
/** Below this the text is as good as hidden in the light theme too, often on purpose. */
const HIDDEN = 1.5

const BLACK: Rgb = [0, 0, 0]
const WHITE: Rgb = [255, 255, 255]

function parse(color: string): { rgb: Rgb; alpha: number } | null {
  const kit = new ColorKit(color)
  if (!kit.isValid) return null
  const { r, g, b, a } = kit.toRgb()
  return { rgb: [r, g, b], alpha: a ?? 1 }
}

const css = ([r, g, b]: Rgb, alpha = 1): string =>
  alpha === 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`

const mix = (from: Rgb, to: Rgb, share: number): Rgb => {
  const at = (i: 0 | 1 | 2) => Math.round(from[i] + (to[i] - from[i]) * share)
  return [at(0), at(1), at(2)]
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((value) => {
    const share = value / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG contrast of two opaque colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** A document colour as the dark sheet shows it: inverted, with black on the page's colour. */
export function darkColor(rgb: Rgb): Rgb {
  const [r, g, b] = invertColorByMatrix([...rgb])
  const lift = (value: number, page: number) => Math.round(page + (1 - page / 255) * value)
  return [lift(r, DARK_PAGE[0]), lift(g, DARK_PAGE[1]), lift(b, DARK_PAGE[2])]
}

/**
 * The colour to draw text in on the dark sheet. `fill`: the cell's own fill, null for an empty one.
 * Text below 4.5:1 goes to the side that stands out more. Where it is on that side already it is
 * only moved further, so it keeps its hue (blue inputs stay blue); where it is not, it becomes black
 * or white. Text hidden in its fill stays hidden.
 */
export function darkTextColor(text: Rgb, fill: Rgb | null): Rgb {
  const shown = darkColor(text)
  const ground = fill ? darkColor(fill) : DARK_PAGE
  if (contrast(shown, ground) >= READABLE) return shown
  if (contrast(text, fill ?? WHITE) < HIDDEN) return shown
  const far = contrast(WHITE, ground) >= contrast(BLACK, ground) ? WHITE : BLACK
  if (luminance(shown) > luminance(ground) !== (far === WHITE)) return far
  for (let share = 0.05; share < 1; share += 0.05) {
    const moved = mix(shown, far, share)
    if (contrast(moved, ground) >= READABLE) return moved
  }
  return far
}

/** `null`: an empty cell. Undefined: what is being painted is not a cell's text. */
type Ground = string | null | undefined

interface ColorService {
  getRenderColor(color: string): string
}

/** One runtime's painted colours. */
class DarkPaint {
  /** The fill behind the text that is being painted now. */
  private ground: Ground
  private gridlines = false
  private readonly colors = new Map<string, string>()

  constructor(
    private readonly theme: ThemeService,
    /** The fill of the cell being edited. */
    readonly editedFill: () => Ground,
  ) {}

  textOn<T>(ground: Ground, paint: () => T): T {
    const before = this.ground
    this.ground = ground
    try {
      return paint()
    } finally {
      this.ground = before
    }
  }

  gridlinesIn<T>(paint: () => T): T {
    const before = this.gridlines
    this.gridlines = true
    try {
      return paint()
    } finally {
      this.gridlines = before
    }
  }

  color(color: string, univers: () => string): string {
    // theme colours ("primary.600") have their own dark values
    if (!this.theme.darkMode || this.theme.isValidThemeColor(color)) return univers()
    if (this.gridlines) return css(DARK_GRIDLINE)
    const key = this.ground === undefined ? color : `${color}|${this.ground ?? ''}`
    const known = this.colors.get(key)
    if (known !== undefined) return known
    const parsed = parse(color)
    if (!parsed) return univers()
    const painted = css(this.dark(parsed.rgb), parsed.alpha)
    this.colors.set(key, painted)
    return painted
  }

  private dark(rgb: Rgb): Rgb {
    if (this.ground === undefined) return darkColor(rgb)
    const fill = this.ground === null ? null : parse(this.ground)
    return darkTextColor(rgb, fill && fill.alpha > 0 ? fill.rgb : null)
  }
}

/** The painted colours of each runtime, by the service its canvases ask. */
const paints = new WeakMap<object, DarkPaint>()

interface PaintContext {
  _canvasColorService?: object
}

const paintOf = (ctx: PaintContext | undefined): DarkPaint | undefined =>
  ctx?._canvasColorService && paints.get(ctx._canvasColorService)

interface TextRuns {
  getBody(): { textRuns?: readonly { ts?: { bg?: unknown } | null }[] } | undefined
  getUnitId(): string
}

interface DocumentSkeletonLike {
  getViewModel(): { getDataModel(): TextRuns }
}

/** Text with a highlight of its own is not on the cell's fill; it is left as Univer paints it. */
const highlighted = (skeleton: DocumentSkeletonLike): boolean =>
  skeleton
    .getViewModel()
    .getDataModel()
    .getBody()
    ?.textRuns?.some((run) => run.ts?.bg != null) ?? false

let patched = false

/** Tells the painted colours what is being painted. Once per page. */
function patchPainters(): void {
  if (patched) return
  patched = true

  const font = Font.prototype as unknown as {
    _renderFontEachCell(
      renderFontCtx: { ctx: PaintContext },
      row: number,
      column: number,
      fontMatrix: {
        getValue(
          row: number,
          column: number,
        ): {
          style?: { bg?: { rgb?: string | null } | null }
          documentSkeleton?: DocumentSkeletonLike
        } | null
      },
    ): unknown
  }
  const renderCell = font._renderFontEachCell
  font._renderFontEachCell = function (renderFontCtx, row, column, fontMatrix) {
    const paint = paintOf(renderFontCtx.ctx)
    const draw = () => renderCell.call(this, renderFontCtx, row, column, fontMatrix)
    const cell = paint && fontMatrix.getValue(row, column)
    if (!paint || !cell) return draw()
    if (cell.documentSkeleton && highlighted(cell.documentSkeleton)) return draw()
    return paint.textOn(cell.style?.bg?.rgb ?? null, draw)
  }

  // the text of the cell being edited, which Univer's document editor draws over the same fill
  const documents = Documents.prototype as unknown as {
    draw(ctx: PaintContext, bounds?: unknown): void
    getSkeleton(): DocumentSkeletonLike | undefined
  }
  const drawDocument = documents.draw
  documents.draw = function (ctx, bounds) {
    const paint = paintOf(ctx)
    const skeleton = paint && this.getSkeleton()
    const draw = () => drawDocument.call(this, ctx, bounds)
    if (
      !paint ||
      !skeleton ||
      skeleton.getViewModel().getDataModel().getUnitId() !== DOCS_NORMAL_EDITOR_UNIT_ID_KEY ||
      highlighted(skeleton)
    ) {
      return draw()
    }
    paint.textOn(paint.editedFill(), draw)
  }

  const sheet = Spreadsheet.prototype as unknown as {
    _drawAuxiliary(ctx: PaintContext): void
    getSkeleton(): { gridlinesColor?: string } | undefined
  }
  const drawGridlines = sheet._drawAuxiliary
  sheet._drawAuxiliary = function (ctx) {
    const paint = paintOf(ctx)
    const draw = () => drawGridlines.call(this, ctx)
    // a colour the sheet sets itself is shown like its other colours
    if (paint && this.getSkeleton()?.gridlinesColor == null) paint.gridlinesIn(draw)
    else draw()
  }
}

export function installDarkCellContrast(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const service = injector.get(ICanvasColorService) as ColorService
  const bridge = injector.get(IEditorBridgeService)
  const paint = new DarkPaint(
    injector.get(ThemeService),
    () => bridge.getEditCellState()?.documentLayoutObject.fill ?? null,
  )
  patchPainters()
  const univers = service.getRenderColor
  paints.set(service, paint)
  service.getRenderColor = (color) => paint.color(color, () => univers.call(service, color))
  return {
    dispose() {
      paints.delete(service)
      service.getRenderColor = univers
    },
  }
}
