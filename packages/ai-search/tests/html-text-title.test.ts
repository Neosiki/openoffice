import { describe, expect, it } from 'vitest'
import { htmlToText } from '../src/html-text'

const title = (html: string) => htmlToText(html, 'https://example.com/').title

describe('the title taken from a heading', () => {
  it('does not split a word that is partly styled', () => {
    expect(title('<h1>소<b>상</b>공인 <em>지원</em>사업</h1>')).toBe('소상공인 지원사업')
    expect(title('<h1>The 1<sup>st</sup> release (v<code>2</code>)</h1>')).toBe(
      'The 1st release (v2)',
    )
  })

  it('still parts what stands on separate lines', () => {
    expect(title('<h1>Guide<br>Part one</h1>')).toBe('Guide Part one')
    expect(title('<h1><div>Guide</div><div>Part one</div></h1>')).toBe('Guide Part one')
  })
})
