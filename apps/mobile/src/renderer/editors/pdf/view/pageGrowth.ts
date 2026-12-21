// A page grown by an unsaved "add margin" (spec S11): how the viewer and the edit layers see
// it before the save writes the bigger box. The margin is added on the side the page is shown
// on (after its rotation), so the original content stays at the shown top-left corner and the
// mapping between PDF points and the page box does not change: only the box gets bigger, and
// the new part is plain paper.
import type { PageGeom } from '../../../../../../pdf/src/shared/page-geom'
import { normRot } from '../../../../../../pdf/src/shared/page-geom'
import type { PageMarginInput } from '../../../../../../pdf/src/shared/ipc'

/** One unsaved margin: the shown side and its width in PDF points (as `setPageMargin`). */
export interface PageGrowth {
  readonly side: 'right' | 'bottom'
  readonly amount: number
}

/**
 * `geom` with the margin added, like the save's `growPageMargin` on the final rotation: the
 * edge shown on `side` moves out by `amount` points. A missing or empty growth returns `geom`.
 */
export function grownPageGeom(geom: PageGeom, growth: PageGrowth | undefined): PageGeom {
  if (!growth || !(growth.amount > 0)) return geom
  const unit = geom.userUnit ?? 1
  const a = growth.amount
  const x0 = geom.x0 ?? 0
  const y0 = geom.y0 ?? 0
  const rot = normRot(geom.rot)
  // which box edge is shown on the side (same table as apps/pdf/src/main/page-margin.ts)
  const edge =
    growth.side === 'right'
      ? ({ 0: 'x2', 90: 'y2', 180: 'x1', 270: 'y1' } as const)[rot as 0 | 90 | 180 | 270]
      : ({ 0: 'y1', 90: 'x2', 180: 'y2', 270: 'x1' } as const)[rot as 0 | 90 | 180 | 270]
  switch (edge) {
    case 'x2':
      return { ...geom, pw: geom.pw + a * unit }
    case 'y2':
      return { ...geom, ph: geom.ph + a * unit }
    case 'x1':
      return { ...geom, pw: geom.pw + a * unit, x0: x0 - a }
    case 'y1':
      return { ...geom, ph: geom.ph + a * unit, y0: y0 - a }
    default:
      return geom
  }
}

/** The pending grows of `setPageMargin` by page; undefined when there are none. */
export function pendingGrowth(
  margins: ReadonlyMap<number, PageMarginInput> | undefined,
): ReadonlyMap<number, PageGrowth> | undefined {
  if (!margins || margins.size === 0) return undefined
  const out = new Map<number, PageGrowth>()
  for (const [page, m] of margins) {
    if (!('remove' in m)) out.set(page, { side: m.side, amount: m.amount })
  }
  return out.size > 0 ? out : undefined
}
