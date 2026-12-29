import { describe, it, expect } from 'vitest'
import {
  addTable,
  createBlankPptx,
  drawTable,
  drawTableLine,
  mergeTableCells,
  openPptx,
  savePptx,
  type TableLineOp,
} from '../src/index'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import type { TableElement } from '../src/types'

const PT = 12700
const COL = 200 * PT
const ROW = 80 * PT

/** The table PowerPoint was measured with: 3 × 3 cells of 200 × 80 pt */
async function measured() {
  const opened = await openPptx(await createBlankPptx())
  const r = addTable(opened, 0, {
    rows: 3,
    cols: 3,
    offset: { x: 0, y: 0, cx: 3 * COL, cy: 3 * ROW },
  })!
  return { opened, id: r.elementId }
}
type Opened = Awaited<ReturnType<typeof measured>>['opened']
const tableIn = (opened: Opened, id: string) =>
  opened.deck.slides[0]!.elements.find((e) => e.id === id) as TableElement
/** The table as a picture: the same letter for the same cell */
function picture(t: TableElement): string[] {
  const at: string[][] = t.rows.map(() => [])
  let n = 0
  t.rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell.merged) return
      const name = String.fromCharCode(97 + n++)
      for (let i = r; i < r + (cell.rowSpan ?? 1); i++)
        for (let j = c; j < c + (cell.gridSpan ?? 1); j++) at[i]![j] = name
    }),
  )
  return at.map((row) => row.join(''))
}
const linesOf = (t: TableElement) =>
  [...t.anchor.originalXml.matchAll(/<a:tr [\s\S]*?<\/a:tr>/g)].flatMap(([tr], r) =>
    [...tr.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)].flatMap(([tc], c) =>
      [...tc.matchAll(/<a:(ln[LRTB])[^>]*>([\s\S]*?)<\/a:\1>/g)].map(
        ([, tag, body]) => `${r}${c} ${tag}${body!.includes('noFill') ? ' none' : ''}`,
      ),
    ),
  )
const pt = (op: Pick<TableLineOp, 'axis' | 'at' | 'from' | 'to'> & Partial<TableLineOp>) =>
  ({
    tool: 'pen',
    near: 6 * PT,
    ...op,
    at: op.at * PT,
    from: op.from * PT,
    to: op.to * PT,
  }) as TableLineOp
async function drawn(...ops: Array<Parameters<typeof pt>[0]>) {
  const { opened, id } = await measured()
  let now = id
  for (const op of ops) now = drawTableLine(opened, 0, now, pt(op))!.elementId
  return { opened, id: now, t: tableIn(opened, now) }
}

describe('the table pen', () => {
  it('divides only the cell it passes, where it was drawn', async () => {
    const { t } = await drawn({ axis: 'cols', at: 60, from: 5, to: 75 })
    expect(t.colWidths.map((w) => w / PT)).toEqual([60, 140, 200, 200])
    expect(picture(t)).toEqual(['abcd', 'eefg', 'hhij'])
    expect(linesOf(t)).toEqual(['00 lnR', '01 lnL'])
  })

  it('takes a line half way for the whole cell, and one just over the edge for nothing', async () => {
    expect(picture((await drawn({ axis: 'cols', at: 60, from: 5, to: 40 })).t)[0]).toBe('abcd')
    expect(picture((await drawn({ axis: 'cols', at: 60, from: 5, to: 84 })).t)).toEqual([
      'abcd',
      'eefg',
      'hhij',
    ])
    expect(picture((await drawn({ axis: 'cols', at: 60, from: 5, to: 155 })).t)).toEqual([
      'abcd',
      'efgh',
      'iijk',
    ])
  })

  it('divides across as it does down', async () => {
    const { t } = await drawn({ axis: 'rows', at: 30, from: 10, to: 390 })
    expect(t.rowHeights.map((h) => h / PT)).toEqual([30, 50, 80, 80])
    expect(picture(t)).toEqual(['abc', 'dec', 'fgh', 'ijk'])
    expect(linesOf(t)).toEqual(['00 lnB', '01 lnB', '10 lnT', '11 lnT'])
  })

  it('takes the drawn height of a row, not that of the file', async () => {
    const { t } = await drawn({
      axis: 'rows',
      at: 90,
      from: 10,
      to: 190,
      rowHeights: [120 * PT, ROW, ROW],
    })
    expect(t.rowHeights.map((h) => h / PT)).toEqual([90, 30, 80, 80])
  })

  it('gives a line that is there the pen, and the edge of the table too', async () => {
    const along = await drawn({ axis: 'cols', at: 204, from: 5, to: 75 })
    expect(picture(along.t)).toEqual(['abc', 'def', 'ghi'])
    expect(linesOf(along.t)).toEqual(['00 lnR', '01 lnL'])
    const edge = await drawn({ axis: 'rows', at: 1, from: 5, to: 390 })
    expect(linesOf(edge.t)).toEqual(['00 lnT', '01 lnT'])
    const last = await drawn({ axis: 'cols', at: 600, from: 5, to: 75 })
    expect(linesOf(last.t)).toEqual(['02 lnR'])
  })

  it('divides a merged cell where it was joined without a column more', async () => {
    const { opened, id } = await measured()
    const m = mergeTableCells(opened, 0, id, { kind: 'merge-right', row: 0, col: 0 })!
    const r = drawTableLine(opened, 0, m.elementId, pt({ axis: 'cols', at: 200, from: 5, to: 75 }))!
    const t = tableIn(opened, r.elementId)
    expect(t.colWidths).toHaveLength(3)
    expect(picture(t)).toEqual(['abc', 'def', 'ghi'])
  })

  it('goes on in what it has drawn', async () => {
    const { t } = await drawn(
      { axis: 'cols', at: 60, from: 5, to: 75 },
      { axis: 'rows', at: 120, from: 10, to: 190 },
    )
    expect(t.rowHeights.map((h) => h / PT)).toEqual([80, 40, 40, 80])
    expect(picture(t)).toEqual(['abcd', 'eefg', 'hhfg', 'iijk'])
  })

  it('does nothing beside the table', async () => {
    const { opened, id } = await measured()
    for (const op of [
      { axis: 'cols', at: 700, from: 5, to: 75 },
      { axis: 'cols', at: 60, from: 300, to: 400 },
      { axis: 'cols', at: 60, from: -90, to: -40 },
    ] as const)
      expect(drawTableLine(opened, 0, id, pt(op))).toBeNull()
  })
})

