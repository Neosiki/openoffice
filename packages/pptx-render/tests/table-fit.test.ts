/** Fitting a column to its text, against PowerPoint for Windows: the longest line, the cell margins and 1 mm. */
import { describe, expect, it } from 'vitest'
import {
  addTable,
  createBlankPptx,
  editTableCellText,
  mergeTableCells,
  openPptx,
  setTableCellVert,
  type TableElement,
} from '@genoffice/pptx-engine'
import { fittedColumnWidth, HeuristicMetrics } from '../src/index'

const MARGINS = 2 * 91440
const ROOM = 36000

async function table() {
  const opened = await openPptx(await createBlankPptx())
  const offset = { x: 0, y: 0, cx: 3000000, cy: 800000 }
  const { slide, elementId } = addTable(opened, 0, { rows: 3, cols: 3, offset })!
  const text = (row: number, col: number, ...paragraphs: string[]) =>
    editTableCellText(
      slide,
      elementId,
      row,
      col,
      paragraphs.map((text) => ({ runs: [{ text, fontSize: 12 }] })),
    )
  const el = () =>
    opened.deck.slides[0]!.elements.find((e) => e.type === 'table') as unknown as TableElement
  const fit = (col: number) =>
    fittedColumnWidth(el(), col, opened.deck.size, { metrics: new HeuristicMetrics() })
  return { opened, slide, elementId, text, el, fit }
}

describe('fittedColumnWidth', () => {
  it('goes by the longest line of the column, wrapped or not, and by nothing in an empty one', async () => {
    const { text, fit } = await table()
    text(1, 0, 'a much longer line of text here than the column has room for')
    const wide = fit(0)!
    expect(wide).toBeGreaterThan(1000000)
    text(2, 0, 'short', 'a much longer line of text here than the column has room for')
    expect(fit(0)).toBe(wide)
    expect(fit(1)).toBeNull()
  })

  it('adds the margins of the cell and a millimetre', async () => {
    const { text, fit } = await table()
    text(1, 0, 'ab')
    const one = fit(0)! - MARGINS - ROOM
    text(1, 0, 'abab')
    expect(fit(0)! - MARGINS - ROOM).toBeCloseTo(2 * one, -2)
  })

  it('leaves cells over several columns out, and takes turned text by its height', async () => {
    const { opened, slide, elementId, text, fit } = await table()
    text(0, 0, 'a heading over two columns of the table')
    text(1, 0, 'ab')
    text(2, 1, 'a long line that is turned')
    const lying = fit(1)!
    setTableCellVert(slide, elementId, [{ row: 2, col: 1 }], 'vert270')
    expect(fit(1)!).toBeLessThan(lying / 3)
    const heading = fit(0)!
    mergeTableCells(opened, 0, elementId, { kind: 'merge-right', row: 0, col: 0 })
    expect(fit(0)!).toBeLessThan(heading / 3)
  })
})
