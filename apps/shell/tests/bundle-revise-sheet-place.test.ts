/** Changes of a workbook that go into the file as a person left it meanwhile */
import { describe, expect, it } from 'vitest'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { workbook, type Cell } from './helpers/bundle-reader'
import { changed, changeSheets, held, shown } from './helpers/bundle-sheet-command'

const LIST: Record<string, Cell> = {
  A1: '이름',
  B1: '점수',
  C1: '비고',
  A2: '김하나',
  B2: 90,
  A3: '이둘',
  B3: 85,
  A4: '박셋',
  B4: 85,
  A5: '합계',
  B5: { formula: 'SUM(B2:B4)', result: 260 },
}
const OTHER: Record<string, Cell> = { A1: '메모', A2: '장소' }
const book = (list: Record<string, Cell> = LIST, other: Record<string, Cell> = OTHER) =>
  workbook({ 명단: list, 기타: other })
const base = book()
const at = (cell: string, value: string | number | null, sheet = '명단'): Change => ({
  sheet,
  cell,
  value,
})

const land = (now: Uint8Array, ...changes: Change[]) => changeSheets(base, changes, { now })

describe('a cell', () => {
  it('takes its change when only others were changed', async () => {
    const now = book({ ...LIST, B2: 95, C4: '전학' })
    const result = await changed(base, [at('B3', 80), at('C2', '회장')], { now })
    expect(held(result.after).명단).toMatchObject({ B2: '95', B3: '80', C2: '회장', C4: '전학' })
    expect(result.left).toEqual([])
    expect(shown(result)).toEqual(['명단 C2:  → 회장', '명단 B3: 85 → 80'])
  })

  it('that the person changed stays theirs, and is told', async () => {
    const now = book({ ...LIST, B3: 70 })
    const result = await changed(base, [at('B3', '80'), at('B2', 91)], { now })
    expect(held(result.after).명단).toMatchObject({ B2: '91', B3: '70' })
    expect(result.left).toEqual([
      {
        where: { area: 'cell', sheet: '명단', cell: 'B3' },
        now: '70',
        wanted: '80',
        take: at('B3', '80'),
      },
    ])
  })

  it('with a formula of the person instead of a value stays, and the other way round', async () => {
    const now = book({ ...LIST, B3: { formula: 'B2-5', result: 85 }, B5: 260 })
    expect(await land(now, at('B3', 80), at('B5', '=SUM(B2:B4)/3'))).toEqual({
      status: 'nothing',
      left: [
        {
          where: { area: 'cell', sheet: '명단', cell: 'B3' },
          now: '85',
          wanted: '80',
          take: at('B3', 80),
        },
        {
          where: { area: 'cell', sheet: '명단', cell: 'B5' },
          now: '260',
          wanted: '=SUM(B2:B4)/3',
          take: at('B5', '=SUM(B2:B4)/3'),
        },
      ],
    })
  })

  it('that says already what the AI wanted needs nothing', async () => {
    expect(await land(book({ ...LIST, B3: 80 }), at('B3', 80))).toEqual({
      status: 'nothing',
      left: [],
    })
  })

  it('whose formula gives another result reads as before', async () => {
    const now = book({ ...LIST, B2: 100, B5: { formula: 'SUM(B2:B4)', result: 270 } })
    const result = await changed(base, [at('B5', '=SUM(B2:B4)/3')], { now })
    expect(held(result.after).명단!.B5).toBe('=SUM(B2:B4)/3 → 90')
  })

  it('takes nothing when a row was put in above it, although it reads the same', async () => {
    // 박셋 moved down: C4 is empty still, and belongs to 이둘 now; B4 reads 85 as before
    const { A2, B2, A3, B3, A4, B4 } = LIST
    const now = book({
      A1: '이름',
      B1: '점수',
      C1: '비고',
      A2: '새로',
      B2: 1,
      A3: A2!,
      B3: B2!,
      A4: A3!,
      B4: B3!,
      A5: A4!,
      B5: B4!,
    })
    const result = await land(now, at('C4', '반장'), at('B4', 60))
    expect(result).toMatchObject({ status: 'nothing', left: [{ now: '' }, { now: '85' }] })
  })

  it('still takes it when the person only wrote its name anew', async () => {
    const now = book({ ...LIST, A3: '이두리', B1: '점수(점)' })
    const result = await changed(base, [at('B3', 80)], { now })
    expect(held(result.after).명단).toMatchObject({ A3: '이두리', B3: '80' })
  })

  it('of a sheet that is gone or has another name is left', async () => {
    const now = workbook({ 학생: LIST, 기타: OTHER })
    expect(await land(now, at('B3', 80))).toEqual({
      status: 'nothing',
      left: [{ where: { area: 'cell', sheet: '명단', cell: 'B3' }, now: '', wanted: '80' }],
    })
  })
})

