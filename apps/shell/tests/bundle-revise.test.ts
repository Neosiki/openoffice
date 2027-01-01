/** Changing the texts and lines of a document an AI was asked to change */
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Change, Revised } from '../src/main/projects/bundle/revise/types'
import { revise } from '../src/main/projects/bundle/revise/revise'
import { viewOf } from '../src/main/projects/bundle/revise/view'
import { blocksOf, wordFile, type Block } from './helpers/bundle-revise'

const lineFormats = vi.hoisted(() => new Map())
vi.mock('../src/main/projects/bundle/files/lines', () => ({ LINE_FORMATS: lineFormats }))
const { FAKE_LINES } = await import('./helpers/bundle-revise')
lineFormats.set('docx', FAKE_LINES)

type Done = Extract<Revised, { status: 'ok' }>
const change = (base: Block[], changes: Change[], now: Block[] = base) =>
  revise({ ext: 'docx', base: wordFile(base), now: wordFile(now), changes })
async function done(...given: Parameters<typeof change>): Promise<Done & { blocks: Block[] }> {
  const result = await change(...given)
  if (result.status !== 'ok') throw new Error(JSON.stringify(result))
  return { ...result, blocks: blocksOf(result.after) }
}
async function reasons(...given: Parameters<typeof change>): Promise<[number, string][]> {
  const result = await change(...given)
  if (result.status !== 'invalid') throw new Error(JSON.stringify(result))
  return result.why.map(({ change: n, reason }) => [n, reason])
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

const PLAN: Block[] = [
  '운영 계획', // 1
  '점심은 도시락으로 합니다.', // 2
  [
    ['항목', '금액'], // 3 4
    ['식비', '100,000원'], // 5 6
    ['교통비', ''], // 7 8
  ],
  '문의는 담당자에게 합니다.', // 9
]

describe('the view', () => {
  it('numbers the lines and empty cells of a document', async () => {
    const view = await viewOf('docx', wordFile(PLAN))
    if ('refused' in view) throw new Error(view.refused)
    expect(view.lines.map(({ at, text }) => `${at} ${text}`)).toEqual([
      '1 운영 계획',
      '2 점심은 도시락으로 합니다.',
      '3 항목',
      '4 금액',
      '5 식비',
      '6 100,000원',
      '7 교통비',
      '8 ',
      '9 문의는 담당자에게 합니다.',
    ])
    expect(view.lines[7]).toEqual({
      at: 8,
      where: { area: 'table' },
      text: '',
      table: { n: 1, row: 3, column: 2 },
    })
    expect(view.lines[1]!.table).toBeUndefined()
    expect(await viewOf('docx', wordFile(PLAN))).toEqual(view)
  })

  it('is refused for a kind of file an AI does not change', async () => {
    for (const ext of ['txt', 'html', 'xmind', 'pdf']) {
      expect(await viewOf(ext, Buffer.from('가'))).toEqual({ refused: 'unsupported' })
    }
  })
})

describe('a document nobody changed meanwhile', () => {
  it('gets every change, told in its order', async () => {
    const { blocks, made, left, moved, after, afterHash } = await done(PLAN, [
      { rowAfter: 6, cells: ['숙박비', '50,000원'] },
      { at: 8, text: '20,000원' },
      { at: 2, text: '점심은 뷔페로 합니다.' },
      { after: 2, add: ['저녁은 없습니다.', '간식은 있습니다.'] },
      { remove: 9 },
    ])
    expect(blocks).toEqual([
      '운영 계획',
      '점심은 뷔페로 합니다.',
      '저녁은 없습니다.',
      '간식은 있습니다.',
      [
        ['항목', '금액'],
        ['식비', '100,000원'],
        ['숙박비', '50,000원'],
        ['교통비', '20,000원'],
      ],
    ])
    expect(made.map(({ was, now }) => [was, now])).toEqual([
      ['도시락으로', '뷔페로'],
      ['', '저녁은 없습니다.'],
      ['', '간식은 있습니다.'],
      ['', '숙박비 | 50,000원'],
      ['', '20,000원'],
      ['문의는 담당자에게 합니다.', ''],
    ])
    expect(made[0]).toEqual({
      where: { area: 'body' },
      before: '점심은 ',
      was: '도시락으로',
      now: '뷔페로',
      after: ' 합니다.',
      mark: { now: '뷔페로', before: '점심은', after: '합니다' },
    })
    expect(made.at(-1)!.mark).toBeUndefined()
    expect(left).toEqual([])
    const [from, to] = ['점심은 도시락으로 합니다.', '점심은 뷔페로 합니다.'].map(hash)
    expect(moved).toEqual([{ from, to }])
    expect(afterHash).toBe(createHash('sha256').update(after).digest('hex'))
  })

  it('keeps the later of two changes of a line', async () => {
    const twice = await done(PLAN, [
      { at: 2, text: '점심은 김밥으로 합니다.' },
      { at: 2, text: '점심은 뷔페로 합니다.' },
      { remove: 1 },
      { at: 1, text: '실행 계획' },
      { removeRow: 5 },
      { at: 6, text: '90,000원' },
    ])
    expect(twice.blocks.slice(0, 2)).toEqual(['실행 계획', '점심은 뷔페로 합니다.'])
    expect((twice.blocks[2] as string[][])[1]).toEqual(['식비', '90,000원'])
    const gone = await done(PLAN, [{ at: 6, text: '90,000원' }, { removeRow: 5 }])
    expect((gone.blocks[2] as string[][]).map(([name]) => name)).toEqual(['항목', '교통비'])
    expect(gone.made).toEqual([
      { where: { area: 'table' }, before: '', was: '식비 | 100,000원', now: '', after: '' },
    ])
  })

  it('puts in rows without a text, wherever they are', async () => {
    const { blocks, made } = await done(PLAN, [
      { rowAfter: 7, cells: [] },
      { rowAfter: 5, cells: ['간식비'] },
      { rowAfter: 5, cells: ['', ' '] },
      { rowAfter: 7, cells: [''] },
      { removeRow: 5 },
    ])
    expect(blocks[2]).toEqual([
      ['항목', '금액'],
      ['간식비', ''],
      ['', ''],
      ['교통비', ''],
      ['', ''],
      ['', ''],
    ])
    const blank = { where: { area: 'table' }, before: '', was: '', now: '', after: '' }
    expect(made.filter(({ was, now }) => was === now)).toEqual([blank, blank, blank])
  })

  it('puts a new row in the place of one that goes', async () => {
    const { blocks, made } = await done(PLAN, [
      { removeRow: 5 },
      { rowAfter: 5, cells: ['간식비', '10,000원'] },
    ])
    expect((blocks[2] as string[][])[1]).toEqual(['간식비', '10,000원'])
    expect(made.map(({ was, now }) => [was, now]).sort()).toEqual([
      ['', '간식비 | 10,000원'],
      ['식비 | 100,000원', ''],
    ])
  })

  it('rewrites a paragraph that goes while others take its place', async () => {
    const { blocks, made } = await done(PLAN, [
      { remove: 2 },
      { after: 2, add: ['점심은 뷔페로 합니다.', '저녁은 없습니다.'] },
    ])
    expect(blocks.slice(1, 3)).toEqual(['점심은 뷔페로 합니다.', '저녁은 없습니다.'])
    expect(made.map(({ was, now }) => [was, now])).toEqual([
      ['도시락으로', '뷔페로'],
      ['', '저녁은 없습니다.'],
    ])
    // in a cell that has only this paragraph it is the one way
    const cell = await done(PLAN, [{ remove: 5 }, { after: 5, add: ['식비(뷔페)'] }])
    expect((cell.blocks[2] as string[][])[1]![0]).toBe('식비(뷔페)')
  })

  it('shows close changes of a line as one, and distant ones apart', async () => {
    const middle =
      '이 문장은 바뀌지 않으며 두 곳이 서로 멀리 떨어져 보이게 할 만큼 충분히 길게 적었습니다'
    const { made } = await done(
      [`3월 13일 14시에 시작하고 ${middle} 시민회관`],
      [{ at: 1, text: `4월 21일 14시에 시작하고 ${middle} 문화센터` }],
    )
    expect(made.map(({ was, now }) => [was, now])).toEqual([
      ['3월 13', '4월 21'],
      ['시민회관', '문화센터'],
    ])
    expect(made[1]!.before.length).toBeLessThanOrEqual(40)
  })

  it('is not written when it says so already', async () => {
    expect(await change(PLAN, [{ at: 1, text: '운영 계획' }])).toEqual({
      status: 'nothing',
      left: [],
    })
    expect(await change(PLAN, [])).toEqual({ status: 'nothing', left: [] })
  })
})

describe('an impossible change', () => {
  it('is told by its number, with all others that are', async () => {
    const why = await reasons(PLAN, [
      { at: 99, text: '가' },
      { at: 1, text: '실행 계획' },
      { after: 8, add: ['가'] },
      { rowAfter: 1, cells: ['가'] },
      { at: 2, text: '가\n나' },
      { after: 1, add: [] },
      { at: 2, text: '가\u0007' },
      { sheet: '표', cell: 'A1', value: 1 },
      { rowAfter: 1, cells: ['', ' '] },
      { remove: 0 },
      { at: 2, text: '반쪽 \ud83d' },
    ])
    expect(why.map(([n]) => n)).toEqual([0, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(why[0]![1]).toContain('from 1 to 9')
    expect(why[2]![1]).toContain('not in a table')
    expect(why[3]![1]).toContain('`after` and `add`')
  })

  it('is told when the format refuses it, every one of them', async () => {
    const why = await reasons(PLAN, [
      { remove: 5 },
      { at: 1, text: '실행 계획' },
      { rowAfter: 5, cells: ['가', '나', '다'] },
      { remove: 6 },
    ])
    expect(why.map(([n]) => n)).toEqual([0, 2, 3])
    expect(why[0]![1]).toContain('only paragraph')
    expect(why[1]![1]).toContain('more cells')
  })

  it('includes more changes than a document takes', async () => {
    const many = Array.from({ length: 2001 }, (): Change => ({ at: 1, text: '가' }))
    expect((await reasons(PLAN, many)).map(([n]) => n)).toEqual([2000])
  })
})

describe('a document the person changed meanwhile', () => {
  const AI: Change[] = [{ at: 2, text: '점심은 뷔페로 합니다.' }]

  it('keeps the line they changed, which is told as left', async () => {
    const now = ['운영 계획', '점심은 도시락(채식)으로 합니다.', ...PLAN.slice(2)]
    expect(await change(PLAN, AI, now)).toEqual({
      status: 'nothing',
      left: [
        {
          where: { area: 'body' },
          now: '점심은 도시락(채식)으로 합니다.',
          wanted: '점심은 뷔페로 합니다.',
          take: AI[0],
        },
      ],
    })
  })

  it('takes a change beside what they wrote', async () => {
    const now = ['실행 계획', '새 문단', PLAN[1]!, '문의는 전화로 합니다.', PLAN[2]!, PLAN[3]!]
    const { blocks, left } = await done(PLAN, AI, now)
    expect(blocks).toEqual(now.with(2, '점심은 뷔페로 합니다.'))
    expect(left).toEqual([])
  })

  it('has no place for a change of what is gone, and needs none when they did the same', async () => {
    expect(await change(PLAN, AI, [PLAN[0]!, ...PLAN.slice(2)])).toMatchObject({
      status: 'nothing',
      left: [{ now: '', wanted: '점심은 뷔페로 합니다.' }],
    })
    const same = [PLAN[0]!, '점심은 뷔페로 합니다.', ...PLAN.slice(2)]
    expect(await change(PLAN, AI, same)).toEqual({ status: 'nothing', left: [] })
    expect(await change(PLAN, [{ remove: 2 }], [PLAN[0]!, ...PLAN.slice(2)])).toEqual({
      status: 'nothing',
      left: [],
    })
  })

  const table = (...rows: string[][]): Block[] => [PLAN[0]!, PLAN[1]!, rows, PLAN[3]!]

  it('follows a table row that moved, and leaves a cell they filled', async () => {
    const now = table(
      ['항목', '금액'],
      ['회의비', ''],
      ['식비', '100,000원'],
      ['교통비', '30,000원'],
    )
    const { blocks, made, left } = await done(
      PLAN,
      [
        { at: 8, text: '20,000원' },
        { at: 6, text: '90,000원' },
        { rowAfter: 7, cells: ['숙박비'] },
      ],
      now,
    )
    expect(blocks[2]).toEqual([
      ['항목', '금액'],
      ['회의비', ''],
      ['식비', '90,000원'],
      ['교통비', '30,000원'],
      ['숙박비', ''],
    ])
    expect(made).toHaveLength(2)
    // by the number the cell has now
    const take = { at: 10, text: '20,000원' }
    expect(left).toEqual([{ where: { area: 'table' }, now: '30,000원', wanted: '20,000원', take }])
  })

  it('keeps a row in which they changed anything', async () => {
    const now = table(['항목', '금액'], ['식비', '120,000원'], ['교통비', ''])
    expect(await change(PLAN, [{ removeRow: 5 }], now)).toEqual({
      status: 'nothing',
      left: [
        { where: { area: 'table' }, now: '식비 | 120,000원', wanted: '', take: { removeRow: 5 } },
      ],
    })
    // a word in an empty cell of it counts, too
    const filled = table(['항목', '금액'], ['식비', '100,000원'], ['교통비', '확인 중'])
    expect(await change(PLAN, [{ removeRow: 7 }], filled)).toMatchObject({
      status: 'nothing',
      left: [{ now: '교통비 | 확인 중' }],
    })
  })

  it('has new paragraphs come after one they rewrote, and not where one is gone', async () => {
    const add: Change[] = [{ after: 2, add: ['저녁은 없습니다.'] }]
    const rewritten = [PLAN[0]!, '점심은 김밥으로 합니다.', ...PLAN.slice(2)]
    expect((await done(PLAN, add, rewritten)).blocks).toEqual(
      rewritten.toSpliced(2, 0, '저녁은 없습니다.'),
    )
    expect(await change(PLAN, add, [PLAN[0]!, ...PLAN.slice(2)])).toMatchObject({
      status: 'nothing',
      left: [{ now: '', wanted: '저녁은 없습니다.' }],
    })
  })

  it('tells what the format refuses as left', async () => {
    const one: Block[] = [
      '제목',
      [
        ['가', '나'],
        ['다', '라'],
      ],
    ]
    const result = await change(
      one,
      [{ removeRow: 4 }, { at: 1, text: '새 제목' }],
      ['제목', [['다', '라']]],
    )
    expect(result).toMatchObject({
      status: 'ok',
      made: [{ now: '새 제목' }],
      left: [{ now: '다 | 라', wanted: '' }],
    })
  })
})

describe('new bytes that are not what was asked for', () => {
  const spoiled = async (spoil: (blocks: Block[]) => Block[], changes: Change[]) => {
    lineFormats.set('docx', {
      ...FAKE_LINES,
      edit: (...given: Parameters<typeof FAKE_LINES.edit>) =>
        wordFile(spoil(blocksOf(FAKE_LINES.edit(...given)))),
    })
    try {
      return (await change(PLAN, changes)).status
    } finally {
      lineFormats.set('docx', FAKE_LINES)
    }
  }
  const ADD: Change[] = [{ after: 1, add: ['새 문단'] }]
  const ROW: Change[] = [{ rowAfter: 5, cells: ['가', '나'] }]

  it.each<[string, (blocks: Block[]) => Block[], Change[]]>([
    ['another line changed', (all) => all.with(0, '운영 계획서'), ADD],
    ['a line is gone', (all) => all.slice(0, -1), ADD],
    ['a line too many', (all) => [...all, '끝'], ADD],
    ['the new line is elsewhere', (all) => [...all.toSpliced(1, 1), all[1]!], ADD],
    ['the new line reads differently', (all) => all.with(1, '새 문'), ADD],
    ['the new line is missing', (all) => all.toSpliced(1, 1), ADD],
    ['two lines changed places', (all) => [all[0]!, all[2]!, all[1]!, ...all.slice(3)], ADD],
    [
      'the new row is elsewhere',
      (all) => all.with(2, (all[2] as string[][]).toSpliced(2, 1).concat([['가', '나']])),
      ROW,
    ],
  ])('are not given back: %s', async (_name, spoil, changes) => {
    expect(await spoiled((blocks) => blocks, changes)).toBe('ok')
    expect(await spoiled(spoil, changes)).toBe('check-failed')
  })
})
