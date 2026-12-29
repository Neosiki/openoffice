/**
 * The border commands against what PowerPoint for Windows writes for them (measured on a 4 x 4
 * table, the middle four cells picked).
 */
import { describe, expect, it } from 'vitest'
import {
  addTable,
  createBlankPptx,
  editTableStyle,
  mergeTableCells,
  openPptx,
  savePptx,
  type OpenedPptx,
  type TableStyleEdit,
} from '../src/index'
import { tableBordersXml, type TableBorderPreset } from '../src/table-borders'
import type { TableElement } from '../src/types'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'

const MIDDLE = [1, 2].flatMap((row) => [1, 2].map((col) => ({ row, col })))
const MARK: Record<string, string> = {
  lnL: 'L',
  lnR: 'R',
  lnT: 'T',
  lnB: 'B',
  lnTlToBr: '\\',
  lnBlToTr: '/',
}

async function table(rows = 4, cols = 4) {
  const opened = await openPptx(await createBlankPptx())
  const offset = { x: 0, y: 0, cx: 4000000, cy: 1600000 }
  const { slide, elementId } = addTable(opened, 0, { rows, cols, offset })!
  return { opened, slide, el: slide.elements.find((e) => e.id === elementId) as TableElement }
}

/** The lines each cell states: `-` after one that is taken away, the width in points where it is not 1 */
const said = (xml: string): string[] =>
  [...xml.matchAll(/<a:tr[ >][\s\S]*?<\/a:tr>/g)].map(([tr]) =>
    [...tr.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)]
      .map(([tc]) =>
        [...tc.matchAll(/<a:(lnL|lnR|lnT|lnB|lnTlToBr|lnBlToTr)\s([^>]*)>([\s\S]*?)<\/a:\1>/g)]
          .map(([, tag, attrs, inner]) => {
            const pt = Number(/w="(\d+)"/.exec(attrs!)![1]) / 12700
            return MARK[tag!]! + (inner!.includes('noFill') ? '-' : '') + (pt === 1 ? '' : pt)
          })
          .join(''),
      )
      .map((cell) => cell || '.')
      .join(' '),
  )

