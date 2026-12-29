/** What the units of a document say about the shared content */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { lookIn } from '../src/main/projects/bundle/look'
import { CONTEXT_CHARS, type LookFor } from '../src/main/projects/bundle/types'
import type { TextUnit } from '../src/main/projects/bundle/files/types'
import type { SharedValue } from '../src/main/projects/bundle/values/types'
import { BUDGET, DAY, HALL, lookFor, START, typedCell, units } from './helpers/bundle-reader'

const DOCUMENT = { relPath: 'plans/notes.docx', ext: 'docx' }
const look = (given: TextUnit[], what: LookFor, document = DOCUMENT) =>
  lookIn(document, given, what)
const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

describe('places in text', () => {
  it('say what they hold, what takes its place and what stands around it', () => {
    const text = '일시: 2027년 3월 13일(토), 시민회관은 처음'
    const [day, hall] = look(units(text), lookFor([DAY, HALL])).places
    expect(day).toEqual({
      sharedId: 'day',
      held: '2027-03-13',
      current: false,
      where: { area: 'body' },
      before: '일시: ',
      was: '2027년 3월 13일(토)',
      now: '2027년 3월 21일(일)',
      after: ', 시민회관은 처음',
      tier: 'sure',
      kept: false,
      text: hash(text),
      edit: { text: { unitId: '0', start: 4, end: 19, text: '2027년 3월 21일(일)' } },
    })
    // the particle goes with the word
    expect([hall!.was, hall!.now]).toEqual(['시민회관은', '문화센터는'])
  })

  it('come in the order of the document, current ones without a change', () => {
    const { places } = look(units('2027-03-21', '2027-03-13', '2027-03-21'), lookFor([DAY]))
    expect(places.map(({ current, now, edit }) => [current, now, edit !== undefined])).toEqual([
      [true, '', false],
      [false, '2027-03-21', true],
      [true, '', false],
    ])
  })

  it('show a long paragraph cut, in one line and never within a character', () => {
    const text = `${'가'.repeat(50)}😀${'나'.repeat(38)}\t2027-03-13\r\n${'다'.repeat(37)}😀끝`
    const [place] = look(units(text), lookFor([DAY])).places
    expect(place!.before).toBe(`${'나'.repeat(38)} `)
    expect(place!.after).toBe(`  ${'다'.repeat(37)}`)
    expect(place!.before.length).toBeLessThanOrEqual(CONTEXT_CHARS)
  })

  it('keep the reason of a doubt', () => {
    const [place] = look(units('참가비 1,250,000'), lookFor([BUDGET])).places
    expect(place).toBeUndefined()
    const [bare] = look(units('1,250,000'), lookFor([BUDGET])).places
    expect(bare).toMatchObject({ tier: 'check', reason: 'bare-number', now: '1,180,000' })
  })

  it('name the other items that have, or had, the value', () => {
    const contract: SharedValue = { ...DAY, id: 'contract', value: '2027-03-25' }
    const rivals = look(units('2027-03-13'), lookFor([DAY, contract])).places
    expect(rivals.map(({ sharedId, reason, others }) => [sharedId, reason, others])).toEqual([
      ['day', 'two-items', ['contract']],
      ['contract', 'two-items', ['day']],
    ])
    const same = look(units('2027-03-13'), lookFor([DAY, { ...DAY, id: 'contract' }])).places
    expect(same).toMatchObject([{ sharedId: 'day', tier: 'sure', others: ['contract'] }])
    expect(same[0]).not.toHaveProperty('reason')
  })
})

describe('what the app does not change', () => {
  it('is shown with the reason of its unit', () => {
    const { places } = look(
      units(
        { text: '="2027-03-13"', editable: false, manual: 'formula' },
        { text: '2027-03-13', editable: false },
        { text: '2027-03-21', editable: false, manual: 'code' },
      ),
      lookFor([DAY]),
    )
    expect(places.map(({ manual, edit }) => [manual, edit])).toEqual([
      ['formula', undefined],
      ['format', undefined],
      ['code', undefined],
    ])
  })

  it('takes in the name of the file, without its extension', () => {
    const what = lookFor([DAY, HALL])
    const named = (relPath: string, ext: string) => look([], what, { relPath, ext }).places
    expect(named('시민회관/3월 13일 안내문.hwp', 'hwp')).toMatchObject([
      {
        where: { area: 'file-name' },
        was: '3월 13일',
        after: ' 안내문',
        manual: 'file-name',
      },
    ])
    expect(named('2027-03-13.DOCX', 'docx')[0]).toMatchObject({ before: '', after: '' })
  })
})

