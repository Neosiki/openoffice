import { describe, expect, it } from 'vitest'

import { decodeHtmlEntities, extractExternalHtmlFormulas } from '../src/renderer/formula-clipboard'

describe('out-of-range clipboard numeric entities', () => {
  it.each(['&#1114112;', '&#999999999;', '&#x110000;', '&#xFFFFFFFF;'])(
    'keeps %s literal instead of throwing',
    (entity) => {
      expect(decodeHtmlEntities(`before ${entity} after`)).toBe(`before ${entity} after`)
    },
  )

  it('still decodes valid Unicode and named entities', () => {
    expect(decodeHtmlEntities('&#65;&#x1F600;&amp;&#1114111;')).toBe(
      `A😀&${String.fromCodePoint(0x10ffff)}`,
    )
  })

  it('does not lose neighboring formulas because an unrelated attribute is malformed', () => {
    const formulas = extractExternalHtmlFormulas(
      '<table><tr><td title="&#x110000;" x:fmla="=1+2"></td><td data-sheets-formula="=RC[-1]*2"></td></tr></table>',
    )
    expect(formulas?.cells.get('0:0')).toEqual({ formula: '=1+2', format: 'a1' })
    expect(formulas?.cells.get('0:1')).toEqual({ formula: '=RC[-1]*2', format: 'r1c1' })
  })
})
