/** A table resized in proportion, against what PowerPoint for Windows makes of one (17.78 cm to 20 cm wide). */
import { expect, it } from 'vitest'
import {
  addTable,
  createBlankPptx,
  editTableCellText,
  openPptx,
  resizeTable,
  scaleTableText,
  setTableCellMargins,
} from '../src/index'
import type { TableElement } from '../src/types'

const COLS = [914400, 1371600, 1828800, 2286000]
const ROWS = [365760, 457200, 548640, 731520]

it('grows the grid, the text in whole points and the margins of every cell by the same factor', async () => {
  const opened = await openPptx(await createBlankPptx())
  const { slide, elementId } = addTable(opened, 0, {
    rows: 4,
    cols: 4,
    offset: { x: 914400, y: 914400, cx: 6400800, cy: 2103120 },
    colWidthsEmu: COLS,
    rowHeightsEmu: ROWS,
  })!
  const table = slide.elements.find((e) => e.id === elementId) as TableElement
  editTableCellText(slide, elementId, 0, 0, [{ runs: [{ text: 'a', fontSize: 12 }] }])
  editTableCellText(slide, elementId, 1, 1, [{ runs: [{ text: 'b', fontSize: 16, bold: true }] }])
  editTableCellText(slide, elementId, 2, 2, [{ runs: [{ text: 'c' }] }])
  setTableCellMargins(slide, elementId, [{ row: 1, col: 1 }], { l: 45720 })

  const by = 7200000 / 6400800
  expect(resizeTable(slide, elementId, 7200000, Math.round(2103120 * by))).toBe(true)
  expect(scaleTableText(slide, elementId, by)).toBe(true)
  expect(table.colWidths).toEqual([1028571, 1542857, 2057143, 2571429])
  const heights = [411429, 514286, 617143, 822857]
  expect(table.rowHeights.map((h, i) => Math.abs(h - heights[i]!) <= 1)).not.toContain(false)

  const xml = table.anchor.originalXml
  const cells = [...xml.matchAll(/<a:tc>[\s\S]*?<\/a:tc>/g)].map(([tc]) => tc)
  expect(cells[0]).toContain('sz="1300"')
  expect(cells[0]).toContain('marL="102857" marR="102857" marT="51429" marB="51429"')
  expect(cells[5]).toContain('sz="1800"')
  expect(cells[5]).toContain('marL="51429" marR="102857" marT="51429" marB="51429"')
  // text that states no size had the default, 18 pt; the mark of an empty cell grows with it
  expect(cells[10]).toContain('sz="2000"')
  expect(cells[15]).toMatch(/<a:endParaRPr[^>]* sz="2000"/)
  expect(table.rows[1]![1]!.text!.insets).toEqual({ l: 51429, r: 102857, t: 51429, b: 51429 })
})
