/**
 * Keeps the sheet from tearing while it scrolls at a zoom other than 100%.
 *
 * Univer 0.25.1 keeps each pane of the sheet in a cache canvas. A scroll frame shifts that canvas
 * and draws only the strips that came into view. It shifts by the difference of two scroll offsets
 * rounded to device pixels, but draws the strips at an origin that adds the header's size before it
 * rounds. Where header size × zoom × pixel ratio is not a whole number the two roundings disagree by
 * a pixel now and then, and as every frame shifts the last one's picture, the steps add up: borders
 * turn into stairs and digits are cut in the middle. A pinch sets the zoom in steps of 1%, so most
 * zooms are affected, on any device.
 *
 * So the picture is shifted by exactly as much as the drawing origin moved since it was drawn. The
 * scroll offsets themselves are left as they are.
 *
 * The strips have two edges of their own to mend. Their position and size are rounded apart, so a
 * frozen pane, which has no spare room around it, can keep a column of old pixels: each strip is
 * painted two pixels wider. And where a strip ends on the edge of a cell it clears the border there,
 * but does not count the cell beyond, whose border it is, among those to draw: the cells are looked
 * up a little further out than the strip is painted.
 */
import { Spreadsheet } from '@univerjs/engine-render'

interface Transformed {
  getTransform(): { a: number; b: number; c: number; d: number; e: number; f: number }
}

/** What Univer hands the painting methods, as far as it is used here. */
interface PaneFrame {
  readonly cacheCanvas?: object
  readonly diffX: number
  readonly diffY: number
  readonly diffBounds: readonly unknown[]
  readonly diffCacheBounds?: readonly Bound[]
  readonly viewBound?: unknown
  readonly leftOrigin: number
  readonly topOrigin: number
  readonly bufferEdgeX: number
  readonly bufferEdgeY: number
}

interface PaintParam {
  readonly cacheCanvas: object
  readonly mainCtx: Transformed
  readonly leftOrigin: number
  readonly topOrigin: number
  readonly bufferEdgeX: number
  readonly bufferEdgeY: number
}

interface Bound {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

interface SpreadsheetPainter {
  draw(ctx: unknown, frame: { readonly diffBounds?: readonly Bound[] }): void
  renderByViewports(mainCtx: Transformed, frame: PaneFrame, skeleton: unknown): void
  refreshCacheCanvas(frame: PaneFrame, param: PaintParam): void
  paintNewAreaForScrolling(frame: PaneFrame, param: PaintParam): void
}

/** Where a pane's sheet origin lies in its cache canvas, in device pixels, and at which scale. */
export interface CacheOrigin {
  readonly x: number
  readonly y: number
  readonly scaleX: number
  readonly scaleY: number
}

/** The origin Univer draws the cache canvas at (`translateWithPrecision` in both paint methods). */
export function cacheOrigin(
  mainCtx: Transformed,
  pane: Pick<PaneFrame, 'leftOrigin' | 'topOrigin' | 'bufferEdgeX' | 'bufferEdgeY'>,
): CacheOrigin {
  const m = mainCtx.getTransform()
  const scaleX = Math.sqrt(m.a * m.a + m.b * m.b)
  const scaleY = Math.sqrt(m.c * m.c + m.d * m.d)
  return {
    x: Math.round((m.e / m.a - pane.leftOrigin + pane.bufferEdgeX) * scaleX),
    y: Math.round((m.f / m.d - pane.topOrigin + pane.bufferEdgeY) * scaleY),
    scaleX,
    scaleY,
  }
}

/**
 * How far to shift a picture drawn at `from` so that it continues at `to`, in the sheet's units.
 * Null when it cannot be told: nothing is known to be drawn, or it was drawn at another zoom.
 */
export function cacheShift(
  from: CacheOrigin | undefined,
  to: CacheOrigin,
): { readonly diffX: number; readonly diffY: number } | null {
  if (!from || from.scaleX !== to.scaleX || from.scaleY !== to.scaleY) return null
  return { diffX: (to.x - from.x) / to.scaleX, diffY: (to.y - from.y) / to.scaleY }
}

/** Both in device pixels. */
const PAINT_MARGIN = 2
/** Further out than is painted: the width of a thick border. */
const LOOKUP_MARGIN = 4

/** A strip, `margin` device pixels wider on every side. */
export function widened(strip: Bound, margin: number, at: CacheOrigin): Bound {
  const x = margin / at.scaleX
  const y = margin / at.scaleY
  return {
    left: strip.left - x,
    top: strip.top - y,
    right: strip.right + x,
    bottom: strip.bottom + y,
  }
}

let installed = false

/** Patches Univer's sheet painter, once per page. */
export function installScrollCacheAlign(): void {
  if (installed) return
  const painter = Spreadsheet.prototype as unknown as SpreadsheetPainter
  const { draw, renderByViewports, refreshCacheCanvas, paintNewAreaForScrolling } = painter
  if (!draw || !renderByViewports || !refreshCacheCanvas || !paintNewAreaForScrolling) return
  installed = true
  const drawnAt = new WeakMap<object, CacheOrigin>()
  /** The scale of the pane whose strips are being painted. */
  let strips: CacheOrigin | null = null

  painter.draw = function (ctx, frame) {
    const at = strips
    draw.call(
      this,
      ctx,
      at && frame.diffBounds
        ? {
            ...frame,
            diffBounds: frame.diffBounds.map((strip) => widened(strip, LOOKUP_MARGIN, at)),
          }
        : frame,
    )
  }

  painter.refreshCacheCanvas = function (frame, param) {
    drawnAt.set(param.cacheCanvas, cacheOrigin(param.mainCtx, param))
    refreshCacheCanvas.call(this, frame, param)
  }
  painter.paintNewAreaForScrolling = function (frame, param) {
    const origin = cacheOrigin(param.mainCtx, param)
    const shift = cacheShift(drawnAt.get(param.cacheCanvas), origin)
    drawnAt.set(param.cacheCanvas, origin)
    strips = origin
    try {
      paintNewAreaForScrolling.call(
        this,
        {
          ...frame,
          ...shift,
          diffCacheBounds: frame.diffCacheBounds?.map((strip) =>
            widened(strip, PAINT_MARGIN, origin),
          ),
        },
        param,
      )
    } finally {
      strips = null
    }
  }
  painter.renderByViewports = function (mainCtx, frame, skeleton) {
    // A scroll too small to change the rounded offsets can still move the origin by a pixel. Univer
    // would only copy the cache then; told of the move, it shifts it.
    const still = frame.diffBounds.length === 0 || (frame.diffX === 0 && frame.diffY === 0)
    const drawn = still && frame.cacheCanvas ? drawnAt.get(frame.cacheCanvas) : undefined
    const shift = drawn ? cacheShift(drawn, cacheOrigin(mainCtx, frame)) : null
    const moved = shift !== null && (shift.diffX !== 0 || shift.diffY !== 0)
    renderByViewports.call(
      this,
      mainCtx,
      moved ? { ...frame, ...shift, diffBounds: [frame.viewBound] } : frame,
      skeleton,
    )
  }
}
