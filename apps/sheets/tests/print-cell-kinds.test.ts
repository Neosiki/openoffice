/**
 * A number under a format prints like a number: the grid answers with the text
 * it shows for one, and the page went by that ("1,234,567" on the left, TRUE as 1).
 */
import { CellValueType } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import type { EffectivePageSetup } from '../src/renderer/print-settings'
import { layoutSheetPrint, type PrintWorksheet } from '../src/renderer/print-html'

/** What the cell shows in the grid, and what it holds. */
type Cell = readonly [shown: string, v: unknown, t?: CellValueType]

function worksheet(rows: readonly (readonly Cell[])[]): PrintWorksheet {
  type Box = readonly [row: number, column: number, height?: number, width?: number]
  const block = <T>([row, column, height = 1, width = 1]: Box, of: (cell: Cell) => T): T[][] =>
    rows.slice(row, row + height).map((cells) => cells.slice(column, column + width).map(of))
  return {
    getLastRow: () => rows.length - 1,
    getLastColumn: () => rows[0]!.length - 1,
    getRowHeight: () => 20,
    getColumnWidth: () => 64,
    getMergedRanges: () => [],
    getRange: ((...box: Box) => ({
      getDisplayValues: () => block(box, ([shown]) => shown),
      getValues: () => block(box, ([shown]) => shown),
      getCellDataGrid: () => block(box, ([, v, t]) => (v === undefined ? null : { v, t })),
      getCellStyleData: () => null,
    })) as PrintWorksheet['getRange'],
  }
}

const setup = {
  orientation: 'portrait',
  paperSize: 9,
  scale: 100,
  fitToPage: false,
  margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  printGridlines: false,
  printHeadings: false,
  printAreas: [],
  printTitles: null,
  printTitleColumns: null,
  header: null,
  footer: null,
  firstPage: null,
  evenPages: null,
  headerFooterScaleWithDoc: true,
  headerFooterPictures: [],
} as unknown as EffectivePageSetup

const { BOOLEAN, NUMBER, STRING } = CellValueType
const print = (rows: readonly (readonly Cell[])[], change: Partial<EffectivePageSetup> = {}) =>
  layoutSheetPrint(worksheet(rows), { ...setup, ...change }, 'Book', 'S1')
    .pages.map((page) => page.body)
    .join('\n')

/** The markup of the cell that shows a text. */
const cellOf = (html: string, text: string): string =>
  html.split('<td').find((cell) => cell.includes(`<span>${text}</span>`)) ?? ''

describe('cells as they print', () => {
  it('puts a number to the right whatever its format shows', () => {
    const html = print([
      [
        ['1,234,567', 1234567, NUMBER],
        ['25.6%', 0.256, NUMBER],
        ['2026-08-20', 46254, NUMBER],
        ['0123', '0123', STRING],
      ],
    ])
    for (const shown of ['1,234,567', '25.6%', '2026-08-20']) {
      expect(cellOf(html, shown), shown).toContain('text-align:right')
    }
    expect(cellOf(html, '0123')).toContain('text-align:left')
  })

  it('does not let a formatted number run over the cells beside it', () => {
    const blank: Cell = ['', undefined]
    const row = (shown: string, v: unknown, t: CellValueType): Cell[] => [[shown, v, t], blank]
    expect(print([row('1,234,567', 1234567, NUMBER)])).not.toContain('overflow:visible')
    expect(print([row('1,234,567', '1,234,567', STRING)])).toContain('overflow:visible')
  })

  it('prints logical values as words in the middle, in a repeated title row too', () => {
    const flags: Cell[] = [
      ['1', 1, BOOLEAN],
      ['0', 0, BOOLEAN],
    ]
    const html = print(
      [
        flags,
        [
          ['x', 'x', STRING],
          ['y', 'y', STRING],
        ],
      ],
      { printTitles: '1:1' },
    )
    expect(cellOf(html, 'TRUE')).toContain('text-align:center')
    expect(cellOf(html, 'FALSE')).toContain('text-align:center')
    expect(html).not.toMatch(/<span>[01]<\/span>/)
  })
})
