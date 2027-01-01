/** A run that changes a workbook, from the calls of the model to the bytes of the file */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { xlsxSidecarPath } from '../../../packages/cli/src/resources'
import { reviserOver } from '../src/main/projects/bundle/revise/reviser'
import type { RunSheet } from '../src/main/projects/bundle/revise/sheet-ops'
import { sheetCommand } from '../src/main/projects/work/writers/sheet-command'
import { SameThread, workbook, type Cell } from './helpers/bundle-reader'
import { held, standIn } from './helpers/bundle-sheet-command'
import { change, editJob, finish, read, runEdit } from './helpers/work-edit'
import { say, toolOutputs } from './helpers/work-fakes'
import { commandDeps, realCommand } from './work-command-double'

const COSTS: Record<string, Cell> = {
  A1: '항목',
  B1: '금액',
  A2: '도시락',
  B2: 800,
  A3: '합계',
  B3: { formula: 'SUM(B2:B2)', result: 800 },
}
const run = (
  base: Uint8Array,
  steps: Parameters<typeof runEdit>[1],
  runSheet: RunSheet = standIn().run,
) =>
  runEdit(base, steps, {
    job: editJob('xlsx', { how: 'copy' }),
    reviser: reviserOver(new SameThread(), { runSheet }),
  })
const bytesOf = ({ outcome }: Awaited<ReturnType<typeof run>>): Uint8Array => {
  if (outcome.kind !== 'made') throw new Error(JSON.stringify(outcome))
  return outcome.file.bytes
}

describe('a workbook', () => {
  it('is read, changed wrongly, put right and made', async () => {
    const book = workbook({ 예산: COSTS, 메모: { A1: '장소' } })
    const done = await run(book, [
      read(),
      change([{ sheet: '예산', cell: 'C1', value: '=B3/0' }]),
      finish(
        { sheet: '예산', cell: 'B2', value: '900' },
        { sheet: '예산', rowsAfter: '2', cells: [{ A: '간식', B: 300, C: '=B{row}*2' }] },
        { sheet: '메모', cell: 'B1', value: '강당' },
        { at: 2, text: '품목' },
      ),
      say('간식을 더했습니다.'),
    ])
    const { requests } = done.model
    expect(toolOutputs(requests[1])[0]).toBe(
      [
        '(Sheets: "예산" A1:B3 from line 1; "메모" A1:A1 from line 8)',
        '## Sheet "예산"',
        '1| 예산 [fixed: the name of a sheet]',
        '2| A1: 항목',
        '3| B1: 금액',
        '4| A2: 도시락',
        '5| B2: 800',
        '6| A3: 합계',
        '7| B3: 800 [formula: =SUM(B2:B2)]',
        '## Sheet "메모"',
        '8| 메모 [fixed: the name of a sheet]',
        '9| A1: 장소',
        '(Lines 1-9 of 9. This is the end.)',
      ].join('\n'),
    )
    expect(toolOutputs(requests[2])[0]).toContain('The formula of C1 on "예산" gives #DIV/0!')
    expect(held(bytesOf(done))).toEqual({
      예산: {
        A1: '품목',
        B1: '금액',
        A2: '도시락',
        B2: '900',
        A3: '간식',
        B3: '300',
        C3: '=B3*2 → 600',
        A4: '합계',
        B4: '=SUM(B2:B3) → 1200',
      },
      메모: { A1: '장소', B1: '강당' },
    })
  })

  it('over the size of one part is read and searched to its end', async () => {
    const ROWS = 45_000
    const cells = Object.fromEntries(
      Array.from({ length: ROWS }, (_, n): [string, Cell] => [`A${n + 1}`, `이름${n + 1}`]),
    )
    const done = await run(workbook({ 명단: cells }), [
      read(),
      read({ from: 30_000, to: 30_002 }),
      read({ find: `이름${ROWS - 1}` }),
      read({ find: '없는 말' }),
      read({ find: '이름1' }),
      read({ from: ROWS }),
      read({ from: 99_000 }),
      change([{ at: ROWS + 1, text: '끝' }]),
      read({ from: ROWS }),
      finish(),
      say('ok'),
    ])
    const told = done.model.requests.slice(1).map((request) => toolOutputs(request).at(-1)!)
    expect(told[0]).toMatch(/\(Lines 1-\d+ of 45001\. Go on with \{"from": \d+\}\.\)$/)
    expect(told[1]).toBe(
      '## Sheet "명단"\n30000| A29999: 이름29999\n30001| A30000: 이름30000\n30002| A30001: 이름30001\n(Lines 30000-30002 of 45001. Go on with {"from": 30003}.)',
    )
    expect(told[2]).toContain(`${ROWS}| A${ROWS - 1}: 이름${ROWS - 1}`)
    expect(told[2]).toContain(`(Lines that hold it: ${ROWS}.)`)
    expect(told[3]).toContain('No line holds "없는 말"')
    // what does not fit into one answer says how to go on, and never that this was all
    expect(told[4]).toMatch(/and \d+ more\. Go on with \{"find":"이름1","from":\d+\}\.\)$/)
    expect(told[5]).toContain('This is the end.')
    expect(told[6]).toContain('numbered from 1 to 45001')
    expect(told[8]).toContain(`${ROWS + 1}| A${ROWS}: 이름${ROWS} [you changed it]`)
    expect(held(bytesOf(done)).명단![`A${ROWS}`]).toBe('끝')
  }, 60_000)
})

describe.skipIf(!xlsxSidecarPath())('with the real command', { timeout: 60_000 }, () => {
  it('a workbook of Excel gets a row, its total and a formula', async () => {
    const budget = new Uint8Array(readFileSync(join(__dirname, 'fixtures/budget.xlsx')))
    const snacks = { A: '떡', B: 2500, C: 120, D: '=B{row}*C{row}', E: '2027-03-20', F: '10%' }
    const steps = [
      read(),
      change([{ sheet: '예산', cell: 'F2', value: 20 }]),
      finish(
        { sheet: '예산', rowsAfter: 5, count: 1, cells: [snacks] },
        { sheet: '요약 표', cell: 'B6', value: '김담당' },
      ),
      say('ok'),
    ]
    const done = await run(budget, steps, sheetCommand(commandDeps(realCommand()).deps))
    expect(toolOutputs(done.model.requests[2])[0]).toContain('Give it as a text with its sign')
    expect(held(bytesOf(done))).toMatchObject({
      예산: { A6: '떡', D6: '=B6*C6 → 300000', D7: '=SUM(D2:D6) → 1920000' },
      '요약 표': { B1: '=예산!D7 → 1920000', B6: '김담당' },
    })
  })
})
