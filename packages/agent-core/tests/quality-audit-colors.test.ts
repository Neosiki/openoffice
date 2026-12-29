import { describe, expect, it } from 'vitest'
import { auditHtmlQuality } from '../src/quality-audit'

const codes = (html: string) => auditHtmlQuality(html).map((finding) => finding.code)

describe('the colors an HTML page is said to repeat', () => {
  it('are no character references', () => {
    expect(codes(`<p>${'It&#8217;s &#128640; '.repeat(20)}</p>`)).toEqual([])
  })

  it('are no links inside the page', () => {
    expect(codes(`<nav>${'<a href="#cafe">Menu</a>'.repeat(20)}</nav>`)).toEqual([])
  })

  it('are still counted where they are colors', () => {
    expect(codes(`<p style="color:#12ab9f">a</p>`.repeat(13))).toEqual([
      'raw_hex_overuse',
      'accent_overuse',
    ])
  })
})
