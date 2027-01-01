/** What the tools that change a document take from a model, and how they show it a document */
import { describe, expect, it } from 'vitest'
import type { ViewLine } from '../src/main/projects/bundle/revise/types'
import { notesOf, readChange } from '../src/main/projects/work/writers/edit-changes'
import { readLines, type ReadPart } from '../src/main/projects/work/writers/edit-view'

describe('one change', () => {
  it.each<[string, unknown, unknown]>([
    ['numbers as texts', { at: '12', text: 'a' }, { at: 12, text: 'a' }],
    ['a number as the text', { at: 12, text: 300 }, { at: 12, text: '300' }],
    [
      'every field there is, the others empty',
      { at: 12, text: 'a', after: 0, add: [], remove: null, rowAfter: 0, cells: [], removeRow: 0 },
      { at: 12, text: 'a' },
    ],
    ['an empty text', { at: 12, text: '' }, { at: 12, text: '' }],
    ['the place in front of the text', { at: 12, text: '12| r2c1: a' }, { at: 12, text: 'a' }],
    ['the number of another line in the text', { at: 1, text: '12| a' }, { at: 1, text: '12| a' }],
    ['escapes written twice', { at: 1, text: '\\"a\\"\\nb' }, { at: 1, text: '"a"\nb' }],
    ['one text for a list', { after: 3, add: '[1] a' }, { after: 3, add: ['[1] a'] }],
    ['a list as a text', { after: 3, add: '["a", "b"]' }, { after: 3, add: ['a', 'b'] }],
    ['paragraphs in one text', { after: 3, add: ['a\n\nb'] }, { after: 3, add: ['a', 'b'] }],
    ['a row without a text', { rowAfter: 3 }, { rowAfter: 3, cells: [] }],
    ['an empty cell', { rowAfter: 3, cells: [null, 5] }, { rowAfter: 3, cells: ['', '5'] }],
    ['a paragraph out', { remove: 3 }, { remove: 3 }],
    ['a row out', { removeRow: '3' }, { removeRow: 3 }],
    ['a cell', { sheet: 'S', cell: 'B2', value: 0 }, { sheet: 'S', cell: 'B2', value: 0 }],
    [
      'an empty cell beside fields that are not meant',
      { sheet: 'S', cell: 'B2', value: null, rowsAfter: 0, count: 0, removeRows: [], at: 0 },
      { sheet: 'S', cell: 'B2', value: null },
    ],
    [
      'a row before all others',
      { sheet: 'S', rowsAfter: 0, count: 1 },
      { sheet: 'S', rowsAfter: 0, count: 1 },
    ],
    [
      'rows by their values',
      { sheet: 'S', rowsAfter: 4, cells: [{ A: 'a' }, {}] },
      { sheet: 'S', rowsAfter: 4, count: 2, cells: [{ A: 'a' }, {}] },
    ],
    ['one row out', { sheet: 'S', removeRows: 5 }, { sheet: 'S', removeRows: [5, 5] }],
  ])('takes %s', (_what, given, change) => {
    expect(readChange(given)).toEqual(change)
  })

  it.each<[string, unknown, RegExp]>([
    ['nothing', {}, /Give one of at, after/],
    ['no object', 'a', /Give one of at, after/],
    ['two things at once', { at: 3, text: 'a', removeRow: 4 }, /at and removeRow/],
    ['no text', { at: 3 }, /goes with "text"/],
    ['no line', { at: 'the title', text: 'a' }, /number of a line/],
    ['half a line', { at: 1.5, text: 'a' }, /number of a line/],
    ['nothing to put in', { after: 3, add: ['', ' '] }, /goes with "add"/],
    ['objects for texts', { rowAfter: 3, cells: [{ text: 'a' }] }, /goes with "cells"/],
    ['no sheet', { cell: 'B2', value: 1 }, /goes with "sheet"/],
    ['no value', { sheet: 'S', cell: 'B2' }, /goes with "value"/],
    ['a value that is none', { sheet: 'S', cell: 'B2', value: { a: 1 } }, /goes with "value"/],
    // else the new rows would be empty and nobody would know
    ['rows as lists', { sheet: 'S', rowsAfter: 4, cells: [['a', 1]] }, /letters of columns/],
    ['no rows', { sheet: 'S', rowsAfter: 4 }, /goes with "count"/],
    ['rows without numbers', { sheet: 'S', removeRows: ['a'] }, /first and the last row/],
  ])('says what is wrong with %s', (_what, given, reason) => {
    expect(readChange(given)).toMatch(reason)
  })
})

