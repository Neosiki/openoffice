/**
 * What PowerPoint does to a box once its text, or the room for it, has changed: a box that
 * shrinks its text gets a new ratio, one that follows its text a new size. Measured on
 * PowerPoint for Windows (1,500 fits, 50 kinds of growing box).
 */
import type { EmuRect, Paragraph, TextElement } from '@genoffice/pptx-engine'
import { boxTextInput } from './build-slide'
import { emuToPx, ptToPx } from './coords'
import {
  columnsHeight,
  fitText,
  layoutText,
  type LaidText,
  type TextLayoutInput,
  type TextShrink,
} from './text-layout'

export interface RefitContext extends Pick<
  TextLayoutInput,
  'metrics' | 'vp' | 'media' | 'defaultEaLang'
> {
  /** The box as it is drawn (px); a member of a scaled group is drawn larger than it is written */
  box: { w: number; h: number }
}

export interface TextRefit {
  /** The ratio to store, for a box that shrinks its text */
  shrink?: TextShrink
  /** The new place of a box that follows its text (EMU, in the space the element is written in) */
  offset?: EmuRect
}

/** What a growing box takes beyond its lines: about 1%, and a hair that is wider across. */
const GROW_SHARE = 1 + 10 / 1024
const GROW_HEIGHT_PT = 9 / 128
const GROW_WIDTH_PT = 9 / 64
/** Below this a box counts as the size it should be */
const SAME_PT = 0.05
const TITLES = new Set(['title', 'ctrTitle'])

/** What an edit changes about the box of `el`; null when the box is right as it is. */
export function refitText(el: TextElement, ctx: RefitContext): TextRefit | null {
  const body = el.text
  if (!body?.paragraphs.length) return null
  if (body.autofit === 'shrink') {
    const shrink = fitText(
      { ...ctx, ...boxTextInput(el, body, ctx.box) },
      TITLES.has(el.placeholder ?? ''),
    )
    const same =
      Math.abs(shrink.fontScale - (body.fontScale ?? 1)) < 0.005 &&
      Math.abs(shrink.lnSpcReduction - (body.lnSpcReduction ?? 0)) < 0.005
    return same ? null : { shrink }
  }
  // warped text is stretched to its box, whatever the box says about growing
  if (body.autofit !== 'resize' || body.txWarp) return null
  const size = grownSize(el, ctx)
  const same = ptToPx(SAME_PT, ctx.vp.scale)
  if (Math.abs(size.w - ctx.box.w) < same && Math.abs(size.h - ctx.box.h) < same) return null
  return { offset: placeGrown(el, ctx, size) }
}

function grownSize(el: TextElement, ctx: RefitContext): { w: number; h: number } {
  const body = el.text!
  const pt = (n: number): number => ptToPx(n, ctx.vp.scale)
  const size = { ...ctx.box }
  let before: { size: number; want: number } | undefined
  // Lines follow one another down the box, or across it when the text is turned
  const across = body.vert ? 'w' : 'h'
  const columns = body.vert ? 1 : (body.numCol ?? 1)
  for (let i = 0; i < 20; i++) {
    // Columns are evened out: their lines are laid out in a box that never fills the first one
    const input = boxTextInput(el, body, size)
    const laid = layoutText({ ...ctx, ...input, ...(columns > 1 ? { boxHeightPx: Infinity } : {}) })
    const { l, t, r, b } = laid.insets
    const width = (px: number): number => px * GROW_SHARE + pt(GROW_WIDTH_PT) + l + r
    const height = (px: number): number => px * GROW_SHARE + pt(GROW_HEIGHT_PT) + t + b
    const want = {
      w: body.vert ? width(laid.stackedPx) : body.wrap === false ? width(longest(laid)) : size.w,
      h: body.vert
        ? body.wrap === false
          ? height(longest(laid))
          : size.h
        : height(columns > 1 ? columnsHeight(laid.lines, columns) : laid.stackedPx),
    }
    if (Math.abs(want.w - size.w) < pt(0.005) && Math.abs(want.h - size.h) < pt(0.005)) break
    // The room a shape keeps from its sides grows along with it: head for where the two meet
    const share =
      before && Math.abs(size[across] - before.size) > 1e-6
        ? Math.min(Math.max((want[across] - before.want) / (size[across] - before.size), 0), 0.95)
        : 0
    before = { size: size[across], want: want[across] }
    const next = size[across] + (want[across] - size[across]) / (1 - share)
    size.w = want.w
    size.h = want.h
    size[across] = next
  }
  return size
}

/** Length of the longest line, from where its paragraph starts (px). */
export function longest(laid: Pick<LaidText, 'lines' | 'vert'>): number {
  let max = 0
  for (const line of laid.lines) {
    let start = Infinity
    let end = -Infinity
    for (const run of line.runs) {
      const at = laid.vert ? run.baselineY : run.x
      start = Math.min(start, at)
      end = Math.max(end, at + run.widthPx)
    }
    const own = line.align === 'center' || line.align === 'right' ? start : Math.min(start, 0)
    if (end > own) max = Math.max(max, end - own)
  }
  return max
}

/** Which part of a box stays where it is while the box grows: 0 = its left or top, 1 = the other side. */
function held(p: Paragraph | undefined): number {
  const align = p?.align ?? (p?.rtl ? 'right' : 'left')
  return align === 'left' ? 0 : align === 'right' ? 1 : 0.5
}

function placeGrown(el: TextElement, ctx: RefitContext, size: { w: number; h: number }): EmuRect {
  const body = el.text!
  const o = el.transform.offset
  const grown = (emu: number, from: number, to: number): number =>
    Math.max(
      1,
      Math.round(from > 0 && emu > 0 ? (emu * to) / from : (to / emuToPx(1e6, ctx.vp.scale)) * 1e6),
    )
  const cx = grown(o.cx, ctx.box.w, size.w)
  const cy = grown(o.cy, ctx.box.h, size.h)
  const anchor = body.anchor === 'middle' ? 0.5 : body.anchor === 'bottom' ? 1 : 0
  const along = held(body.paragraphs[0])
  // A turned box keeps its centre. Any other one keeps the side its text is held to: the lines of
  // vertical text start at the right, except where they run left to right
  const leftFirst = body.vert === 'vert270' || body.vert === 'wordArtVert'
  const keep = el.transform.rot
    ? { x: 0.5, y: 0.5 }
    : body.vert
      ? { x: leftFirst ? anchor : 1 - anchor, y: along }
      : { x: along, y: anchor }
  return {
    x: Math.round(o.x - (cx - o.cx) * keep.x),
    y: Math.round(o.y - (cy - o.cy) * keep.y),
    cx,
    cy,
  }
}
