/**
 * A format of whole columns is the one of their blank cells. A cell that the
 * same save writes for the first time has to have it too: in the file, a cell
 * without a format of its own shows none, not that of its column.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'

type Plan = Parameters<typeof planCellEditsToXlsx>
type Fill = NonNullable<Plan[24]>[number]
type Ranges = NonNullable<Plan[29]>

const NS = 'http://schemas.openxmlformats.org'
async function workbook(rows: string): Promise<Buffer> {
  const zip = new JSZip()
  const relation = (id: string, type: string, target: string): string =>
    `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
  )
  zip.file('_rels/.rels', relation('rId1', 'officeDocument', 'xl/workbook.xml'))
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file('xl/_rels/workbook.xml.rels', relation('rId1', 'worksheet', 'worksheets/sheet1.xml'))
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

const BOLD = { bold: true }
/** Bold for the columns B and C, as the app sends it. */
const COLUMNS: Plan[2] = [
  { sheetName: 'Data', ops: [{ kind: 'set-col-style', start: 1, end: 2, style: BOLD }] },
]
const WHOLE: Ranges = [
  {
    ...{ sheetName: 'Data', startRow: 0, endRow: 1_048_575, startColumn: 1, endColumn: 2 },
    ...{ style: BOLD, wholeColumns: true },
  },
]
const value = (row: number, column: number, content: number) => ({
  ...{ sheetName: 'Data', row, column, writeValue: true },
  cell: { value: content, formula: undefined },
})

/** The cells after a save with the format, and the index of bold. */
async function cellsAfter(
  rows: string,
  edits: Plan[1],
  fills: readonly Fill[] = [],
  ranges: Ranges = WHOLE,
): Promise<{ cells: Record<string, string>; bold: string }> {
  const source = await workbook(rows)
  const args: unknown[] = [await createBufferEntrySource(source), edits, COLUMNS]
  args[24] = fills
  args[29] = ranges
  const plan = await planCellEditsToXlsx(...(args as unknown as Plan))
  const zip = await JSZip.loadAsync((await assembleWithJsZip(source, plan)).buffer)
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  const styles = [...xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*)>/g)].map(([, at, rest]) => [
    at,
    / s="(\d+)"/.exec(rest!)?.[1] ?? 'none',
  ])
  const bold = / style="(\d+)"/.exec(/<col [^>]*>/.exec(xml)![0])![1]!
  return { cells: Object.fromEntries(styles) as Record<string, string>, bold }
}

describe('a cell written into columns that got a format', () => {
  it('has it, whether a value or a filled range made the cell', async () => {
    const area = { startRow: 3, endRow: 4, startColumn: 2, endColumn: 3 }
    const { cells, bold } = await cellsAfter(
      '<row r="1"><c r="B1"><v>1</v></c></row>',
      [value(0, 1, 5), value(0, 2, 6), value(0, 3, 7), value(8, 1, 8)],
      [{ sheetName: 'Data', ...area, value: 9 }],
    )
    expect(cells).toEqual({
      ...{ B1: bold, C1: bold, D1: 'none', B9: bold },
      ...{ C4: bold, D4: 'none', C5: bold, D5: 'none' },
    })
  })

  it('adds to it what the cell gets on its own, or gives it up', async () => {
    const own = { sheetName: 'Data', column: 1, writeValue: false } as const
    const cell = { value: null, formula: undefined }
    const { cells, bold } = await cellsAfter('', [
      { ...own, row: 0, cell, style: { italic: true } },
      { ...own, row: 1, cell, style: BOLD },
      { ...own, row: 2, cell, styleReset: true },
    ])
    expect(['none', '0', bold]).not.toContain(cells.B1)
    expect(cells.B2).toBe(bold)
    expect(cells.B3 ?? '0').toBe('0')
  })

  it('is as before where no whole columns were given a format', async () => {
    const { cells } = await cellsAfter('', [value(0, 1, 5)], [], [])
    expect(cells).toEqual({ B1: 'none' })
  })
})
