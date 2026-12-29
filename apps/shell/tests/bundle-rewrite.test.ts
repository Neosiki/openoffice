/** Changing chosen places in memory: what comes back, and when nothing does */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { editDocument, readDocument } from '../src/main/projects/bundle/files'
import { lookIn } from '../src/main/projects/bundle/look'
import { rewriteDocument } from '../src/main/projects/bundle/rewrite'
import type { LookFor, LookPlace, RewriteResult } from '../src/main/projects/bundle/types'
import {
  BUDGET,
  DAY,
  HALL,
  hangulX,
  lookFor,
  START,
  STYLE,
  workbook,
} from './helpers/bundle-reader'
import { officeFile, para, run, textPara, wordPart, type Rel } from './helpers/bundle-office'

const sha = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const hash = (text: string) => sha(text).slice(0, 16)

function found(
  ext: string,
  bytes: Uint8Array,
  what: LookFor,
): { hash: string; places: LookPlace[] } {
  const read = readDocument(ext, bytes)
  if ('refused' in read) throw new Error(read.refused)
  return { hash: read.hash, places: lookIn({ relPath: `a.${ext}`, ext }, read.units, what).places }
}
type Done = Extract<RewriteResult, { status: 'ok' }>
const done = (result: RewriteResult): Done => {
  if (result.status !== 'ok') throw new Error(JSON.stringify(result))
  return result
}
const textsOf = (ext: string, bytes: Uint8Array) => {
  const read = readDocument(ext, bytes)
  return 'refused' in read ? [] : read.units.map(({ text }) => text)
}
const isOpen = ({ current, manual }: LookPlace) => !current && !manual

const word = (body: string, parts: Record<string, string> = {}, rels: Rel[] = []) =>
  officeFile(
    { 'word/document.xml': wordPart('document', body), ...parts },
    { 'word/document.xml': rels },
  )

describe('a rewritten document', () => {
  const LINE = 'A 2027-03-13 시민회관은 2027-03-13 Z'
  const bytes = Buffer.from(`머리\n${LINE}\n시민회관\n`)

  it('tells of every place in the order asked, with its paragraph as it reads now', () => {
    const { hash: whole, places } = found('txt', bytes, lookFor([DAY, HALL]))
    const [first, hall, second, last] = places as [LookPlace, LookPlace, LookPlace, LookPlace]
    const result = done(
      rewriteDocument('txt', bytes, { hash: whole, places: [last, second, hall] }),
    )
    const now = 'A 2027-03-13 문화센터는 2027-03-21 Z'
    expect(Buffer.from(result.after).toString()).toBe(`머리\n${now}\n문화센터\n`)
    expect(Buffer.from(result.before)).toEqual(bytes)
    expect(result.afterHash).toBe(sha(result.after))
    expect(result.changed).toEqual([
      {
        sharedId: 'hall',
        where: { area: 'body' },
        before: '',
        was: '시민회관',
        now: '문화센터',
        after: '',
        mark: { now: '문화센터', before: '', after: '' },
      },
      {
        sharedId: 'day',
        where: { area: 'body' },
        before: 'A 2027-03-13 문화센터는 ',
        was: '2027-03-13',
        now: '2027-03-21',
        after: ' Z',
        mark: { now: '2027-03-21', before: 'A20270313문화센터는', after: 'Z' },
      },
      {
        sharedId: 'hall',
        where: { area: 'body' },
        before: 'A 2027-03-13 ',
        was: '시민회관은',
        now: '문화센터는',
        after: ' 2027-03-21 Z',
        mark: { now: '문화센터는', before: 'A20270313', after: '20270321Z' },
      },
    ])
    expect(result.moved).toEqual([
      { from: hash(LINE), to: hash(now) },
      { from: hash('시민회관'), to: hash('문화센터') },
    ])
    // a place that was kept in the paragraph is found kept again under its new hash
    const kept = [
      {
        path: 'a.txt',
        id: 'day',
        value: first.held,
        against: DAY.value,
        text: result.moved[0]!.to,
      },
    ]
    const again = found('txt', result.after, lookFor([DAY, HALL], { kept })).places
    expect(again.filter(isOpen).map((place) => place.kept)).toEqual([true])
  })

  it('knows where a place went behind several that grew or shrank', () => {
    const line = Buffer.from('가 3월 13일 나 125만 원 다 125만 원 라 3월 13일 마')
    const longer = { ...DAY, value: '2027-11-21' }
    const { hash: whole, places } = found('txt', line, lookFor([longer, BUDGET]))
    const { changed } = done(rewriteDocument('txt', line, { hash: whole, places }))
    expect(changed.map(({ before, now, after }) => before + now + after)).toEqual(
      Array(4).fill('가 11월 21일 나 118만 원 다 118만 원 라 11월 21일 마'),
    )
    expect(changed.map(({ now }) => now)).toEqual([
      '11월 21일',
      '118만 원',
      '118만 원',
      '11월 21일',
    ])
    expect(changed.map(({ after }) => after.slice(0, 2))).toEqual([' 나', ' 다', ' 라', ' 마'])
  })

  it('hands over memory of its own', () => {
    const { hash: whole, places } = found('txt', bytes, lookFor([DAY]))
    const { before, after } = done(rewriteDocument('txt', bytes, { hash: whole, places }))
    // small ones of Node share theirs
    expect(bytes.buffer.byteLength).toBeGreaterThan(bytes.byteLength)
    for (const own of [before, after]) expect(own.buffer.byteLength).toBe(own.byteLength)
    expect(before.buffer).not.toBe(after.buffer)
  })

  it('may keep a line break that stood inside a value', () => {
    const file = word(para(run('시작 2027년'), '<w:r><w:br/></w:r>', run('3월 13일(토) 끝')))
    const { hash: whole, places } = found('docx', file, lookFor([DAY]))
    expect(places).toHaveLength(1)
    const { changed, after } = done(rewriteDocument('docx', file, { hash: whole, places }))
    expect(changed[0]).toMatchObject({ before: '시작 ', now: '2027년 3월 21일(일)', after: ' 끝' })
    expect(textsOf('docx', after)).toEqual(['시작 2027년\n3월 21일(일) 끝'])
  })
})

