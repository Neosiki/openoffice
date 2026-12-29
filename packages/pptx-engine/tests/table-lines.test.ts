import { describe, expect, it } from 'vitest'
import { parseSlide } from '../src/parse'

/**
 * Which cell's border is drawn where two of them say something of the same line. Every case was
 * drawn and saved again by PowerPoint for Windows.
 */
const GRID = '{5940675A-B579-460E-94D1-54222C63F5DA}'
const PLAIN = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'

type Cells = Record<string, { lines?: string; attrs?: string }>

const ln = (side: string, color: string | null) =>
  color
    ? `<a:ln${side} w="38100"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln${side}>`
    : `<a:ln${side} w="38100"><a:noFill/></a:ln${side}>`

function table(style: string, rows: number, cols: number, cells: Cells) {
  const tc = (r: number, c: number) => {
    const { lines = '', attrs = '' } = cells[`${r}${c}`] ?? {}
    return `<a:tc${attrs}><a:txBody><a:bodyPr/><a:p/></a:txBody><a:tcPr>${lines}</a:tcPr></a:tc>`
  }
  const slide = parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml:
      '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="T"/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="0" y="0"/><a:ext cx="3657600" cy="2743200"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>' +
      `<a:tblPr><a:tableStyleId>${style}</a:tableStyleId></a:tblPr>` +
      `<a:tblGrid>${'<a:gridCol w="914400"/>'.repeat(cols)}</a:tblGrid>` +
      Array.from(
        { length: rows },
        (_r, r) =>
          `<a:tr h="914400">${Array.from({ length: cols }, (_c, c) => tc(r, c)).join('')}</a:tr>`,
      ).join('') +
      '</a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>',
    ctx: {},
  })
  const { lines } = slide.elements[0] as any
  const name = (stroke: any) => (stroke ? stroke.fill.color.slice(1) : '')
  return {
    h: lines.h.map((row: any[]) => row.map(name)),
    v: lines.v.map((row: any[]) => row.map(name)),
  }
}

const RED = 'FF0000'
const BLUE = '0000FF'
const GREEN = '00AA00'
const BLACK = '000000'

describe('a line between two cells', () => {
  it('is what the upper one says of its bottom and the left one of its right', () => {
    const { h, v } = table(PLAIN, 2, 2, {
      '00': { lines: ln('R', RED) + ln('B', RED) },
      '01': { lines: ln('L', BLUE) },
      '10': { lines: ln('T', BLUE) },
    })
    expect(h[1]).toEqual([RED, ''])
    expect(v[0]).toEqual(['', RED, ''])
  })

  it('is not there when that one says so, whatever the other one says', () => {
    const { h } = table(PLAIN, 2, 2, {
      '00': { lines: ln('B', null) },
      '10': { lines: ln('T', RED) },
    })
    expect(h[1]).toEqual(['', ''])
  })

  it('is the line of the style when only the other one says something', () => {
    const say = { '10': { lines: ln('T', RED) }, '01': { lines: ln('L', null) } }
    expect(table(PLAIN, 2, 2, say).h[1]).toEqual(['', ''])
    expect(table(GRID, 2, 2, say)).toMatchObject({
      h: [
        [BLACK, BLACK],
        [BLACK, BLACK],
        [BLACK, BLACK],
      ],
      v: [
        [BLACK, BLACK, BLACK],
        [BLACK, BLACK, BLACK],
      ],
    })
  })
})

describe('a merged cell', () => {
  const wide = { '00': { attrs: ' gridSpan="2"' }, '01': { attrs: ' hMerge="1"' } }

  it('has no lines inside', () => {
    expect(table(GRID, 2, 2, wide).v[0]).toEqual([BLACK, '', BLACK])
  })

  it('has the word along the first column it covers, the cells below it along the others', () => {
    const { h } = table(PLAIN, 2, 2, {
      '00': { ...wide['00'], lines: ln('B', GREEN) },
      '01': { ...wide['01'], lines: ln('B', BLACK) },
      '10': { lines: ln('T', RED) },
      '11': { lines: ln('T', BLUE) },
    })
    expect(h[1]).toEqual([GREEN, BLUE])
    expect(
      table(GRID, 2, 2, { ...wide, '00': { ...wide['00'], lines: ln('B', null) } }).h[1],
    ).toEqual(['', BLACK])
  })

  it('has it along its whole side against another merged cell and around the table', () => {
    const { h } = table(PLAIN, 2, 2, {
      '00': { attrs: ' gridSpan="2"', lines: ln('T', GREEN) + ln('B', RED) },
      '01': { attrs: ' hMerge="1"', lines: ln('T', BLACK) },
      '10': { attrs: ' gridSpan="2"', lines: ln('T', BLUE) + ln('B', BLUE) },
      '11': { attrs: ' hMerge="1"', lines: ln('T', GREEN) + ln('B', GREEN) },
    })
    expect(h).toEqual([
      [GREEN, GREEN],
      [RED, RED],
      [BLUE, BLUE],
    ])
  })

  it('does the same down its sides', () => {
    const { v } = table(PLAIN, 3, 3, {
      '00': { attrs: ' rowSpan="2" gridSpan="2"', lines: ln('R', RED) },
      '01': { attrs: ' rowSpan="2" hMerge="1"' },
      '10': { attrs: ' gridSpan="2" vMerge="1"' },
      '11': { attrs: ' hMerge="1" vMerge="1"', lines: ln('R', BLACK) },
      '12': { lines: ln('L', GREEN) },
    })
    expect(v.map((row: string[]) => row[2])).toEqual([RED, GREEN, ''])
  })
})
