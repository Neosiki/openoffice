import { describe, expect, it } from 'vitest'

import { offsetFormulaRefs } from '../src/domain/formula-shift'
import {
  planCellEditsToXlsx,
  type BulkConstantFill,
  type CellEdit,
  type EntrySource,
  type SheetFormulaValues,
} from '../src/gateway/xlsx-gateway'

const SHEET = 'Data'

function source(rows: string): EntrySource {
  const parts = new Map([
    [
      'xl/workbook.xml',
      `<workbook xmlns:r="r"><sheets><sheet name="${SHEET}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ],
    [
      'xl/worksheets/sheet1.xml',
      `<worksheet><dimension ref="A1:C4"/><sheetData>${rows}</sheetData></worksheet>`,
    ],
  ])
  return {
    paths: async () => [...parts.keys()],
    has: async (path) => parts.has(path),
    readText: async (path) => parts.get(path)!,
  }
}

async function save(
  rows: string,
  edits: readonly CellEdit[],
  fills: readonly Omit<BulkConstantFill, 'sheetName'>[],
  formulaValues: readonly SheetFormulaValues[] = [],
): Promise<string> {
  const none: [] = []
  const plan = await planCellEditsToXlsx(
    source(rows),
    edits,
    none,
    none,
    undefined,
    none,
    none,
    none,
    none,
    none,
    null,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    formulaValues,
    null,
    null,
    none,
    fills.map((fill) => ({ sheetName: SHEET, ...fill })),
  )
  return plan.replaced.get('xl/worksheets/sheet1.xml') ?? ''
}

/// Deterministic pseudo-random source so a failure reproduces.
function random(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}

const ROWS =
  '<row r="2"><c r="A2" s="3"><v>1</v></c><c r="C2" t="s"><v>0</v></c></row>' +
  '<row r="3" ht="20"/>' +
  '<row r="4"><c r="B4"><f>A2*2</f><v>2</v></c></row>'

const edit = (row: number, column: number, cell: CellEdit['cell']): CellEdit => ({
  sheetName: SHEET,
  row,
  column,
  writeValue: true,
  cell,
})

describe('fills of whole ranges', () => {
  it('write what an edit of every single cell writes', async () => {
    for (let seed = 1; seed <= 150; seed += 1) {
      const next = random(seed)
      const values = [null, true, 0, -1.5, 'a<b', '', ' x\n', undefined]
      const written = new Map<string, CellEdit>()
      const put = (row: number, column: number, cell: CellEdit['cell']): void => {
        written.set(`${row}:${column}`, edit(row, column, cell))
      }
      const fills = Array.from({ length: 1 + next(3) }, () => {
        const [startRow, startColumn] = [next(6), next(4)]
        const area = {
          startRow,
          endRow: startRow + next(4),
          startColumn,
          endColumn: startColumn + next(3),
        }
        const width = area.endColumn - area.startColumn + 1
        const height = area.endRow - area.startRow + 1
        const kind = next(3)
        const fill = {
          ...area,
          value: kind === 0 ? (values[next(7)] ?? null) : null,
          ...(kind === 1
            ? { values: Array.from({ length: width * height }, () => values[next(8)]) }
            : {}),
          ...(kind === 2 ? { formula: '=A3+$B$1' } : {}),
        }
        for (let row = area.startRow; row <= area.endRow; row += 1) {
          for (let column = area.startColumn; column <= area.endColumn; column += 1) {
            const [down, right] = [row - area.startRow, column - area.startColumn]
            const value = fill.values ? fill.values[down * width + right] : fill.value
            if (fill.formula) {
              const formula = offsetFormulaRefs(fill.formula, down, right)
              put(row, column, { value: null, formula })
            } else if (value !== undefined) put(row, column, { value })
          }
        }
        return fill
      })
      const single = Array.from({ length: next(3) }, () => edit(next(8), next(6), { value: 9 }))
      for (const { row, column, cell } of single) put(row, column, cell)
      // A cell that is left as it is may be the last of its range.
      const cellsOf = (xml: string): string => xml.replace(/<dimension[^>]*>/, '')
      const expected = await save(ROWS, [...written.values()], [])
      expect(cellsOf(await save(ROWS, single, fills)), `seed ${seed}`).toBe(cellsOf(expected))
    }
  })

  it('keeps the results of filled-down formulas as those of single cells', async () => {
    const fills = [
      { startRow: 0, endRow: 4, startColumn: 3, endColumn: 3, value: null, formula: '=A1*2' },
    ]
    const values = [0, 'text', { error: '#DIV/0!' }, true, null]
    const cells = values.map((value, row) => ({ row, column: 3, value }))
    const single = await save(ROWS, [], fills, [{ sheetName: SHEET, cells }])
    const columns = [{ column: 3, row: 0, values }]
    expect(await save(ROWS, [], fills, [{ sheetName: SHEET, cells: [], columns }])).toBe(single)
    expect(single).toContain('<c r="D3" t="e"><f>A3*2</f><v>#DIV/0!</v></c>')

    const later = [{ row: 1, column: 3, value: 5 }]
    expect(await save(ROWS, [], fills, [{ sheetName: SHEET, cells: later, columns }])).toContain(
      '<c r="D2"><f>A2*2</f><v>5</v></c>',
    )
  })
})
