import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CellValueType, type ICellData } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import { isNumericCell, parseCsv } from '@genoffice/xlsx-gateway/gateway/csv-import'
import { csvField, csvOf, serializeSheetCsv, sheetHasFormulas } from '../src/renderer/csv-export'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import {
  workbookExportCsvRequestSchema,
  workbookExportCsvResultSchema,
  workbookSaveResultSchema,
} from '../src/shared/desktop-api'
import { csvRuntime, csvSheet } from './csv-sheet-harness'

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, '..', rel), 'utf8')

describe('csvField', () => {
  it('passes plain text through unquoted', () => {
    expect(csvField('hello')).toBe('hello')
    expect(csvField('12.5')).toBe('12.5')
    expect(csvField('')).toBe('')
  })

  it('quotes fields carrying commas, quotes, or newlines', () => {
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('say "hi"')).toBe('"say ""hi"""')
    expect(csvField('line1\nline2')).toBe('"line1\nline2"')
  })

  it('neutralizes formula-shaped fields only when the export opts in', () => {
    // default off: ordinary data keeps its bytes (Excel does not hide the
    // apostrophe on CSV open; pandas and DB imports read it as data)
    expect(csvField('=cmd')).toBe('=cmd')
    expect(csvField('-$1234.50')).toBe('-$1234.50')
    expect(csvField('@handle')).toBe('@handle')
    // opted in: the executable shapes get the text marker, ordinary data still
    // does not
    expect(csvField('=cmd', true)).toBe("'=cmd")
    expect(csvField('+SUM(A1)', true)).toBe("'+SUM(A1)")
    expect(csvField("+cmd|' /C calc'!A0", true)).toBe("'+cmd|' /C calc'!A0")
    expect(csvField('-', true)).toBe('-')
    expect(csvField('-$1234.50', true)).toBe('-$1234.50')
    expect(csvField('@handle', true)).toBe('@handle')
  })

  it('normalizes CR/CRLF line breaks before quoting', () => {
    expect(csvField('a\r\nb')).toBe('"a\nb"')
    expect(csvField('a\rb')).toBe('"a\nb"')
  })

  it('leaves tabs unquoted (CSV only cares about its own delimiter)', () => {
    expect(csvField('a\tb')).toBe('a\tb')
  })
})

const csvOfRows = (rows: readonly (readonly string[])[]): string =>
  csvOf(
    rows.length,
    Math.max(0, ...rows.map((row) => row.length)),
    (row, column) => rows[row]![column] ?? '',
  ) as string

describe('csvOf', () => {
  it('joins rows with CRLF and ends the file with one', () => {
    expect(
      csvOfRows([
        ['a', 'b'],
        ['c', ''],
      ]),
    ).toBe('a,b\r\nc,\r\n')
  })

  it('serializes an empty grid to an empty string', () => {
    expect(csvOfRows([])).toBe('')
  })

  it('round-trips through the CSV importer', () => {
    const rows = [
      ['name', 'note', 'amount'],
      ['Ada, Bob', 'says "ok"', '1,234.50'],
      ['multi\nline', '', '-3'],
    ]
    expect(parseCsv(csvOfRows(rows), ',')).toEqual(rows)
  })
})

const t = CellValueType.NUMBER
const csvFor = (
  cells: Parameters<typeof csvSheet>[0],
  styles: Parameters<typeof csvRuntime>[1] = {},
  state: unknown = null,
): string => {
  const sheet = csvSheet(cells)
  const runtime = csvRuntime([sheet], styles)
  return serializeSheetCsv(runtime, sheet, state as LazyWorkbookState | null) as string
}
const lines = (...rows: string[]): string => rows.map((row) => `${row}\r\n`).join('')

describe('serializeSheetCsv', () => {
  it('serializes the cells with quoting and rectangular padding', () => {
    const cells = [['name', 'note'], ['a,b', 'say "hi"', 'extra'], ['solo'], [null, null, 'far']]
    expect(csvFor(cells)).toBe(lines('name,note,', '"a,b","say ""hi""",extra', 'solo,,', ',,far'))
  })

  it('writes numbers with the digits they have, however narrow their column', () => {
    const numbers = [
      1234567890,
      123456789012,
      0.123456789,
      3.14159265358979,
      0.1 + 0.2,
      -7,
      1e21,
      2.5e-9,
    ]
    expect(csvFor(numbers.map((v) => [{ v, t }]))).toBe(
      lines(
        '1234567890',
        '123456789012',
        '0.123456789',
        '3.14159265358979',
        '0.3',
        '-7',
        '1E+21',
        '2.5E-09',
      ),
    )
  })

  it('leaves a CSV file as it was, whatever the numbers in it', () => {
    const file = lines(
      'id,phone,ratio',
      '1234567890,01012345678,0.987654321',
      '20240101123456,,1000000',
    )
    const cells = parseCsv(file, ',').map((row) =>
      row.map((text) => (isNumericCell(text) ? { v: Number(text), t } : text)),
    )
    expect(csvFor(cells)).toBe(file)
  })

  it('writes formatted values as shown, without the fill that a width brings', () => {
    const styles = {
      money: { n: { pattern: '_($* #,##0.00_);_($* \\(#,##0.00\\);_($* "-"??_);_(@_)' } },
      moment: { n: { pattern: 'yyyy-mm-dd h:mm' } },
      share: { n: { pattern: '0.0%' } },
    }
    const cells = [
      [{ v: 1234.5, t, s: 'money' }],
      [{ v: 'total', s: 'money' }],
      [{ v: 40513.35138888889, t, s: 'moment' }],
      [{ v: 0.4567, t, s: 'share' }],
    ]
    expect(csvFor(cells, styles)).toBe(
      lines('" $1,234.50 "', ' total ', '2010-12-01 8:26', '45.7%'),
    )
  })

  it('counts days from 1904 where the workbook does', () => {
    const cells = [[{ v: 44592, t, s: 'day' }]]
    const styles = { day: { n: { pattern: 'yyyy-mm-dd' } } }
    expect(csvFor(cells, styles)).toBe(lines('2022-01-31'))
    expect(csvFor(cells, styles, { file: { date1904: true } })).toBe(lines('2026-02-01'))
  })

  it('writes TRUE and FALSE, errors, and the text of a cell with several formats', () => {
    const rich = { p: { body: { dataStream: 'one\rtwo\r\n' } } } as ICellData
    const boolean = CellValueType.BOOLEAN
    expect(csvFor([[{ v: 1, t: boolean }, { v: 0, t: boolean }, '#N/A', rich]])).toBe(
      lines('TRUE,FALSE,#N/A,"one\ntwo"'),
    )
  })

  it("writes the file's own result where the engine has none", () => {
    const state = {
      file: {},
      editJournal: { structuralOps: new Map(), cells: new Map() },
      cachedFormulaValues: new Map([['s1', new Map([['0:0', 42.5]])]]),
    }
    expect(csvFor([[{ v: '#NAME?', f: '=UNKNOWN(1)' }]], {}, state)).toBe(lines('42.5'))
  })
})

