/**
 * Paragraphs and table rows added to and taken out of binary Hangul files (.hwp): what is
 * read afterwards, and the records that count what there is.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { openHwp, pathsOf } from '../../hwp/src/main/hwp5-file'
import { readHangul5 } from '../src/main/projects/bundle/files/hangul5'
import { LINE_FORMATS } from '../src/main/projects/bundle/files/lines'
import { hangul5Lines } from '../src/main/projects/bundle/files/lines/hangul5-lines'
import {
  LineRefused,
  type LineEdit,
  type LineFormat,
} from '../src/main/projects/bundle/files/lines/types'
import type { TextEdit } from '../src/main/projects/bundle/files/types'
import {
  box,
  control,
  field,
  fixture,
  FIXTURES,
  hangul5,
  para,
  rec,
  recordsIn,
  streamIn,
  u32,
  type Control,
  type Rec,
} from './helpers/bundle-hangul5'
import {
  empty,
  grid,
  listOf,
  paragraphsIn,
  tablesIn,
  together,
} from './helpers/bundle-hangul5-lines'

const format = LINE_FORMATS.get('hwp')!

const unitsOf = (bytes: Uint8Array) => {
  const read = readHangul5(bytes)
  if ('refused' in read) throw new Error(read.refused)
  return read.units
}
const texts = (bytes: Uint8Array) => unitsOf(bytes).map(({ text }) => text)
const idOf = (bytes: Uint8Array, text: string) => {
  const unit = unitsOf(bytes).find((one) => one.text === text)
  if (!unit) throw new Error(`no "${text}"`)
  return unit.id
}
const file = (paragraphs: Rec[], options?: Parameters<typeof hangul5>[1]) =>
  hangul5(together(paragraphs), options)

type Named =
  | { add: string; texts: string[] }
  | { remove: string }
  | { row: string; cells: string[] }
  | { removeRow: string }
const lineEdit = (bytes: Uint8Array, edit: Named): LineEdit => {
  if ('add' in edit) return { kind: 'add', after: idOf(bytes, edit.add), texts: edit.texts }
  if ('remove' in edit) return { kind: 'remove', unit: idOf(bytes, edit.remove) }
  if ('row' in edit) return { kind: 'add-row', like: idOf(bytes, edit.row), cells: edit.cells }
  return { kind: 'remove-row', of: idOf(bytes, edit.removeRow) }
}
const change = (bytes: Uint8Array, edits: Named[], text: TextEdit[] = []) =>
  format.edit(
    bytes,
    text,
    edits.map((edit) => lineEdit(bytes, edit)),
  )
const refusal = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    if (error instanceof LineRefused) return `${error.edit} ${error.why}`
    throw error
  }
  return null
}
const refused = (bytes: Uint8Array, ...edits: Named[]) => refusal(() => change(bytes, edits))

describe('a paragraph added to a binary Hangul file', () => {
  const plain = () =>
    file([
      para('첫째', {
        shapes: [
          [0, 5],
          [1, 6],
        ],
        ranges: [[0, 1, 0x02_00ffff]],
      }),
      para('둘째'),
      para('셋째'),
    ])

  it('looks like the one before it, and only it is new', () => {
    const before = plain()
    const after = change(before, [{ add: '첫째', texts: ['새 하나', '새 둘'] }])
    expect(texts(after)).toEqual(['첫째', '새 하나', '새 둘', '둘째', '셋째'])
    const [first, one, two, ...others] = paragraphsIn(after)
    const was = paragraphsIn(before)
    expect([first, ...others]).toEqual(was)
    const made = { look: was[0]!.look, shapes: [0, 5], isLast: false, controls: 0, breaks: 0 }
    expect(one).toMatchObject({ ...made, length: 5, id: 0, lines: [0, 0] })
    expect(two).toMatchObject({ ...made, length: 4, id: 0, lines: [0, 0] })
    expect(recordsIn(after).filter(({ tag }) => tag === 70)).toHaveLength(1)
  })

  it('is the last one when it comes at the end', () => {
    const after = change(plain(), [{ add: '셋째', texts: ['끝'] }])
    expect(paragraphsIn(after).map(({ text, isLast }) => [text, isLast])).toEqual([
      ['첫째', false],
      ['둘째', false],
      ['셋째', false],
      ['끝', true],
    ])
  })

  it('comes before the memos and master pages a section ends with', () => {
    const before = file([
      para('본문'),
      para('끝', {
        after: [...listOf([para('바탕쪽')]), rec(93, u32(1)), ...listOf([para('메모')])],
      }),
    ])
    const added = change(before, [{ add: '끝', texts: ['더함'] }])
    expect(texts(added)).toEqual(['본문', '끝', '더함', '바탕쪽', '메모'])
    const areas = (bytes: Uint8Array) => unitsOf(bytes).map(({ where }) => where.area)
    expect(areas(added)).toEqual(['body', 'body', 'body', 'master', 'comment'])
    const removed = change(before, [{ remove: '끝' }])
    expect(texts(removed)).toEqual(['본문', '바탕쪽', '메모'])
    expect(paragraphsIn(removed)[0]).toMatchObject({ text: '본문', isLast: true })
  })

  it('takes no control, break or number of the one before it', () => {
    const [open, , close] = field('%hlk', ['x'])
    const linked = para([open!, '링크', close!, ' 뒤'], {
      shapes: [
        [0, 1],
        [8, 9],
        [18, 4],
      ],
    })
    linked.data.writeUInt8(4, 11)
    const before = file([
      para([control(2, 'secd', Buffer.alloc(40)), '제목'], {
        shapes: [
          [0, 1],
          [8, 7],
        ],
      }),
      linked,
    ])
    const after = change(before, [
      { add: '제목', texts: ['제목 아래'] },
      { add: '링크 뒤', texts: ['링크 아래'] },
    ])
    const made = Object.fromEntries(paragraphsIn(after).map((one) => [one.text, one]))
    expect(made['제목 아래']).toMatchObject({ shapes: [0, 7], controls: 0, breaks: 0, id: 0 })
    expect(made['링크 아래']).toMatchObject({ shapes: [0, 4], controls: 0, breaks: 0, id: 0 })
    expect(recordsIn(after).filter(({ tag }) => tag === 71)).toHaveLength(2)
  })

  it('holds line breaks and tabs, and no other control character', () => {
    const before = plain()
    const after = change(before, [{ add: '둘째', texts: ['가\r\n나\t다', ''] }])
    expect(texts(after)).toEqual(['첫째', '둘째', '가\n나\t다', '셋째'])
    const [, , made, blank] = paragraphsIn(after)
    expect(made).toMatchObject({ length: 13, controls: (1 << 9) | (1 << 10) })
    expect(blank).toMatchObject({ text: '', length: 1 })
    expect(() => change(before, [{ add: '둘째', texts: ['\x02'] }])).toThrow('cannot be written')
  })

  it('is refused in a field that goes on, a memo, and beside what is only shown', () => {
    const [open, , close] = field('%clk', ['x'])
    const before = file([
      para([open!, '열림']),
      para(['닫힘', close!]),
      para([
        control(11, 'eqed', Buffer.alloc(40), [rec(88, Buffer.from('0000000001007800', 'hex'))]),
      ]),
      para('끝', { after: [rec(93, u32(1)), ...listOf([para('메모')])] }),
    ])
    expect(refused(before, { add: '열림', texts: ['x'] })).toBe('0 holds-objects')
    expect(refused(before, { add: '닫힘', texts: ['x'] })).toBeNull()
    expect(refused(before, { add: '메모', texts: ['x'] })).toBe('0 unsupported')
    expect(refused(before, { add: '끝', texts: ['y'] }, { add: 'x', texts: ['x'] })).toBe('1 fixed')
  })
})

describe('a paragraph taken out of a binary Hangul file', () => {
  it('leaves the others as they are, wherever it stood', () => {
    const before = file([para('하나'), para('둘'), para('셋')])
    const was = paragraphsIn(before)
    for (const [n, text] of ['하나', '둘', '셋'].entries()) {
      const left = was.filter((_, at) => at !== n).map((one) => ({ ...one }))
      left.at(-1)!.isLast = true
      expect(paragraphsIn(change(before, [{ remove: text }]))).toEqual(left)
    }
  })

  it('gives the page it began to the next one', () => {
    const second = para('둘')
    second.data.writeUInt8(4, 11)
    const third = para('셋')
    third.data.writeUInt8(8, 11)
    const before = file([para('하나'), second, third, para('넷')])
    const breaks = (...edits: Named[]) =>
      paragraphsIn(change(before, edits)).map((one) => one.breaks)
    expect(breaks({ remove: '둘' })).toEqual([0, 4 | 8, 0])
    expect(breaks({ remove: '셋' })).toEqual([0, 4, 8])
    expect(breaks({ remove: '둘' }, { add: '둘', texts: ['대신'] })).toEqual([0, 4, 8, 0])
  })

  it('may be the only one when another takes its place', () => {
    const before = file([para('하나')])
    expect(refused(before, { remove: '하나' })).toBe('0 last-paragraph')
    const after = change(before, [{ remove: '하나' }, { add: '하나', texts: ['다른 것'] }])
    expect(paragraphsIn(after)).toMatchObject([{ text: '다른 것', isLast: true }])
  })

  it('is refused when it holds more than text', () => {
    const [open, , close] = field('%hlk', ['x'])
    const kinds: Record<string, (string | Control)[]> = {
      그림: [box([para('글상자 글')]), '그림'],
      표: [grid([{ 0: ['칸'] }]), '표'],
      각주: ['각주', control(17, 'fn  ', Buffer.alloc(8), listOf([para('각주 글')]))],
      링크: [open!, '링크', close!],
      구역: [control(2, 'secd', Buffer.alloc(40)), '구역'],
    }
    const before = file([...Object.values(kinds).map((parts) => para(parts)), para('끝')])
    for (const text of Object.keys(kinds)) {
      expect(refused(before, { remove: '끝' }, { remove: text }), text).toBe('1 holds-objects')
    }
    // and the only paragraph of a box or note stays, however much text is around it
    expect(refused(before, { remove: '글상자 글' })).toBe('0 last-paragraph')
    expect(refused(before, { remove: '각주 글' })).toBe('0 last-paragraph')
  })
})

describe('paragraphs inside of cells, notes and headers', () => {
  const before = () =>
    file([
      para([
        control(16, 'head', Buffer.alloc(8), listOf([para('머리말')])),
        control(17, 'fn  ', Buffer.alloc(8), listOf([para('각주')])),
        '본문',
      ]),
      para([grid([{ 0: [[para('칸 하나'), para('칸 둘')]], 1: ['옆 칸'] }]), '표 옆']),
    ])

  it('are counted by the list they are in, and the lines around a table go', () => {
    const after = change(before(), [
      { add: '머리말', texts: ['머리말 둘'] },
      { add: '각주', texts: ['각주 둘', '각주 셋'] },
      { remove: '칸 하나' },
      { add: '칸 둘', texts: ['칸 셋', '칸 넷'] },
    ])
    expect(texts(after)).toEqual([
      ...['머리말', '머리말 둘', '각주', '각주 둘', '각주 셋', '본문'],
      ...['칸 둘', '칸 셋', '칸 넷', '옆 칸', '표 옆'],
    ])
    const counts = recordsIn(after).filter(({ tag }) => tag === 72)
    expect(counts.map(({ data }) => data.readUInt16LE(0))).toEqual([2, 3, 3, 1])
    const made = paragraphsIn(after)
    const last = made.filter(({ isLast }) => isLast).map(({ text }) => text)
    expect(last).toEqual([
      ...['머리말 둘', '각주 셋', expect.stringContaining('표 옆'), '칸 넷', '옆 칸'],
    ])
    const linesOf = (part: string) => made.find(({ text }) => text.includes(part))!.lines
    expect(linesOf('표 옆')).toEqual([0, 0])
    expect(linesOf('본문')).toEqual([1, 1])
  })
})

describe('rows of a table in a binary Hangul file', () => {
  const HEADING = 4
  const ACTIVE = 0x400
  const rows = () =>
    [
      {
        0: ['가1', { flags: HEADING | ACTIVE | 1, height: 700 }],
        1: ['나1', { flags: HEADING, border: 7 }],
      },
      { 0: [[para('가2', { shapes: [[0, 8]] }), para('더')]], 1: ['', { name: '이름' }] },
      { 0: ['가3', { height: 1200 }], 1: ['나3'] },
    ] as Parameters<typeof grid>[0]
  const before = () => file([para('앞'), para([grid(rows(), [[1, 0, 2, 1, 9]])]), para('뒤')])

  it('come after the row they are like, with its look and not its text', () => {
    const after = change(before(), [{ row: '더', cells: ['새 가', '새 나'] }])
    expect(texts(after)).toEqual([
      ...['앞', '가1', '나1', '가2', '더', '이름', '새 가', '새 나', '가3', '나3', '뒤'],
    ])
    expect(tablesIn(after)).toMatchObject([
      {
        height: 700 + 300 + 1000 + 1000 + 1200,
        sizes: [2, 2, 2, 2],
        zones: [[1, 0, 3, 1, 9]],
        cells: [
          '0,0 p1 b3 f1029 47',
          '0,1 p1 b7 f4 47',
          '1,0 p2 b3 f0 47',
          expect.stringMatching(/^1,1 p1 b3 f0 /),
          '2,0 p1 b3 f0 47',
          '2,1 p1 b3 f0 47',
          '3,0 p1 b3 f0 47',
          '3,1 p1 b3 f0 47',
        ],
      },
    ])
    const made = paragraphsIn(after).find(({ text }) => text === '새 가')
    expect(made).toMatchObject({ shapes: [0, 8], isLast: true, lines: [0, 0] })
  })

  it('are not a second heading, and need not have a text for every cell', () => {
    const after = change(before(), [{ row: '나1', cells: ['새 가'] }])
    expect(tablesIn(after)[0]!.cells.slice(0, 4)).toEqual([
      ...['0,0 p1 b3 f1029 47', '0,1 p1 b7 f4 47', '1,0 p1 b3 f1 47', '1,1 p1 b7 f0 47'],
    ])
    expect(tablesIn(after)[0]).toMatchObject({ zones: [[2, 0, 3, 1, 9]], height: 3200 + 700 })
    // as high as the lower of the two, which is what Hangul gives it
    expect(tablesIn(after)[0]!.spans.slice(2, 4)).toEqual([
      [1, 0, 1, 700],
      [1, 1, 1, 700],
    ])
    expect(paragraphsIn(after).filter(({ text }) => text === '')).toHaveLength(2)
  })

  it('go from the start, the middle and the end, and the zones with them', () => {
    const left = (...edits: Named[]) => tablesIn(change(before(), edits))[0]!
    expect(left({ removeRow: '가1' })).toMatchObject({
      sizes: [2, 2],
      height: 2200,
      zones: [[0, 0, 1, 1, 9]],
    })
    expect(left({ removeRow: '더' })).toMatchObject({ height: 2200, zones: [[1, 0, 1, 1, 9]] })
    expect(left({ removeRow: '더' }, { removeRow: '나3' })).toMatchObject({
      sizes: [2],
      zones: [],
      cells: ['0,0 p1 b3 f1029 47', '0,1 p1 b7 f4 47'],
    })
  })

  it('are in the zone of the row they are like, after its last row too', () => {
    const zones = (row: string) => tablesIn(change(before(), [{ row, cells: [] }]))[0]!.zones
    expect(zones('가3')).toEqual([[1, 0, 3, 1, 9]])
    expect(zones('가1')).toEqual([[2, 0, 3, 1, 9]])
    const after = change(before(), [{ removeRow: '가3' }, { row: '가3', cells: ['대신'] }])
    expect(tablesIn(after)[0]!.zones).toEqual([[1, 0, 2, 1, 9]])
  })

  it('change together with paragraphs and text, by the numbers of the file as it was', () => {
    const bytes = before()
    const after = change(
      bytes,
      [
        { row: '가3', cells: ['넷째', '줄'] },
        { row: '가3', cells: ['다섯째'] },
        { removeRow: '가1' },
        { add: '더', texts: ['칸에 더함'] },
        { add: '가1', texts: ['사라질 줄'] },
        { remove: '앞' },
      ],
      [
        { unitId: idOf(bytes, '나3'), start: 0, end: 1, text: '다' },
        { unitId: idOf(bytes, '나1'), start: 0, end: 1, text: '없어질 글' },
        { unitId: idOf(bytes, '앞'), start: 0, end: 1, text: '없어질 글' },
      ],
    )
    expect(texts(after)).toEqual([
      ...['가2', '더', '칸에 더함', '이름', '가3', '다3', '넷째', '줄', '다섯째', '뒤'],
    ])
    expect(tablesIn(after)[0]!.sizes).toEqual([2, 2, 2, 2])
  })

  it('are refused when the table cannot do without, or is not made that way', () => {
    const table = (made: Parameters<typeof grid>[0]) => file([para([grid(made)]), para('뒤')])
    const one = table([{ 0: ['가'], 1: ['나'] }])
    expect(refused(one, { removeRow: '가' })).toBe('0 last-row')
    expect(refused(one, { removeRow: '가' }, { row: '나', cells: ['다'] })).toBeNull()
    expect(refused(one, { row: '가', cells: ['1', '2', '3'] })).toBe('0 too-many-cells')
    expect(refused(one, { row: '뒤', cells: [] })).toBe('0 not-a-table')

    const holds = table([{ 0: [[para([box([para('상자')]), '그림 칸'])]] }, { 0: ['가'] }])
    expect(refused(holds, { removeRow: '그림 칸' })).toBe('0 holds-objects')
    const [, made] = tablesIn(change(holds, [{ row: '그림 칸', cells: ['글만'] }]))
    expect(made).toBeUndefined()

    // a table that says it has another number of rows
    const wrong = grid([{ 0: ['가'] }, { 0: ['나'] }])
    wrong.record!.below[0]!.data.writeUInt16LE(5, 4)
    expect(refused(file([para([wrong])]), { row: '가', cells: [] })).toBe('0 unsupported')
  })

  it('stay apart when one table is inside of another', () => {
    const inner = grid([{ 0: ['안 가'], 1: ['안 나'] }])
    const bytes = file([para([grid([{ 0: [[para([inner])]], 1: ['밖'] }])]), para('뒤')])
    const after = change(bytes, [
      { row: '안 나', cells: ['안 새'] },
      { row: '밖', cells: ['밖 새'] },
      { add: '안 나', texts: ['안 더'] },
    ])
    expect(texts(after)).toEqual(['안 가', '안 나', '안 더', '안 새', '밖', '밖 새', '뒤'])
    expect(tablesIn(after).map(({ sizes }) => sizes)).toEqual([
      [2, 2],
      [2, 2],
    ])
    const { tables } = format.lines(bytes)
    expect(tables.get(idOf(bytes, '안 나'))).toEqual({ n: 2, row: 1, column: 2 })
    expect(tables.get(idOf(bytes, '밖'))).toEqual({ n: 1, row: 1, column: 2 })
  })
})

describe('rows under a cell that is merged over them', () => {
  const HEIGHT = 1000
  const before = () =>
    file([
      para([
        grid([
          { 0: ['위'], 1: ['위 나'] },
          { 0: ['세로', { rows: 3, height: 3300, border: 5 }], 1: ['하나'] },
          { 1: ['둘'] },
          { 1: ['셋', { height: 1200 }] },
          { 0: ['가로', { columns: 2 }] },
        ]),
      ]),
    ])
  const made = (...edits: Named[]) => {
    const after = change(before(), edits)
    const [{ sizes, spans, height }] = tablesIn(after) as [ReturnType<typeof tablesIn>[0]]
    const [, , rows, own] = spans.find(([, column, down]) => column === 0 && down! > 1) ?? []
    return { texts: texts(after), sizes, merged: [rows, own], height, spans }
  }
  const was = tablesIn(before())[0]!.height

  it('go into the merged cell while it reaches further down', () => {
    expect(made({ row: '하나', cells: ['새'] })).toMatchObject({
      texts: ['위', '위 나', '세로', '하나', '새', '둘', '셋', '가로'],
      sizes: [2, 2, 1, 1, 1, 1],
      merged: [4, 3300],
      height: was + HEIGHT,
    })
    expect(made({ row: '둘', cells: ['새'] }, { row: '둘', cells: [] })).toMatchObject({
      sizes: [2, 2, 1, 1, 1, 1, 1],
      merged: [5, 3300],
    })
    // the row of the merged cell is the one it begins in
    expect(made({ row: '세로', cells: ['새'] }).texts.slice(3, 6)).toEqual(['하나', '새', '둘'])
    expect(refused(before(), { row: '하나', cells: ['1', '2'] })).toBe('0 too-many-cells')
  })

  it('have a cell of their own after its last row', () => {
    const { spans, ...after } = made({ row: '셋', cells: ['', '새'] })
    expect(after).toMatchObject({
      texts: ['위', '위 나', '세로', '하나', '둘', '셋', '새', '가로'],
      sizes: [2, 2, 1, 1, 2, 1],
      merged: [3, 3300],
      height: was + 1200,
    })
    expect(spans.filter(([row]) => row === 4)).toEqual([
      [4, 0, 1, 1200],
      [4, 1, 1, 1200],
    ])
    const bytes = change(before(), [{ row: '셋', cells: ['새 가', '새 나'] }])
    expect(tablesIn(bytes)[0]!.cells).toContain('4,0 p1 b5 f0 47')
    expect(texts(bytes).slice(6, 8)).toEqual(['새 가', '새 나'])
  })

  it('make it shorter when they go, but for its first one', () => {
    expect(made({ removeRow: '셋' })).toMatchObject({
      sizes: [2, 2, 1, 1],
      merged: [2, 3300 - 1200],
      height: was - 1200,
    })
    const alone = made({ removeRow: '둘' }, { removeRow: '셋' })
    expect(alone.spans[2]).toEqual([1, 0, 1, 3300 - 1200 - HEIGHT])
    expect(refused(before(), { removeRow: '하나' })).toBe('0 merged-cells')
    expect(refused(before(), { removeRow: '셋' }, { removeRow: '세로' })).toBe('1 merged-cells')
    const all = made({ removeRow: '하나' }, { removeRow: '둘' }, { removeRow: '셋' })
    expect(all).toMatchObject({ texts: ['위', '위 나', '가로'], sizes: [2, 1] })
  })

  it('come and go in one call, above it and below it too', () => {
    const after = made(
      { removeRow: '위' },
      { removeRow: '둘' },
      { row: '하나', cells: ['새 하나'] },
      { row: '가로', cells: ['끝'] },
    )
    expect(after).toMatchObject({
      texts: ['세로', '하나', '새 하나', '셋', '가로', '끝'],
      sizes: [2, 1, 1, 1, 1],
      merged: [3, 3300 - HEIGHT],
    })
  })

  it('are refused when nothing would be left for them, or the cell reaches too far', () => {
    const table = (rows: Parameters<typeof grid>[0]) => file([para([grid(rows)])])
    const full = table([
      { 0: ['가', { rows: 2 }], 1: ['나', { rows: 3 }] },
      { 2: ['x'] },
      { 0: ['다'] },
    ])
    expect(refused(full, { row: '가', cells: [] })).toBe('0 merged-cells')
    const far = table([{ 0: ['가', { rows: 3 }], 1: ['나'] }, { 1: ['다'] }])
    expect(refused(far, { row: '나', cells: [] })).toBe('0 unsupported')
  })
})

describe('empty cells of a binary Hangul file', () => {
  const before = () =>
    file([
      para('앞'),
      para([
        grid([
          { 0: ['이름'], 1: [[empty(4), empty()]] },
          { 0: [''], 1: ['값', { rows: 2 }] },
          { 0: [[para([box([empty()])])]] },
        ]),
      ]),
      para('뒤'),
    ])

  it('are named with the text that follows them', () => {
    const bytes = before()
    const { blanks, tables } = format.lines(bytes)
    expect(blanks.map(({ where, table, before: next }) => [where.area, table, next])).toEqual([
      ['table', { n: 1, row: 1, column: 2 }, idOf(bytes, '값')],
      ['table', { n: 1, row: 2, column: 1 }, idOf(bytes, '값')],
    ])
    expect(
      new Set([...blanks.map(({ id }) => id), ...unitsOf(bytes).map(({ id }) => id)]).size,
    ).toBe(6)
    expect(tables.get(idOf(bytes, '값'))).toEqual({ n: 1, row: 2, column: 2 })
    expect(tables.has(idOf(bytes, '앞'))).toBe(false)
  })

  it('take a text with the look they have for it', () => {
    const bytes = before()
    const [first, second] = format.lines(bytes).blanks
    const after = format.edit(
      bytes,
      [],
      [
        { kind: 'fill', blank: second!.id, text: '둘째' },
        { kind: 'add', after: first!.id, texts: ['첫째 뒤'] },
        { kind: 'fill', blank: first!.id, text: '첫째' },
      ],
    )
    expect(texts(after)).toEqual(['앞', '이름', '첫째', '첫째 뒤', '둘째', '값', '뒤'])
    const made = paragraphsIn(after).find(({ text }) => text === '첫째')
    expect(made).toMatchObject({ shapes: [0, 4], id: 77, isLast: false, lines: [0, 0] })
    expect(tablesIn(after)[0]!.cells[1]).toMatch(/^0,1 p3 /)
  })

  it('stand for their row', () => {
    const bytes = before()
    const [first] = format.lines(bytes).blanks
    const after = format.edit(
      bytes,
      [],
      [{ kind: 'add-row', like: first!.id, cells: ['', '새 값'] }],
    )
    expect(texts(after)).toEqual(['앞', '이름', '새 값', '값', '뒤'])
  })
})

describe('the rest of a binary Hangul file', () => {
  it('stays: every other record, and every other stream but the preview', () => {
    const preview = '앞 문단\r\n지울 문단\r\n<가><나>\r\n'
    const before = file(
      [para('앞 문단'), para('지울 문단'), para([grid([{ 0: ['가'], 1: ['나'] }])])],
      { preview },
    )
    const after = change(before, [
      { add: '앞 문단', texts: ['더한 문단'] },
      { remove: '지울 문단' },
      { row: '나', cells: ['다', '라'] },
    ])
    const shown = streamIn(after, '/PrvText', true).toString('utf16le')
    expect(shown).toContain('더한 문단')
    expect(shown).not.toContain('지울')
    expect(shown).toContain('다 라')
    const paths = pathsOf(openHwp(before)!)
    expect(pathsOf(openHwp(after)!)).toEqual(paths)
    for (const path of paths) {
      if (path.endsWith('/') || path === '/PrvText' || path.startsWith('/BodyText')) continue
      expect(streamIn(after, path, true).equals(streamIn(before, path, true)), path).toBe(true)
    }
  })

  it('is not touched without a line edit, and then as text edits change it', () => {
    const before = file([para('글')])
    expect(format.edit(before, [], [])).toBe(before)
    const edit = { unitId: '0', start: 0, end: 1, text: '말' }
    expect(texts(format.edit(before, [edit], []))).toEqual(['말'])
  })

  it('is refused as it is when it is read, and when the body is in it twice', () => {
    const locked = fixture('password/synthetic-password-v0.hwp')
    expect(() => format.lines(locked)).toThrow('encrypted')
    expect(() => format.edit(locked, [], [{ kind: 'remove', unit: '0' }])).toThrow('encrypted')
  })

  it('is left to the zipped form when it is one', () => {
    const zipped = fixture('memo.hwpx')
    const edits: LineEdit[] = [{ kind: 'remove', unit: '0' }]
    expect(refusal(() => hangul5Lines(() => undefined).edit(zipped, [], edits))).toBe(
      '0 unsupported',
    )
    const seen: unknown[] = []
    const other: LineFormat = {
      lines: () => ({ tables: new Map(), blanks: [] }),
      edit: (...given) => (seen.push(given), new Uint8Array([1])),
    }
    expect(hangul5Lines(() => other).edit(zipped, [], edits)).toEqual(new Uint8Array([1]))
    expect(seen).toEqual([[zipped, [], edits]])
  })
})

describe('the binary Hangul files of this repository', () => {
  const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.hwp'))
  beforeAll(async () => {
    const wasm = join(dirname(createRequire(import.meta.url).resolve('@rhwp/core')), 'rhwp_bg.wasm')
    await init({ module_or_path: readFileSync(wasm) })
  })

  it('take a paragraph and a row, and open again in the Hangul engine with them', () => {
    let [paragraphs, rows] = [0, 0]
    for (const name of files) {
      const before = fixture(name)
      const { tables } = format.lines(before)
      const body = unitsOf(before).findLast(
        ({ where, editable }) => editable && where.area === 'body',
      )
      const edits: LineEdit[] = []
      if (body) edits.push({ kind: 'add', after: body.id, texts: ['★ 더한 문단'] })
      for (const id of tables.keys()) {
        const edit: LineEdit = { kind: 'add-row', like: id, cells: ['★ 더한 칸'] }
        if (refusal(() => format.edit(before, [], [edit])) === null) {
          edits.push(edit)
          rows++
          break
        }
      }
      if (edits.length === 0) continue
      paragraphs++
      const after = format.edit(before, [], edits)
      expect(
        texts(after).filter((text) => text.startsWith('★')),
        name,
      ).toHaveLength(edits.length)
      const now = new HwpDocument(after)
      expect(now.pageCount(), name).toBeGreaterThan(0)
      now.free()
    }
    expect(paragraphs).toBeGreaterThan(8)
    expect(rows).toBeGreaterThan(2)
  })
})
