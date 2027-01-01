/** A workbook Excel saved, with a chart, notes, rules, a table and an array, changed by the real command */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { xlsxSidecarPath } from '../../../packages/cli/src/resources'
import { replaceEntries } from '../src/main/projects/bundle/files/zip'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { sheetCommand } from '../src/main/projects/work/writers/sheet-command'
import { changedParts, partOf } from './helpers/bundle-files'
import { officeFile, XML, xmlns } from './helpers/bundle-office'
import { changed, changeSheets, gridOf, held, shown } from './helpers/bundle-sheet-command'
import { commandDeps, realCommand, scriptedCommand } from './work-command-double'

const budget = new Uint8Array(readFileSync(join(__dirname, 'fixtures/budget.xlsx')))
const SHEET = 'xl/worksheets/sheet1.xml'
const at = (sheet: string, cell: string, value: string | number | null): Change => ({
  sheet,
  cell,
  value,
})

describe('values that keep their kind', () => {
  it('leave every other byte of the file alone', async () => {
    const run = () => Promise.reject(new Error('not needed'))
    const changes = [
      at('예산', 'B2', '9,000원'),
      at('예산', 'E2', '3월 21일'),
      at('예산', 'F2', '20%'),
      at('예산', 'A2', '도시락(채식)'),
      { at: 44, text: '점심은 뷔페' },
    ]
    const result = await changed(budget, changes, { command: { run } })
    expect(shown(result)).toEqual([
      '예산 A2: 도시락 → 도시락(채식)',
      '예산 B2: 8,000원 → 9,000원',
      '예산 E2: 3월 13일 → 3월 21일',
      '예산 F2: 25% → 20%',
      '예산 undefined: 도시락 → 뷔페',
    ])
    // the chart repeats the name of its first bar
    expect(changedParts(budget, result.after).sort()).toEqual([
      'xl/charts/chart1.xml',
      'xl/drawings/drawing1.xml',
      'xl/sharedStrings.xml',
      'xl/workbook.xml',
      SHEET,
    ])
    // the first two letters have a look of their own in the file
    const strings = partOf(result.after, 'xl/sharedStrings.xml')
    expect(strings).toMatch(/<r><t>도시<\/t><\/r><r><rPr>.{0,300}<\/rPr><t>락\(채식\)<\/t>/)
  })
})

describe('the orders for the command', () => {
  it('name no path, picture or address of the AI, and only its own copy', async () => {
    const { cli, calls } = scriptedCommand(() => ({ disagreed: ['표!A1'] }))
    const run = sheetCommand(commandDeps(cli).deps)
    const cells = [{ sheet: '표', cell: 'A1', value: 1 }]
    const done = await run(budget, {
      first: [],
      rows: [{ op: 'insert_rows', sheet: '표', row: 2, count: 1 }],
      cells,
    })
    expect(calls.map(({ args }) => args.filter((arg) => !/[\\/]/.test(arg)))).toEqual([
      ['sheet', 'apply', '--ops'],
      ['sheet', 'apply', '--cells'],
      ['sheet', 'recalc', '--out', '--force'],
      ['sheet', 'recalc', '--out', '--force'],
    ])
    expect(done).toMatchObject({ broken: ['표!A1'], brokenBefore: ['표!A1'], worksOut: true })
  })

  it('end with the work they are for, and nothing follows', async () => {
    const stop = new AbortController()
    const { cli, calls } = scriptedCommand(() => {
      stop.abort(new Error('stopped'))
      return 'crash'
    })
    const { deps, folders } = commandDeps(cli)
    const cells = [{ sheet: '표', cell: 'A1', value: 1 }]
    const done = sheetCommand(deps)(budget, { first: cells, rows: [], cells }, stop.signal)
    await expect(done).rejects.toThrow('stopped')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.signal).toBe(stop.signal)
    expect(folders.filter(existsSync)).toEqual([])
  })

  it('come back with the words of the command when it does not take them', async () => {
    const { cli } = scriptedCommand(() => ({ error: 'rules overlap' }))
    const done = await sheetCommand(commandDeps(cli).deps)(budget, {
      first: [],
      rows: [],
      cells: [{ sheet: '예산', cell: 'A1', value: 1 }],
    })
    expect(done).toEqual({ problem: 'rules overlap' })
  })
})

