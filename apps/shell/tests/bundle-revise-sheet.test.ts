/** Cells, formulas and rows of workbooks, changed the way an AI asks for it */
import { describe, expect, it } from 'vitest'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { viewOf } from '../src/main/projects/bundle/revise/view'
import { workbook, type Cell } from './helpers/bundle-reader'
import {
  behindCells,
  changed,
  changeSheets,
  gridOf,
  held,
  LOOK,
  reasonFor,
  shown,
  standIn,
  withLooks,
  withoutRules,
} from './helpers/bundle-sheet-command'

const price = (value: number): Cell => ({ value, style: LOOK.price })
const sum = (formula: string, result: number): Cell => ({ formula, result })

/** Three things with their price, a total below them, and a sheet that shows the total */
const BUDGET = {
  A1: '항목',
  B1: '단가',
  C1: '수량',
  D1: '금액',
  A2: '도시락',
  B2: price(8000),
  C2: 10,
  D2: sum('B2*C2', 80_000),
  A3: '생수',
  B3: price(500),
  C3: 10,
  D3: sum('B3*C3', 5000),
  A4: '간식',
  B4: price(3000),
  C4: 10,
  D4: sum('B4*C4', 30_000),
  A5: '합계',
  D5: sum('SUM(D2:D4)', 115_000),
} satisfies Record<string, Cell>
const SUMMARY = {
  A1: '총액',
  B1: sum('예산!D5', 115_000),
  A2: '인원',
  B2: 10,
  A3: '1인당',
  B3: sum('B1/B2', 11_500),
  A4: '담당',
} satisfies Record<string, Cell>
const book = (budget: Record<string, Cell> = BUDGET, summary: Record<string, Cell> = SUMMARY) =>
  withLooks(workbook({ 예산: budget, 요약: summary }))

const at = (sheet: string, cell: string, value: string | number | null): Change => ({
  sheet,
  cell,
  value,
})
const rows = (after: number, ...cells: Record<string, string | number | null>[]): Change => ({
  sheet: '예산',
  rowsAfter: after,
  count: cells.length,
  cells,
})
const FRUIT = { A: '과일', B: '2,000원', C: 10, D: '=B{row}*C{row}' }

describe('the view of a workbook', () => {
  it('has the cells row by row with what they show and their formula', async () => {
    const view = await viewOf('xlsx', book())
    if ('refused' in view) throw new Error(view.refused)
    expect(view.sheets).toEqual([
      { name: '예산', used: 'A1:D5', at: 1 },
      { name: '요약', used: 'A1:B4', at: 20 },
    ])
    const line = (cell: string) => view.lines.find(({ where }) => where.cell === cell)
    expect(line('B2')).toMatchObject({ text: '8,000원' })
    expect(line('D5')).toEqual({
      at: 19,
      where: { area: 'cell', sheet: '예산', cell: 'D5' },
      text: '115000',
      formula: '=SUM(D2:D4)',
    })
    // a cell without anything in it is no line, and shows by the addresses around it
    expect(line('B5')).toBeUndefined()
    expect(view.lines.map((one) => one.at)).toEqual(view.lines.map((_one, n) => n + 1))
  })

  it('gives a date with its year and a number in thousands as it is stored', async () => {
    const cells = {
      A1: { value: 46459, style: LOOK.date },
      A2: { value: 1_200_000, style: LOOK.thousands },
    }
    const view = await viewOf('xlsx', withLooks(workbook({ 표: cells })))
    if ('refused' in view) throw new Error(view.refused)
    expect(view.lines.map(({ text }) => text)).toEqual(['표', '2027-03-13', '1200000'])
  })

  it('comes in parts when the workbook is large', async () => {
    const cells = Object.fromEntries(Array.from({ length: 25_000 }, (_, n) => [`A${n + 1}`, n]))
    const large = workbook({ 표: cells })
    const first = await viewOf('xlsx', large)
    if ('refused' in first) throw new Error(first.refused)
    expect(first.next).toBe(first.lines.length + 1)
    const second = await viewOf('xlsx', large, { from: first.next })
    if ('refused' in second) throw new Error(second.refused)
    expect(second.next).toBeUndefined()
    expect(second.lines[0]).toMatchObject({ at: first.next, text: String(first.next! - 2) })
    expect(first.lines.length + second.lines.length).toBe(25_001)
    expect([first.count, second.count]).toEqual([25_001, 25_001])
    const found = await viewOf('xlsx', large, { find: '24990' })
    if ('refused' in found) throw new Error(found.refused)
    expect(found.hits).toEqual([24_992])
    expect(found.lines.map(({ at }) => at)).toEqual([24_990, 24_991, 24_992, 24_993, 24_994])
    expect(found.next).toBeUndefined()
  })
})

