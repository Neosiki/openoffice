/**
 * Results in place of formulas, and then the column they read is deleted: the
 * formulas are still in the file, but the save writes over them and must not
 * stop at them.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import { placeAfter, type StructuralOp } from '../src/gateway/xlsx-structure'

type Plan = Parameters<typeof planCellEditsToXlsx>
type Fill = NonNullable<Plan[24]>[number]

const NS = 'http://schemas.openxmlformats.org'
const relations = (items: readonly string[]): string =>
  `<Relationships xmlns="${NS}/package/2006/relationships">${items.join('')}</Relationships>`
const relation = (id: string, type: string, target: string): string =>
  `<Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/${type}" Target="${target}"/>`

/** A workbook of the sheets Data and Other. */
async function workbook(data: string, other = ''): Promise<Buffer> {
  const zip = new JSZip()
  const sheet = (rows: string): string =>
    `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
  )
  zip.file('_rels/.rels', relations([relation('rId1', 'officeDocument', 'xl/workbook.xml')]))
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    relations([
      relation('rId1', 'worksheet', 'worksheets/sheet1.xml'),
      relation('rId2', 'worksheet', 'worksheets/sheet2.xml'),
    ]),
  )
  zip.file('xl/worksheets/sheet1.xml', sheet(data))
  zip.file('xl/worksheets/sheet2.xml', sheet(other))
  return zip.generateAsync({ type: 'nodebuffer' })
}

const DELETE_A: StructuralOp = { kind: 'remove-cols', index: 0, count: 1 }
const value = (row: number, column: number, content: number | null, sheetName = 'Data') => ({
  ...{ sheetName, row, column, writeValue: true },
  cell: { value: content, formula: undefined },
})

/** The rows of Data and Other after a save. */
async function saved(
  source: Buffer,
  edits: Plan[1],
  ops: Plan[2],
  fills: readonly Fill[] = [],
): Promise<string[]> {
  const args: unknown[] = [await createBufferEntrySource(source), edits, ops]
  args[24] = fills
  const plan = await planCellEditsToXlsx(...(args as unknown as Plan))
  const zip = await JSZip.loadAsync((await assembleWithJsZip(source, plan)).buffer)
  const rowsOf = async (path: string): Promise<string> =>
    /<sheetData>(.*)<\/sheetData>/s.exec(await zip.file(path)!.async('string'))?.[1] ?? ''
  return [await rowsOf('xl/worksheets/sheet1.xml'), await rowsOf('xl/worksheets/sheet2.xml')]
}
const onData = (...ops: StructuralOp[]) => [{ sheetName: 'Data', ops }]
const row = (number: number, cells: string): string => `<row r="${number}">${cells}</row>`

describe('formulas that a save writes over', () => {
  const doubled = row(1, '<c r="A1"><v>2</v></c><c r="B1"><f>A1*2</f><v>4</v></c>')

  it('do not keep the column they read from being deleted', async () => {
    const [data] = await saved(await workbook(doubled), [value(0, 0, 4)], onData(DELETE_A))
    expect(data).toBe(row(1, '<c r="A1"><v>4</v></c>'))
  })

  it('may have been emptied, or filled over', async () => {
    const [emptied] = await saved(await workbook(doubled), [value(0, 0, null)], onData(DELETE_A))
    expect(emptied).not.toContain('<f>')
    const area = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
    const fill: Fill = { sheetName: 'Data', ...area, value: 7 }
    const [filled] = await saved(await workbook(doubled), [], onData(DELETE_A), [fill])
    expect(filled).toBe(row(1, '<c r="A1"><v>7</v></c>'))
  })

  it('may be on another sheet, with rows deleted there as well', async () => {
    const other = row(3, '<c r="C3"><f>Data!A1+1</f><v>3</v></c>')
    const deleteRow: StructuralOp = { kind: 'remove-rows', index: 0, count: 2 }
    const [, saw] = await saved(
      await workbook(row(1, '<c r="A1"><v>2</v></c>'), other),
      [value(0, 2, 3, 'Other')],
      [...onData(DELETE_A), { sheetName: 'Other', ops: [deleteRow] }],
    )
    expect(saw).toBe(row(1, '<c r="C1"><v>3</v></c>'))
  })

  it('may be one formula shared by several cells', async () => {
    const shared =
      row(1, '<c r="B1"><f t="shared" ref="B1:B2" si="0">A1*2</f><v>4</v></c>') +
      row(2, '<c r="B2"><f t="shared" si="0"/><v>6</v></c>')
    const edits = [value(0, 0, 4), value(1, 0, 6)]
    const [data] = await saved(await workbook(shared), edits, onData(DELETE_A))
    expect(data).toBe(row(1, '<c r="A1"><v>4</v></c>') + row(2, '<c r="A2"><v>6</v></c>'))
  })

  it('still stop the save when one of them stays', async () => {
    const two = doubled + row(2, '<c r="A2"><v>3</v></c><c r="B2"><f>A2*2</f><v>6</v></c>')
    const source = await workbook(two)
    const refused = /references the deleted range \(A2\)/
    await expect(saved(source, [value(0, 0, 4)], onData(DELETE_A))).rejects.toThrow(refused)
    const bold = { sheetName: 'Data', row: 1, column: 0, writeValue: false, style: { bold: true } }
    const styled = [value(0, 0, 4), { ...bold, cell: { value: null, formula: undefined } }]
    await expect(saved(source, styled, onData(DELETE_A))).rejects.toThrow(refused)
    // a fill that has nothing for the second cell
    const area = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }
    const fill: Fill = { sheetName: 'Data', ...area, value: null, values: [4, undefined] }
    await expect(saved(source, [], onData(DELETE_A), [fill])).rejects.toThrow(refused)
  })
})

describe('placeAfter', () => {
  it('follows a cell through inserts, deletions, moves and sorts', () => {
    const area = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }
    const sort: StructuralOp = { kind: 'reorder-rows', area, from: [2, 0, 1] }
    expect(placeAfter(2, 1, [sort])).toEqual({ row: 0, column: 1 })
    expect(placeAfter(2, 5, [sort])).toEqual({ row: 2, column: 5 })
    const insert: StructuralOp = { kind: 'insert-rows', index: 0, count: 4 }
    expect(placeAfter(2, 1, [sort, insert, DELETE_A])).toEqual({ row: 4, column: 0 })
    const move: StructuralOp = { kind: 'move-rows', index: 0, count: 1, before: 3 }
    expect(placeAfter(0, 1, [move])).toEqual({ row: 2, column: 1 })
    expect(placeAfter(2, 0, [DELETE_A])).toBeNull()
  })
})
