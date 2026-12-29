import type { SlideSize, TableElement } from '@genoffice/pptx-engine'
import { tableRowGridCols } from '@genoffice/pptx-engine/table-grid'
import { EMU_PER_PX_96, makeViewport } from './coords'
import { longest } from './refit'
import { layoutText, type TextLayoutInput } from './text-layout'

/** What PowerPoint leaves free beside the longest line of a column: 1 mm */
const ROOM_EMU = 36000
/** Room for any line to stand unbroken (px) */
const WIDE = 1e6

/**
 * How wide a column is (EMU) when every paragraph in it stands on one line, as PowerPoint makes it on
 * a double-click on the column's edge (measured there). Cells over several columns have no say; null
 * when there is no text to go by.
 */
export function fittedColumnWidth(
  el: Pick<TableElement, 'rows'>,
  col: number,
  size: SlideSize,
  ctx: Pick<TextLayoutInput, 'metrics' | 'media' | 'defaultEaLang'>,
): number | null {
  const vp = makeViewport(size, size.cx / EMU_PER_PX_96)
  let px = 0
  for (const row of el.rows) {
    const at = tableRowGridCols(row)
    row.forEach((cell, i) => {
      if (at[i] !== col || cell.merged || (cell.gridSpan ?? 1) > 1) return
      if (!cell.text?.paragraphs.some((p) => p.runs.some((r) => r.text))) return
      const laid = layoutText({
        ...ctx,
        vp,
        body: cell.text,
        boxWidthPx: WIDE,
        boxHeightPx: WIDE,
      })
      const text = cell.text.vert ? laid.stackedPx : longest(laid)
      px = Math.max(px, text + laid.insets.l + laid.insets.r)
    })
  }
  return px ? Math.round((px / vp.scale) * EMU_PER_PX_96) + ROOM_EMU : null
}