describe('one Word file', () => {
  it('is changed in its header, a footnote and a table together', () => {
    const file = word(
      textPara('본문') +
        `<w:tbl><w:tr><w:tc>${textPara('날짜')}</w:tc><w:tc>${textPara('2027. 3. 13.(토)')}</w:tc></w:tr></w:tbl>`,
      {
        'word/header1.xml': wordPart('hdr', textPara('머리말 3월 13일')),
        'word/footnotes.xml': wordPart(
          'footnotes',
          `<w:footnote w:id="1">${textPara('각주 2027-03-13')}</w:footnote>`,
        ),
      },
      [
        ['r1', 'header', 'header1.xml'],
        ['r2', 'footnotes', 'footnotes.xml'],
      ],
    )
    const { hash: whole, places } = found('docx', file, lookFor([DAY]))
    expect(places.map(({ where }) => where.area).sort()).toEqual(['footnote', 'header', 'table'])
    const { changed, after } = done(rewriteDocument('docx', file, { hash: whole, places }))
    expect(changed.map(({ now }) => now)).toEqual(places.map(({ now }) => now))
    expect(textsOf('docx', after).sort()).toEqual(
      ['2027. 3. 21.(일)', '각주 2027-03-21', '날짜', '머리말 3월 21일', '본문'].sort(),
    )
  })
})

