import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import {
  applyCellEditsToXlsx,
  applyPlanToXlsx,
  type CellEdit,
  type SheetStructuralOps,
} from '../src/gateway/xlsx-gateway'

/// Versions up to 0.14.1 wrote <dimension> in front of <sheetPr>, and Excel refuses such a
/// workbook. A save puts the sheets it writes in order, and then the others of that file.

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'

const ROWS = '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>5</v></c></row></sheetData>'
const VIEWS = '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'
const DIM = '<dimension ref="A1:B1"/>'
const FIT = '<sheetPr codeName="S"><tabColor rgb="FF112233"/><pageSetUpPr fitToPage="1"/></sheetPr>'
const OPEN = `<?xml version="1.0" encoding="UTF-8"?>\n<worksheet xmlns="${MAIN}">`

const sheet = (head: string, tail = ''): string => `${OPEN}${head}${ROWS}${tail}</worksheet>`

async function workbook(...sheets: string[]): Promise<Buffer> {
  const zip = new JSZip()
  const each = (one: (id: number) => string): string => sheets.map((_, i) => one(i + 1)).join('')
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${each((id) => `<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)}</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>${each((id) => `<sheet name="S${id}" sheetId="${id}" r:id="rId${id}"/>`)}</sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${PACKAGE}/relationships">${each((id) => `<Relationship Id="rId${id}" Type="${RELS}/worksheet" Target="worksheets/sheet${id}.xml"/>`)}</Relationships>`,
  )
  sheets.forEach((xml, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, xml))
  return zip.generateAsync({ type: 'nodebuffer' })
}

const write = (sheetName: string, row: number, column: number): CellEdit => ({
  sheetName,
  row,
  column,
  writeValue: true,
  cell: { value: 9 },
})

async function sheetOf(buffer: Buffer, id = 1): Promise<string> {
  const zip = await JSZip.loadAsync(buffer)
  return zip.file(`xl/worksheets/sheet${id}.xml`)!.async('string')
}

/// The part up to its cells, after one cell inside the stated range was written.
async function headAfterEdit(xml: string): Promise<string> {
  const saved = await sheetOf(
    (await applyCellEditsToXlsx(await workbook(xml), [write('S1', 0, 0)])).buffer,
  )
  expect(saved).toContain('<c r="B1"><v>5</v></c>')
  return saved.slice(0, saved.indexOf(ROWS.slice(0, 11)))
}

describe('a sheet whose dimension stands before its sheetPr', () => {
  it.each([
    ['sheetPr with children', DIM + FIT + VIEWS, FIT + DIM + VIEWS],
    ['an empty sheetPr', DIM + '<sheetPr/>' + VIEWS, '<sheetPr/>' + DIM + VIEWS],
    [
      'a sheetPr with attributes only',
      DIM + '<sheetPr filterMode="1" codeName="a/b>c"/>',
      '<sheetPr filterMode="1" codeName="a/b>c"/>' + DIM,
    ],
    [
      'an empty paired sheetPr',
      DIM + '<sheetPr></sheetPr>' + VIEWS,
      '<sheetPr></sheetPr>' + DIM + VIEWS,
    ],
    [
      'a paired dimension',
      '<dimension ref="A1:B1"></dimension>' + FIT,
      FIT + '<dimension ref="A1:B1"></dimension>',
    ],
    [
      'line breaks between them',
      `\n  ${DIM}\n  ${FIT}\n  ${VIEWS}`,
      `\n  \n  ${FIT}${DIM}\n  ${VIEWS}`,
    ],
    [
      'comments around them',
      `<!-- <sheetPr/> - -->${DIM}<!-- a <dimension/> -->${FIT}`,
      `<!-- <sheetPr/> - --><!-- a <dimension/> -->${FIT}${DIM}`,
    ],
  ])('is put in order: %s', async (_name, before, after) => {
    expect(await headAfterEdit(sheet(before))).toBe(OPEN + after)
  })

  it('is put in order when the dimension grows in the same save', async () => {
    const saved = await applyCellEditsToXlsx(await workbook(sheet(DIM + FIT)), [write('S1', 4, 3)])
    expect(await sheetOf(saved.buffer)).toContain(FIT + '<dimension ref="A1:D5"/><sheetData>')
  })

  it('is put in order when its namespace has a prefix', async () => {
    const prefixed = sheet(DIM + FIT)
      .replace('xmlns=', 'xmlns:x=')
      .replaceAll(/<(\/?)(?=[a-zA-Z])/g, '<$1x:')
    const saved = await applyCellEditsToXlsx(await workbook(prefixed), [write('S1', 0, 0)])
    expect(await sheetOf(saved.buffer)).toContain(FIT + DIM + '<sheetData>')
  })

  it('is put in order by a save that writes no cell', async () => {
    const merge: SheetStructuralOps = {
      sheetName: 'S1',
      ops: [
        { kind: 'merge-cells', range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 } },
      ],
    }
    const saved = await applyCellEditsToXlsx(await workbook(sheet(DIM + FIT)), [], [merge])
    expect(await sheetOf(saved.buffer)).toContain(FIT + DIM + '<sheetData>')
  })

  it('is put in order by a change plan', async () => {
    const saved = await applyPlanToXlsx(
      await workbook(sheet(DIM + FIT)),
      {
        transactionId: 't',
        baseRevision: 0,
        sheetRenames: [],
        structuralChanges: [],
        formatChanges: [],
        warnings: [],
        cellChanges: [{ sheetId: '1', address: 'A1', before: { value: 1 }, after: { value: 9 } }],
      },
      { '1': 'S1' },
    )
    expect(await sheetOf(saved.buffer)).toContain(FIT + DIM + '<sheetData>')
  })
})

