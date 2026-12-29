// Where a page and a height on it stand among the pages as they show now.
import { geomDispSize, pdfToView } from '../../../../../../../pdf/src/shared/page-geom'
import type { PdfOpenedDocument } from '../model'
import { slotIndex, type PdfPageSlots } from '../pendingPages'
import { shownPageGeom, type ShownPageChanges } from '../shownPage'

export interface ContentsPlace {
  /** Place of a page among those shown; -1 when it is not. */
  readonly positionOf: (pageIndex: number) => number
  /** How far down its page a height in user space is (0..1). */
  readonly fractionOf: (pageIndex: number, top: number) => number
}

export function contentsPlace(
  model: Pick<PdfOpenedDocument, 'pages'>,
  {
    pageSlots,
    ...changes
  }: Pick<ShownPageChanges, 'rotationDeltas' | 'pageGrowth'> & {
    readonly pageSlots?: PdfPageSlots
  },
): ContentsPlace {
  const slots = pageSlots && slotIndex(pageSlots.order)
  const positionOf = (pageIndex: number) =>
    slots ? (slots.get(pageIndex) ?? -1) : pageIndex < model.pages.length ? pageIndex : -1
  return {
    positionOf,
    fractionOf(pageIndex: number, top: number) {
      const geom = shownPageGeom(model, pageIndex, { ...changes, pending: pageSlots?.pending })
      const [, y] = pdfToView(geom, geom.x0 ?? 0, top)
      return Math.min(Math.max(y / (geomDispSize(geom).height || 1), 0), 1)
    },
  }
}