describe('texts that may be an old value', () => {
  it('are told with what stands around them', () => {
    const { places, near } = look(units('모임은 3월중순(13일)에'), lookFor([DAY]))
    expect(places).toEqual([])
    expect(near).toEqual([
      {
        sharedId: 'day',
        where: { area: 'body' },
        before: '모임은 ',
        text: '3월중순(13일)',
        after: '에',
      },
    ])
  })
})

describe('typed cells', () => {
  it('are compared by value and get a value', () => {
    const { places, near } = look(
      units(
        typedCell('A1', 'date', '2027-03-13'),
        typedCell('B1', 'time', '14:00'),
        typedCell('C1', 'datetime', '2027-03-13 14:00'),
        typedCell('D1', 'number', 1_250_000),
        // no date, and no time of the minute
        typedCell('E1', 'number', 46_459),
        typedCell('F1', 'time', '14:00:30'),
      ),
      lookFor([DAY, START, BUDGET]),
    )
    expect(near).toEqual([])
    const shown = places.map(({ where, before, was, now, after, tier, reason, edit }) => ({
      cell: where.cell,
      text: `${before}[${was}>${now}]${after}`,
      tier,
      reason,
      edit,
    }))
    expect(shown).toEqual([
      {
        cell: 'A1',
        text: '[2027-03-13>2027-03-21]',
        tier: 'sure',
        reason: undefined,
        edit: { typed: { unitId: '0', date: '2027-03-21' } },
      },
      {
        cell: 'B1',
        text: '[14:00>13:30]',
        tier: 'sure',
        reason: undefined,
        edit: { typed: { unitId: '1', time: '13:30' } },
      },
      {
        cell: 'C1',
        text: '[2027-03-13>2027-03-21] 14:00',
        tier: 'sure',
        reason: undefined,
        edit: { typed: { unitId: '2', date: '2027-03-21' } },
      },
      {
        cell: 'C1',
        text: '2027-03-13 [14:00>13:30]',
        tier: 'sure',
        reason: undefined,
        edit: { typed: { unitId: '2', time: '13:30' } },
      },
      {
        cell: 'D1',
        text: '[1250000>1180000]',
        tier: 'check',
        reason: 'number-cell',
        edit: { typed: { unitId: '3', number: 1_180_000 } },
      },
    ])
  })

  it('that hold the value of two items follow the rules of a text', () => {
    const cell = units(typedCell('A1', 'date', '2027-03-13'))
    const deadline: SharedValue = { id: 'end', kind: 'date', value: '2027-03-13', was: [] }
    expect(look(cell, lookFor([DAY, deadline])).places).toMatchObject([
      { sharedId: 'day', reason: 'same-as-other', others: ['end'], current: false },
      { sharedId: 'end', tier: 'sure', current: true },
    ])
    const other: SharedValue = { ...DAY, id: 'other', value: '2027-03-25' }
    expect(look(cell, lookFor([DAY, other])).places).toMatchObject([
      { sharedId: 'day', reason: 'two-items', others: ['other'] },
      { sharedId: 'other', reason: 'two-items', others: ['day'] },
    ])
    const same = look(cell, lookFor([DAY, { ...DAY, id: 'other' }])).places
    expect(same).toHaveLength(1)
    expect(same[0]).toMatchObject({ tier: 'sure', others: ['other'] })
    const both = look(cell, lookFor([deadline, { ...deadline, id: 'too' }])).places
    expect(both.map(({ sharedId, others }) => [sharedId, others])).toEqual([
      ['end', undefined],
      ['too', undefined],
    ])
  })

  it('leave out values that are none', () => {
    const cells = units(
      typedCell('A1', 'date', '2027-03-13'),
      typedCell('A2', 'time', '14:00'),
      typedCell('A3', 'number', 1_250_000),
    )
    const broken = [
      { ...DAY, value: '2027-02-31' },
      { ...START, value: '25:00' },
      { ...BUDGET, value: 0 },
    ]
    expect(look(cells, lookFor(broken)).places).toEqual([])
  })

  it('with one date in more than three rows of a column are all to be checked', () => {
    const dates = (sheet: string, column: string, count: number) =>
      Array.from({ length: count }, (_, n) => ({
        ...typedCell(`${column}${n + 1}`, 'date', '2027-03-13'),
        where: { area: 'cell' as const, sheet, cell: `${column}${n + 1}` },
      }))
    const { places } = look(
      units(...dates('장부', 'A', 4), ...dates('장부', 'AA', 3), ...dates('요약', 'A', 3)),
      lookFor([DAY]),
    )
    const reasons = places.map(({ reason }) => reason)
    expect(reasons.slice(0, 4)).toEqual(Array(4).fill('repeated-column'))
    expect(new Set(reasons.slice(4))).toEqual(new Set([undefined]))
  })

  it('of a table heading are only shown', () => {
    const heading = typedCell('A1', 'date', '2027-03-13', { editable: false, manual: 'field' })
    const [place] = look(units(heading), lookFor([DAY])).places
    expect(place).toMatchObject({ manual: 'field' })
    expect(place).not.toHaveProperty('edit')
  })
})

