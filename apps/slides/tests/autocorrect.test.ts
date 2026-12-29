import { beforeEach, describe, expect, it } from 'vitest'
import {
  AUTOCORRECT_DEFAULTS,
  AUTOCORRECT_RULES,
  DEFAULT_REPLACE_ENTRIES,
  autocorrectEdit,
  autocorrectPrefs,
  replaceEntries,
  setAutocorrectPrefs,
  setReplaceEntries,
  upsertEntry,
  type ReplaceEntry,
} from '../src/renderer/autocorrect'

const ALL = { ...AUTOCORRECT_DEFAULTS, capitalize: true }
const LIST: ReplaceEntry[] = [...DEFAULT_REPLACE_ENTRIES, ['teh', 'the'], ['acme', 'Acme Corp']]
const edit = (before: string, typed: string, prefs = ALL) =>
  autocorrectEdit(before, typed, prefs, LIST)

describe('autocorrectEdit', () => {
  it('replaces a symbol entry as its last character is typed', () => {
    expect(edit('Copyright (c', ')')).toEqual({ remove: 2, insert: '\u00a9' })
    expect(edit('wait..', '.')).toEqual({ remove: 2, insert: '\u2026' })
    expect(edit('a --', '>')).toEqual({ remove: 2, insert: '\u2192' })
  })

  it('replaces a word entry when the word ends, and only a whole word', () => {
    expect(edit('teh', ' ')).toEqual({ remove: 3, insert: 'the ' })
    expect(edit('see teh', '.')).toEqual({ remove: 3, insert: 'the.' })
    expect(edit('ateh', ' ')).toBeNull()
    expect(edit('te', 'h')).toBeNull()
  })

  it('fixes two initial capitals, capitalizes a day and the first letter of a sentence', () => {
    expect(edit('THe', ' ')).toEqual({ remove: 3, insert: 'The ' })
    expect(edit('IDs', ' ')).toBeNull()
    expect(edit('USA', ' ')).toBeNull()
    expect(edit('on monday', ',')).toEqual({ remove: 6, insert: 'Monday,' })
    expect(edit('', 'h')).toEqual({ remove: 0, insert: 'H' })
    expect(edit('Done. ', 'n')).toEqual({ remove: 0, insert: 'N' })
    expect(edit('see fig. ', 'n')).toBeNull()
    expect(edit('mid ', 'n')).toBeNull()
  })

  it('curls a typed quote by what stands before it', () => {
    expect(edit('', '"')).toEqual({ remove: 0, insert: '\u201c' })
    expect(edit('say ', '"')).toEqual({ remove: 0, insert: '\u201c' })
    expect(edit('say \u201chi', '"')).toEqual({ remove: 0, insert: '\u201d' })
    expect(edit('(', "'")).toEqual({ remove: 0, insert: '\u2018' })
    expect(edit('don', "'")).toEqual({ remove: 0, insert: '\u2019' })
  })

  it('links an address when the space after it is typed, the closing punctuation left out', () => {
    expect(edit('see https://example.com/a?b=1', ' ')).toEqual({
      remove: 0,
      insert: ' ',
      link: { length: 25, url: 'https://example.com/a?b=1' },
    })
    expect(edit('(www.example.com', ' ')).toBeNull()
    expect(edit('at www.example.com.', ' ')).toBeNull()
    expect(edit('at www.example.com', ' ')).toEqual({
      remove: 0,
      insert: ' ',
      link: { length: 15, url: 'http://www.example.com' },
    })
    expect(edit('at www.example.com', '.')).toBeNull()
    expect(edit('example.com', ' ')).toBeNull()
  })

  it('takes an entry in either case, and keeps the capital a word was typed with', () => {
    expect(edit('(C', ')')).toEqual({ remove: 2, insert: '\u00a9' })
    expect(edit('Teh', ' ')).toEqual({ remove: 3, insert: 'The ' })
  })

  it('links a mail address', () => {
    expect(edit('to a.b@c.kr', ' ')).toEqual({
      remove: 0,
      insert: ' ',
      link: { length: 8, url: 'mailto:a.b@c.kr' },
    })
    expect(edit('a@b', ' ')).toBeNull()
  })

  // What PowerPoint for Windows makes of each, typed into it
  it.each([
    ['a - b ', 'a \u2013 b '],
    ['\uac00 - \ub098 ', '\uac00 \u2013 \ub098 '],
    ['10:00 - 12:00 ', '10:00 \u2013 12:00 '],
    ['10:00-12:00 ', '10:00-12:00 '],
    ['a -- b ', 'a \u2013 b '],
    ['a --b ', 'a \u2013b '],
    ['a-- b ', 'a\u2013 b '],
    ['a--b ', 'a\u2014b '],
    ['a---b ', 'a---b '],
    ['--b ', '--b '],
    ['a -- ', 'a -- '],
    ['1/2 ', '\u00bd '],
    ['1/2.', '\u00bd.'],
    ['3/4 ', '\u00be '],
    ['1/3 ', '1/3 '],
    ['11/2 ', '11/2 '],
    ['2/1/2 ', '2/1/2 '],
    ['.... ', '\u2026. '],
  ])('%s becomes %s', (typed, shown) => {
    let text = ''
    for (const ch of typed) {
      const e = edit(text, ch, AUTOCORRECT_DEFAULTS)
      text = e ? text.slice(0, text.length - e.remove) + e.insert : text + ch
    }
    expect(text).toBe(shown)
  })

  it.each([
    ['1st', ' ', 2],
    ['on the 22nd', '.', 2],
    ['11th', ' ', 2],
    ['11st', ' ', undefined],
    ['\uc81c1st', ' ', undefined],
    ['1st', 'a', undefined],
  ])('the ending of %s before "%s" is raised: %s', (before, typed, raise) => {
    expect(edit(before, typed)?.raise).toBe(raise)
  })

  it('does nothing for a rule that is off', () => {
    const off = Object.fromEntries(AUTOCORRECT_RULES.map((rule) => [rule, false])) as typeof ALL
    for (const [before, typed] of [
      ['say ', '"'],
      ['see www.example.com', ' '],
      ['(c', ')'],
      ['teh', ' '],
      ['THe', ' '],
      ['monday', ' '],
      ['', 'h'],
      ['a--b', ' '],
      ['1/2', ' '],
      ['1st', ' '],
    ])
      expect(edit(before!, typed!, off)).toBeNull()
    expect(edit('', 'h', AUTOCORRECT_DEFAULTS)).toBeNull()
  })
})

describe('autocorrect storage', () => {
  beforeEach(() => localStorage.clear())

  it('starts from the defaults and keeps what the dialog sets', () => {
    expect(autocorrectPrefs()).toEqual(AUTOCORRECT_DEFAULTS)
    expect(replaceEntries()).toEqual(DEFAULT_REPLACE_ENTRIES)
    setAutocorrectPrefs({ ...AUTOCORRECT_DEFAULTS, capitalize: true })
    expect(autocorrectPrefs().capitalize).toBe(true)
  })

  it('keeps the parts of the stored lists this dialog does not show', () => {
    localStorage.setItem(
      'aidocs.autocorrect.lists',
      JSON.stringify({ replace: [['sig', 'Best', '<b>Best</b>']], math: [['->', '\u2192']] }),
    )
    expect(replaceEntries()).toEqual([['sig', 'Best']])
    setReplaceEntries(upsertEntry(replaceEntries(), 'brb', 'be right back'))
    expect(JSON.parse(localStorage.getItem('aidocs.autocorrect.lists')!)).toEqual({
      replace: [
        ['brb', 'be right back'],
        ['sig', 'Best', '<b>Best</b>'],
      ],
      math: [['->', '\u2192']],
    })
  })
})