describe('rows', () => {
  const add: Change = { sheet: '명단', rowsAfter: 4, count: 1, cells: [{ A: '최넷', B: 77 }] }
  const remove: Change = { sheet: '명단', removeRows: [3, 3] }

  it('come and go while the person changed another sheet', async () => {
    const now = book(LIST, { ...OTHER, B2: '강당' })
    const result = await changed(base, [add, remove, at('A3', '날짜', '기타')], { now })
    expect(held(result.after)).toEqual({
      명단: {
        A1: '이름',
        B1: '점수',
        C1: '비고',
        A2: '김하나',
        B2: '90',
        A3: '박셋',
        B3: '85',
        A4: '최넷',
        B4: '77',
        A5: '합계',
        B5: '=SUM(B2:B4) → 252',
      },
      기타: { A1: '메모', A2: '장소', B2: '강당', A3: '날짜' },
    })
  })

  it('leave everything of a sheet the person changed, and the rest goes in', async () => {
    const now = book({ ...LIST, C2: '회장' })
    const result = await changed(base, [add, remove, at('B2', 91), at('B2', '강당', '기타')], {
      now,
    })
    expect(held(result.after)).toEqual({ ...held(now), 기타: { ...held(now).기타, B2: '강당' } })
    expect(result.left).toEqual([
      {
        where: { area: 'cell', sheet: '명단', cell: 'B2' },
        now: '90',
        wanted: '91',
        take: at('B2', 91),
      },
      { where: { area: 'cell', sheet: '명단', cell: 'A5:C5' }, now: '', wanted: '최넷 | 77' },
      { where: { area: 'cell', sheet: '명단', cell: 'A3:C3' }, now: '이둘 | 85', wanted: '' },
    ])
  })

  it('go in when only results were worked out anew', async () => {
    const now = book({ ...LIST, B5: { formula: 'SUM(B2:B4)', result: 261 } })
    expect((await changed(base, [add], { now })).left).toEqual([])
  })
})

describe('a left change that is taken after all', () => {
  const mine = book({ ...LIST, A2: '내 이름', B3: 70, B5: 1 })
  const wants = [at('A2', '새 이름'), at('B3', '80'), at('B5', '=SUM(B2:B4)/3')]

  it('goes in where the person was shown it', async () => {
    const result = await land(mine, ...wants)
    if (result.status !== 'nothing') throw new Error(result.status)
    const takes = result.left.map(({ take }) => take!)
    expect(takes).toEqual(wants)
    const after = await changed(mine, takes)
    expect(after.left).toEqual([])
    expect(held(after.after).명단).toMatchObject({
      A2: '새 이름',
      B3: '80',
      B5: '=SUM(B2:B4)/3 → 85',
    })
  })

  it('is left again when the cell reads differently by then', async () => {
    const later = book({ ...LIST, A2: '내 이름', B3: 75, B5: 1 })
    expect(await changeSheets(mine, [at('B3', '80')], { now: later })).toEqual({
      status: 'nothing',
      left: [
        {
          where: { area: 'cell', sheet: '명단', cell: 'B3' },
          now: '75',
          wanted: '80',
          take: at('B3', '80'),
        },
      ],
    })
  })

  it('is not offered when another line stands at the address now', async () => {
    const { A2, B2, A3, B3 } = LIST
    const moved = book({
      A1: '이름',
      B1: '점수',
      A2: '새로',
      B2: 1,
      A3: A2!,
      B3: B2!,
      A4: A3!,
      B4: B3!,
    })
    const result = await land(moved, at('B3', 60))
    expect(result).toMatchObject({ status: 'nothing', left: [{ now: '90', wanted: '60' }] })
    expect(JSON.stringify(result)).not.toContain('take')
  })
})

it('a formula that gives an error in the file of now is left, and the others go in', async () => {
  const now = book({ ...LIST, B2: 0 })
  const result = await changed(base, [at('C2', '=100/B2'), at('C3', '좋음')], { now })
  // the AI is gone by then: nobody could mend it
  expect(result.left).toEqual([
    { where: { area: 'cell', sheet: '명단', cell: 'C2' }, now: '', wanted: '=100/B2' },
  ])
  expect(held(result.after).명단).toMatchObject({ C3: '좋음' })
})