describe('a sheet Excel can open keeps its head', () => {
  const EXT =
    '<extLst><ext uri="{0}"><dimension ref="A1"/><sheetPr/></ext></extLst><!--<dimension ref="A1"/><sheetPr/>-->'
  it.each([
    ['sheetPr, then dimension', FIT + DIM + VIEWS],
    ['an empty sheetPr, then dimension', '<sheetPr/>' + DIM + VIEWS],
    ['no sheetPr', DIM + VIEWS],
    ['the wrong order in a comment only', `<!--${DIM}<sheetPr/>-->${FIT}${DIM}`],
    ['sheetPr in a comment only', `${DIM}<!--<sheetPr/>-->${VIEWS}`],
  ])('%s', async (_name, head) => {
    const xml = sheet(head, EXT)
    const saved = await applyCellEditsToXlsx(await workbook(xml), [write('S1', 0, 0)])
    expect(await sheetOf(saved.buffer)).toBe(
      xml.replace('<c r="A1"><v>1</v></c>', '<c r="A1"><v>9</v></c>'),
    )
  })

  it('loses nothing of a sheet with two dimensions', async () => {
    const second = "<dimension ref='A1'/>"
    expect(await headAfterEdit(sheet(DIM + second + FIT))).toBe(OPEN + DIM + second + FIT)
    expect(await headAfterEdit(sheet(DIM + FIT + second))).toBe(OPEN + FIT + DIM + second)
  })
})

describe('the other sheets of the file', () => {
  it('are put in order with the edited one, and only the wrong ones are written', async () => {
    const source = await workbook(sheet(DIM + FIT), sheet(FIT + DIM), sheet(DIM + '<sheetPr/>'))
    const saved = await applyCellEditsToXlsx(source, [write('S1', 0, 0)])
    expect(await sheetOf(saved.buffer, 1)).toContain(FIT + DIM + '<sheetData>')
    expect(await sheetOf(saved.buffer, 2)).toBe(sheet(FIT + DIM))
    expect(await sheetOf(saved.buffer, 3)).toBe(sheet('<sheetPr/>' + DIM))
    expect(saved.touchedEntries).toEqual([
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet3.xml',
    ])
  })

  it('are not read while the sheets being written are in order', async () => {
    const wrong = sheet(DIM + FIT)
    const source = await workbook(sheet(FIT + DIM), wrong)
    const saved = await applyCellEditsToXlsx(source, [write('S1', 0, 0)])
    expect(await sheetOf(saved.buffer, 2)).toBe(wrong)
    expect(saved.touchedEntries).toEqual(['xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
  })
})