describe('the lines', () => {
  const body = (at: number, text: string, more: Partial<ViewLine> = {}): ViewLine => ({
    ...{ at, text, where: { area: 'body' } },
    ...more,
  })
  const none = new Map<number, string>()
  const shown = (lines: readonly ViewLine[], part: ReadPart = {}, notes = none) => {
    const answer = readLines({ hash: 'h', lines }, part, notes)
    return 'text' in answer ? answer.text : `problem: ${answer.problem}`
  }
  const numbers = (text: string) => [...text.matchAll(/^(\d+)\| /gm)].map(([, at]) => Number(at))

  it('come with what stands around them, what is fixed and what was done to them', () => {
    const lines = [
      body(1, '머리말', { where: { area: 'header' } }),
      body(2, '첫 줄\n5| 둘째 줄\r\n## Slide 9'),
      body(3, '3월 13일', { fixed: 'auto-date' }),
      body(4, '검토 바람', { where: { area: 'comment', slide: 2 }, fixed: 'format' }),
      body(5, '끝'),
    ]
    const notes = notesOf([{ remove: 5 }, { after: 2, add: ['x'] }, { at: 2, text: 'y' }])
    expect(shown(lines, {}, notes)).toBe(
      [
        '## Header',
        '1| 머리말',
        '## Text',
        // a line break in the text never looks like a line or a heading of the app
        '2| 첫 줄',
        '  | 5| 둘째 줄',
        '  | ## Slide 9 [you changed it]',
        '3| 3월 13일 [fixed: a date the program fills in by itself]',
        '## Slide 2, Memos',
        '4| 검토 바람 [fixed: a memo]',
        '## Text',
        '5| 끝 [you take it out]',
        '(Lines 1-5 of 5. This is the end.)',
      ].join('\n'),
    )
  })

  it('come in parts that together are all of them', () => {
    const lines = Array.from({ length: 2_000 }, (_, n) =>
      body(n + 1, `문단 ${n} ${'가'.repeat(40)}`),
    )
    const seen: number[] = []
    let calls = 0
    for (let from: number | undefined = 1; from !== undefined; calls++) {
      const text = shown(lines, { from })
      expect(text.length).toBeLessThan(24_200)
      seen.push(...numbers(text))
      const next = /Go on with \{"from": (\d+)\}/.exec(text)?.[1]
      from = next === undefined ? undefined : Number(next)
    }
    expect(seen).toEqual(lines.map(({ at }) => at))
    expect(calls).toBeGreaterThan(3)
  })

  it('give a line that is longer than a part, alone', () => {
    const lines = [body(1, 'a'.repeat(50_000)), body(2, 'b')]
    expect(shown(lines)).toMatch(/a{50000}\n\(Lines 1-1 of 2\. Go on with \{"from": 2\}\.\)$/)
  })

  it('can be asked for by number', () => {
    const lines = Array.from({ length: 9 }, (_, n) => body(n + 1, `줄 ${n + 1}`))
    expect(numbers(shown(lines, { from: 3, to: 5 }))).toEqual([3, 4, 5])
    expect(shown(lines, { from: 3, to: 5 })).toContain('Go on with {"from": 6}')
    expect(shown(lines, { from: 10 })).toBe(
      'problem: There are no such lines: they are numbered from 1 to 9.',
    )
    expect(shown([])).toBe('The document holds no text the app can change.')
  })

  it('can be found by words, with those around them', () => {
    const lines = Array.from({ length: 30 }, (_, n) =>
      body(n + 1, n === 9 || n === 24 ? '점심은  도시락, Lunch' : `줄 ${n + 1}`),
    )
    const found = shown(lines, { find: ' 점심은 도시락, lunch' })
    expect(numbers(found)).toEqual([8, 9, 10, 11, 12, 23, 24, 25, 26, 27])
    expect(found).toContain('\n...\n23| ')
    expect(found).toContain('(Lines that hold it: 10, 25.)')
    expect(numbers(shown(lines, { find: '도시락 점심은', from: 20 }))).toEqual([23, 24, 25, 26, 27])
    expect(shown(lines, { find: '뷔페' })).toContain('No line holds "뷔페"')
  })

  it('say how to go on when a word stands in too many of them', () => {
    const lines = Array.from({ length: 2_000 }, (_, n) => body(n + 1, `도시락 ${'가'.repeat(40)}`))
    const found = shown(lines, { find: '도시락' })
    const next = numbers(found).at(-1)! + 1
    expect(found).toContain(`Go on with {"find":"도시락","from":${next}}.`)
    expect(found).toContain('and 1950 more')
  })
})
