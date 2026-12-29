/**
 * Binary Hangul files (.hwp) read as paragraphs and changed in place: the characters, the
 * records beside them that count positions, and the preview, with every other record and
 * stream as it was.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { openHwp, pathsOf } from '../../hwp/src/main/hwp5-file'
import { editHangul5, readHangul5 } from '../src/main/projects/bundle/files/hangul5'
import { readHangulX } from '../src/main/projects/bundle/files/hangul-x'
import { changeValue, editsOf, placesOf, textOfFile } from './helpers/bundle-edits'
import {
  box,
  control,
  counted,
  field,
  fixture,
  FIXTURES,
  hangul5,
  letters,
  list,
  para,
  rec,
  recordsIn,
  streamIn,
  table,
  u32,
} from './helpers/bundle-hangul5'

const hangul = { read: readHangul5, edit: editHangul5 }
const WAS = '3월 13일'
const NOW = '3월 21일'

const read = (bytes: Uint8Array) => textOfFile(hangul, bytes)
const texts = (bytes: Uint8Array) => read(bytes).units.map((unit) => unit.text)
const tagged = (bytes: Uint8Array, tag: number) =>
  recordsIn(bytes)
    .filter((record) => record.tag === tag)
    .map(({ data }) => data)
const numbers = (data: Buffer) =>
  Array.from({ length: data.length / 4 }, (_, n) => data.readUInt32LE(n * 4))
const refused = (bytes: Uint8Array) => {
  const result = readHangul5(bytes)
  return 'refused' in result ? result.refused : null
}

const story = (name: string, text: string) => control(16, name, Buffer.alloc(8), list([para(text)]))
const named = (text: string) => rec(87, Buffer.concat([Buffer.alloc(10), counted(text)]))

const everywhere = () =>
  hangul5(
    [
      para([
        control(2, 'secd', Buffer.alloc(40), list([para(`바탕쪽 ${WAS}`)])),
        `일시: 2027년 ${WAS}(토)`,
      ]),
      para([
        '각주가 ',
        story('head', `머리말 ${WAS}`),
        story('foot', `꼬리말 ${WAS}`),
        story('fn  ', `각주 ${WAS}`),
        story('en  ', `미주 ${WAS}`),
        story('tcmt', `숨은 설명 ${WAS}`),
        '달린 문단',
      ]),
      para([
        table(
          [
            [[para('날짜')], [para(`2027년 ${WAS}`)]],
            [[para('비고')], [para([table([[[para('안쪽')], [para(`안쪽 ${WAS}`)]]])])]],
          ],
          [para(`표 제목 ${WAS}`)],
        ),
      ]),
      para([box([para(`글상자 ${WAS}`)]), '글상자가 든 문단']),
      para(field('%unk', [`메모가 달린 ${WAS}`], 'MEMO/65535/1/1/작성자/')),
      para(field('%clk', [`누름틀 ${WAS}`])),
      para([
        control(22, 'bokm', Buffer.alloc(0), [named(`책갈피 ${WAS}`)]),
        control(11, 'eqed', Buffer.alloc(40), [
          rec(88, Buffer.concat([u32(0), counted(`x=${WAS}`)])),
        ]),
        '책갈피가 있는 문단',
      ]),
      para(`끝 ${WAS}`, {
        after: [
          ...list([para(`둘째 바탕쪽 ${WAS}`)]),
          rec(93, u32(1)),
          ...list([para(`메모 ${WAS}`), para('본문에서 뺄 것')]),
        ],
      }),
    ],
    {
      preview: `일시: 2027년 ${WAS}(토)\r\n각주가 달린 문단\r\n<표 제목 ${WAS}><날짜><2027년 ${WAS}>\r\n<비고><<안쪽><안쪽 ${WAS}>>\r\n<글상자 ${WAS}>글상자가 든 문단\r\n메모가 달린 ${WAS}\r\n누름틀 ${WAS}\r\n책갈피가 있는 문단\r\n끝 ${WAS}\r\n`,
    },
  )

const EDITABLE = [
  `master: 바탕쪽 ${WAS}`,
  `body: 일시: 2027년 ${WAS}(토)`,
  `header: 머리말 ${WAS}`,
  `footer: 꼬리말 ${WAS}`,
  `footnote: 각주 ${WAS}`,
  `endnote: 미주 ${WAS}`,
  `comment: 숨은 설명 ${WAS}`,
  `table: 표 제목 ${WAS}`,
  `table: 2027년 ${WAS}`,
  `table: 안쪽 ${WAS}`,
  `textbox: 글상자 ${WAS}`,
  `body: 메모가 달린 ${WAS}`,
  `body: 누름틀 ${WAS}`,
  `body: 끝 ${WAS}`,
  `master: 둘째 바탕쪽 ${WAS}`,
  `comment: 메모 ${WAS}`,
]
const SHOWN = [`field: 책갈피 ${WAS} [field]`, `body: x=${WAS} [formula]`]

describe('a value anywhere in a binary Hangul file', () => {
  it('is found once in each place, with where it stands', () => {
    const found = read(everywhere())
    expect(placesOf(found, WAS).sort()).toEqual([...EDITABLE, ...SHOWN].sort())
    expect(found.tracked).toBe(false)
    const labels = Object.fromEntries(found.units.map(({ text, rowLabel }) => [text, rowLabel]))
    expect(labels[`2027년 ${WAS}`]).toBe('날짜')
    expect(labels[`안쪽 ${WAS}`]).toBe('안쪽')
    expect(labels['안쪽']).toBe('비고')
    expect(labels[`글상자 ${WAS}`]).toBeUndefined()
    expect(labels['각주가 달린 문단']).toBeUndefined()
  })

  it('is changed in every place that can change, and in the preview', () => {
    const before = everywhere()
    const after = changeValue(hangul, before, WAS, NOW)
    expect(placesOf(read(after), NOW).sort()).toEqual(
      EDITABLE.map((place) => place.replace(WAS, NOW)).sort(),
    )
    expect(placesOf(read(after), WAS).sort()).toEqual([...SHOWN].sort())
    const preview = (bytes: Uint8Array) => streamIn(bytes, '/PrvText', true).toString('utf16le')
    expect(preview(after)).toBe(preview(before).replaceAll(WAS, NOW))
  })

  it('leaves every record but those of the paragraphs, and every other stream', () => {
    const before = everywhere()
    const after = changeValue(hangul, before, WAS, NOW)
    const others = (bytes: Uint8Array) => recordsIn(bytes).filter(({ tag }) => tag < 66 || tag > 70)
    expect(others(after)).toEqual(others(before))
    const paths = pathsOf(openHwp(before)!)
    expect(pathsOf(openHwp(after)!)).toEqual(paths)
    for (const path of paths) {
      if (path.endsWith('/') || path === '/PrvText' || path.startsWith('/BodyText')) continue
      expect(streamIn(after, path, true).equals(streamIn(before, path, true)), path).toBe(true)
    }
  })

  it('is changed in one place without any other text moving', () => {
    const before = everywhere()
    const { units } = read(before)
    for (const unit of units.filter(({ text, editable }) => editable && text.includes(WAS))) {
      const now = read(editHangul5(before, editsOf([unit], WAS, NOW), [])).units
      expect(now.filter((other, n) => other.text !== units[n]!.text)).toEqual([
        { ...unit, text: unit.text.replace(WAS, NOW) },
      ])
    }
  })
})

describe('what counts positions in a paragraph', () => {
  it('moves with the text after the change, and the stored lines go', () => {
    const before = hangul5([
      para(
        ['가나 ', field('%clk', ['12,000'])[0]!, '12,000', { code: 4, name: '\0clk' }, '원 끝'],
        {
          shapes: [
            [0, 1],
            [11, 2],
            [25, 3],
          ],
          ranges: [
            [11, 17, 0x02_00ffff],
            [25, 27, 0x02_0000ff],
            [0, 3, 0x02_000000],
          ],
        },
      ),
      para('그대로'),
    ])
    const after = changeValue(hangul, before, '12,000', '9,500')
    expect(texts(after)).toEqual(['가나 9,500원 끝', '그대로'])
    expect(numbers(tagged(after, 68)[0]!)).toEqual([0, 1, 11, 2, 24, 3])
    expect(numbers(tagged(after, 70)[0]!)).toEqual([
      11, 16, 0x02_00ffff, 24, 26, 0x02_0000ff, 0, 3, 0x02_000000,
    ])
    const [was, now] = [tagged(before, 66)[0]!, tagged(after, 66)[0]!]
    expect(now.readUInt32LE(0)).toBe(was.readUInt32LE(0) - 1)
    expect(now.readUInt32LE(0) >>> 31).toBe(1)
    expect([12, 14, 16].map((at) => now.readUInt16LE(at))).toEqual([3, 3, 0])
    expect(now.subarray(18).equals(was.subarray(18))).toBe(true)
    // the paragraph nobody changed keeps its own
    expect(tagged(after, 69)).toHaveLength(1)
    expect(tagged(after, 66)[1]).toEqual(tagged(before, 66)[1])
  })

  it('keeps the look of each number that is split over looks', () => {
    const before = hangul5([
      para('2027년 3월 13일까지', {
        shapes: [
          [0, 1],
          [6, 2],
          [9, 3],
          [11, 4],
        ],
      }),
    ])
    const after = editHangul5(
      before,
      [{ unitId: read(before).units[0]!.id, start: 6, end: 12, text: '10월 5일' }],
      [],
    )
    expect(texts(after)).toEqual(['2027년 10월 5일까지'])
    expect(numbers(tagged(after, 68)[0]!)).toEqual([0, 1, 6, 2, 10, 3, 11, 4])
  })

  it('drops a look that has no characters left, and lowers the count', () => {
    const before = hangul5([
      para('가1234나', {
        shapes: [
          [0, 1],
          [1, 2],
          [3, 3],
          [5, 4],
        ],
        ranges: [[3, 5, 0x02_00ffff]],
      }),
    ])
    const after = changeValue(hangul, before, '1234', '9')
    expect(texts(after)).toEqual(['가9나'])
    expect(numbers(tagged(after, 68)[0]!)).toEqual([0, 1, 1, 2, 2, 4])
    expect(tagged(after, 70)).toHaveLength(0)
    expect([12, 14].map((at) => tagged(after, 66)[0]!.readUInt16LE(at))).toEqual([3, 0])
  })

  it('writes a text longer than a short record holds', () => {
    const long = '가'.repeat(2046)
    const before = hangul5([para(long)])
    const after = changeValue(hangul, before, long, `${long}나다라`)
    expect(texts(after)).toEqual([`${long}나다라`])
    expect(tagged(after, 67)[0]!.length).toBe((2046 + 4) * 2)
  })

  it('takes tabs, line breaks and hard spaces as characters that stay', () => {
    const before = hangul5([para(['2027년\n3월\x1f13일', { code: 9, name: 'tab ' }, '끝\x1e.'])])
    const [unit] = read(before).units
    expect(unit!.text).toBe('2027년\n3월\u200713일\t끝\u00a0.')
    const after = editHangul5(
      before,
      [{ unitId: unit!.id, start: 6, end: 12, text: '4월\u20071일' }],
      [],
    )
    expect(texts(after)).toEqual(['2027년\n4월\u20071일\t끝\u00a0.'])
    const [was, now] = [tagged(before, 67)[0]!, tagged(after, 67)[0]!]
    expect(now.length).toBe(was.length - 2)
    expect(now.subarray(-24).equals(was.subarray(-24))).toBe(true)
  })

  it('refuses a control character, an overlap, a typed value and what is only shown', () => {
    const before = hangul5([para('3월 13일'), para(field('%dte', ['3월 13일']))])
    const [first, date] = read(before).units
    const edit = (unitId: string, start: number, end: number, text: string) => ({
      unitId,
      start,
      end,
      text,
    })
    expect(() => editHangul5(before, [edit(first!.id, 0, 1, '4\x02')], [])).toThrow()
    expect(() =>
      editHangul5(before, [edit(first!.id, 0, 4, '4'), edit(first!.id, 3, 5, '1')], []),
    ).toThrow()
    expect(() => editHangul5(before, [edit(date!.id, 0, 1, '4')], [])).toThrow()
    expect(() => editHangul5(before, [], [{ unitId: '0', number: 1 }])).toThrow()
  })
})

describe('fields of a binary Hangul file', () => {
  const kinds = (bytes: Uint8Array) => read(bytes).units.map(({ text, manual }) => [text, manual])

  it('are not changed where Hangul works the text out', () => {
    const before = hangul5([
      para(['합계 ', ...field('%fmu', ['1,250,000원'], '=SUM(ABOVE)')]),
      para(['오늘 ', ...field('%dte', [WAS]), ' 뒤']),
      para(field('%smr', [`저장 ${WAS}`], '$modifiedtime')),
      para(field('%smr', ['제목'], '$title')),
      para(field('%xrf', [`참조 ${WAS}`])),
      para(field('%usr', ['홍길동'])),
      para(field('%unk', ['모르는 것'], '?')),
      para(field('%unk', ['교정부호'], '$RevisionDelete;')),
    ])
    expect(kinds(before)).toEqual([
      ['합계 ', undefined],
      ['1,250,000원', 'field'],
      ['오늘  뒤', undefined],
      [WAS, 'auto-date'],
      [`저장 ${WAS}`, 'auto-date'],
      ['제목', 'field'],
      [`참조 ${WAS}`, undefined],
      ['홍길동', 'field'],
      ['모르는 것', 'field'],
      ['교정부호', undefined],
    ])
  })

  it('go on over paragraphs, end in any order, and hold nothing without an end', () => {
    const [open, , close] = field('%dte', ['x'])
    const [memo, , memoEnd] = field('%clk', ['x'])
    const before = hangul5([
      para(['가', open!, '나']),
      para(['다', memo!, '라', close!, '마', memoEnd!, '바']),
      para(['사', open!, '아']),
      para([table([[[para(['자', close!, '차'])]]]), '카']),
    ])
    expect(kinds(before)).toEqual([
      ['가', undefined],
      ['나', 'auto-date'],
      ['마바', undefined],
      ['다라', 'auto-date'],
      ['사아', undefined],
      ['자차', undefined],
      ['카', undefined],
    ])
  })
})

describe('words that are not in the text of a paragraph', () => {
  it('are shown and not changed', () => {
    const words =
      'Set:set:60:Name:wstring:4:Edit Caption:wstring:9:단추 3월 13일 Max:int:3 Text:wstring:1:글 '
    const before = hangul5([
      para([
        control(11, 'form', Buffer.alloc(40), [
          rec(91, Buffer.concat([letters('tbp+'), Buffer.alloc(8), counted(words)])),
        ]),
        control(
          23,
          'tdut',
          Buffer.concat([counted('본말'), counted(`덧말 ${WAS}`), Buffer.alloc(20)]),
        ),
        control(23, 'tcps', Buffer.concat([counted('①'), Buffer.alloc(4)])),
        control(22, 'idxm', Buffer.concat([counted('찾아보기'), counted('둘째'), Buffer.alloc(4)])),
      ]),
    ])
    expect(read(before).units.map(({ text, manual }) => [text, manual])).toEqual([
      [`단추 ${WAS}`, 'field'],
      ['글', 'field'],
      ['본말', 'field'],
      [`덧말 ${WAS}`, 'field'],
      ['①', 'field'],
      ['찾아보기', 'field'],
      ['둘째', 'field'],
    ])
  })
})

describe('change tracking in a binary Hangul file', () => {
  /** the properties in the header of the file, with these bits set as well */
  const marked = (bytes: Uint8Array, bits: number) => {
    const out = Buffer.from(bytes)
    const at = out.indexOf('HWP Document File') + 36
    out.writeUInt32LE((out.readUInt32LE(at) | bits) >>> 0, at)
    return new Uint8Array(out)
  }

  it('is told by the header, by the flag of its record, and by a change left in it', () => {
    const flags = (value: number) =>
      hangul5([para('글')], { info: [rec(32, Buffer.concat([u32(value), Buffer.alloc(1028)]))] })
    expect(read(flags(56)).tracked).toBe(false)
    expect(read(flags(60)).tracked).toBe(false)
    expect(read(flags(57)).tracked).toBe(true)
    expect(read(hangul5([para('글')], { info: [rec(96, Buffer.alloc(8))] })).tracked).toBe(true)
    expect(read(marked(hangul5([para('글')]), 0x4000)).tracked).toBe(true)
  })

  it('does not keep the file from being changed when the body stands in it once', () => {
    const before = marked(hangul5([para(WAS)]), 0x4000)
    expect(texts(changeValue(hangul, before, WAS, NOW))).toEqual([NOW])
  })

  it('is refused with the reason when the file is locked or signed', () => {
    const plain = hangul5([para('글')])
    expect(refused(plain)).toBeNull()
    expect(refused(marked(plain, 0x2))).toBe('password')
    expect(refused(marked(plain, 0x4))).toBe('distribution')
    expect(refused(marked(plain, 0x80))).toBe('signed')
    expect(refused(marked(plain, 0x10))).toBe('unsupported')
    expect(refused(marked(plain, 0x100))).toBe('unsupported')
  })
})