describe('a value for a cell', () => {
  it('that keeps its kind needs no command, and the format stays', async () => {
    const command = standIn()
    const result = await changed(book(), [at('예산', 'B2', '9,000원'), at('예산', 'A3', '물')], {
      command,
    })
    expect(command.runs).toEqual([])
    expect(shown(result)).toEqual(['예산 B2: 8,000원 → 9,000원', '예산 A3: 생수 → 물'])
    expect(result.made[0]!.mark).toEqual({
      now: '9,000원',
      before: '',
      after: '',
      sheet: '예산',
      cell: 'B2',
    })
    expect(gridOf(result.after).sheets[0]!.rows.get(2)!.get(2)).toMatchObject({
      number: 9000,
      style: LOOK.price,
    })
  })

  it('can be given by the number of its line, but not over a formula', async () => {
    const view = await viewOf('xlsx', book())
    if ('refused' in view) throw new Error(view.refused)
    const line = (cell: string) => view.lines.find(({ where }) => where.cell === cell)!.at
    const result = await changed(book(), [{ at: line('B3'), text: '600' }])
    expect(held(result.after).예산!.B3).toBe('600')
    expect(await reasonFor(book(), { at: line('D2'), text: '1' })).toContain(
      'holds the formula =B2*C2',
    )
    const over = await changed(book(), [at('예산', 'D2', 90_000)])
    expect(held(over.after).예산).toMatchObject({ D2: '90000', D5: '=SUM(D2:D4) → 125000' })
  })

  it('in an empty cell takes the look its column has', async () => {
    const cells = { ...SUMMARY, A5: '계', B5: price(100), A6: '비용' }
    const result = await changed(book(BUDGET, cells), [
      at('요약', 'B4', '김담당'),
      at('요약', 'B6', '1,500원'),
    ])
    expect(held(result.after).요약).toMatchObject({ B4: '김담당', B6: '1500' })
    expect(shown(result)).toEqual(['요약 B4:  → 김담당', '요약 B6:  → 1,500원'])
  })

  it('or none empties it, and what follows from it is no change of its own', async () => {
    const result = await changed(book(), [at('예산', 'C4', null)])
    expect(held(result.after).예산).toMatchObject({ D4: '=B4*C4 → 0', D5: '=SUM(D2:D4) → 85000' })
    expect(shown(result)).toEqual(['예산 C4: 10 → '])
    expect(result.made[0]!.mark).toBeUndefined()
  })

  it('that is there already changes nothing', async () => {
    const same = [
      at('예산', 'B2', '8,000원'),
      at('예산', 'A2', '도시락'),
      at('예산', 'D5', '=SUM(D2:D4)'),
      at('요약', 'B4', null),
    ]
    expect(await changeSheets(book(), same)).toEqual({ status: 'nothing', left: [] })
  })

  it('is the last one when a cell gets two', async () => {
    const result = await changed(book(), [at('예산', 'B2', 1), at('예산', 'B2', 2)])
    expect(held(result.after).예산!.B2).toBe('2')
  })
})