describe('sheetHasFormulas', () => {
  it('finds them in the cells, and in a large file beside them', () => {
    expect(sheetHasFormulas(csvSheet([['1']]), null)).toBe(false)
    expect(sheetHasFormulas(csvSheet([['1', { v: 2, f: '=1+1' }]]), null)).toBe(true)
    expect(sheetHasFormulas(csvSheet([[{ v: 2, si: 'shared' }]]), null)).toBe(true)
    const large = { live: { runs: new Map([['s1', { size: 3 }]]) } } as unknown as LazyWorkbookState
    expect(sheetHasFormulas(csvSheet([['1']]), large)).toBe(true)
  })
})

describe('workbookExportCsv schemas', () => {
  it('accepts a minimal request and one with the active-sheet name', () => {
    expect(
      workbookExportCsvRequestSchema.parse({
        fileName: 'data.csv',
        content: 'a,b\r\n',
        hasFormulas: false,
      }),
    ).toBeTruthy()
    expect(
      workbookExportCsvRequestSchema.parse({
        fileName: 'data.csv',
        content: '',
        hasFormulas: true,
        activeSheetName: 'Sheet2',
      }),
    ).toBeTruthy()
  })

  it('rejects unknown keys and oversized names', () => {
    expect(() =>
      workbookExportCsvRequestSchema.parse({
        fileName: 'data.csv',
        content: '',
        hasFormulas: false,
        html: 'nope',
      }),
    ).toThrow()
    expect(() =>
      workbookExportCsvRequestSchema.parse({
        fileName: 'x'.repeat(256),
        content: '',
        hasFormulas: false,
      }),
    ).toThrow()
  })

  it('accepts a direct targetPath for the Save As CSV reroute', () => {
    expect(
      workbookExportCsvRequestSchema.parse({
        fileName: 'data.csv',
        content: 'a\r\n',
        hasFormulas: false,
        targetPath: '/tmp/data.csv',
      }),
    ).toBeTruthy()
  })

  it('lets a canceled save carry the picked CSV path', () => {
    expect(
      workbookSaveResultSchema.parse({ canceled: true, csvSaveAsPath: '/tmp/data.csv' }),
    ).toEqual({ canceled: true, csvSaveAsPath: '/tmp/data.csv' })
    expect(workbookSaveResultSchema.parse({ canceled: true })).toEqual({ canceled: true })
  })

  it('parses both result variants including the Save-As-xlsx reroute', () => {
    expect(workbookExportCsvResultSchema.parse({ canceled: true })).toEqual({ canceled: true })
    expect(
      workbookExportCsvResultSchema.parse({ canceled: true, saveAsXlsxInstead: true }),
    ).toEqual({ canceled: true, saveAsXlsxInstead: true })
    expect(workbookExportCsvResultSchema.parse({ canceled: false, path: '/tmp/a.csv' })).toEqual({
      canceled: false,
      path: '/tmp/a.csv',
    })
  })
})

describe('Export CSV wiring', () => {
  it('has the File-menu item forwarding export-csv to the renderer', () => {
    const mainSrc = read('src/main/sheets-main.ts')
    expect(mainSrc).toMatch(/menuExportCsv[\s\S]{0,80}sendMenuAction\('export-csv'\)/)
    expect(mainSrc).toContain("action === 'export-csv'")
  })

  it('dispatches the menu action into handleExportCsv', () => {
    const appSrc = read('src/renderer/App.tsx')
    expect(appSrc).toMatch(/action === 'export-csv'[\s\S]{0,80}handleExportCsvImpl/)
  })

  it('allows export-csv through the preload menu-action allowlist', () => {
    const preloadSrc = read('src/preload/index.ts')
    expect(preloadSrc).toContain("action === 'export-csv'")
  })
})