describe('a file named .hwp that is something else', () => {
  it('is refused, or read as the zipped form', () => {
    expect(refused(fixture('password/synthetic-password-v0.hwp'))).toBe('password')
    expect(refused(Buffer.from('HWP Document File V3.00 \x1a\x01\x02\x03\x04\x05'))).toBe(
      'unsupported',
    )
    expect(refused(Buffer.from('plain words'))).toBe('damaged')
    expect(refused(new Uint8Array())).toBe('damaged')
    const zipped = fixture('memo.hwpx')
    expect(readHangul5(zipped)).toEqual(readHangulX(zipped))
    const [unit] = read(zipped).units
    const after = editHangul5(zipped, [{ unitId: unit!.id, start: 0, end: 1, text: '★' }], [])
    expect(read(after).units[0]!.text.startsWith('★')).toBe(true)
  })

  it('is never an exception, wherever the file is cut or wrong', () => {
    const whole = everywhere()
    for (let at = 0; at < whole.length; at += 101) {
      expect(() => readHangul5(whole.subarray(0, at))).not.toThrow()
      const broken = whole.slice()
      broken[at] = broken[at]! ^ 0x55
      expect(() => readHangul5(broken)).not.toThrow()
    }
  })

  it('is damaged when its records do not add up or nest without end', () => {
    const cut = hangul5([para('글')])
    expect(refused(cut)).toBeNull()
    let deep = para('바닥')
    for (let n = 0; n < 250; n++) deep = para([box([deep])])
    expect(refused(hangul5([deep]))).toBe('damaged')
  })
})