describe('a formula', () => {
  it('is worked out, and the person sees what it gives', async () => {
    const result = await changed(book(), [at('요약', 'B3', '=B1/B2/2'), at('요약', 'C1', '=B1*2')])
    expect(shown(result)).toEqual(['요약 C1:  → 230000', '요약 B3: 11500 → 5750'])
  })

  it('with the same result is shown as itself', async () => {
    const result = await changed(book(), [at('요약', 'B1', '=SUM(예산!D2:D4)')])
    expect(shown(result)).toEqual(['요약 B1: =예산!D5 → =SUM(예산!D2:D4)'])
  })

  it('that gives an error goes back with its cell', async () => {
    const reason = await reasonFor(book(), at('요약', 'B4', '이름'), at('요약', 'C1', '=B1/0'))
    expect(reason).toMatch(/^1: The formula of C1 on "요약" gives #DIV\/0!/)
    expect(reason).not.toContain('\n')
  })

  it('that somebody else reads and that breaks now is told by its first cell', async () => {
    const reason = await reasonFor(book(), at('예산', 'B2', '미정'))
    expect(reason).toContain('=B2*C2 of D2 on "예산" gives #VALUE!')
    // the total, the summary and the share per head all follow from it
    expect(reason).not.toContain('\n')
  })

  it.each([
    ['=WEBSERVICE("https://example.com/?q="&A1)', 'cells of this workbook only'],
    ["='[other.xlsx]표'!A1", 'cells of this workbook only'],
    ['=INDIRECT("A1")', 'cells of this workbook only'],
    ['=SUM(명단[점수])', 'not by the columns of a table'],
    ['=SUM(D2:D5)', 'would read that cell itself'],
    ['=', 'nothing after'],
  ])('%s is refused before anything runs', async (formula, words) => {
    const command = standIn()
    const result = await changeSheets(book(), [at('예산', 'D5', formula)], { command })
    expect(result).toMatchObject({ status: 'invalid', why: [{ change: 0 }] })
    expect(JSON.stringify(result)).toContain(words)
    expect(command.runs).toEqual([])
  })
})

describe('new rows', () => {
  it('in the middle widen the sums over them, and get the look of the row above', async () => {
    const result = await changed(book(), [rows(3, FRUIT)])
    expect(held(result.after)).toMatchObject({
      예산: {
        A4: '과일',
        B4: '2000',
        D4: '=B4*C4 → 20000',
        A5: '간식',
        D5: '=B5*C5 → 30000',
        D6: '=SUM(D2:D5) → 135000',
      },
      요약: { B1: '=예산!D6 → 135000' },
    })
    expect(gridOf(result.after).sheets[0]!.rows.get(4)!.get(2)!.style).toBe(LOOK.price)
    expect(shown(result)).toEqual(['예산 A4:D4:  → 과일 | 2,000원 | 10 | 20000'])
    expect(result.made[0]!.mark).toMatchObject({ now: '과일', cell: 'A4' })
  })

  it('below the last one of a sum count in it, and the person sees the new sum', async () => {
    const result = await changed(book(), [rows(4, FRUIT, { ...FRUIT, A: '떡' })])
    expect(held(result.after).예산).toMatchObject({ D7: '=SUM(D2:D6) → 155000' })
    expect(shown(result).at(-1)).toBe('예산 D7: 115000 → 155000')
  })

  it('right below the headings look like the rows after them, and count in the sum', async () => {
    const headed = withLooks(
      workbook({ 예산: { ...BUDGET, B1: { value: 1, style: LOOK.priceBold } }, 요약: SUMMARY }),
    )
    const result = await changed(headed, [rows(1, FRUIT)])
    expect(held(result.after).예산).toMatchObject({ A2: '과일', D6: '=SUM(D2:D5) → 135000' })
    expect(gridOf(result.after).sheets[0]!.rows.get(2)!.get(2)!.style).toBe(LOOK.price)
  })

  it('leave a running total alone, and one of the new row reads it', async () => {
    const running = Object.fromEntries(
      [2, 3, 4].map((row) => [`E${row}`, sum(`SUM(D$2:D${row})`, 0)]),
    )
    const cells = Object.entries({ ...BUDGET, ...running }).sort(
      ([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)) || a.localeCompare(b),
    )
    const result = await changed(book(Object.fromEntries(cells)), [
      rows(4, { ...FRUIT, E: '=SUM(D$2:D{row})' }),
    ])
    expect(held(result.after).예산).toMatchObject({
      E4: '=SUM(D$2:D4) → 115000',
      E5: '=SUM(D$2:D5) → 135000',
      D6: '=SUM(D2:D5) → 135000',
    })
  })

  it('without values are there, and nothing counts them in', async () => {
    const result = await changed(book(), [{ sheet: '예산', rowsAfter: 4, count: 2 }])
    expect(held(result.after).예산).toMatchObject({ A7: '합계', D7: '=SUM(D2:D4) → 115000' })
    expect(shown(result)).toEqual(['예산 A5:D5:  → ', '예산 A6:D6:  → '])
  })

  it('move the cells other changes name, by the numbers the AI read', async () => {
    const changes = [
      rows(2, FRUIT),
      at('예산', 'A4', '다과'),
      at('요약', 'B4', '김담당'),
      at('예산', 'D5', '=SUM(D2:D4)+C4'),
    ]
    const result = await changed(book(), changes)
    expect(held(result.after).예산).toMatchObject({ A5: '다과', D6: '=SUM(D2:D5)+C5 → 135010' })
    expect(shown(result)).toContain('예산 A5: 간식 → 다과')
  })

  it.each([
    [{ D: '=B5*C5' }, 'write {row} for its own number'],
    [{ 금액: 1 }, 'is no column'],
    [{ B: '=WEBSERVICE("https://example.com")' }, 'cells of this workbook only'],
  ])('with %j are refused', async (cells, words) => {
    expect(await reasonFor(book(), rows(4, cells as Record<string, string | number>))).toContain(
      words,
    )
  })
})

describe('rows that go', () => {
  it('take their share out of the sums', async () => {
    const result = await changed(book(), [{ sheet: '예산', removeRows: [3, 4] }])
    expect(held(result.after)).toMatchObject({
      예산: { A3: '합계', D3: '=SUM(D2:D2) → 80000' },
      요약: { B1: '=예산!D3 → 80000' },
    })
    expect(shown(result)).toEqual([
      '예산 A3:D3: 생수 | 500원 | 10 | 5000 → ',
      '예산 A4:D4: 간식 | 3,000원 | 10 | 30000 → ',
    ])
  })

  it('can all be replaced by others, and the sum is over those', async () => {
    const result = await changed(book(), [
      { sheet: '예산', removeRows: [2, 4] },
      rows(4, FRUIT, { ...FRUIT, A: '떡' }),
      at('예산', 'A5', '총계'),
    ])
    expect(held(result.after).예산).toEqual({
      A1: '항목',
      B1: '단가',
      C1: '수량',
      D1: '금액',
      A2: '과일',
      B2: '2000',
      C2: '10',
      D2: '=B2*C2 → 20000',
      A3: '떡',
      B3: '2000',
      C3: '10',
      D3: '=B3*C3 → 20000',
      A4: '총계',
      D4: '=SUM(D2:D3) → 40000',
    })
  })

  it('stay while a formula reads them, unless it gets another one', async () => {
    const remove: Change = { sheet: '예산', removeRows: [5, 5] }
    expect(await reasonFor(book(), remove)).toBe(
      '0: The formula =예산!D5 of B1 on "요약" reads a cell of the rows to be removed. Give that cell another formula in the same call, or keep the row.',
    )
    const result = await changed(book(), [remove, at('요약', 'B1', '=SUM(예산!D2:D4)')])
    expect(held(result.after)).toMatchObject({ 요약: { B1: '=SUM(예산!D2:D4) → 115000' } })
    expect(held(result.after).예산).not.toHaveProperty('A5')
  })

  it('stay with a cell of them that is to change', async () => {
    const reason = await reasonFor(
      book(),
      { sheet: '예산', removeRows: [2, 3] },
      at('예산', 'A3', '물'),
    )
    expect(reason).toBe('1: Row 3 is to be removed.')
  })
})

it('rows move at a few places only when the workbook is large', async () => {
  const large = workbook({
    표: Object.fromEntries(Array.from({ length: 30_000 }, (_, n) => [`A${n + 1}`, n])),
  })
  const command = standIn()
  const places = (count: number) =>
    Array.from({ length: count }, (_, n): Change => ({
      sheet: '표',
      rowsAfter: n * 9 + 1,
      count: 1,
    }))
  const result = await changeSheets(large, places(70), { command })
  expect(JSON.stringify(result)).toContain('at fewer places')
  expect(command.runs).toEqual([])
  expect((await changeSheets(large, places(1), { command })).status).toBe('ok')
})

describe('what is no place for a value', () => {
  it('is said by name', async () => {
    expect(await reasonFor(book(), at('예산서', 'A1', 1))).toContain(
      'The sheets are "예산", "요약"',
    )
    expect(await reasonFor(book(), at('예산', '금액', 1))).toContain('names no cell')
    const merged = behindCells(
      book(),
      '<mergeCells count="1"><mergeCell ref="A5:C5"/></mergeCells>',
    )
    expect(await reasonFor(merged, at('예산', 'B5', 1))).toContain('merged with A5')
  })

  it('is no line that comes or goes', async () => {
    for (const change of [{ after: 2, add: ['가'] }, { remove: 2 }, { removeRow: 2 }] as Change[]) {
      expect(await reasonFor(book(), change)).toContain('`rowsAfter`')
    }
  })

  it('is a workbook with macros', async () => {
    expect(await viewOf('xlsm', book())).toEqual({ refused: 'unsupported' })
  })
})

describe('what the command gives is not trusted', () => {
  const cell = (
    row: number,
    column: number,
    change: { text?: string; style?: number; formula?: string },
  ) => standIn(({ sheets }) => void Object.assign(sheets[0]!.rows.get(row)!.get(column)!, change))
  const add = [rows(3, FRUIT)]

  it.each([
    ['another constant', cell(2, 1, { text: '김밥' })],
    ['another formula', cell(6, 4, { formula: 'SUM(D2:D4)' })],
    ['another look', cell(2, 2, { style: LOOK.percent })],
    ['a new cell that is wrong', cell(4, 1, { text: '채소' })],
    [
      'a row too many',
      standIn(
        ({ sheets }) =>
          void sheets[0]!.rows.set(
            20,
            new Map([[1, { row: 20, column: 1, kind: 'text', text: '덤', style: 0 }]]),
          ),
      ),
    ],
    ['a row that is gone', standIn(({ sheets }) => void sheets[0]!.rows.delete(5))],
  ])('%s is noticed', async (_what, command) => {
    expect(await changeSheets(book(), add, { command })).toMatchObject({ status: 'check-failed' })
  })

  it('nor are the things around the cells', async () => {
    const ruled = behindCells(
      book(),
      '<conditionalFormatting sqref="D2:D4"><cfRule type="cellIs" priority="1" operator="greaterThan"><formula>1</formula></cfRule></conditionalFormatting>',
    )
    const { run } = standIn()
    const losing = {
      run: async (...given: Parameters<typeof run>) => {
        const done = await run(...given)
        return 'problem' in done ? done : { ...done, bytes: withoutRules(done.bytes) }
      },
    }
    expect((await changeSheets(ruled, add)).status).toBe('ok')
    expect(await changeSheets(ruled, add, { command: losing })).toMatchObject({
      status: 'check-failed',
      why: expect.stringContaining('fewer'),
    })
  })

  it('and what it does not take is said to the AI', async () => {
    const command = { run: async () => ({ problem: 'the table overlaps' }) }
    expect(await changeSheets(book(), add, { command })).toMatchObject({
      status: 'invalid',
      why: [{ change: 0, reason: expect.stringContaining('the table overlaps') }],
    })
  })
})
