import { describe, expect, it } from 'vitest'
import { decodeHtmlEntities } from '../src/gateway/html-import'

describe('character references in an HTML workbook', () => {
  it('reads signs and accented letters by name', () => {
    expect(decodeHtmlEntities('A&trade; &rarr; B &ge; 3 &frac12;')).toBe('A™ → B ≥ 3 ½')
    expect(decodeHtmlEntities('Caf&eacute; &Eacute;cole &ntilde; &szlig;')).toBe('Café École ñ ß')
    expect(decodeHtmlEntities('x&sup2; &laquo;y&raquo; &yuml;')).toBe('x² «y» ÿ')
  })

  it('reads the windows-1252 numbers as a browser does', () => {
    expect(decodeHtmlEntities('1&#150;2 &#147;a&#148; &#x80;5')).toBe('1–2 “a” €5')
  })

  it('leaves what it knew and what nobody knows as before', () => {
    expect(decodeHtmlEntities('&AMP; &nbsp;&lt; &#44032;')).toBe('& \u00a0< 가')
    expect(decodeHtmlEntities('&unknown; &constructor; &#xD800;')).toBe(
      '&unknown; &constructor; &#xD800;',
    )
  })
})
