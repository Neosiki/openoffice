/**
 * Some programs (openpyxl among them) write every letter outside of ASCII as a
 * number: `&#50696;` for 예. Such a workbook has to come out of every change of
 * rows, columns and names as the same one written in letters does.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyDefinedNamesState } from '../src/gateway/xlsx-defined-names'
import { decodeXmlText } from '../src/gateway/xlsx-escapes'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import type { StructuralOp } from '../src/gateway/xlsx-structure'

const NS = 'http://schemas.openxmlformats.org'
const RELS = `${NS}/officeDocument/2006/relationships`

const inNumbers = (xml: string): string =>
  xml.replace(/[^\u0000-\u007f]/gu, (letter) => `&#${letter.codePointAt(0)};`) // eslint-disable-line no-control-regex
const inHexNumbers = (xml: string): string =>
  xml.replace(/[^\u0000-\u007f]/gu, (letter) => `&#x${letter.codePointAt(0)!.toString(16)};`) // eslint-disable-line no-control-regex

const relations = (...all: [id: string, type: string, target: string][]): string =>
  `<Relationships xmlns="${NS}/package/2006/relationships">${all
    .map(([id, type, to]) => `<Relationship Id="${id}" Type="${RELS}/${type}" Target="${to}"/>`)
    .join('')}</Relationships>`

const sheet = (inside: string): string =>
  `<worksheet xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${RELS}">${inside}</worksheet>`

const PARTS = {
  '[Content_Types].xml': `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
  '_rels/.rels': relations(['rId1', 'officeDocument', 'xl/workbook.xml']),
  'xl/workbook.xml':
    `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${RELS}"><sheets>` +
    '<sheet name="예산 &amp; 안" sheetId="1" r:id="rId1"/><sheet name="요약" sheetId="2" r:id="rId2"/></sheets>' +
    `<definedNames><definedName name="총액">'예산 &amp; 안'!$B$4</definedName></definedNames></workbook>`,
  'xl/_rels/workbook.xml.rels': relations(
    ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
    ['rId2', 'worksheet', 'worksheets/sheet2.xml'],
  ),
  'xl/worksheets/sheet1.xml': sheet(
    '<sheetData><row r="2"><c r="B2"><v>3</v></c></row><row r="3"><c r="B3"><v>5</v></c></row>' +
      '<row r="4"><c r="B4"><f>SUM(B2:B3)</f><v>8</v></c><c r="C4" t="str"><f>IF(B4&gt;0,"합계 &lt;원&gt;",요약!B1)</f><v>합계</v></c></row></sheetData>' +
      '<conditionalFormatting sqref="B2:B4"><cfRule type="expression" priority="1"><formula>$C4="합계"</formula></cfRule></conditionalFormatting>' +
      '<dataValidations count="1"><dataValidation type="list" sqref="D4"><formula1>"식비,교통비"</formula1></dataValidation></dataValidations>' +
      '<drawing r:id="rId1"/>',
  ),
  'xl/worksheets/_rels/sheet1.xml.rels': relations(['rId1', 'drawing', '../drawings/drawing1.xml']),
  'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="${NS}/drawingml/2006/spreadsheetDrawing" xmlns:c="${NS}/drawingml/2006/chart" xmlns:r="${RELS}"><c:chart r:id="rId1"/></xdr:wsDr>`,
  'xl/drawings/_rels/drawing1.xml.rels': relations(['rId1', 'chart', '../charts/chart1.xml']),
  'xl/charts/chart1.xml': `<c:chartSpace xmlns:c="${NS}/drawingml/2006/chart"><c:val><c:numRef><c:f>'예산 &amp; 안'!$B$2:$B$4</c:f></c:numRef></c:val></c:chartSpace>`,
  'xl/worksheets/sheet2.xml': sheet(
    `<sheetData><row r="1"><c r="B1"><f>'예산 &amp; 안'!B4&amp;"원"</f><v>8</v></c></row></sheetData>` +
      `<conditionalFormatting sqref="B1"><cfRule type="expression" priority="1"><formula>'예산 &amp; 안'!$B$4&gt;10</formula></cfRule></conditionalFormatting>` +
      `<hyperlinks><hyperlink ref="A1" location="'예산 &amp; 안'!B4"/></hyperlinks>`,
  ),
}

type Write = (xml: string) => string
const asLetters: Write = (xml) => xml

/** Every part after these changes of the first sheet, read as an XML reader does */
async function after(write: Write, ops: StructuralOp[]): Promise<Record<string, string>> {
  const zip = new JSZip()
  for (const [path, xml] of Object.entries(PARTS)) zip.file(path, write(xml))
  const source = await zip.generateAsync({ type: 'nodebuffer' })
  const plan = await planCellEditsToXlsx(
    await createBufferEntrySource(source),
    [],
    [{ sheetName: '예산 & 안', ops }],
  )
  const saved = await JSZip.loadAsync((await assembleWithJsZip(source, plan)).buffer)
  const read = Object.keys(PARTS).map(async (path) => [
    path,
    decodeXmlText(await saved.file(path)!.async('string')),
  ])
  return Object.fromEntries(await Promise.all(read))
}

describe('a workbook with its letters written as numbers', () => {
  it.each<[string, StructuralOp]>([
    ['rows put in', { kind: 'insert-rows', index: 2, count: 2 }],
    ['rows taken out', { kind: 'remove-rows', index: 2, count: 1 }],
    ['columns put in', { kind: 'insert-cols', index: 0, count: 1 }],
    ['columns taken out', { kind: 'remove-cols', index: 0, count: 1 }],
  ])('has the same formulas, rules, names and charts after %s', async (_name, op) => {
    const letters = await after(asLetters, [op])
    expect(await after(inNumbers, [op])).toEqual(letters)
    expect(await after(inHexNumbers, [op])).toEqual(letters)
  })

  it('has its references where the cells went', async () => {
    const parts = await after(inNumbers, [{ kind: 'insert-rows', index: 2, count: 2 }])
    expect(parts['xl/worksheets/sheet1.xml']).toContain('IF(B6>0,"합계 <원>",요약!B1)')
    expect(parts['xl/worksheets/sheet1.xml']).toContain('$C6="합계"')
    expect(parts['xl/worksheets/sheet1.xml']).toContain('"식비,교통비"')
    expect(parts['xl/worksheets/sheet2.xml']).toContain(`<f>'예산 & 안'!B6&"원"</f>`)
    expect(parts['xl/worksheets/sheet2.xml']).toContain(`<formula>'예산 & 안'!$B$6>10</formula>`)
    expect(parts['xl/worksheets/sheet2.xml']).toContain(`location="'예산 & 안'!B6"`)
    expect(parts['xl/workbook.xml']).toContain(`'예산 & 안'!$B$6`)
    expect(parts['xl/charts/chart1.xml']).toContain(`'예산 & 안'!$B$2:$B$6`)
  })

  it('keeps a name the editor cannot show', () => {
    const xml = inNumbers(PARTS['xl/workbook.xml'])
    const kept = applyDefinedNamesState(xml, { names: [], preserveNames: ['총액'] })
    expect(decodeXmlText(kept)).toContain('name="총액"')
  })
})