describe('the border commands', () => {
  const measured: Array<[TableBorderPreset, string[]]> = [
    ['all', ['. B B .', 'R LRTB LRTB L', 'R LRTB LRTB L', '. T T .']],
    ['outside', ['. B B .', 'R LT RT L', 'R LB RB L', '. T T .']],
    ['inside', ['. . . .', '. RB LB .', '. RT LT .', '. . . .']],
    ['top', ['. B B .', '. T T .', '. . . .', '. . . .']],
    ['bottom', ['. . . .', '. . . .', '. B B .', '. T T .']],
    ['left', ['. . . .', 'R L . .', 'R L . .', '. . . .']],
    ['right', ['. . . .', '. . R L', '. . R L', '. . . .']],
    ['insideH', ['. . . .', '. B B .', '. T T .', '. . . .']],
    ['insideV', ['. . . .', '. R L .', '. R L .', '. . . .']],
    ['diagonalDown', ['. . . .', '. \\ \\ .', '. \\ \\ .', '. . . .']],
    ['diagonalUp', ['. . . .', '. / / .', '. / / .', '. . . .']],
    [
      'none',
      [
        '. B- B- .',
        'R- L-R-T-B-\\-/- L-R-T-B-\\-/- L-',
        'R- L-R-T-B-\\-/- L-R-T-B-\\-/- L-',
        '. T- T- .',
      ],
    ],
  ]
  it.each(measured)('%s', async (preset, cells) => {
    const { el } = await table()
    expect(said(tableBordersXml(el.anchor.originalXml, preset, {}, { cells: MIDDLE }))).toEqual(
      cells,
    )
  })

  it('writes a line as PowerPoint does, and only the pen as it opens follows the theme', async () => {
    const { el } = await table()
    const one = (pen: object) =>
      /<a:lnTlToBr[\s\S]*?<\/a:lnTlToBr>/.exec(
        tableBordersXml(el.anchor.originalXml, 'diagonalDown', pen, { cells: MIDDLE }),
      )![0]
    const rest =
      '<a:round/><a:headEnd type="none" w="med" len="med"/><a:tailEnd type="none" w="med" len="med"/></a:lnTlToBr>'
    expect(one({})).toBe(
      `<a:lnTlToBr w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:prstDash val="solid"/>${rest}`,
    )
    expect(one({ color: '#ff8800', widthEmu: 57150, dash: 'sysDashDot' })).toBe(
      `<a:lnTlToBr w="57150" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="FF8800"/></a:solidFill><a:prstDash val="sysDashDot"/>${rest}`,
    )
  })

  it('takes the lines away when the command is given again, and keeps their width', async () => {
    const { el } = await table()
    const pen = { widthEmu: 38100 }
    const twice = { cells: MIDDLE, toggle: true }
    const once = tableBordersXml(el.anchor.originalXml, 'outside', pen, twice)
    expect(said(once)).toEqual(['. B3 B3 .', 'R3 L3T3 R3T3 L3', 'R3 L3B3 R3B3 L3', '. T3 T3 .'])
    expect(said(tableBordersXml(once, 'outside', pen, twice))).toEqual([
      '. B-3 B-3 .',
      'R-3 L-3T-3 R-3T-3 L-3',
      'R-3 L-3B-3 R-3B-3 L-3',
      '. T-3 T-3 .',
    ])
    // with another pen it draws over them
    expect(said(tableBordersXml(once, 'outside', {}, twice))[0]).toBe('. B B .')
  })

  it('knows a merged cell for one, and leaves the covered ones alone', async () => {
    const { opened, el } = await table()
    const r = mergeTableCells(opened, 0, el.id, {
      kind: 'merge-range',
      row: 1,
      col: 1,
      row2: 2,
      col2: 2,
    })!
    const merged = r.slide.elements.find((e) => e.id === r.elementId) as TableElement
    const xml = merged.anchor.originalXml
    const at = { cells: [{ row: 1, col: 1 }] }
    expect(said(tableBordersXml(xml, 'top', {}, at))).toEqual([
      '. B B .',
      '. T . .',
      '. . . .',
      '. . . .',
    ])
    expect(tableBordersXml(xml, 'inside', {}, at)).toBe(xml)
    expect(said(tableBordersXml(xml, 'outside', {}, at))).toEqual([
      '. B B .',
      'R LRTB . L',
      'R . . L',
      '. T T .',
    ])
  })

  it('goes by what is seen in a table from right to left', async () => {
    const { el } = await table()
    const rtl = el.anchor.originalXml.replace('<a:tblPr ', '<a:tblPr rtl="1" ')
    const at = { cells: MIDDLE }
    expect(said(tableBordersXml(rtl, 'left', {}, at))[1]).toBe('. . R L')
    expect(said(tableBordersXml(rtl, 'diagonalDown', {}, at))[1]).toBe('. / / .')
  })
})

describe('borders in a style edit', () => {
  const edited = async (edit: TableStyleEdit, prepare?: (el: TableElement) => void) => {
    const t = await table(2, 2)
    prepare?.(t.el)
    expect(editTableStyle(t.slide, t.el.id, edit)).toBe(true)
    return { ...t, xml: t.el.anchor.originalXml }
  }
  const valid = async (opened: OpenedPptx) => {
    if (xmllintAvailable()) expect(await validatePptx(await savePptx(opened))).toEqual([])
  }

  it('draws every line when only the pen is named', async () => {
    const { xml, opened } = await edited({ borderColor: '#336699', borderWidthEmu: 25400 })
    expect(said(xml)).toEqual(['L2R2T2B2 L2R2T2B2', 'L2R2T2B2 L2R2T2B2'])
    await valid(opened)
  })

  it('keeps the grid of a table that names no style when one cell gets a line', async () => {
    const { xml, opened } = await edited(
      { borderPreset: 'diagonalUp', cells: [{ row: 0, col: 0 }] },
      (el) => {
        el.anchor.originalXml = el.anchor.originalXml.replace(
          /<a:tableStyleId>[^<]*<\/a:tableStyleId>/,
          '',
        )
      },
    )
    expect(xml).toContain('<a:tableStyleId>{5940675A-B579-460E-94D1-54222C63F5DA}</a:tableStyleId>')
    await valid(opened)
  })

  it('puts the lines before the fill of a cell and gives a cell without properties some', async () => {
    const { xml, opened } = await edited(
      { borderPreset: 'bottom', shadingColor: '#FFFF00' },
      (el) => {
        el.anchor.originalXml = el.anchor.originalXml.replace('<a:tcPr/>', '')
      },
    )
    expect(xml.match(/<a:solidFill><a:srgbClr val="FFFF00"\/>/g)).toHaveLength(4)
    expect(xml).toMatch(/<a:tcPr><a:lnB [\s\S]*?<\/a:lnB><a:solidFill><a:srgbClr val="FFFF00"\/>/)
    await valid(opened)
  })
})
