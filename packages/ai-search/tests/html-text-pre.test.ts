import { describe, expect, it } from 'vitest'
import { htmlToText } from '../src/html-text'

const text = (body: string): string => htmlToText(body, 'https://example.com/docs/').text

describe('htmlToText with preformatted text', () => {
  it('keeps the lines and the indentation of a code block', () => {
    const page =
      '<p>Run   this:</p>\n<pre><code>def f(x):\n    if x:\n\n        return  1\n</code></pre>\n<p>Done.</p>'
    expect(text(page)).toBe('Run this:\ndef f(x):\n    if x:\n\n        return  1\nDone.')
  })

  it('keeps them when the code is coloured, linked or broken with <br>', () => {
    expect(text('<pre><span>a</span> <span>b</span>\n  <a href="c">c</a><br>\td</pre>')).toBe(
      'a b\n  [c](https://example.com/docs/c)\n    d',
    )
  })

  it('still folds the whitespace of ordinary text and drops an empty block', () => {
    expect(text('<div>a\n   b</div><pre> \n </pre><div>c</div>')).toBe('a b\nc')
  })
})
