import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { readBasicWorkbook, readSheetRows } from '../src/gateway/xlsx-gateway'

/**
 * XML allows either quote style. Excel writes double quotes, but other
 * producers emit name='Sheet1' and r='A1'. The sheet scan already walks
 * both quote styles; the attribute readers did not, so those files opened
 * as empty or failed outright.
 */
async function singleQuotedWorkbook(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name='Quotes' sheetId='1' r:id='rId1'/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id='rId1' Type='http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet' Target='worksheets/sheet1.xml'/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r='1'><c r='A1' t='inlineStr'><is><t>Ada</t></is></c><c r='B1'><v>36</v></c></row></sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

describe('single-quoted OOXML attributes', () => {
  it('reads sheet rows when workbook, rels, and cells use single quotes', async () => {
    expect(await readSheetRows(await singleQuotedWorkbook())).toEqual([['Ada', '36']])
  })

  it('reads the editable workbook model from single-quoted attributes', async () => {
    const imported = await readBasicWorkbook(await singleQuotedWorkbook())
    expect(imported.snapshot.sheets.map((sheet) => sheet.name)).toEqual(['Quotes'])
    expect(imported.snapshot.sheets[0]?.cells.A1).toEqual({ value: 'Ada' })
    expect(imported.snapshot.sheets[0]?.cells.B1).toEqual({ value: 36 })
  })
})
