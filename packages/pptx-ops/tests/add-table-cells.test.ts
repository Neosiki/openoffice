import { createBlankPptx, openPptx, savePptx, type TableElement } from '@genoffice/pptx-engine'
import { describe, expect, it } from 'vitest'
import { runTxn } from '../src/index'

const line = { color: '#C00000', widthEmu: 6350 }
const none = { l: null, r: null, t: null, b: null }
const add = (over: object = {}) => ({
  op: 'addTable',
  target: { slide: 0 },
  rows: 1,
  cols: 2,
  offset: { x: 0, y: 0, cx: 2_000_000, cy: 400_000 },
  colWidthsEmu: [1_500_000, 500_000],
  rowHeightsEmu: [400_000],
  cells: [
    [
      {
        paragraphs: [{ runs: [{ text: '가', bold: true, fontSize: 11 }], align: 'right' }],
        fillColor: '#FFE699',
        lines: { ...none, b: line },
      },
      { paragraphs: [{ runs: [{ text: '나' }] }], lines: none },
    ],
  ],
  ...over,
})

describe('addTable with cells of its own look', () => {
  it('writes the widths, the text, the fill and the line of each edge, and takes no table style', async () => {
    const opened = await openPptx(await createBlankPptx())
    const r = runTxn(opened, { ops: [add()] })
    expect(r.applied).toBe(true)
    const { deck, archive } = await openPptx(await savePptx(opened))
    const table = deck.slides[0]!.elements.at(-1) as TableElement
    expect(table.type).toBe('table')
    const xml = archive.readText(deck.slides[0]!.path)!
    expect(xml).toContain('<a:gridCol w="1500000"/><a:gridCol w="500000"/>')
    expect(xml).not.toContain('tableStyleId')
    expect(xml).toMatch(/<a:lnB w="6350"[^>]*><a:solidFill><a:srgbClr val="C00000"\/>/)
    // an edge without a line says so: left unsaid, PowerPoint draws one
    expect(xml.match(/<a:ln[LRTB] w="12700"><a:noFill\/>/g)).toHaveLength(7)
    expect(xml).toMatch(/<\/a:lnB><a:solidFill><a:srgbClr val="FFE699"\/>/)
  })

  it('refuses cells that do not fill the grid, or a grid without sizes', async () => {
    const opened = await openPptx(await createBlankPptx())
    for (const over of [
      { cells: [[{ lines: none }]] },
      { cells: [] },
      { rowHeightsEmu: undefined },
    ])
      expect(runTxn(opened, { ops: [add(over)] }).applied).toBe(false)
  })
})