describe.skipIf(!xlsxSidecarPath())('the real command', { timeout: 60_000 }, () => {
  const command = { run: sheetCommand(commandDeps(realCommand()).deps) }
  const FRUIT = {
    A: '떡',
    B: '2,500원',
    C: 120,
    D: '=B{row}*C{row}',
    E: '2027-03-20',
    G: '=SUM(D$2:D{row})',
  }

  it('puts a row in below the last one of the sums, with its look', async () => {
    const changes: Change[] = [
      { sheet: '예산', rowsAfter: 5, count: 1, cells: [FRUIT] },
      at('요약 표', 'B6', '김담당'),
    ]
    const result = await changed(budget, changes, { command })
    expect(shown(result)).toEqual([
      '예산 A6:G6:  → 떡 | 2,500원 | 120 | 300,000원 | 3월 20일 | 1,920,000원',
      '예산 D7: 1,620,000원 → 1,920,000원',
      '요약 표 B3: 1620000 → 1920000',
      '요약 표 B6:  → 김담당',
      '요약 표 B7: 3375 → 3200',
    ])
    const [sheet] = gridOf(result.after).sheets
    const styles = (row: number) => [...sheet!.rows.get(row)!.values()].map(({ style }) => style)
    expect(styles(6)).toEqual(styles(5))
    expect(sheet!.merges).toEqual([{ from: { row: 9, column: 1 }, to: { row: 9, column: 3 } }])
    expect(partOf(result.after, SHEET)).toContain('<row r="3" spans="1:7" ht="30" customHeight="1"')
    expect(partOf(result.after, 'xl/workbook.xml')).toContain('>예산!$D$7</definedName>')
  })

  it('widens the chart, the rules and the list of entries over rows in the middle', async () => {
    const changes: Change[] = [{ sheet: '예산', rowsAfter: 3, count: 2, cells: [FRUIT] }]
    const { after } = await changed(budget, changes, { command })
    expect(partOf(after, 'xl/charts/chart1.xml')).toContain('예산!$D$2:$D$7')
    expect(partOf(after, SHEET)).toMatch(/<conditionalFormatting sqref="D2:D7"/)
    expect(partOf(after, SHEET)).toMatch(/<dataValidation [^>]*sqref="C2:C7"/)
    expect(partOf(after, 'xl/comments1.xml')).toBe(partOf(budget, 'xl/comments1.xml'))
    expect(held(after).예산).toMatchObject({
      D8: '=SUM(D2:D7) → 1920000',
      G7: '=SUM(D$2:D7) → 1920000',
    })
  })

  it('takes rows into a table, which the array beside it reads', async () => {
    const cells = [{ A: '최넷', B: '010-5555-6666', C: 77 }]
    const result = await changed(budget, [{ sheet: '명단', rowsAfter: 2, count: 1, cells }], {
      command,
    })
    expect(partOf(result.after, 'xl/tables/table1.xml')).toContain('ref="A1:C5"')
    expect(held(result.after).명단).toMatchObject({ A3: '최넷', B3: '010-5555-6666', C3: '77' })
  })

  it('tells the first formula that breaks, although the file keeps its old value', async () => {
    const result = await changeSheets(budget, [at('예산', 'B2', '미정')], { command })
    expect(result).toEqual({
      status: 'invalid',
      why: [
        {
          change: 0,
          reason:
            'After these changes the formula =B2*C2 of D2 on "예산" gives an error. Change that formula too, or change something else.',
        },
      ],
    })
    const bracket = await changeSheets(budget, [at('요약 표', 'C1', '=SUM(예산!D2:D5')], {
      command,
    })
    expect(JSON.stringify(bracket)).toContain('C1 on \\"요약 표\\" cannot be worked out')
  })

  it('refuses rows with a note, a table heading, or a formula that fills several cells', async () => {
    const refused = async (sheet: string, rows: [number, number]) => {
      const result = await changeSheets(budget, [{ sheet, removeRows: rows }], { command })
      return result.status === 'invalid' ? result.why[0]!.reason : result.status
    }
    expect(await refused('예산', [2, 2])).toContain('a note on row 2')
    expect(await refused('명단', [1, 1])).toContain('needs its row of headings')
    expect(await refused('명단', [3, 3])).toContain('fills several cells')
  })

  it('puts no formula into a workbook it cannot work out, but values', async () => {
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    // without a list of styles the engine does not open it
    const bare = officeFile(
      {
        'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}"${xmlns('r')}><sheets><sheet name="표" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>`,
      },
      { 'xl/workbook.xml': [['rId1', 'worksheet', 'worksheets/sheet1.xml']] },
    )
    const result = await changeSheets(bare, [at('표', 'B1', '=A1*2')], { command })
    expect(result).toMatchObject({
      status: 'invalid',
      why: [{ change: 0, reason: expect.stringContaining('Change values only.') }],
    })
    const value = await changed(bare, [at('표', 'B1', '일곱')], { command })
    expect(shown(value)).toEqual(['표 B1:  → 일곱'])
  })

  it('finds the sheets of a file that writes its letters as numbers', async () => {
    const byNumber = (xml: string) =>
      xml.replace(/[\u0080-\uffff]/g, (letter) => `&#${letter.charCodeAt(0)};`)
    const names = ['xl/workbook.xml', SHEET, 'xl/worksheets/sheet2.xml', 'xl/charts/chart1.xml']
    const numbered = replaceEntries(
      budget,
      new Map(names.map((name) => [name, Buffer.from(byNumber(partOf(budget, name)))])),
    )
    const changes: Change[] = [{ sheet: '예산', rowsAfter: 3, count: 1, cells: [FRUIT] }]
    const { after } = await changed(numbered, changes, { command })
    expect(held(after)['요약 표']).toMatchObject({ B1: '=예산!D7 → 1920000' })
    expect(partOf(after, 'xl/charts/chart1.xml')).toContain('예산!$D$2:$D$6')
  })
})