describe('the binary Hangul files of this repository', () => {
  const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.hwp'))
  beforeAll(async () => {
    const wasm = join(dirname(createRequire(import.meta.url).resolve('@rhwp/core')), 'rhwp_bg.wasm')
    await init({ module_or_path: readFileSync(wasm) })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('say the same as the zipped form of the same document', () => {
    const pairs = files.filter((name) => readdirSync(FIXTURES).includes(`${name}x`))
    expect(pairs.length).toBeGreaterThan(5)
    const said = (units: ReturnType<typeof read>['units']) =>
      units
        .map(({ where, text, rowLabel, manual }) => JSON.stringify([where, text, rowLabel, manual]))
        .sort()
    for (const name of pairs) {
      const zipped = readHangulX(fixture(`${name}x`))
      if ('refused' in zipped) throw new Error(name)
      expect(said(read(fixture(name)).units), name).toEqual(said(zipped.units))
    }
  })

  it('take a change in every paragraph and open again in the Hangul engine', () => {
    expect(files.length).toBeGreaterThan(12)
    for (const name of files) {
      const before = fixture(name)
      const { units } = read(before)
      const edits = units
        .filter(({ editable }) => editable)
        .map(({ id, text }) => {
          const start = text.search(/\S/)
          return { unitId: id, start, end: start + 1, text: '★12' }
        })
      if (edits.length === 0) continue
      const after = editHangul5(before, edits, [])
      expect(
        read(after).units.filter(({ text }) => text.includes('★12')),
        name,
      ).toHaveLength(edits.length)
      const was = new HwpDocument(before)
      const now = new HwpDocument(after)
      expect(now.getSectionCount(), name).toBe(was.getSectionCount())
      expect(now.pageCount(), name).toBeGreaterThan(0)
      const body = units.findIndex(({ where, editable }) => editable && where.area === 'body')
      if (body >= 0) {
        const wanted = read(after).units[body]!.text.trim()
        const found: string[] = []
        for (let s = 0; s < now.getSectionCount(); s++) {
          for (let p = 0; p < now.getParagraphCount(s); p++) {
            found.push(now.getTextRange(s, p, 0, now.getParagraphLength(s, p)))
          }
        }
        expect(
          found.some((text) => text.includes(wanted)),
          `${name}: ${wanted}`,
        ).toBe(true)
      }
      was.free()
      now.free()
    }
  })

  it('are changed the same way without the container module', () => {
    const before = fixture('memo.hwp')
    const change = () => read(changeValue(hangul, before, '메모', '쪽지')).units
    const expected = change()
    vi.stubEnv('GENOFFICE_HWP5_WASM', '0')
    expect(change()).toEqual(expected)
    expect(refused(fixture('password/synthetic-password-v0.hwp'))).toBe('password')
  })
})