describe('one workbook', () => {
  const same = { shared: '모임 3월 13일' }
  const file = workbook({
    집계: {
      A1: same,
      A2: same,
      A3: same,
      B1: { value: 46_459 + 14 / 24, style: STYLE.both },
      B2: 1_250_000,
      B3: { formula: 'B2*1', result: 1_250_000 },
    },
  })
  const { hash: whole, places } = found('xlsx', file, lookFor([DAY, START, BUDGET]))
  const at = (cell: string) => places.filter(({ where }) => where.cell === cell)

  it('changes two of three cells that share a text', () => {
    const picked = [...at('A3'), ...at('A1')]
    const { after, changed } = done(rewriteDocument('xlsx', file, { hash: whole, places: picked }))
    expect(textsOf('xlsx', after).filter((text) => text.startsWith('모임'))).toEqual([
      '모임 3월 21일',
      '모임 3월 13일',
      '모임 3월 21일',
    ])
    expect(changed.map(({ mark }) => mark)).toEqual([
      { now: '3월 21일', before: '모임', after: '', sheet: '집계', cell: 'A3' },
      { now: '3월 21일', before: '모임', after: '', sheet: '집계', cell: 'A1' },
    ])
  })

  it('gives a cell a date and a time at once', () => {
    const { after, changed } = done(
      rewriteDocument('xlsx', file, { hash: whole, places: at('B1') }),
    )
    expect(textsOf('xlsx', after)).toContain('2027-03-21 13:30')
    expect(changed.map(({ before, was, now, after: rest }) => [before, was, now, rest])).toEqual([
      ['', '2027-03-13', '2027-03-21', ' 13:30'],
      ['2027-03-21 ', '14:00', '13:30', ''],
    ])
  })

  it('changes a number, and no result of a formula', () => {
    expect(at('B3')).toEqual([])
    const { after, changed } = done(
      rewriteDocument('xlsx', file, { hash: whole, places: at('B2') }),
    )
    expect(textsOf('xlsx', after)).toContain('1180000')
    expect(changed[0]).toMatchObject({ was: '1250000', now: '1180000' })
  })
})

describe('nothing is made', () => {
  const bytes = Buffer.from('2027-03-13 시민회관\n2027-03-21\n')
  const what = lookFor([DAY, HALL])
  const { hash: whole, places } = found('txt', bytes, what)
  const [day, hall, current] = places as [LookPlace, LookPlace, LookPlace]
  const rewrite = (chosen: LookPlace[], given = whole, file: Uint8Array = bytes) =>
    rewriteDocument('txt', file, { hash: given, places: chosen })

  it('of other bytes than the places were found in', () => {
    const edited = Buffer.from('2027-03-13 시민회관!\n')
    expect(rewrite([day], whole, edited)).toEqual({ status: 'changed-since' })
    expect(rewriteDocument('docx', bytes, { hash: whole, places })).toEqual({
      status: 'refused',
      why: 'damaged',
    })
  })

  it('for a place that is not what the look said', () => {
    const text = (place: LookPlace) =>
      place.edit && 'text' in place.edit ? place.edit.text : undefined!
    const wrong: LookPlace[] = [
      current,
      { ...day, manual: 'format' },
      { ...day, was: '2027-03-12' },
      { ...day, text: hall.text.replace(/./, 'x') },
      { ...day, edit: { text: { ...text(day), unitId: '9' } } },
      { ...day, edit: { text: { ...text(day), start: 1 } } },
      { ...day, edit: { typed: { unitId: '0', date: '2027-03-21' } } },
    ]
    for (const place of wrong) expect(rewrite([hall, place]).status).toBe('check-failed')
  })

  it('for two changes of one place, and says so without a word of the document', () => {
    const end: LookPlace = {
      ...day,
      sharedId: 'end',
      edit: { text: { unitId: '0', start: 5, end: 10, text: '비밀' } },
    }
    const twice = [rewrite([day, day]), rewrite([day, { ...end, was: '03-13' }])]
    for (const result of twice) {
      expect(result.status).toBe('check-failed')
      expect(JSON.stringify(result)).not.toMatch(/2027|비밀|시민/)
    }
  })
})

describe('Hangul', () => {
  it('is changed as any other', () => {
    const file = hangulX(['일시: 3월 13일(토)', '장소: 시민회관'])
    const { hash: whole, places } = found('hwpx', file, lookFor([DAY, HALL]))
    const { after } = done(rewriteDocument('hwpx', file, { hash: whole, places }))
    expect(textsOf('hwpx', after)).toEqual(['일시: 3월 21일(일)', '장소: 문화센터'])
    // the same as the file writer makes alone
    const edits = places.flatMap(({ edit }) => (edit && 'text' in edit ? [edit.text] : []))
    expect(sha(after)).toBe(sha(editDocument('hwpx', file, edits, [])))
  })
})