describe('the table eraser', () => {
  const erase = { tool: 'eraser' } as const
  it('joins the cells on both sides of the line', async () => {
    const one = await drawn({ ...erase, axis: 'cols', at: 200, from: 40, to: 41 })
    expect(picture(one.t)).toEqual(['aab', 'cde', 'fgh'])
    const two = await drawn({ ...erase, axis: 'cols', at: 200, from: 10, to: 150 })
    expect(picture(two.t)).toEqual(['aab', 'ccd', 'efg'])
    const across = await drawn({ ...erase, axis: 'rows', at: 80, from: 100, to: 101 })
    expect(picture(across.t)).toEqual(['abc', 'ade', 'fgh'])
  })

  it('takes the line alone where the cells make no rectangle', async () => {
    const { opened, id } = await measured()
    const m = mergeTableCells(opened, 0, id, { kind: 'merge-down', row: 0, col: 0 })!
    const r = drawTableLine(
      opened,
      0,
      m.elementId,
      pt({ ...erase, axis: 'cols', at: 200, from: 40, to: 41 }),
    )!
    const t = tableIn(opened, r.elementId)
    expect(picture(t)).toEqual(['abc', 'ade', 'fgh'])
    expect(linesOf(t)).toEqual(['00 lnR none', '01 lnL none'])
    // over all of the merged cell's side they do
    const all = drawTableLine(
      opened,
      0,
      r.elementId,
      pt({ ...erase, axis: 'cols', at: 200, from: 10, to: 150 }),
    )!
    expect(picture(tableIn(opened, all.elementId))).toEqual(['aab', 'aac', 'def'])
  })

  it('leaves the edge of the table and the inside of a cell alone', async () => {
    const { opened, id } = await measured()
    for (const at of [0, 100, 600])
      expect(
        drawTableLine(opened, 0, id, pt({ ...erase, axis: 'cols', at, from: 40, to: 41 })),
      ).toBeNull()
  })
})

describe('a table from right to left', () => {
  it('has the line on the side it was drawn', async () => {
    const { opened, id } = await measured()
    const table = tableIn(opened, id)
    table.anchor.originalXml = table.anchor.originalXml.replace('<a:tblPr', '<a:tblPr rtl="1"')
    const r = drawTableLine(opened, 0, id, pt({ axis: 'cols', at: 60, from: 5, to: 75 }))!
    expect(linesOf(tableIn(opened, r.elementId))).toEqual(['00 lnR', '01 lnL'])
  })
})

describe('a new table drawn', () => {
  it('is one cell without a style, framed by the pen', async () => {
    const { opened } = await measured()
    const offset = { x: PT, y: PT, cx: 270 * PT, cy: 90 * PT }
    const t = tableIn(opened, drawTable(opened, 0, offset)!.elementId)
    expect(picture(t)).toEqual(['a'])
    expect(t.anchor.originalXml).not.toContain('tableStyleId')
    expect(linesOf(t)).toEqual(['00 lnL', '00 lnR', '00 lnT', '00 lnB'])
    expect(t.anchor.originalXml).toContain('<a:schemeClr val="tx1"/>')
  })
})

describe.skipIf(!xmllintAvailable() && !process.env.CI)('schema', () => {
  it('takes a table drawn in', async () => {
    const { opened } = await drawn(
      { axis: 'cols', at: 60, from: 5, to: 75 },
      { axis: 'rows', at: 120, from: 10, to: 590 },
      { tool: 'eraser', axis: 'cols', at: 400, from: 10, to: 70 },
    )
    drawTable(opened, 0, { x: 0, y: 0, cx: COL, cy: ROW }, { widthEmu: 38100, dash: 'dash' })
    expect(opened.deck.slides[0]!.elements.filter((e) => e.type === 'table')).toHaveLength(2)
    expect(await validatePptx(await savePptx(opened))).toEqual([])
  })
})
