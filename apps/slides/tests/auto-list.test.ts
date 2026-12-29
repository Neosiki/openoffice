import { describe, expect, it } from 'vitest'
import { bulletHangPx, typedListMarker } from '../src/renderer/auto-list'

// Typed into PowerPoint for Windows with text after it, then Enter
describe('a marker typed at the start of a paragraph', () => {
  it.each([
    ['-', '-', undefined],
    ['*', '\u2022', 'Arial'],
    ['>', '\u00d8', 'Wingdings'],
    ['->', '\u00e8', 'Wingdings'],
    ['=>', '\u00de', 'Symbol'],
    ['--', 'n', 'Wingdings'],
  ])('%s makes a bullet', (typed, bulletChar, bulletFont) => {
    expect(typedListMarker(`${typed} item`)).toEqual({
      length: typed.length + 1,
      bullet: 'char',
      bulletChar,
      ...(bulletFont ? { bulletFont } : {}),
    })
  })

  it.each([
    ['1.', 'arabicPeriod'],
    ['1)', 'arabicParenR'],
    ['(1)', 'arabicParenBoth'],
    ['a.', 'alphaLcPeriod'],
    ['(a)', 'alphaLcParenBoth'],
    ['A)', 'alphaUcParenR'],
    ['i.', 'romanLcPeriod'],
    ['I.', 'romanUcPeriod'],
    ['(i)', 'romanLcParenBoth'],
  ])('%s makes numbering of the kind %s', (typed, numType) => {
    expect(typedListMarker(`${typed}\titem`)).toMatchObject({ bullet: 'number', numType })
  })

  it.each(['2. x', '0. x', '10. x', 'b. x', 'C. x', '\uac00. x', '1 x', '1.x', '-x', '(1. x'])(
    '%s stays text',
    (text) => expect(typedListMarker(text)).toBeNull(),
  )

  it.each([' - x', '\u2022 x', 'o x', '1- x', '1: x', '+ x', '- ', '1. '])(
    '%s stays text too',
    (text) => expect(typedListMarker(text)).toBeNull(),
  )

  it('hangs as far as the engine writes it', () => {
    expect([bulletHangPx('char'), bulletHangPx('number'), bulletHangPx('number', 'romanLcPeriod')])
      // 22.5, 27 and 31.5pt
      .toEqual([30, 36, 42])
  })
})
