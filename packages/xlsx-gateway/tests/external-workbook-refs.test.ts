/**
 * Formulas that read another workbook, beside a sheet of the same name in this
 * one: `[1]Data!A5` is not a cell of its Data. What each change makes of them
 * is what Excel 16 saved after the same change (2026-12-28).
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { shiftFormulaRefs, sortedFormulaRefs } from '../src/domain/formula-shift'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import {
  formulaReferencesSheet,
  renameSheetInFormula,
  renameSheetReferencesInDefinedNames,
} from '../src/gateway/xlsx-sheets'
import { translateSharedFormula, type StructuralOp } from '../src/gateway/xlsx-structure'

type Plan = Parameters<typeof planCellEditsToXlsx>
const NS = 'http://schemas.openxmlformats.org'
const RELS = `${NS}/officeDocument/2006/relationships`

const DATA = [
  ['A1', '1'],
  ['A2', '2'],
  ['A3', '3'],
  ['B1', '=[1]Data!A1'],
  ['B2', '=[1]Data!A2+A2'],
  ['B3', '=[1]Data!A3+Data!A3'],
  ['D1', '=SUM([1]Data!$A$1:$A$9)+SUM($A$1:$A$9)'],
  ['D2', '=SUM([1]Data!A:A,[1]Data!2:9)+[1]!Rate*A3'],
] as const
const OTHER = [['A1', "='[1]My Data'!A3+[2]Data!A3+Data!A3"]] as const

/** Formulas by cell after these changes of the sheet Data, and what the names read. */
async function after(...ops: NonNullable<Plan[2]>[number]['ops']) {
  const sheet = (cells: readonly (readonly [string, string])[]): string => {
    const rows = new Map<string, string[]>()
    for (const [ref, text] of cells) {
      const cell = text.startsWith('=')
        ? `<c r="${ref}"><f>${text.slice(1)}</f><v>0</v></c>`
        : `<c r="${ref}"><v>${text}</v></c>`
      const row = ref.slice(1)
      rows.set(row, [...(rows.get(row) ?? []), cell])
    }
    const body = [...rows].map(([row, inside]) => `<row r="${row}">${inside.join('')}</row>`)
    return `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${body.join('')}</sheetData></worksheet>`
  }
  const relation = (id: string, type: string, target: string): string =>
    `<Relationship Id="${id}" Type="${RELS}/${type}" Target="${target}"/>`
  const relations = (inside: string): string =>
    `<Relationships xmlns="${NS}/package/2006/relationships">${inside}</Relationships>`
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
  )
  zip.file('_rels/.rels', relations(relation('rId1', 'officeDocument', 'xl/workbook.xml')))
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${RELS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets>` +
      '<definedNames><definedName name="Far">[1]Data!$A$3</definedName><definedName name="Near">Data!$A$3</definedName></definedNames></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    relations(
      relation('rId1', 'worksheet', 'worksheets/sheet1.xml') +
        relation('rId2', 'worksheet', 'worksheets/sheet2.xml'),
    ),
  )
  zip.file('xl/worksheets/sheet1.xml', sheet(DATA))
  zip.file('xl/worksheets/sheet2.xml', sheet(OTHER))
  const source = await zip.generateAsync({ type: 'nodebuffer' })
  const plan = await planCellEditsToXlsx(
    await createBufferEntrySource(source),
    [],
    [{ sheetName: 'Data', ops }],
  )
  const saved = await JSZip.loadAsync((await assembleWithJsZip(source, plan)).buffer)
  const read = async (path: string): Promise<string> => saved.file(path)!.async('string')
  const formulas = (xml: string): Record<string, string> =>
    Object.fromEntries(
      [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f>/g)].map(([, at, f]) => [at!, f!]),
    )
  return {
    data: formulas(await read('xl/worksheets/sheet1.xml')),
    other: formulas(await read('xl/worksheets/sheet2.xml')),
    names: [...(await read('xl/workbook.xml')).matchAll(/<definedName [^>]*>([^<]*)</g)].map(
      ([, text]) => text,
    ),
  }
}

describe('references to another workbook', () => {
  it('stay when rows are inserted into the sheet that has the same name', async () => {
    const insert: StructuralOp = { kind: 'insert-rows', index: 1, count: 2 }
    const { data, other, names } = await after(insert)
    expect(data).toEqual({
      B1: '[1]Data!A1',
      B4: '[1]Data!A2+A4',
      B5: '[1]Data!A3+Data!A5',
      D1: 'SUM([1]Data!$A$1:$A$9)+SUM($A$1:$A$11)',
      D4: 'SUM([1]Data!A:A,[1]Data!2:9)+[1]!Rate*A5',
    })
    expect(other).toEqual({ A1: "'[1]My Data'!A3+[2]Data!A3+Data!A5" })
    expect(names).toEqual(['[1]Data!$A$3', 'Data!$A$5'])
  })

  it('stay when rows or columns are deleted, and hold none of them back', async () => {
    const rows = await after({ kind: 'remove-rows', index: 0, count: 1 })
    expect(rows.data).toEqual({
      B1: '[1]Data!A2+A1',
      B2: '[1]Data!A3+Data!A2',
      D1: 'SUM([1]Data!A:A,[1]Data!2:9)+[1]!Rate*A2',
    })
    expect(rows.names).toEqual(['[1]Data!$A$3', 'Data!$A$2'])
    const columns = await after({ kind: 'insert-cols', index: 0, count: 1 })
    expect(columns.data.C3).toBe('[1]Data!A3+Data!B3')
    expect(columns.data.E2).toBe('SUM([1]Data!A:A,[1]Data!2:9)+[1]!Rate*B3')
  })

  it('go with their rows in a sort, as every reference with a sheet name', async () => {
    const area = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }
    const { data } = await after({ kind: 'reorder-rows', area, from: [2, 1, 0] })
    expect(data).toMatchObject({
      B1: '[1]Data!A3+Data!A3',
      B2: '[1]Data!A2+A2',
      B3: '[1]Data!A1',
    })
  })

  it('keep the name of their sheet when the one here is renamed', () => {
    expect(renameSheetInFormula('SUM([1]Data!A1:B9,Data!A1)', 'Data', 'New')).toBe(
      'SUM([1]Data!A1:B9,New!A1)',
    )
    const names = '<definedNames><definedName name="Far">[1]Data!$A$3</definedName></definedNames>'
    expect(renameSheetReferencesInDefinedNames(names, 'Data', 'New')).toBe(names)
    expect(formulaReferencesSheet('[1]Data!A1', 'Data')).toBe(false)
  })

  it('still move with a formula that is filled down', () => {
    expect(translateSharedFormula('[1]Data!A1+Data!A1+A1', 2, 0)).toBe('[1]Data!A3+Data!A3+A3')
  })

  it('stay in a workbook that is only in memory', () => {
    const op = { op: 'insert_rows', sheetId: 's', row: 2, count: 1 } as const
    const text = '=[1]Data!A5+SUM([1]Data!A:A)+[Book.xlsx]Data!A5+Data!A5+A5'
    expect(shiftFormulaRefs(text, op, true, 'Data').formula).toBe(
      '=[1]Data!A5+SUM([1]Data!A:A)+[Book.xlsx]Data!A5+Data!A6+A6',
    )
  })
})

describe('sortedFormulaRefs', () => {
  it('moves only references without a sheet name, as Excel does', () => {
    // Row 6 came to row 1.
    const sorted = (text: string): string => sortedFormulaRefs(text, -5)
    expect(sorted('=Other!$A6+A6')).toBe('=Other!$A6+A1')
    expect(sorted('=Data!A7+A7')).toBe('=Data!A7+A2')
    expect(sorted('=SUM(Other!A6:B7)')).toBe('=SUM(Other!A6:B7)')
    expect(sorted('=VLOOKUP(A6,Other!A$1:B$12,2,TRUE)')).toBe('=VLOOKUP(A1,Other!A$1:B$12,2,TRUE)')
    expect(sorted('=SUM(6:7)+SUM(Other!6:7)')).toBe('=SUM(1:2)+SUM(Other!6:7)')
    expect(sorted("=[1]Data!A6+'My Data'!A6")).toBe("=[1]Data!A6+'My Data'!A6")
  })
})