describe('linked cells', () => {
  it('are no places, whatever they hold', () => {
    const at = (area: 'cell' | 'formula' | 'comment', cell: string, sheet = '집계') => ({
      area,
      sheet,
      cell,
    })
    const { places } = look(
      units(
        typedCell('C9', 'number', 1_250_000),
        { text: '2027-03-13', where: at('cell', 'C9') },
        { text: '="2027-03-13"', where: at('formula', 'C9'), editable: false, manual: 'formula' },
        { text: '메모 2027-03-13', where: at('comment', 'C9') },
        { text: '2027-03-13', where: at('cell', 'C9', '다른 시트') },
      ),
      lookFor([DAY, BUDGET], { linked: [{ sheet: '집계', cell: 'C9' }] }),
    )
    expect(places.map(({ where }) => `${where.area} ${where.sheet}`)).toEqual([
      'comment 집계',
      'cell 다른 시트',
    ])
  })
})

describe('places the person left', () => {
  const TEXT = '3월 13일(토)에 만나고 3월 13일(토)에 헤어진다'
  const kept = (more: object = {}) => [
    {
      path: DOCUMENT.relPath,
      id: 'day',
      value: '2027-03-13',
      against: '2027-03-21',
      text: hash(TEXT),
      ...more,
    },
  ]

  it('stay left while neither the value nor the paragraph changed: one entry for all of them', () => {
    const { places } = look(units(TEXT, `${TEXT}.`), lookFor([DAY], { kept: kept() }))
    expect(places.map((place) => place.kept)).toEqual([true, true, false, false])
    expect(places[0]).toMatchObject({ tier: 'sure', edit: { text: { start: 0 } } })
  })

  it('are to be checked once the value moved on', () => {
    const { places } = look(units(TEXT), lookFor([DAY], { kept: kept({ against: '2027-03-20' }) }))
    expect(places).toMatchObject([
      { kept: false, tier: 'check', reason: 'kept-before' },
      { kept: false, tier: 'check', reason: 'kept-before' },
    ])
    // left again since: what counts is that it was left against the value of now
    const twice = [...kept({ against: '2027-03-20' }), ...kept()]
    expect(look(units(TEXT), lookFor([DAY], { kept: twice })).places[0]!.kept).toBe(true)
  })

  it('are of one item and one of its values', () => {
    for (const other of [{ id: 'end' }, { value: '2027-03-12' }, { text: hash('다른 글') }]) {
      const { places } = look(units(TEXT), lookFor([DAY], { kept: kept(other) }))
      expect(places[0]).toMatchObject({ kept: false, tier: 'sure' })
    }
  })

  it('are never those that hold the current value, nor those the app cannot change', () => {
    const now = '2027-03-21'
    const entry = kept({ value: now, text: hash(now) })
    expect(look(units(now), lookFor([DAY], { kept: entry })).places[0]!.kept).toBe(false)
    const formula = { text: TEXT, editable: false, manual: 'formula' as const }
    const [place] = look(units(formula), lookFor([DAY], { kept: kept() })).places
    expect(place).toMatchObject({ kept: false, manual: 'formula' })
  })

  it('are told apart from those whose paragraph is not there any more', () => {
    const all = [...kept(), ...kept({ text: hash('elsewhere') }), ...kept({ text: hash('gone') })]
    const found = look(units(TEXT, 'elsewhere'), lookFor([DAY], { kept: all }))
    // a paragraph without a place of the shared content is there too
    expect(found.keptGone).toEqual([hash('gone')])
    expect(look(units(TEXT), lookFor([DAY], { kept: kept() })).keptGone).toEqual([])
    // nothing was looked for
    expect(look(units('x'), lookFor([], { kept: all })).keptGone).toEqual([])
  })
})
